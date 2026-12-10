import { HarnessError, errorFromStatus, toHarnessError } from "../core/errors.ts";
import type { Message, Provider, ProviderEvent, ProviderRequest } from "../core/types.ts";
import { parseSse } from "./sse.ts";

export const GEMINI_API_VERSION = "v1beta";

export function geminiRoot(baseUrl: string): string {
  const base = baseUrl.replace(/\/+$/, "");
  return base.endsWith(`/${GEMINI_API_VERSION}`) ? base : `${base}/${GEMINI_API_VERSION}`;
}

export interface GeminiOptions {
  baseUrl: string;
  apiKey: string;
  fetchImpl?: typeof fetch;
}

interface WirePart {
  text?: string;
  thought?: boolean;
  thoughtSignature?: string;
  functionCall?: { id?: string; name?: string; args?: unknown };
}

interface WireChunk {
  candidates?: { content?: { parts?: WirePart[] }; finishReason?: string }[];
  usageMetadata?: {
    promptTokenCount?: number;
    candidatesTokenCount?: number;
    cachedContentTokenCount?: number;
  };
  error?: { code?: number; message?: string; status?: string };
}

interface WireContent {
  role: "user" | "model";
  parts: Record<string, unknown>[];
}

export class GeminiProvider implements Provider {
  readonly id = "gemini";
  readonly #options: GeminiOptions;

  constructor(options: GeminiOptions) {
    this.#options = options;
  }

  async *stream(request: ProviderRequest, options: { signal: AbortSignal }): AsyncGenerator<ProviderEvent> {
    const fetchImpl = this.#options.fetchImpl ?? fetch;
    const model = request.model.replace(/^models\//, "");
    const url = `${geminiRoot(this.#options.baseUrl)}/models/${encodeURIComponent(model)}:streamGenerateContent?alt=sse`;

    let response: Response;
    try {
      response = await fetchImpl(url, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-goog-api-key": this.#options.apiKey,
          accept: "text/event-stream",
        },
        body: JSON.stringify(toBody(request)),
        signal: options.signal,
      });
    } catch (error) {
      throw toHarnessError(error, "network");
    }

    if (!response.ok) {
      const body = await response.text().catch(() => "");
      throw errorFromStatus(response.status, body);
    }
    if (response.body === null) {
      throw new HarnessError("provider returned an empty body", { code: "provider", retryable: true });
    }

    let sawToolCall = false;
    let truncated = false;
    let callIndex = 0;

    try {
      for await (const data of parseSse(response.body)) {
        let chunk: WireChunk;
        try {
          chunk = JSON.parse(data) as WireChunk;
        } catch (error) {
          throw new HarnessError(`invalid stream chunk: ${data.slice(0, 120)}`, {
            code: "provider",
            cause: error,
          });
        }

        if (chunk.error !== undefined) {
          const status = chunk.error.code ?? 500;
          throw new HarnessError(`gemini error: ${chunk.error.message ?? "unknown error"}`, {
            code: status === 429 ? "rate_limit" : status >= 500 ? "server" : "bad_request",
            status,
            retryable: status === 429 || status >= 500,
          });
        }

        for (const candidate of chunk.candidates ?? []) {
          for (const part of candidate.content?.parts ?? []) {
            if (typeof part.text === "string" && part.text !== "") {
              if (part.thought === true) {
                yield { type: "reasoning-delta", text: part.text };
              } else if (part.thoughtSignature === undefined) {
                yield { type: "text-delta", text: part.text };
              } else {
                yield { type: "text-delta", text: part.text, signature: part.thoughtSignature };
              }
            }
            const call = part.functionCall;
            if (call !== undefined && typeof call.name === "string" && call.name !== "") {
              sawToolCall = true;
              const id = typeof call.id === "string" && call.id !== "" ? call.id : `gemini_call_${callIndex}`;
              yield {
                type: "tool-call-delta",
                index: callIndex,
                id,
                name: call.name,
                argsDelta: JSON.stringify(call.args ?? {}),
                ...(part.thoughtSignature === undefined ? {} : { signature: part.thoughtSignature }),
              };
              callIndex += 1;
            }
          }
          if (candidate.finishReason === "MAX_TOKENS") truncated = true;
        }

        const usage = chunk.usageMetadata;
        if (usage !== undefined) {
          yield {
            type: "usage",
            usage: {
              inputTokens: usage.promptTokenCount ?? 0,
              outputTokens: usage.candidatesTokenCount ?? 0,
              ...(usage.cachedContentTokenCount === undefined
                ? {}
                : { cachedInputTokens: usage.cachedContentTokenCount }),
            },
          };
        }
      }
    } catch (error) {
      if (error instanceof HarnessError) throw error;
      throw toHarnessError(error, "network");
    }

    yield { type: "finish", reason: truncated ? "length" : sawToolCall ? "tool_calls" : "stop" };
  }
}

function toBody(request: ProviderRequest): Record<string, unknown> {
  const system = request.messages
    .filter((message): message is Extract<Message, { role: "system" }> => message.role === "system")
    .map((message) => message.content)
    .join("\n\n");
  const body: Record<string, unknown> = { contents: toContents(request.messages) };
  if (system !== "") body["systemInstruction"] = { parts: [{ text: system }] };
  if (request.tools !== undefined && request.tools.length > 0) {
    body["tools"] = [
      {
        functionDeclarations: request.tools.map((tool) => ({
          name: tool.name,
          description: tool.description,
          parameters: tool.parameters,
        })),
      },
    ];
    if (request.toolChoice === "none") {
      body["toolConfig"] = { functionCallingConfig: { mode: "NONE" } };
    }
  }
  const generation: Record<string, unknown> = {};
  if (request.temperature !== undefined) generation["temperature"] = request.temperature;
  if (request.maxOutputTokens !== undefined) generation["maxOutputTokens"] = request.maxOutputTokens;
  if (Object.keys(generation).length > 0) body["generationConfig"] = generation;
  return body;
}

function toContents(messages: Message[]): WireContent[] {
  const contents: WireContent[] = [];
  const nameById = new Map<string, string>();
  let toolParts: Record<string, unknown>[] = [];
  const flushTools = (): void => {
    if (toolParts.length === 0) return;
    contents.push({ role: "user", parts: toolParts });
    toolParts = [];
  };

  for (const message of messages) {
    if (message.role === "system") continue;
    if (message.role === "user") {
      flushTools();
      contents.push({ role: "user", parts: [{ text: message.content }] });
      continue;
    }
    if (message.role === "assistant") {
      flushTools();
      const parts: Record<string, unknown>[] = [];
      for (const part of message.content) {
        if (part.type === "text") {
          parts.push(
            part.signature === undefined
              ? { text: part.text }
              : { text: part.text, thoughtSignature: part.signature },
          );
          continue;
        }
        nameById.set(part.id, part.name);
        parts.push({
          functionCall: { id: part.id, name: part.name, args: part.input ?? {} },
          ...(part.signature === undefined ? {} : { thoughtSignature: part.signature }),
        });
      }
      if (parts.length > 0) contents.push({ role: "model", parts });
      continue;
    }
    const name = nameById.get(message.toolCallId) ?? message.toolCallId;
    toolParts.push({
      functionResponse: {
        id: message.toolCallId,
        name,
        response: message.isError ? { error: message.output } : { output: message.output },
      },
    });
  }
  flushTools();
  return contents;
}