export type PlanStepStatus = "pending" | "in_progress" | "done" | "failed" | "blocked";

export interface PlanStep {
  id: string;
  title: string;
  instructions: string;
  verify?: string;
  status: PlanStepStatus;
}

export interface Plan {
  goal: string;
  constraints: string[];
  steps: PlanStep[];
  revision: number;
}

export interface StepReport {
  status: "done" | "deviated" | "blocked";
  evidence: string;
  notes: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function candidateJson(text: string): unknown {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const body = fenced?.[1] ?? text;
  const start = body.indexOf("{");
  const end = body.lastIndexOf("}");
  if (start < 0 || end <= start) return undefined;
  try {
    return JSON.parse(body.slice(start, end + 1));
  } catch {
    return undefined;
  }
}

export function parsePlan(raw: string): Plan | null {
  const value = candidateJson(raw);
  if (!isRecord(value)) return null;
  const goal = value["goal"];
  if (typeof goal !== "string" || goal.trim() === "") return null;

  const constraintsRaw = value["constraints"];
  const constraints = Array.isArray(constraintsRaw)
    ? constraintsRaw.filter((entry): entry is string => typeof entry === "string")
    : [];

  const stepsRaw = value["steps"];
  if (!Array.isArray(stepsRaw) || stepsRaw.length === 0) return null;
  const steps: PlanStep[] = [];
  for (const [index, step] of stepsRaw.entries()) {
    if (!isRecord(step)) return null;
    const title = step["title"];
    const instructions = step["instructions"];
    if (typeof title !== "string" || title.trim() === "" || typeof instructions !== "string" || instructions.trim() === "") {
      return null;
    }
    const id = typeof step["id"] === "string" && step["id"] !== "" ? step["id"] : String(index + 1);
    const verify = step["verify"];
    steps.push({
      id,
      title,
      instructions,
      status: "pending",
      ...(typeof verify === "string" && verify !== "" ? { verify } : {}),
    });
  }

  const revision = typeof value["revision"] === "number" && Number.isInteger(value["revision"]) ? value["revision"] : 0;
  return { goal, constraints, steps, revision };
}

export function parseStepReport(raw: string): StepReport | null {
  const value = candidateJson(raw);
  if (!isRecord(value)) return null;
  const status = value["status"];
  if (status !== "done" && status !== "deviated" && status !== "blocked") return null;
  return {
    status,
    evidence: typeof value["evidence"] === "string" ? value["evidence"] : "",
    notes: typeof value["notes"] === "string" ? value["notes"] : "",
  };
}