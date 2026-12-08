export const WORK_MODES = ["main", "research", "modeling"] as const;
export type WorkMode = (typeof WORK_MODES)[number];

export function isWorkMode(value: unknown): value is WorkMode {
  return typeof value === "string" && (WORK_MODES as readonly string[]).includes(value);
}

const INSTRUCTIONS: Record<WorkMode, string> = {
  main: "",
  research:
    "You are in research mode. Prefer primary sources: read papers and documentation with webfetch before claiming facts. Cite every external claim with its URL. Separate evidence from interpretation, record negative results, and deliver structured notes (question, method, findings, limits) instead of code changes unless asked.",
  modeling: "",
};

export function withWorkMode(baseSystemPrompt: string, mode: WorkMode): string {
  const text = INSTRUCTIONS[mode];
  if (text === "") return baseSystemPrompt;
  return `${baseSystemPrompt}\n\n# Working mode\n\n${text}`;
}