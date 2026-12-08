import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { HarnessError } from "../core/errors.ts";
import {
  asObject,
  optionalBoolean,
  optionalNumber,
  requireString,
  type ToolDefinition,
} from "./registry.ts";
import { truncateText } from "./truncate.ts";

interface HistoryInput {
  pattern: string;
  types?: string[];
  maxMatches: number;
  includeSubagents: boolean;
}

const DEFAULT_MAX_MATCHES = 50;
const MAX_LINE_CHARS = 300;

function recordType(line: string): string | undefined {
  let parsed: unknown;
  try {
    parsed = JSON.parse(line);
  } catch {
    return undefined;
  }
  if (typeof parsed !== "object" || parsed === null) return undefined;
  const type = (parsed as Record<string, unknown>)["t"];
  return typeof type === "string" ? type : undefined;
}

export const historyTool: ToolDefinition<HistoryInput> = {
  name: "grep_history",
  description:
    "Search this session's full JSONL history with a regular expression. Use it to recall tool output that was masked from the working context.",
  readOnly: true,
  parameters: {
    type: "object",
    properties: {
      pattern: { type: "string", description: "JavaScript regular expression." },
      types: {
        type: "array",
        items: { type: "string" },
        description: "Only return records of these types, for example tool/result or turn/start.",
      },
      maxMatches: { type: "integer", description: `Maximum matches to return, default ${DEFAULT_MAX_MATCHES}.` },
      includeSubagents: { type: "boolean", description: "Also search subagent sidecar logs." },
    },
    required: ["pattern"],
  },
  parse(input) {
    const record = asObject(input);
    const types = record["types"];
    if (types !== undefined && (!Array.isArray(types) || types.some((entry) => typeof entry !== "string"))) {
      throw new HarnessError("types must be an array of strings", { code: "bad_request" });
    }
    const maxMatches = optionalNumber(record, "maxMatches");
    if (maxMatches !== undefined && (!Number.isInteger(maxMatches) || maxMatches <= 0)) {
      throw new HarnessError("maxMatches must be a positive integer", { code: "bad_request" });
    }
    const includeSubagents = optionalBoolean(record, "includeSubagents");
    return {
      pattern: requireString(record, "pattern"),
      ...(types === undefined ? {} : { types: types as string[] }),
      maxMatches: maxMatches ?? DEFAULT_MAX_MATCHES,
      includeSubagents: includeSubagents ?? false,
    };
  },
  resources() {
    return [];
  },
  async execute(input, context) {
    if (context.history === undefined) {
      return { output: "history is not available in this run", isError: true, truncated: false };
    }
    let expression: RegExp;
    try {
      expression = new RegExp(input.pattern, "i");
    } catch (error) {
      return { output: `invalid pattern: ${(error as Error).message}`, isError: true, truncated: false };
    }

    const paths = [context.history.logPath];
    const { sidecarDirectory, sidecarPrefix } = context.history;
    if (input.includeSubagents && sidecarDirectory !== undefined && sidecarPrefix !== undefined) {
      try {
        const names = await readdir(sidecarDirectory);
        for (const name of names) {
          if (name.startsWith(sidecarPrefix) && name.endsWith(".jsonl")) {
            paths.push(join(sidecarDirectory, name));
          }
        }
      } catch {
        // no sidecar directory is not an error
      }
    }
    const matches: string[] = [];
    for (const path of paths) {
      if (matches.length >= input.maxMatches) break;
      let raw: string;
      try {
        raw = await readFile(path, "utf8");
      } catch {
        continue;
      }
      const lines = raw.split("\n");
      for (let index = 0; index < lines.length; index++) {
        if (matches.length >= input.maxMatches) break;
        const line = lines[index]!;
        if (line.trim() === "" || !expression.test(line)) continue;
        const type = recordType(line) ?? "unknown";
        if (input.types !== undefined && !input.types.includes(type)) continue;
        matches.push(`line ${index + 1} [t=${type}]: ${line.slice(0, MAX_LINE_CHARS)}`);
      }
    }

    if (matches.length === 0) return { output: "(no matches)", isError: false, truncated: false };
    const truncated = truncateText(matches.join("\n"), context.maxOutputChars);
    return { output: truncated.text, isError: false, truncated: truncated.truncated };
  },
};