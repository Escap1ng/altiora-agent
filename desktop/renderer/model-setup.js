import { baseUrlOverride, selectSetupProvider } from "./logic.js";

export function initModelSetup(deps) {
  const setupEl = document.querySelector("#model-setup");
  const setupPresetsEl = document.querySelector("#setup-presets");
  const setupModelEl = document.querySelector("#setup-model");
  const setupModelOptionsEl = document.querySelector("#setup-model-options");
  const setupKeyEl = document.querySelector("#setup-key");
  const setupBaseEl = document.querySelector("#setup-base");
  const setupHintEl = document.querySelector("#setup-hint");
  const setupErrorEl = document.querySelector("#setup-error");
  const setupSaveEl = document.querySelector("#setup-save");
  const setupCancelEl = document.querySelector("#setup-cancel");

  let presets = [];
  let provider = "";

  function renderPresets() {
    setupPresetsEl.replaceChildren();
    for (const preset of presets) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = `setup-preset${preset.id === provider ? " active" : ""}`;
      const name = document.createElement("span");
      name.className = "setup-preset-name";
      name.textContent = preset.displayName;
      const meta = document.createElement("span");
      meta.className = "setup-preset-meta";
      meta.textContent = preset.requiresApiKey ? preset.apiKeyEnv : deps.t("setup.optionalKey");
      button.append(name, meta);
      button.addEventListener("click", () => {
        provider = preset.id;
        renderPresets();
        updateHint();
      });
      setupPresetsEl.append(button);
    }
  }

  function renderModelOptions() {
    setupModelOptionsEl.replaceChildren();
    const preset = presets.find((entry) => entry.id === provider);
    const models = preset === undefined || !Array.isArray(preset.models) ? [] : preset.models;
    const selected = setupModelEl.value.trim();
    for (const model of models) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = `setup-model-option${selected === model ? " active" : ""}`;
      button.textContent = model;
      button.addEventListener("click", () => {
        setupModelEl.value = model;
        renderModelOptions();
      });
      setupModelOptionsEl.append(button);
    }
  }

  function updateHint() {
    const preset = presets.find((entry) => entry.id === provider);
    if (preset === undefined) {
      setupHintEl.textContent = "";
      setupModelOptionsEl.replaceChildren();
      return;
    }
    const key = preset.requiresApiKey ? preset.apiKeyEnv : deps.t("setup.optionalKey");
    setupHintEl.textContent = deps.t("setup.hint", {
      kind: preset.kind,
      baseUrl: preset.baseUrl,
      key,
    });
    const models = Array.isArray(preset.models) ? preset.models : [];
    setupModelEl.placeholder = models.length > 0 ? models[0] : deps.t("setup.modelPlaceholder");
    renderModelOptions();
  }

  async function open() {
    if (deps.isBusy()) {
      deps.notify(deps.t("model.switchBusy"), "warn");
      return;
    }
    const result = await deps.api.modelPresets();
    if (result.ok !== true) {
      deps.notify(result.message ?? "cannot load model presets", "error");
      return;
    }
    presets = Array.isArray(result.presets) ? result.presets : [];
    if (presets.length === 0) return;
    const current = deps.currentModel();
    provider = selectSetupProvider(presets, current.provider);
    setupModelEl.value = current.model;
    setupKeyEl.value = "";
    const preset = presets.find((entry) => entry.id === provider);
    setupBaseEl.value = baseUrlOverride(current.baseUrl, preset === undefined ? "" : preset.baseUrl);
    setupErrorEl.textContent = "";
    renderPresets();
    updateHint();
    setupEl.hidden = false;
    setupModelEl.focus();
  }

  function close() {
    setupEl.hidden = true;
  }

  setupCancelEl.addEventListener("click", close);
  setupModelEl.addEventListener("input", renderModelOptions);
  setupEl.addEventListener("click", (event) => {
    if (event.target === setupEl) close();
  });
  setupSaveEl.addEventListener("click", async () => {
    setupErrorEl.textContent = "";
    const model = setupModelEl.value.trim();
    if (model === "") {
      setupErrorEl.textContent = deps.t("setup.errModel");
      setupModelEl.focus();
      return;
    }
    setupSaveEl.disabled = true;
    const result = await deps.api.configureModel({
      provider,
      model,
      baseUrl: setupBaseEl.value.trim(),
      apiKey: setupKeyEl.value,
    });
    setupSaveEl.disabled = false;
    if (result.ok !== true) {
      setupErrorEl.textContent = result.message ?? deps.t("setup.failed");
      return;
    }
    close();
    await deps.onApplied(result.state);
  });

  return {
    open,
    close,
    isOpen: () => !setupEl.hidden,
  };
}
