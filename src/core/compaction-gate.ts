import type { RetryPolicy } from "../providers/retry.ts";
import type { CompactionConfig } from "../config/schema.ts";
import { compactMessages, shouldCompact } from "./compaction.ts";
import { applyMask, maskThresholdTokens, selectMaskCandidates } from "./masking.ts";
import type { Message, Provider } from "./types.ts";
import type { TokenEstimator } from "./tokens.ts";
import type { SessionLog } from "../session/log.ts";
import type { RunEvent } from "./loop.ts";

export interface CompactionGateInput {
  messages: Message[];
  requestMessages: Message[];
  compactedAt: number | undefined;
  compaction: CompactionConfig | undefined;
  contextWindow: number;
  reserveOutputTokens: number;
  systemPrompt: string | undefined;
  estimator: TokenEstimator;
  provider: Provider;
  model: string;
  retry: RetryPolicy;
  signal: AbortSignal;
  eligibleTools?: ReadonlySet<string>;
  summarizer?: { provider: Provider; model: string };
  log?: SessionLog;
  onEvent?: (event: RunEvent) => void;
}

export interface CompactionGateResult {
  messages: Message[];
  requestMessages: Message[];
  compactedAt: number | undefined;
}

function withSystemPrompt(messages: Message[], systemPrompt: string | undefined): Message[] {
  return systemPrompt === undefined ? messages : [{ role: "system", content: systemPrompt }, ...messages];
}

export async function runCompactionGate(input: CompactionGateInput): Promise<CompactionGateResult> {
  let messages = input.messages;
  let requestMessages = input.requestMessages;
  const compaction = input.compaction;
  if (compaction === undefined) {
    return { messages, requestMessages, compactedAt: input.compactedAt };
  }
  if (input.compactedAt !== undefined && input.messages.length <= input.compactedAt) {
    return { messages, requestMessages, compactedAt: input.compactedAt };
  }

  let estimated = input.estimator.estimateMessages(requestMessages);
  if (
    compaction.maskEnabled &&
    input.eligibleTools !== undefined &&
    input.eligibleTools.size > 0 &&
    estimated >= maskThresholdTokens(compaction, input.contextWindow, input.reserveOutputTokens)
  ) {
    const decision = selectMaskCandidates(messages, {
      estimator: input.estimator,
      protectedTailTokens: compaction.keepTailTokens,
      eligibleTools: input.eligibleTools,
      minOutputChars: compaction.maskMinOutputChars,
    });
    if (decision.maskedCallIds.length > 0) {
      messages = applyMask(messages, new Set(decision.maskedCallIds));
      requestMessages = withSystemPrompt(messages, input.systemPrompt);
      estimated = input.estimator.estimateMessages(requestMessages);
      input.log?.append({
        t: "context/mask",
        maskedCallIds: decision.maskedCallIds,
        tokensBefore: decision.tokensBefore,
        tokensAfter: decision.tokensAfter,
      });
      input.onEvent?.({
        type: "context-mask",
        maskedCount: decision.maskedCallIds.length,
        tokensBefore: decision.tokensBefore,
        tokensAfter: decision.tokensAfter,
      });
    }
  }

  if (!shouldCompact(estimated, compaction, input.contextWindow, input.reserveOutputTokens)) {
    return { messages, requestMessages, compactedAt: input.compactedAt };
  }

  const outcome = await compactMessages(messages, {
    provider: input.provider,
    model: input.model,
    config: compaction,
    estimator: input.estimator,
    signal: input.signal,
    policy: input.retry,
    ...(input.summarizer === undefined ? {} : { summarizer: input.summarizer }),
    ...(input.log === undefined ? {} : { log: input.log }),
  });
  if (outcome === null || outcome.tokensAfter >= outcome.tokensBefore) {
    // disable compaction for the rest of the turn so a failing summary is not retried every step
    return { messages, requestMessages, compactedAt: Number.MAX_SAFE_INTEGER };
  }

  input.log?.append({
    t: "compaction",
    tokensBefore: outcome.tokensBefore,
    tokensAfter: outcome.tokensAfter,
    summary: outcome.summary,
    keptMessages: outcome.kept,
  });
  input.onEvent?.({
    type: "compaction",
    tokensBefore: outcome.tokensBefore,
    tokensAfter: outcome.tokensAfter,
  });

  return {
    messages: outcome.messages,
    requestMessages: withSystemPrompt(outcome.messages, input.systemPrompt),
    compactedAt: outcome.messages.length,
  };
}