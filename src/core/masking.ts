import type { CompactionConfig } from "../config/schema.ts";
import type { TokenEstimator } from "./tokens.ts";
import type { Message } from "./types.ts";

const MASKED_PREFIX = "[tool output masked:";

export interface MaskOptions {
  estimator: TokenEstimator;
  protectedTailTokens: number;
  eligibleTools: ReadonlySet<string>;
  minOutputChars: number;
}

export interface MaskDecision {
  maskedCallIds: string[];
  tokensBefore: number;
  tokensAfter: number;
}

export function maskThresholdTokens(
  config: CompactionConfig,
  contextWindow: number,
  reserveOutputTokens: number,
): number {
  const ceiling = Math.max(0, contextWindow - reserveOutputTokens);
  return Math.max(config.minThresholdTokens, Math.floor(ceiling * config.maskThresholdRatio));
}

export function maskPlaceholder(chars: number, callId: string): string {
  return `${MASKED_PREFIX} ${chars} chars, callId=${callId}. Re-run the tool or use grep_history to recall.]`;
}

export function isMaskedOutput(output: string): boolean {
  return output.startsWith(MASKED_PREFIX);
}

export function protectedTailStart(
  messages: Message[],
  estimator: TokenEstimator,
  tailTokens: number,
): number {
  let tokens = 0;
  let cut = messages.length;
  for (let index = messages.length - 1; index >= 0; index--) {
    tokens += estimator.estimateMessages([messages[index]!]);
    if (tokens > tailTokens) {
      cut = index + 1;
      break;
    }
    cut = index;
  }
  return cut;
}

export function selectMaskCandidates(messages: Message[], options: MaskOptions): MaskDecision {
  const tokensBefore = options.estimator.estimateMessages(messages);
  const protectedFrom = protectedTailStart(messages, options.estimator, options.protectedTailTokens);
  const toolNames = new Map<string, string>();
  for (const message of messages) {
    if (message.role !== "assistant") continue;
    for (const part of message.content) {
      if (part.type === "tool_use") toolNames.set(part.id, part.name);
    }
  }

  const maskedCallIds: string[] = [];
  for (let index = 0; index < protectedFrom; index++) {
    const message = messages[index]!;
    if (message.role !== "tool" || message.isError) continue;
    if (isMaskedOutput(message.output) || message.output.length < options.minOutputChars) continue;
    const name = toolNames.get(message.toolCallId);
    if (name === undefined || !options.eligibleTools.has(name)) continue;
    maskedCallIds.push(message.toolCallId);
  }

  return {
    maskedCallIds,
    tokensBefore,
    tokensAfter:
      maskedCallIds.length === 0
        ? tokensBefore
        : options.estimator.estimateMessages(applyMask(messages, new Set(maskedCallIds))),
  };
}

export function applyMask(messages: Message[], maskedCallIds: ReadonlySet<string>): Message[] {
  return messages.map((message) => {
    if (message.role !== "tool" || !maskedCallIds.has(message.toolCallId)) return message;
    if (isMaskedOutput(message.output)) return message;
    return { ...message, output: maskPlaceholder(message.output.length, message.toolCallId) };
  });
}