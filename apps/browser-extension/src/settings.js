const KEYS = ["shape", "baseUrl", "apiKey", "model", "acknowledged"];

export async function loadSettings() {
  const stored = await chrome.storage.local.get(KEYS);
  return {
    shape: stored.shape === "openai" ? "openai" : "anthropic",
    baseUrl: typeof stored.baseUrl === "string" ? stored.baseUrl : "",
    apiKey: typeof stored.apiKey === "string" ? stored.apiKey : "",
    model: typeof stored.model === "string" ? stored.model : "",
    acknowledged: stored.acknowledged === true,
  };
}

export function saveSettings(patch) {
  return chrome.storage.local.set(patch);
}

export function isReady(settings) {
  return settings.baseUrl !== "" && settings.apiKey !== "" && settings.model !== "";
}
