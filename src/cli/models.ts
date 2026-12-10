import { parseArgs } from "node:util";
import { loadConfig } from "../config/load.ts";
import { validateConfig, type Config } from "../config/schema.ts";
import { listProviderModels, type DiscoveredModel } from "../providers/models.ts";

export interface ModelsIo {
  cwd: string;
  env: NodeJS.ProcessEnv;
  stdout: NodeJS.WritableStream;
  stderr: NodeJS.WritableStream;
}

interface ProfileView {
  name: string;
  model: string;
  provider: string;
  baseUrl: string;
  apiKeyEnv: string;
  contextWindow: number | "auto";
  routing: string[];
}

interface LiveView {
  name: string;
  models: DiscoveredModel[];
}

export async function modelsCommand(argv: string[], io: ModelsIo): Promise<number> {
  const { values } = parseArgs({
    args: argv,
    allowPositionals: false,
    strict: false,
    options: {
      live: { type: "boolean" },
      json: { type: "boolean" },
      config: { type: "string" },
      "trust-project": { type: "boolean" },
    },
  });

  let loaded;
  try {
    loaded = loadConfig({
      cwd: io.cwd,
      env: io.env,
      configPath: typeof values.config === "string" ? values.config : undefined,
      trustProject: values["trust-project"] === true,
    });
  } catch (error) {
    io.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    return 1;
  }
  const { config } = loaded;
  const problems = validateConfig(config);
  if (problems.length > 0) {
    for (const problem of problems) io.stderr.write(`${problem}\n`);
    return 1;
  }

  const profiles = profileViews(config);
  const live: LiveView[] = [];
  if (values.live === true) {
    const missing: string[] = [];
    for (const profile of profiles) {
      const apiKey = io.env[profile.apiKeyEnv] ?? "";
      if (apiKey === "") {
        missing.push(`${profile.name}: set ${profile.apiKeyEnv}`);
        continue;
      }
      const models = await listProviderModels({
        provider: profile.provider,
        baseUrl: profile.baseUrl,
        apiKey,
      });
      live.push({ name: profile.name, models: models ?? [] });
    }
    for (const note of missing) io.stderr.write(`live ${note}\n`);
  }

  if (values.json === true) {
    io.stdout.write(
      `${JSON.stringify(
        {
          active: {
            model: config.model,
            provider: config.provider,
            baseUrl: config.baseUrl,
            contextWindow: config.contextWindow,
          },
          profiles,
          ...(values.live === true ? { live } : {}),
        },
        null,
        2,
      )}\n`,
    );
    return 0;
  }

  io.stdout.write(
    `active ${config.model === "" ? "(unset)" : config.model} provider=${config.provider} baseUrl=${config.baseUrl} window=${formatWindow(config.contextWindow)}\n`,
  );
  if (profiles.length === 0) {
    io.stdout.write("no model profiles configured\n");
  } else {
    for (const profile of profiles) {
      const routes = profile.routing.length === 0 ? "" : ` routes=${profile.routing.join(",")}`;
      io.stdout.write(
        `${profile.name.padEnd(16)} ${profile.model} provider=${profile.provider} window=${formatWindow(profile.contextWindow)}${routes}\n`,
      );
    }
  }
  for (const entry of live) {
    const list =
      entry.models.length === 0
        ? "unavailable"
        : entry.models.map((model) => (model.contextWindow === undefined ? model.id : `${model.id}(${model.contextWindow})`)).join(" ");
    io.stdout.write(`live ${entry.name}: ${list}\n`);
  }
  return 0;
}

function profileViews(config: Config): ProfileView[] {
  const routes = new Map<string, string[]>();
  for (const [role, target] of Object.entries({
    compaction: config.routing.compaction,
    subagent: config.routing.subagentDefault,
    explore: config.routing.explore,
    planner: config.routing.planner,
    executor: config.routing.executor,
  })) {
    if (target === undefined) continue;
    routes.set(target, [...(routes.get(target) ?? []), role]);
  }
  return Object.keys(config.models)
    .sort()
    .map((name) => {
      const profile = config.models[name]!;
      const provider = profile.provider ?? config.provider;
      return {
        name,
        model: profile.model,
        provider,
        baseUrl: profile.baseUrl ?? defaultBaseUrl(provider, config.baseUrl),
        apiKeyEnv: profile.apiKeyEnv ?? config.apiKeyEnv,
        contextWindow: profile.contextWindow ?? "auto",
        routing: routes.get(name) ?? [],
      };
    });
}

function defaultBaseUrl(provider: string, fallback: string): string {
  return provider === "anthropic" ? "https://api.anthropic.com" : fallback;
}

function formatWindow(window: number | "auto"): string {
  return window === "auto" ? "auto" : String(window);
}