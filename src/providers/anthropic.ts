import { HarnessError, errorFromStatus, toHarnessError } from "../core/errors.ts";
import type { Message, Part, Provider, ProviderEvent, ProviderRequest } from "../core/types.ts";
import { parseSse } from "./sse.ts";

export const ANTHROPIC_VERSION = "2023-06-01";

export interface AnthropicOptions {
  baseUrl: string;
  apiKey: string;
  fetchImpl?: typeof fetch;
  anthropicVersion?: string;
}

interface WireUsage {
  input_tokens?: number;
  output_tokens?: number;
  cache_read_input_tokens?: number;
  cache_creation_input_tokens?: number;
}

interface WireBlock {
  type?: string;
  text?: string;
  id?: string;
  name?: string;
  partial_json?: string;
}

interface WireEvent {
  type?: string;
  index?: number;
  message?: { usage?: WireUsage };
  content_block?: WireBlock;
  delta?: { type?: string; text?: string; partial_json?: string; stop_reason?: string | null };
  usage?: WireUsage;
  error?: { type?: string; message?: string };
}

export class AnthropicProvider implements Provider {
  readonly id = "anthropic";
  readonly #options: AnthropicOptions;

  constructor(options: AnthropicOptions) {
    this.#options = options;
  }

  async *stream(request: ProviderRequest, options: { signal: AbortSignal }): AsyncGenerator<ProviderEvent> {
    const fetchImpl = this.#options.fetchImpl ?? fetch;
    const url = `${this.#options.baseUrl.replace(/\/+$/, "")}/v1/messages`;

    let response: Response;
    try {
      response = await fetchImpl(url, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-api-key": this.#options.apiKey,
          "anthropic-version": this.#options.anthropicVersion ?? ANTHROPIC_VERSION,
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
      throw errorFromStatus(response.status, body, parseRetryAfter(response.headers.get("retry-after")));
    }
    if (response.body === null) {
      throw new HarnessError("provider returned an empty body", { code: "provider", retryable: true });
    }

    let inputTokens = 0;
    let cachedInputTokens: number | undefined;
    let outputTokens = 0;
    let usageEmitted = false;
    let finishReason: ProviderEvent = { type: "finish", reason: "stop" };

    const usageEvent = (): ProviderEvent => ({
      type: "usage",
      usage: {
        inputTokens,
        outputTokens,
        ...(cachedInputTokens === undefined ? {} : { cachedInputTokens }),
      },
    });

    try {
      for await (const data of parseSse(response.body)) {
        let event: WireEvent;
        try {
          event = JSON.parse(data) as WireEvent;
        } catch (error) {
          throw new HarnessError(`invalid stream chunk: ${data.slice(0, 120)}`, {
            code: "provider",
            cause: error,
          });
        }

        switch (event.type) {
          case "message_start": {
            const usage = event.message?.usage;
            if (usage !== undefined) {
              inputTokens = totalInput(usage);
              cachedInputTokens = usage.cache_read_input_tokens;
              outputTokens = usage.output_tokens ?? outputTokens;
            }
            break;
          }
          case "content_block_start": {
            const block = event.content_block;
            if (block?.type === "tool_use") {
              yield {
                type: "tool-call-delta",
                index: event.index ?? 0,
                ...(block.id === undefined ? {} : { id: block.id }),
                ...(block.name === undefined ? {} : { name: block.name }),
              };
            }
            break;
          }
          case "content_block_delta": {
            const delta = event.delta;
            if (delta?.type === "text_delta" && delta.text !== undefined) {
              yield { type: "text-delta", text: delta.text };
            } else if (delta?.type === "input_json_delta" && delta.partial_json !== undefined) {
              yield { type: "tool-call-delta", index: event.index ?? 0, argsDelta: delta.partial_json };
            }
            break;
          }
          case "message_delta": {
            const usage = event.usage;
            if (usage !== undefined) {
              const total = totalInput(usage);
              if (total > 0) {
                inputTokens = total;
                cachedInputTokens = usage.cache_read_input_tokens ?? cachedInputTokens;
              }
              outputTokens = usage.output_tokens ?? outputTokens;
            }
            if (event.delta?.stop_reason !== undefined && event.delta.stop_reason !== null) {
              finishReason = { type: "finish", reason: finishFor(event.delta.stop_reason) };
            }
            if (usage !== undefined && !usageEmitted) {
              usageEmitted = true;
              yield usageEvent();
            }
            break;
          }
          case "message_stop": {
            if (!usageEmitted) {
              usageEmitted = true;
              yield usageEvent();
            }
            yield finishReason;
            return;
          }
          case "error": {
            throw streamError(event.error);
          }
          default:
            break;
        }
      }
    } catch (error) {
      if (error instanceof HarnessError) throw error;
      throw toHarnessError(error, "network");
    }

    if (!usageEmitted) yield usageEvent();
    yield finishReason;
  }
}

function totalInput(usage: WireUsage): number {
  return (usage.input_tokens ?? 0) + (usage.cache_read_input_tokens ?? 0) + (usage.cache_creation_input_tokens ?? 0);
}

function finishFor(reason: string): "stop" | "length" | "tool_calls" {
  if (reason === "max_tokens") return "length";
  if (reason === "tool_use") return "tool_calls";
  return "stop";
}

function streamError(error: { type?: string; message?: string } | undefined): HarnessError {
  const message = error?.message ?? "unknown stream error";
  switch (error?.type) {
    case "authentication_error":
    case "permission_error":
      return new HarnessError(message, { code: "auth" });
    case "rate_limit_error":
      return new HarnessError(message, { code: "rate_limit", retryable: true });
    case "overloaded_error":
    case "api_error":
      return new HarnessError(message, { code: "server", retryable: true });
    case "invalid_request_error":
    case "request_too_large":
    case "not_found_error":
      return new HarnessError(message, { code: "bad_request" });
    default:
      return new HarnessError(message, { code: "provider" });
  }
}

function toBody(request: ProviderRequest): Record<string, unknown> {
  const system = request.messages
    .filter((message): message is Extract<Message, { role: "system" }> => message.role === "system")
    .map((message) => message.content)
    .join("\n\n");
  const body: Record<string, unknown> = {
    model: request.model,
    max_tokens: request.maxOutputTokens ?? 4096,
    stream: true,
    messages: toMessages(request.messages),
  };
  if (system !== "") body["system"] = system;
  if (request.tools !== undefined && request.tools.length > 0) {
    body["tools"] = request.tools.map((tool) => ({
      name: tool.name,
      description: tool.description,
      input_schema: tool.parameters,
    }));
    body["tool_choice"] = request.toolChoice === "none" ? { type: "none" } : { type: "auto" };
  }
  if (request.temperature !== undefined) body["temperature"] = request.temperature;
  return body;
}

type WireContentBlock =
  | { type: "text"; text: string }
  | { type: "tool_use"; id: string; name: string; input: unknown }
  | { type: "tool_result"; tool_use_id: string; content: string; is_error: boolean };

interface WireMessage {
  role: "user" | "assistant";
  content: WireContentBlock[];
}

function toMessages(messages: Message[]): WireMessage[] {
  const out: WireMessage[] = [];
  for (const message of messages) {
    switch (message.role) {
      case "system":
        break;
      case "user": {
        const last = out[out.length - 1];
        if (last?.role === "user" && last.content.every((block) => block.type === "text")) {
          last.content.push({ type: "text", text: message.content });
        } else {
          out.push({ role: "user", content: [{ type: "text", text: message.content }] });
        }
        break;
      }
      case "tool": {
        const block: WireContentBlock = {
          type: "tool_result",
          tool_use_id: message.toolCallId,
          content: message.output,
          is_error: message.isError,
        };
        const last = out[out.length - 1];
        if (last?.role === "user" && last.content.every((item) => item.type === "tool_result")) {
          last.content.push(block);
        } else {
          out.push({ role: "user", content: [block] });
        }
        break;
      }
      case "assistant": {
        const content = message.content.map(toBlock);
        const last = out[out.length - 1];
        if (last?.role === "assistant") {
          last.content.push(...content);
        } else {
          out.push({ role: "assistant", content });
        }
        break;
      }
    }
  }
  return out;
}

function toBlock(part: Part): WireContentBlock {
  return part.type === "text"
    ? { type: "text", text: part.text }
    : { type: "tool_use", id: part.id, name: part.name, input: part.input ?? {} };
}

function parseRetryAfter(value: string | null): number | undefined {
  if (value === null) return undefined;
  const seconds = Number(value);
  if (Number.isFinite(seconds)) return Math.max(0, seconds * 1000);
  const date = Date.parse(value);
  if (Number.isNaN(date)) return undefined;
  return Math.max(0, date - Date.now());
}