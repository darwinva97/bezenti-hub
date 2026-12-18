// Injected into the tab with `chrome.scripting.executeScript({ func })`: each function must stand
// alone (no imports, no outer names) and gets only its arguments, never settings or the key.

export function snapshotPage(maxText, maxElements) {
  const selector =
    "a[href], button, input, textarea, select, summary, [role=button], [role=link], [role=checkbox], [role=tab], [role=menuitem], [contenteditable=true]";
  const visible = (element) => {
    const rect = element.getBoundingClientRect();
    const style = getComputedStyle(element);
    return rect.width > 0 && rect.height > 0 && style.visibility !== "hidden";
  };
  const elements = [];
  for (const element of document.querySelectorAll(selector)) {
    if (elements.length >= maxElements) break;
    if (!visible(element)) continue;
    const index = elements.length;
    element.setAttribute("data-hub-agent-index", String(index));
    const label = (
      element.getAttribute("aria-label") ||
      element.getAttribute("placeholder") ||
      element.innerText ||
      element.getAttribute("value") ||
      element.getAttribute("title") ||
      element.getAttribute("name") ||
      ""
    )
      .replace(/\s+/gu, " ")
      .trim()
      .slice(0, 80);
    const type = element.getAttribute("type");
    const href = element instanceof HTMLAnchorElement ? ` (${element.href.slice(0, 200)})` : "";
    elements.push(
      `[${index}] <${element.tagName.toLowerCase()}${type ? ` type=${type}` : ""}> ${label}${href}`,
    );
  }
  const text = (document.body?.innerText ?? "").replace(/\n{3,}/gu, "\n\n").slice(0, maxText);
  return { url: location.href, title: document.title, text, elements: elements.join("\n") };
}

export function clickElement(index) {
  const element = document.querySelector(`[data-hub-agent-index="${index}"]`);
  if (!(element instanceof HTMLElement)) return "No element with that index; read the page again.";
  element.scrollIntoView({ block: "center" });
  element.click();
  return "Clicked.";
}

export function typeIntoElement(index, text, submit) {
  const element = document.querySelector(`[data-hub-agent-index="${index}"]`);
  if (!(element instanceof HTMLElement)) return "No element with that index; read the page again.";
  element.scrollIntoView({ block: "center" });
  element.focus();
  if (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement) {
    const prototype = Object.getPrototypeOf(element);
    const setter = Object.getOwnPropertyDescriptor(prototype, "value")?.set;
    if (setter) setter.call(element, text);
    else element.value = text;
    element.dispatchEvent(new Event("input", { bubbles: true }));
    element.dispatchEvent(new Event("change", { bubbles: true }));
  } else if (element.isContentEditable) {
    element.textContent = text;
    element.dispatchEvent(new InputEvent("input", { bubbles: true }));
  } else {
    return "That element does not take text.";
  }
  if (submit) {
    const form = element.closest("form");
    if (form) form.requestSubmit();
    else {
      element.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    }
  }
  return submit ? "Typed and submitted." : "Typed.";
}

export function scrollPage(direction) {
  window.scrollBy({ top: (direction === "up" ? -0.8 : 0.8) * window.innerHeight });
  return `Scrolled ${direction}.`;
}
