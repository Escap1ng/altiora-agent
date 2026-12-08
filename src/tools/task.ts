import { describeSubagentTypes, type SubagentType } from "../core/subagent.ts";
import {
  asObject,
  optionalString,
  requireString,
  type ToolDefinition,
  type ToolContext,
} from "./registry.ts";
import { truncateText } from "./truncate.ts";

interface TaskInput {
  type?: string;
  description: string;
  prompt: string;
}

const MAX_SUBAGENT_OUTPUT = 8000;

export function taskTool(types?: ReadonlyMap<string, SubagentType>): ToolDefinition<TaskInput> {
  const catalog =
    types === undefined || types.size === 0 ? "" : `\nAvailable types:\n${describeSubagentTypes(types)}`;
  return {
    name: "task",
    description: `Run a focused subagent with a fresh context and return its summary.${catalog}`,
    parameters: {
      type: "object",
      properties: {
        type: { type: "string", description: "Subagent type; defaults to general." },
        description: { type: "string", description: "Short label for the subagent task." },
        prompt: { type: "string", description: "Complete instructions for the subagent." },
      },
      required: ["description", "prompt"],
    },
    parse(input) {
      const record = asObject(input);
      const type = optionalString(record, "type");
      return {
        description: requireString(record, "description"),
        prompt: requireString(record, "prompt"),
        ...(type === undefined ? {} : { type }),
      };
    },
    resources() {
      return [];
    },
    async execute(input, context: ToolContext, call?: { id: string }): Promise<{ output: string; isError: boolean; truncated: boolean }> {
      if (context.runSubagent === undefined) {
        return { output: "subagents are not available in this run", isError: true, truncated: false };
      }
      const result = await context.runSubagent(
        {
          ...(input.type === undefined ? {} : { type: input.type }),
          description: input.description,
          prompt: input.prompt,
        },
        call,
      );
      const text = result.text === "" ? "(subagent produced no output)" : result.text;
      const truncated = truncateText(text, MAX_SUBAGENT_OUTPUT);
      return { output: truncated.text, isError: result.isError, truncated: truncated.truncated };
    },
  };
}