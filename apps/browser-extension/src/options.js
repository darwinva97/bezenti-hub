import { listModels, normalizeBase, originPattern } from "./provider.js";
import { loadSettings, saveSettings } from "./settings.js";

const form = document.getElementById("form");
const shape = document.getElementById("shape");
const baseUrl = document.getElementById("baseUrl");
const apiKey = document.getElementById("apiKey");
const model = document.getElementById("model");
const status = document.getElementById("status");

function say(text, isError = false) {
  status.textContent = text;
  status.className = isError ? "note error" : "note";
}

function showModels(ids, selected) {
  model.replaceChildren(
    ...ids.map((id) => {
      const option = document.createElement("option");
      option.value = id;
      option.textContent = id;
      option.selected = id === selected;
      return option;
    }),
  );
}

async function render() {
  const settings = await loadSettings();
  shape.value = settings.shape;
  baseUrl.value = settings.baseUrl;
  apiKey.value = "";
  apiKey.placeholder = settings.apiKey ? "Saved (leave empty to keep it)" : "Paste the key";
  showModels(settings.model ? [settings.model] : [], settings.model);
}

form.addEventListener("submit", (event) => {
  event.preventDefault();
  const base = normalizeBase(shape.value, baseUrl.value);
  const pattern = originPattern(base);
  if (pattern === null) return say("Enter an http or https URL.", true);
  // Asked first, inside the click: Chrome only shows the prompt during a user gesture.
  void chrome.permissions.request({ origins: [pattern] }).then(async (granted) => {
    if (!granted) return say(`Access to ${new URL(base).origin} is needed to call it.`, true);
    const previous = await loadSettings();
    const previousPattern = previous.baseUrl ? originPattern(previous.baseUrl) : null;
    const originChanged = previousPattern !== pattern;
    if (originChanged && previousPattern !== null) {
      await chrome.permissions.remove({ origins: [previousPattern] }).catch(() => false);
    }
    const typed = apiKey.value.trim();
    await saveSettings({
      shape: shape.value,
      baseUrl: base,
      apiKey: typed || (originChanged ? "" : previous.apiKey),
      model: originChanged || shape.value !== previous.shape ? "" : previous.model,
    });
    await render();
    const saved = await loadSettings();
    say(saved.apiKey ? "Saved. Fetch the models next." : "Saved, but there is no key yet.");
  });
});

document.getElementById("forget").addEventListener("click", async () => {
  await saveSettings({ apiKey: "" });
  await render();
  say("Key forgotten.");
});

document.getElementById("fetch").addEventListener("click", async () => {
  const settings = await loadSettings();
  if (!settings.baseUrl || !settings.apiKey) return say("Save a base URL and a key first.", true);
  say("Fetching models…");
  try {
    const ids = await listModels(settings);
    if (ids.length === 0) return say("The provider lists no models for this key.", true);
    const selected = ids.includes(settings.model) ? settings.model : ids[0];
    showModels(ids, selected);
    await saveSettings({ model: selected });
    say(`${ids.length} models. ${selected} selected.`);
  } catch (error) {
    say(`Could not list models: ${error.message}`, true);
  }
});

model.addEventListener("change", () => {
  void saveSettings({ model: model.value }).then(() => say(`${model.value} selected.`));
});

void render();
