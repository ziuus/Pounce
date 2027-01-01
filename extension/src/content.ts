import { searchTargets, type Target } from "../../src/index.js";
import { getElementLabel, isDisabled, isLocallyHidden } from "./labels.js";

type Runtime = {
  readonly id: string;
  readonly onMessage: {
    addListener(listener: (message: unknown, sender: unknown) => void): void;
  };
};

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

// Content scripts have runtime messaging but normally do not expose the
// privileged commands/tabs APIs required by the background adapter.
function contentRuntime(): Runtime | undefined {
  const globals = globalThis as typeof globalThis & {
    browser?: { runtime?: unknown };
    chrome?: { runtime?: unknown };
  };
  const runtime = globals.browser?.runtime ?? globals.chrome?.runtime;
  if (!record(runtime) || typeof runtime.id !== "string" ||
      !record(runtime.onMessage) || typeof runtime.onMessage.addListener !== "function") {
    return undefined;
  }
  return runtime as unknown as Runtime;
}

const excluded = "form,fieldset,[form],input,textarea,select,[contenteditable],[role=textbox],[role=combobox],[role=spinbutton],[inert],[data-pounce-overlay]";
const editable = "input,textarea,select,[contenteditable],[role=textbox],[role=combobox],[role=spinbutton],iframe";
const MAX_TARGETS = 200;

interface Candidate {
  readonly element: HTMLElement;
  readonly target: Target;
  readonly signature: string;
}

function visibleTarget(element: Element, document: Document): element is HTMLElement {
  if (document.designMode === "on" || !element.isConnected || element.ownerDocument !== document ||
      element.getRootNode() !== document || element.closest(excluded) ||
      element.querySelector(excluded) || isDisabled(element)) return false;
  const tag = element.tagName.toLowerCase();
  if (tag === "button") {
    // An omitted or invalid button type can submit a form. MVP only offers
    // explicitly non-submitting buttons that do not belong to any form.
    if (element.getAttribute("type")?.toLowerCase() !== "button" ||
        (element as HTMLButtonElement).form) return false;
  } else if (tag === "a") {
    const href = element.getAttribute("href");
    if (!href || element.hasAttribute("download")) return false;
    try {
      const url = new URL(href, document.baseURI);
      if (url.protocol !== "http:" && url.protocol !== "https:") return false;
    } catch { return false; }
  } else return false;

  const tabindex = element.getAttribute("tabindex");
  if (tabindex !== null && (!/^\d+$/.test(tabindex.trim()) || Number(tabindex) < 0)) return false;
  for (let ancestor: Element | null = element; ancestor; ancestor = ancestor.parentElement) {
    if (isLocallyHidden(ancestor) || ancestor.hasAttribute("inert")) return false;
  }
  const view = document.defaultView;
  if (!view) return false;
  try {
    const rect = element.getBoundingClientRect();
    const x = (rect.left + rect.right) / 2;
    const y = (rect.top + rect.bottom) / 2;
    if (![rect.width, rect.height, x, y, view.innerWidth, view.innerHeight].every(Number.isFinite) ||
        rect.width <= 0 || rect.height <= 0 || x < 0 || y < 0 ||
        x >= view.innerWidth || y >= view.innerHeight) return false;
    // Refuse covered or pointer-inaccessible targets; never work around site UI.
    const hit = document.elementFromPoint(x, y);
    return !!hit && element.contains(hit) && typeof (element as HTMLElement).focus === "function";
  } catch { return false; }
}

function labelFor(element: Element): string {
  return getElementLabel(element).slice(0, 160);
}

function signatureFor(element: Element, label: string): string {
  return JSON.stringify([element.tagName, label, element.getAttribute("href"), element.getAttribute("type")]);
}

function openOverlay(document: Document, onClose: () => void): (() => void) | undefined {
  if (!document.body || document.activeElement?.closest(editable) || document.designMode === "on") return undefined;
  const previous = document.activeElement;
  // A focused custom/shadow host may contain an editor we cannot inspect.
  if (previous && previous !== document.body && previous !== document.documentElement &&
      !visibleTarget(previous, document)) return undefined;
  const host = document.createElement("div");
  host.setAttribute("data-pounce-overlay", "");
  host.style.cssText = "all:initial;position:fixed!important;inset:16px 16px auto auto!important;z-index:2147483647!important;display:block!important;";
  const shadow = host.attachShadow({ mode: "closed" });
  const panel = document.createElement("section");
  panel.setAttribute("role", "dialog");
  panel.setAttribute("aria-label", "Pounce keyboard navigation");
  panel.style.cssText = "box-sizing:border-box;width:min(380px,calc(100vw - 32px));max-height:calc(100vh - 32px);overflow:auto;background:#17212b;color:#fff;padding:16px;border:1px solid #8295a6;border-radius:12px;font:14px/1.5 system-ui,sans-serif;box-shadow:0 8px 32px #0006;";
  const heading = document.createElement("h2");
  heading.textContent = "Pounce";
  heading.style.cssText = "font-size:20px;margin:0 0 6px;color:inherit;";
  const help = document.createElement("p");
  help.textContent = "Search, then Enter to focus the first result. Tab to Hint and Enter to focus that number. Pounce never clicks or submits. Esc closes.";
  const searchLabel = document.createElement("label");
  searchLabel.htmlFor = "pounce-search";
  searchLabel.textContent = "Search visible links and buttons";
  const search = document.createElement("input");
  search.id = "pounce-search";
  search.type = "search";
  search.autocomplete = "off";
  search.maxLength = 120;
  search.spellcheck = false;
  search.style.cssText = "display:block;box-sizing:border-box;width:100%;padding:8px;margin:4px 0 8px;color:#111;background:#fff;";
  const hintLabel = document.createElement("label");
  hintLabel.htmlFor = "pounce-hint";
  hintLabel.textContent = "Hint number";
  const hint = document.createElement("input");
  hint.id = "pounce-hint";
  hint.inputMode = "numeric";
  hint.autocomplete = "off";
  hint.maxLength = 3;
  hint.style.cssText = search.style.cssText;
  const status = document.createElement("p");
  status.id = "pounce-status";
  status.setAttribute("role", "status");
  const list = document.createElement("ol");
  list.style.cssText = "list-style:none;margin:0;padding:0;";
  const refresh = document.createElement("button");
  refresh.type = "button";
  refresh.textContent = "Refresh visible targets";
  panel.append(heading, help, searchLabel, search, hintLabel, hint, refresh, status, list);
  shadow.append(panel);

  let candidates: Candidate[] = [];
  let results: ReturnType<typeof searchTargets> = [];
  let query = "";
  let hintValue = "";
  let closed = false;
  let pending: {element: HTMLInputElement; result: (typeof results)[number] | undefined} | undefined;

  const temporarilyUncover = <T>(fn: () => T): T => {
    // Skip only our own overlay in hit-testing. Page overlays remain enforced.
    const old = host.style.visibility;
    host.style.visibility = "hidden";
    try { return fn(); } finally { host.style.visibility = old; }
  };
  const scan = () => temporarilyUncover(() => {
    const next: Candidate[] = [];
    for (const element of Array.from(document.querySelectorAll("a[href],button[type=button]"))) {
      if (!visibleTarget(element, document)) continue;
      const label = labelFor(element);
      const rect = element.getBoundingClientRect();
      next.push({
        element,
        target: {id: String(next.length), label, proximity: rect.top * (document.defaultView?.innerWidth ?? 1) + rect.left},
        signature: signatureFor(element, label),
      });
      if (next.length === MAX_TARGETS) break;
    }
    candidates = next;
  });

  const redraw = () => {
    results = searchTargets(candidates.map(c => c.target), query);
    hint.value = hintValue = "";
    pending = undefined;
    list.replaceChildren();
    for (const result of results) {
      const item = document.createElement("li");
      item.setAttribute("data-pounce-result", "");
      item.textContent = result.hint + " " + result.target.label;
      item.style.cssText = "padding:6px 0;border-bottom:1px solid #ffffff30;overflow-wrap:anywhere;";
      list.append(item);
    }
    status.textContent = results.length
      ? results.length + " visible matches" + (candidates.length === MAX_TARGETS ? " (first 200 targets)" : "")
      : "No matching visible controls. Refresh or change the search.";
  };
  const close = (restore = false) => {
    if (closed) return;
    closed = true;
    document.removeEventListener("pointerdown", leaveOverlay, true);
    document.removeEventListener("focusin", leaveOverlay, true);
    document.defaultView?.removeEventListener("pagehide", pageHide);
    host.remove();
    candidates = [];
    results = [];
    onClose();
    if (restore && previous && visibleTarget(previous, document)) previous.focus({preventScroll:true});
  };
  const pageHide = () => close();
  const leaveOverlay = (event: Event) => {
    if (!event.composedPath().includes(host)) close();
  };
  const choose = (result: (typeof results)[number] | undefined) => {
    if (!result) {
      status.textContent = "No exact hint or matching result.";
      return;
    }
    const candidate = candidates.find(c => c.target.id === result.target.id);
    if (!candidate || !temporarilyUncover(() =>
      visibleTarget(candidate.element, document) &&
      signatureFor(candidate.element, labelFor(candidate.element)) === candidate.signature)) {
      status.textContent = "Target changed or is no longer visible. Refresh to choose again.";
      return;
    }
    // No click, submit, dispatchEvent, navigation, or provider/storage call.
    // Focus alone is opt-in. Page focus handlers remain under the site's control.
    close();
    candidate.element.focus({preventScroll:true});
  };

  search.addEventListener("input", event => {
    if (!event.isTrusted) return;
    event.stopPropagation();
    query = search.value.slice(0, 120);
    redraw();
  });
  hint.addEventListener("input", event => {
    if (!event.isTrusted) return;
    event.stopPropagation();
    hintValue = hint.value.slice(0, 3);
    pending = undefined;
  });
  refresh.addEventListener("click", event => {
    if (!event.isTrusted) return;
    event.stopPropagation();
    scan(); redraw(); search.focus();
  });
  panel.addEventListener("keydown", event => {
    if (!event.isTrusted || event.isComposing) return;
    // Don't let the overlay's keyboard controls activate underlying page UI.
    event.stopPropagation();
    if (event.key === "Escape") {
      event.preventDefault(); close(true);
    } else if (event.key === "Enter" && !event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey) {
      if (event.target === search || event.target === hint) {
        event.preventDefault();
        if (!event.repeat) pending = {
          element: event.target === search ? search : hint,
          result: event.target === search ? results[0] :
            results.find(result => result.hint === hintValue),
        };
      }
    }
  });
  panel.addEventListener("keyup", event => {
    if (!event.isTrusted || event.isComposing) return;
    event.stopPropagation();
    if (event.key !== "Enter" || !pending) return;
    const selected = pending;
    pending = undefined;
    if (event.target !== selected.element) return;
    event.preventDefault();
    // Move focus only after the selection key has been released. The page's
    // newly focused element cannot receive our Enter keyup as an activation.
    choose(selected.result);
  });

  scan(); redraw();
  document.body.append(host);
  search.focus();
  document.addEventListener("pointerdown", leaveOverlay, true);
  document.addEventListener("focusin", leaveOverlay, true);
  document.defaultView?.addEventListener("pagehide", pageHide);
  return () => close(true);
}

export function registerContent(runtime = contentRuntime(), document: Document | undefined = globalThis.document): void {
  if (!runtime || !document) return;
  let close: (() => void) | undefined;
  runtime.onMessage.addListener((message, sender) => {
    // Only our extension background context may explicitly toggle the overlay.
    if (!record(sender) || sender.id !== runtime.id || sender.tab !== undefined ||
        !record(message) || message.type !== "open" || typeof message.inputFirst !== "boolean") return;
    if (close) { close(); return; }
    close = openOverlay(document, () => { close = undefined; });
  });
}

registerContent();
