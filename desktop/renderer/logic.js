export function summarizeInput(input) {
  if (typeof input === "object" && input !== null) {
    for (const key of ["path", "command", "pattern", "query", "url"]) {
      const value = input[key];
      if (typeof value === "string" && value !== "") return value;
    }
  }
  return "";
}

export function formatDurationLabel(ms, t) {
  const total = Math.max(0, Math.round(ms / 1000));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return m > 0 ? t("dur.ms", { m, s }) : t("dur.s", { s });
}

export function localizeReason(raw, t) {
  if (typeof raw !== "string" || raw === "") return raw;
  const unattended = "; unattended mode turns ask into deny";
  const autoRisk = "; auto mode asks for risky operations";
  let text = raw;
  let suffix = "";
  if (text.endsWith(unattended)) {
    text = text.slice(0, -unattended.length);
    suffix = "; " + t("reason.unattended");
  } else if (text.endsWith(autoRisk)) {
    text = text.slice(0, -autoRisk.length);
    suffix = "; " + t("reason.auto");
  }
  let head;
  if (text === "no matching rule") head = t("reason.noRule");
  else if (text === "read-only tool") head = t("reason.readOnly");
  else if (text === "plan mode blocks writes") head = t("reason.planBlocks");
  else if (text.endsWith(" mode")) head = t("reason.mode", { mode: text.slice(0, -5) });
  else {
    const rule = /^(allow|ask|deny) by rule (.+)$/.exec(text);
    head = rule ? t("reason.byRule", { effect: t(`effect.${rule[1]}`), rule: rule[2] }) : text;
  }
  return head + suffix;
}

export function shortId(id) {
  return id.length > 12 ? id.slice(0, 12) : id;
}

export function parseAllowList(value) {
  return String(value)
    .split(",")
    .map((entry) => entry.trim())
    .filter((entry) => entry !== "");
}

export function applyPlanStep(plan, stepId, status) {
  if (plan === null || plan === undefined) return plan ?? null;
  return {
    ...plan,
    steps: plan.steps.map((step) => (step.id === stepId ? { ...step, status } : step)),
  };
}

export function selectSetupProvider(presets, preferred) {
  if (presets.some((preset) => preset.id === preferred)) return preferred;
  return presets.length === 0 ? "" : presets[0].id;
}

export function baseUrlOverride(currentBaseUrl, presetBaseUrl) {
  const presetBase = (presetBaseUrl ?? "").replace(/\/+$/, "");
  if (currentBaseUrl === "") return "";
  return currentBaseUrl.replace(/\/+$/, "") !== presetBase ? currentBaseUrl : "";
}
