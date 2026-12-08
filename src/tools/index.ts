export { applyPatchTool } from "./apply-patch.ts";
export { bashTool } from "./bash.ts";
export { editTool } from "./edit.ts";
export { globTool } from "./glob.ts";
export { grepTool } from "./grep.ts";
export { historyTool } from "./history.ts";
export { lsTool } from "./ls.ts";
export { readTool } from "./read.ts";
export { taskTool } from "./task.ts";
export { todoTool } from "./todo.ts";
export { webfetchTool } from "./webfetch.ts";
export { writeTool } from "./write.ts";

import { applyPatchTool } from "./apply-patch.ts";
import { bashTool } from "./bash.ts";
import { editTool } from "./edit.ts";
import { globTool } from "./glob.ts";
import { grepTool } from "./grep.ts";
import { historyTool } from "./history.ts";
import { lsTool } from "./ls.ts";
import { readTool } from "./read.ts";
import { taskTool } from "./task.ts";
import type { SubagentType } from "../core/subagent.ts";
import { todoTool } from "./todo.ts";
import { webfetchTool } from "./webfetch.ts";
import { writeTool } from "./write.ts";
import type { ToolDefinition } from "./registry.ts";

export function defaultTools(subagentTypes?: ReadonlyMap<string, SubagentType>): ToolDefinition[] {
  return [readTool, writeTool, editTool, applyPatchTool, bashTool, globTool, grepTool, historyTool, lsTool, todoTool, webfetchTool, taskTool(subagentTypes)];
}
