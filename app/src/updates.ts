// App updates (pattern from Viyanix's UpdateToast): a new version installs in the
// background and WAITS. The person sees "New version available" and chooses when
// to switch, so an open screen is never reloaded under them.
import { registerSW } from "virtual:pwa-register";
import {
  UPDATE_HOURLY_MS,
  UPDATE_RAISE_POLL_MS,
  shouldCheckForUpdate,
  shouldRaiseUpdateNotice,
} from "./updateNotice";

let registration: ServiceWorkerRegistration | null = null;
let lastCheckedAt: number | null = null;
// In memory on purpose: a reload re-raises the notice at once.
let dismissedAt: number | null = null;
let toast: HTMLDivElement | null = null;

const updateSW = registerSW({
  onNeedRefresh: () => show(),
  onRegisteredSW: (_url, reg) => {
    if (reg) registration = reg;
  },
});

function show() {
  if (toast) return;
  toast = document.createElement("div");
  toast.className = "update-toast";
  toast.setAttribute("role", "status");
  toast.setAttribute("aria-live", "polite");
  toast.innerHTML = `<span>✨ New version available</span>
    <button type="button" class="update-go">Update</button>
    <button type="button" class="update-x" aria-label="Dismiss">✕</button>`;
  toast.querySelector(".update-go")!.addEventListener("click", applyUpdate);
  toast.querySelector(".update-x")!.addEventListener("click", () => {
    // Hidden for 30 minutes; the waiting version stays installed, so the offer comes back.
    dismissedAt = Date.now();
    hide();
  });
  document.body.appendChild(toast);
}

// Switch to the waiting version, then reload once it controls the page.
// Done here rather than only via updateSW(true): vite-plugin-pwa reloads only for
// updates workbox counts as its own, and an update found by registration.update()
// later on (our checks) counts as "external", so the page would never reload.
let updateRequested = false;
navigator.serviceWorker?.addEventListener("controllerchange", () => {
  if (!updateRequested) return;
  updateRequested = false;
  window.location.reload();
});

function applyUpdate() {
  updateRequested = true;
  const waiting = registration?.waiting;
  if (waiting) waiting.postMessage({ type: "SKIP_WAITING" });
  else void updateSW(true);
}

function hide() {
  toast?.remove();
  toast = null;
}

// Ask the server whether a newer version exists (throttled).
function checkForNewWorker() {
  if (!registration) return;
  if (!shouldCheckForUpdate({ lastCheckedAt, now: Date.now() })) return;
  lastCheckedAt = Date.now();
  registration.update().catch(() => {}); // offline: nothing to do
}

// A version already installed and waiting is the only evidence an update is here.
function raiseIfWorkerIsWaiting() {
  const waiting = registration?.waiting ?? null;
  if (shouldRaiseUpdateNotice({ hasWaitingWorker: waiting !== null, dismissedAt, now: Date.now() })) show();
}

setInterval(raiseIfWorkerIsWaiting, UPDATE_RAISE_POLL_MS);
setInterval(() => {
  lastCheckedAt = null; // the hourly check is never throttled away
  checkForNewWorker();
}, UPDATE_HOURLY_MS);
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState !== "visible") return;
  checkForNewWorker();
  raiseIfWorkerIsWaiting();
});

/** Short id of the running build, shown in Settings so you can tell versions apart. */
export const BUILD_ID: string = import.meta.env.VITE_BUILD_ID ?? "dev";

/** Manual "Check for updates" from Settings. */
export async function checkNow(): Promise<"updating" | "latest" | "offline"> {
  if (!registration) return "offline";
  try {
    await registration.update();
    lastCheckedAt = Date.now();
  } catch {
    return "offline";
  }
  if (registration.installing || registration.waiting) {
    dismissedAt = null;
    // The new version may still be installing; the notice appears when it's ready.
    setTimeout(raiseIfWorkerIsWaiting, 1500);
    return "updating";
  }
  return "latest";
}
