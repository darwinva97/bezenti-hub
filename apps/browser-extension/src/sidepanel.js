import { runTask } from "./agent.js";
import { isReady, loadSettings, saveSettings } from "./settings.js";

const config = document.getElementById("config");
const consent = document.getElementById("consent");
const main = document.getElementById("main");
const task = document.getElementById("task");
const run = document.getElementById("run");
const stop = document.getElementById("stop");
const allow = document.getElementById("allow");
const log = document.getElementById("log");

let controller = null;

function append(kind, text) {
  const line = document.createElement("div");
  line.className = kind;
  line.textContent = text;
  log.append(line);
  line.scrollIntoView({ block: "end" });
}

async function render() {
  const settings = await loadSettings();
  const ready = isReady(settings);
  config.replaceChildren();
  if (ready) {
    config.textContent = `${settings.model} · ${new URL(settings.baseUrl).origin} `;
  } else {
    config.textContent = "Set a base URL, a key and a model first. ";
  }
  const link = document.createElement("a");
  link.href = "#";
  link.textContent = "Settings";
  link.addEventListener("click", (event) => {
    event.preventDefault();
    void chrome.runtime.openOptionsPage();
  });
  config.append(link);
  consent.hidden = !ready || settings.acknowledged;
  main.hidden = !ready || !settings.acknowledged;
}

/** Shows a button that asks Chrome for one site; resolves once the user answers or the task stops. */
function requestAccess(origin) {
  return new Promise((resolve) => {
    allow.textContent = `Allow the agent on ${origin}`;
    allow.hidden = false;
    const done = (granted) => {
      allow.hidden = true;
      allow.onclick = null;
      resolve(granted);
    };
    allow.onclick = () => {
      void chrome.permissions.request({ origins: [`${origin}/*`] }).then(done, () => done(false));
    };
    controller?.signal.addEventListener("abort", () => done(false), { once: true });
  });
}

document.getElementById("accept").addEventListener("click", async () => {
  await saveSettings({ acknowledged: true });
  await render();
});

run.addEventListener("click", async () => {
  const text = task.value.trim();
  const settings = await loadSettings();
  if (!text || !isReady(settings)) return;
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (tab?.id === undefined) return append("say error", "No active tab.");
  controller = new AbortController();
  run.disabled = true;
  stop.disabled = false;
  log.replaceChildren();
  append("say", `> ${text}`);
  try {
    await runTask({
      settings,
      task: text,
      tabId: tab.id,
      signal: controller.signal,
      onStep: (step) => append(step.kind, step.text),
      requestAccess,
    });
  } catch (error) {
    append("say error", controller.signal.aborted ? "Stopped." : error.message);
  } finally {
    controller = null;
    run.disabled = false;
    stop.disabled = true;
    allow.hidden = true;
  }
});

stop.addEventListener("click", () => controller?.abort());

chrome.storage.onChanged.addListener(() => void render());
void render();
