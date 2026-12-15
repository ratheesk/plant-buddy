import "./style.css";
import { giggles, phrases, ShuffleBag } from "./reactions";
import { voice } from "./voice";
import qrcode from "qrcode-generator";
import mqtt, { type MqttClient } from "mqtt";
import { BUILD_ID, checkNow } from "./updates";
import { COLOR_NAMES, GUEST_MINUTES, GUEST_USER, MQTT_URL, MQTT_USER } from "./config";
import { PlantBle, bleSupported, type BleState } from "./ble";
import {
  Buddy, DEFAULT_DRESS, DEFAULT_LOOK, GLOWS, HAIR_STYLES, OUTFITS, dressFromRgb, isGlow, isHairStyle, isOutfit, sameDress,
  type Look,
} from "./buddy";

// ---------- Types ----------
type Plant = { id: string; key?: string };
type DeviceState = {
  on: boolean;
  index: number;
  rgb: [number, number, number];
  batt_mv: number;
  fw: string;
  name: string;
};
type Status = "online" | "asleep" | "offline";
type Live = { state?: DeviceState; status?: Status; seenAt?: number; live?: boolean; via?: "cloud" | "Bluetooth" };

// ---------- Storage ----------
const PLANTS_KEY = "pb_plants";
const PASS_KEY = "pb_mqtt_pass";

const loadPlants = (): Plant[] => {
  try {
    return JSON.parse(localStorage.getItem(PLANTS_KEY) ?? "[]");
  } catch {
    return [];
  }
};
const savePlants = () => {
  if (!guest) localStorage.setItem(PLANTS_KEY, JSON.stringify(plants));
};
const password = () => localStorage.getItem(PASS_KEY) || "";

// ---------- Guest pass ----------
// A QR code at an exhibition opens #guest=PB-XXXXXX&key=xxxxxxxx&pass=... . The visitor gets that one plant for
// GUEST_MINUTES, then has to scan again. Nothing is saved to the phone's own plant list or password.
// It lives in sessionStorage so a reload keeps the same deadline; scanning again starts a fresh one.
type Guest = { id: string; key: string; pass: string; until: number };
const GUEST_KEY = "pb_guest";
const loadGuest = (): Guest | null => {
  try {
    const g = JSON.parse(sessionStorage.getItem(GUEST_KEY) ?? "null");
    return g && ID_RE.test(g.id) && KEY_RE.test(g.key) && typeof g.pass === "string" && typeof g.until === "number" ? g : null;
  } catch {
    return null;
  }
};
const ID_RE = /^PB-[0-9A-F]{6}$/;
const KEY_RE = /^[a-z2-9]{8}$/;

function startGuest(h: string): boolean {
  const q = new URLSearchParams(h.slice(1));
  const id = (q.get("guest") ?? "").trim().toUpperCase(), key = (q.get("key") ?? "").trim().toLowerCase();
  const pass = (q.get("pass") ?? "").slice(0, 128);
  if (!ID_RE.test(id) || !KEY_RE.test(key) || !pass) return false;
  sessionStorage.setItem(GUEST_KEY, JSON.stringify({ id, key, pass, until: Date.now() + GUEST_MINUTES * 60_000 }));
  return true;
}

let guest = loadGuest();
// a fresh scan replaces any earlier pass; the link (with its login) leaves the address bar straight away
if (location.hash.startsWith("#guest=") && startGuest(location.hash)) guest = loadGuest();
if (guest) history.replaceState(null, "", location.pathname + location.search + `#/plant/${guest.id}`);
const guestLeft = () => (guest ? Math.max(0, guest.until - Date.now()) : 0);
const guestOver = () => !!guest && guestLeft() <= 0;

let plants: Plant[] = guest ? [{ id: guest.id, key: guest.key }] : loadPlants();
const live = new Map<string, Live>(); // by plant id

// ---------- Helpers ----------
const $app = document.getElementById("app")!;
const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

const topicBase = (p: Plant) => `plantbuddy/${p.id}-${p.key}/`;

function batteryText(mv?: number): string {
  if (mv === undefined) return "–";
  if (mv < 2500) return "on USB";
  const pct = Math.round(Math.min(1, Math.max(0, (mv - 3300) / (4150 - 3300))) * 100);
  return `${pct}%`;
}

function ago(t?: number): string {
  if (!t) return "";
  const s = Math.round((Date.now() - t) / 1000);
  if (s < 10) return "just now";
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  return `${Math.round(s / 3600)} h ago`;
}

function plantName(p: Plant): string {
  return live.get(p.id)?.state?.name || p.id;
}

function statusOf(p: Plant): Status | "unknown" {
  return live.get(p.id)?.status ?? "unknown";
}

const STATUS_TEXT: Record<Status | "unknown", string> = {
  online: "Awake",
  asleep: "Asleep",
  offline: "Offline",
  unknown: "Waiting…",
};

function orbStyle(p: Plant): string {
  const st = live.get(p.id)?.state;
  const [r, g, b] = st?.rgb ?? [60, 70, 62];
  return `--r:${r};--g:${g};--b:${b}`;
}

function isLit(p: Plant): boolean {
  const l = live.get(p.id);
  return !!l?.state?.on && l.status === "online";
}

// ---------- Message validation ----------
// Messages come from the network, so never trust their shape: coerce every field
// to the expected type before anything reaches the HTML.
const byte = (v: unknown) => Math.min(255, Math.max(0, Math.round(Number(v)) || 0));
const int = (v: unknown, max: number) => Math.min(max, Math.max(0, Math.round(Number(v)) || 0));
const rgbOf = (v: unknown): [number, number, number] =>
  Array.isArray(v) ? [byte(v[0]), byte(v[1]), byte(v[2])] : [0, 0, 0];

function cleanState(raw: unknown): DeviceState {
  const o = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  return {
    on: o.on === true,
    index: int(o.index, COLOR_NAMES.length - 1),
    rgb: rgbOf(o.rgb),
    batt_mv: int(o.batt_mv, 10000),
    fw: String(o.fw ?? "").slice(0, 20),
    name: String(o.name ?? "").slice(0, 32),
  };
}

const cleanStatus = (t: string): Status | undefined =>
  t === "online" || t === "asleep" || t === "offline" ? t : undefined;

// ---------- MQTT ----------
let client: MqttClient | null = null;
let connState: "connecting" | "online" | "offline" | "auth" = "connecting";

function connect() {
  client?.end(true);
  client = null;
  if (guestOver()) return;
  const pass = guest ? guest.pass : password();
  if (!pass) {
    connState = "auth";
    render();
    return;
  }
  connState = "connecting";
  client = mqtt.connect(MQTT_URL, {
    username: guest ? GUEST_USER : MQTT_USER,
    password: pass,
    clientId: `pb-app-${Math.random().toString(16).slice(2, 10)}`,
    reconnectPeriod: guest ? 8000 : 3000,
    connectTimeout: 10000,
    clean: true,
  });
  client.on("connect", () => {
    connState = "online";
    plants.forEach(subscribe);
    render();
  });
  client.on("close", () => {
    if (connState !== "auth") connState = "offline";
    render();
  });
  client.on("error", (e: Error & { code?: number }) => {
    // Guests never see cloud errors (quota used up, login removed...): the screen stays as usual and
    // Bluetooth is offered instead.
    if (guest) return;
    // 4 = bad username/password, 5 = not authorised
    if (e.code === 4 || e.code === 5) {
      connState = "auth";
      localStorage.removeItem(PASS_KEY);
      client?.end(true);
      render();
    }
  });
  client.on("message", onMessage);
}

function subscribe(p: Plant) {
  if (p.key) client?.subscribe(topicBase(p) + "+", { qos: 1 });
}

function onMessage(topic: string, payload: Uint8Array, packet: { retain?: boolean }) {
  const parts = topic.split("/"); // plantbuddy / ID-KEY / sub
  const plant = plants.find((p) => p.key && `${p.id}-${p.key}` === parts[1]);
  if (!plant) return;
  const l = live.get(plant.id) ?? {};
  const text = new TextDecoder().decode(payload);
  const isLive = !packet.retain;

  try {
    if (parts[2] === "state") l.state = cleanState(JSON.parse(text));
    else if (parts[2] === "status") l.status = cleanStatus(text) ?? l.status;
    else if (parts[2] === "touch") {
      const t = JSON.parse(text) as Record<string, unknown>;
      if (l.state) Object.assign(l.state, { index: int(t.index, COLOR_NAMES.length - 1), rgb: rgbOf(t.rgb), on: true });
      // A paired phone may receive the same touch over both transports.
      if (!bles.get(plant.id)?.linked) pulse(plant.id);
    } else if (parts[2] === "cuddle") {
      // The plant is being held (firmware 1.4.3+). Same de-duplication as touches.
      if (isLive && !bles.get(plant.id)?.linked) cuddled(plant.id);
    }
  } catch {
    return; // ignore malformed messages
  }
  if (isLive) {
    l.seenAt = Date.now();
    l.live = true;
    l.via = "cloud";
  }
  live.set(plant.id, l);
  if (view !== "add" && view !== "settings") render();
}

// ---------- Bluetooth ----------
const bles = new Map<string, PlantBle>();
const bleSeq = new Map<string, number>();
const bleCuddle = new Map<string, number>();
let bleError = "";

function onBleState(id: string, b: BleState) {
  const l = live.get(id) ?? {};
  const prev = bleSeq.get(id);
  l.state = {
    on: b.on,
    index: int(b.index, COLOR_NAMES.length - 1),
    rgb: rgbOf(b.rgb),
    batt_mv: b.batt_mv,
    fw: l.state?.fw ?? "",
    name: l.state?.name ?? "",
  };
  l.status = b.on ? "online" : "asleep";
  l.seenAt = Date.now();
  l.live = true;
  l.via = "Bluetooth";
  live.set(id, l);
  if (prev !== undefined && prev !== b.touchSeq) pulse(id);
  bleSeq.set(id, b.touchSeq);
  const prevCuddle = bleCuddle.get(id);
  if (b.cuddleSeq !== undefined) {
    if (prevCuddle !== undefined && prevCuddle !== b.cuddleSeq) cuddled(id);
    bleCuddle.set(id, b.cuddleSeq);
  }
  if (view !== "add" && view !== "settings") render();
}

let choosing = false;
async function bleConnect(expected?: string) {
  if (choosing) return;
  choosing = true;
  bleError = "";
  let selected = false;
  try {
    const device = await PlantBle.pick(expected);
    selected = true;
    const suffix = /^PlantBuddy-([0-9A-F]{6})$/i.exec(device.name ?? "")?.[1];
    if (!expected && !suffix) throw new Error("Choose a device named PlantBuddy-XXXXXX.");
    const id = expected ?? `PB-${suffix!.toUpperCase()}`;
    if (!bles.get(id)?.linked) {
      bles.get(id)?.disconnect();
      const link = new PlantBle(id, {
        onState: (b) => onBleState(id, b),
        onLink: (connected) => {
          const last = live.get(id);
          if (!connected && last?.via === "Bluetooth") {
            // Deep sleep shuts down the radio just after the final off notification.
            // Keep the dress and confirmed sleep state. A lost signal alone is ambiguous.
            last.live = false;
            if (last.status !== "asleep") last.status = undefined;
          }
          if (view === "plant" || view === "list") render();
        },
      });
      bles.set(id, link);
      try {
        await link.connect(device);
      } catch (e) {
        link.disconnect();
        bles.delete(id);
        throw e;
      }
    }
    if (!plants.some(p => p.id === id)) {
      plants.push({ id });
      savePlants();
    }
    if (!expected) location.hash = `#/plant/${id}`;
  } catch (e) {
    const err = e as DOMException;
    if (selected || err.name !== "NotFoundError") bleError = err.message || "Bluetooth connection failed.";
  } finally {
    choosing = false;
    if (view === "add") {
      const msg = document.getElementById("discover-error");
      if (msg) msg.textContent = bleError;
    } else render();
  }
}

function discoverCard(): string {
  if (!bleSupported()) return '<p class="muted small">Bluetooth is unavailable here. Use Chrome on Android or a computer, or connect via cloud.</p>';
  return `<button type="button" class="btn" data-discover>Connect via Bluetooth</button>
    <p class="muted small">Wake your Buddy and choose PlantBuddy-XXXXXX. No pairing key or cloud login needed.</p>
    <div id="discover-error" class="error small" role="status">${esc(bleError)}</div>`;
}

function bleCard(p: Plant): string {
  if (!bleSupported())
    return `<p class="muted small">Bluetooth needs Chrome on Android or a computer. On iPhone the app uses the cloud.</p>`;
  const link = bles.get(p.id);
  if (link?.linked)
    return `<div class="card ble-row"><span>🔵 Connected by Bluetooth</span>
      <button class="link" data-ble-off="${p.id}">Disconnect</button></div>`;
  if (link)
    return `<div class="card ble-row"><span class="muted">${statusOf(p) === "asleep"
      ? "Bluetooth will reconnect when Buddy wakes."
      : "Bluetooth: waiting for the plant… (touch it to wake it)"}</span>
      <button class="link" data-ble-off="${p.id}">Stop</button></div>`;
  return `<button class="btn ghost" data-ble="${p.id}">Connect via Bluetooth</button>
    ${bleError ? `<p class="error small">${esc(bleError)}</p>` : ""}`;
}

// ---------- Views ----------
type View = "list" | "plant" | "add" | "settings";
let view: View = "list";
let currentId = "";
const touched = new Set<string>(); // plants touched since the buddy last reacted
let addError = "";
let addPrefill = { id: "", key: "" };
let keepPrefill = false;
let updateMsg = "";

function pulse(id: string) {
  touched.add(id);
}

// A long hold on the plant: Buddy giggles; the colour doesn't change.
function cuddled(id: string) {
  if (view !== "plant" || mountedId !== id || !buddy || buddy.asleep) return;
  say(giggleWords.next());
  buddy.giggle();
}

function banner(): string {
  if (guest || !plants.some(p => p.key)) return "";
  if (connState === "online") return "";
  if (connState === "auth")
    return `<a class="banner warn" href="#/settings">Cloud login needed — tap to enter the app password</a>`;
  return `<div class="banner">${connState === "connecting" ? "Connecting to the cloud…" : "No connection — retrying…"}</div>`;
}

function header(title: string, back = false): string {
  return `<header>
    ${back ? `<a class="icon" href="#/" aria-label="Back">‹</a>` : `<span class="icon"></span>`}
    <h1>${title}</h1>
    <a class="icon" href="#/settings" aria-label="Settings">⚙</a>
  </header>`;
}

function listView(): string {
  const cards = plants
    .map((p) => {
      const st = live.get(p.id)?.state;
      const colour = st ? COLOR_NAMES[st.index] ?? "" : "";
      return `<a class="card plant-row" href="#/plant/${p.id}">
        <span class="orb small ${isLit(p) ? "lit" : ""}" style="${orbStyle(p)}"></span>
        <span class="grow">
          <b>${esc(plantName(p))}</b>
          <small>${STATUS_TEXT[statusOf(p)]}${colour ? " · " + colour : ""}</small>
        </span>
        <span class="chev">›</span>
      </a>`;
    })
    .join("");
  return `${header("Plant Buddy")}${banner()}
    <main class="${cards ? "" : "welcome"}">
      ${cards || `<div class="empty"><canvas width="600" height="600" id="welcome-buddy" aria-hidden="true"></canvas>
        <h2>Connect your first Buddy</h2></div>`}
      ${discoverCard()}
      <a class="btn ghost" href="#/add">+ Add a plant via cloud</a>
    </main>`;
}

// ---------- Plant screen: the animated buddy (Talking Tom style) ----------
let buddy: Buddy | null = null;
let mountedId = "";
let sheet: "" | "wardrobe" | "info" | "ble" | "pair" = "";
let fabOpen = false;
let hint = "";
let hintTimer = 0;

const BT_ICON = `<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M7 7l10 10-5 5V2l5 5L7 17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

// Wardrobe (outfit, hairstyle, glow) is saved per plant on this phone.
const lookKey = (id: string) => `pb_look_${id}`;
function lookOf(id: string): Look {
  let v: Record<string, unknown> = {};
  try {
    v = JSON.parse(localStorage.getItem(lookKey(id)) ?? "{}") ?? {};
  } catch {
    /* corrupt value: fall back to the defaults */
  }
  return {
    hair: isHairStyle(v.hair) ? v.hair : DEFAULT_LOOK.hair,
    outfit: isOutfit(v.outfit) ? v.outfit : DEFAULT_LOOK.outfit,
    glow: isGlow(v.glow) ? v.glow : DEFAULT_LOOK.glow,
  };
}

function plantScreen(p: Plant): string {
  return `<div class="buddy-screen">
    <canvas id="buddy" width="720" height="720" aria-label="${esc(plantName(p))}, your Plant Buddy"></canvas>
    <div id="sweet-talk" role="status"></div>
    <div class="hud-top">
      ${guest ? '<span class="round" aria-hidden="true" style="visibility:hidden"></span>' : '<a class="round" href="#/" aria-label="Back to all plants">‹</a>'}
      <div class="hud-title"><b id="hud-name"></b><span id="hud-status" class="chip"></span>${guest ? '<span id="hud-guest" class="chip guest"></span>' : ""}</div>
      <button class="round" type="button" data-fab aria-expanded="false" aria-controls="fab-list" aria-label="More">⋯</button>
    </div>
    <div class="fab-list" id="fab-list">
      <button class="round" type="button" data-sheet="wardrobe" aria-label="Wardrobe" title="Wardrobe">👗</button>
      <button class="round" type="button" data-sheet="info" aria-label="Plant info" title="Plant info">ℹ️</button>
      <button class="round" type="button" data-sheet="ble" aria-label="Bluetooth" title="Bluetooth">${BT_ICON}</button>
      ${voiceButton()}
      ${guest ? "" : '<a class="round" href="#/settings" aria-label="Settings" title="Settings">⚙️</a>'}
    </div>
    <div id="hud-cloud"></div>
    <div class="hud-bottom"><button id="sound-on" class="sound-on" type="button" hidden>🔊 Tap to hear Buddy talk</button><p id="hud-hint"></p></div>
    <div class="sheet-wrap" id="sheet-wrap" hidden><div class="sheet" id="sheet" role="dialog" aria-modal="true"></div></div>
  </div>`;
}

const voiceButton = () =>
  `<button class="round" type="button" data-voice aria-pressed="${voice.enabled}" aria-label="Buddy's voice: ${VOICE_LABEL[voice.mode]}" title="Voice: ${VOICE_LABEL[voice.mode]}">${VOICE_ICON[voice.mode]}</button>`;
const VOICE_LABEL = { voice: "talking", babble: "babble", off: "off" } as const;
const VOICE_ICON = { voice: "🗣️", babble: "💬", off: "🔇" } as const;
const NEXT_VOICE = { voice: "babble", babble: "off", off: "voice" } as const;

// Sound is only allowed after the person has tapped or pressed a key on the page.
// Until then (e.g. right after scanning the QR code) show a clear button that does it.
function soundPrompt() {
  const b = document.getElementById("sound-on");
  if (b) b.hidden = !voice.enabled || !!voice.unlocked;
}
voice.onUnlockChange = soundPrompt;
for (const type of ["pointerdown", "keydown"]) document.addEventListener(type, () => voice.unlock(), { capture: true });

const words = new ShuffleBag(phrases);
const giggleWords = new ShuffleBag(giggles);
function saySomethingSweet() {
  say(words.next());
}

function say(text: string) {
  const bubble = document.getElementById("sweet-talk");
  if (!bubble) return;
  const line = document.createElement("span");
  line.textContent = text;
  voice.speak(text);
  line.addEventListener("animationend", () => line.remove(), { once: true });
  bubble.replaceChildren(line);
}

function mountPlant(p: Plant) {
  unmountPlant();
  $app.innerHTML = plantScreen(p);
  buddy = new Buddy(document.getElementById("buddy") as HTMLCanvasElement, lookOf(p.id));
  buddy.mouthCue = () => voice.mouth();
  mountedId = p.id;
  sheet = "";
  fabOpen = false;
  updatePlantScreen(p, true);
  buddy.start();
  soundPrompt();
}

function unmountPlant() {
  if (buddy) voice.stop();
  buddy?.stop();
  buddy = null;
  mountedId = "";
}

// Mirror the real plant on the buddy: dress = LED colour, asleep = asleep.
function applyBuddy(p: Plant, initial: boolean) {
  if (!buddy) return;
  const l = live.get(p.id);
  const st = l?.state;
  const dress = st ? dressFromRgb(st.rgb) : DEFAULT_DRESS;
  // Rest until an awake reading arrives, including after Disconnect, Stop or reload.
  if (!isLit(p)) {
    voice.stop();
    document.getElementById("sweet-talk")?.replaceChildren();
    buddy.setDress(dress, false);
    buddy.sleep();
  } else if (buddy.asleep) {
    buddy.setDress(dress, false);
    buddy.wake();
    // Say the "Hi!" as the greeting bubble pops up (about 0.9 s into the wake animation)
    const waking = buddy;
    setTimeout(() => {
      if (buddy === waking && !waking.asleep) voice.speak("Hi!");
    }, 700);
  } else {
    const changed = !sameDress(dress, buddy.dress);
    buddy.setDress(dress, !initial);
    if (!initial && touched.has(p.id)) saySomethingSweet();
    if (!changed && !initial && touched.has(p.id)) buddy.react();
  }
  touched.delete(p.id);
}

function updatePlantScreen(p: Plant, initial = false) {
  const l = live.get(p.id) ?? {};
  const st = l.state;
  const status = statusOf(p);
  const lit = isLit(p);
  const disconnected = !p.key && !bles.has(p.id) && status === "unknown";
  const set = (id: string, html: string) => {
    const el = document.getElementById(id);
    if (el && el.innerHTML !== html) el.innerHTML = html;
  };
  set("hud-name", esc(plantName(p)));
  const chip = document.getElementById("hud-status");
  if (chip) {
    chip.className = `chip st-${status}`;
    chip.textContent = disconnected ? "Disconnected" : STATUS_TEXT[status] + (st && st.batt_mv >= 2500 ? ` · 🔋 ${batteryText(st.batt_mv)}` : "");
  }
  // Guests are offered Bluetooth whenever the cloud isn't connected (e.g. the free quota is used up).
  set("hud-cloud", bles.get(p.id)?.linked ? "" : guest ? (connState === "online" ? "" : bleCard(p)) : p.key ? banner() : bleCard(p));
  if (guest) set("hud-guest", guestClock());
  // Only a friendly hint at the bottom; the outfit itself shows the colour.
  set(
    "hud-hint",
    esc(
      hint || (disconnected && "Connect via Bluetooth to wake me up") ||
        (status === "asleep"
          ? "Touch the plant to wake me up"
          : !st || status === "unknown"
            ? "Waiting for your plant…"
            : lit
              ? "Touch the plant to change my dress"
              : status === "offline"
                ? "Your plant is offline"
                : ""),
    ),
  );
  document.getElementById("fab-list")?.classList.toggle("open", fabOpen);
  document.querySelector("[data-fab]")?.setAttribute("aria-expanded", String(fabOpen));
  if (sheet === "info" || sheet === "ble") renderSheet(p);
  applyBuddy(p, initial);
}

function showHint(text: string) {
  hint = text;
  clearTimeout(hintTimer);
  hintTimer = window.setTimeout(() => {
    hint = "";
    render();
  }, 3000);
  render();
}

function sheetHead(title: string) {
  return `<div class="sheet-head"><h2>${title}</h2><button class="round small" type="button" data-close aria-label="Close">✕</button></div>`;
}

function renderSheet(p: Plant) {
  const el = document.getElementById("sheet");
  if (!el) return;
  const l = live.get(p.id) ?? {};
  const st = l.state;
  const status = statusOf(p);
  if (sheet === "info") {
    el.innerHTML = `${sheetHead("Plant info")}
      <div class="stats">
        <div><small>Status</small><b class="st-${status}">${STATUS_TEXT[status]}</b></div>
        <div><small>Battery</small><b>${batteryText(st?.batt_mv)}</b></div>
        <div><small>Updated${l.live && l.via ? " · " + l.via : ""}</small><b>${l.live ? ago(l.seenAt) : st ? "earlier" : "–"}</b></div>
      </div>
      <p class="muted small">Light colour: <b>${st ? COLOR_NAMES[st.index] : "–"}</b></p>
      <p class="muted small">${p.id} · firmware ${esc(st?.fw || "–")}</p>
      ${guest ? "" : `${p.key ? '<button class="btn" type="button" data-sheet="pair">Show pairing QR</button>'
        : `<a class="btn" href="#add=${p.id}">Enable cloud access</a>`}
      <button class="btn ghost danger" type="button" data-remove="${p.id}">Remove this plant</button>`}`;
  } else if (sheet === "pair" && p.key && !guest) {
    // Match the firmware pairing link. Keep credentials in the fragment and render locally.
    const qr = qrcode(0, "M");
    qr.addData("https://ratheesk.github.io/plant-buddy/#" + new URLSearchParams({ add: p.id, key: p.key }));
    qr.make();
    const image = qr.createDataURL(12, 48);
    el.innerHTML = `${sheetHead("Pair another phone")}
      <p>Scan with the other phone’s camera, then tap <b>Add plant</b>.</p>
      <img src="${image}" alt="Pairing QR for ${esc(p.id)}" style="display:block;width:min(100%,300px);margin:auto">
      <p class="muted small">Keep this code private. It includes the pairing key for ${esc(p.id)}.</p>
      <a class="btn" href="${image}" download="${esc(p.id)}-pairing.gif">Save pairing QR</a>`;
  } else if (sheet === "ble") {
    el.innerHTML = `${sheetHead("Bluetooth")}
      <p class="muted small">Connect straight to the plant when you're nearby. No internet needed.</p>
      ${bleCard(p)}`;
  } else if (sheet === "wardrobe") {
    const look = lookOf(p.id);
    // each option previews the buddy with just that one thing changed
    const grid = <K extends "outfit" | "hair">(part: K, names: Record<string, string>) =>
      `<div class="hair-grid">${Object.entries(names)
        .map(
          ([k, name]) => `<button type="button" class="hair-opt" data-look="${part}:${k}" aria-pressed="${look[part] === k}">
            <canvas width="240" height="240" data-preview="${part}:${k}" aria-hidden="true"></canvas><span>${name}</span></button>`,
        )
        .join("")}</div>`;
    el.innerHTML = `${sheetHead("Wardrobe")}
      <p class="muted small">The outfit's colour always follows your plant's light.</p>
      <h3>Outfit</h3>${grid("outfit", OUTFITS)}
      <h3>Hairstyle</h3>${grid("hair", HAIR_STYLES)}
      <h3>Glow</h3><div class="chips">${Object.entries(GLOWS)
        .map(([k, name]) => `<button type="button" class="chip-btn" data-look="glow:${k}" aria-pressed="${look.glow === k}">${name}</button>`)
        .join("")}</div>`;
    const dress = buddy?.dress ?? DEFAULT_DRESS;
    el.querySelectorAll<HTMLCanvasElement>("canvas[data-preview]").forEach((cv) => {
      const [part, value] = (cv.dataset.preview ?? "").split(":");
      const mini = new Buddy(cv, { ...look, glow: "off", [part]: value });
      mini.setDress(dress, false);
      mini.still();
    });
  }
}

function openSheet(name: typeof sheet) {
  const p = plants.find((x) => x.id === mountedId);
  if (!p) return;
  sheet = name;
  fabOpen = false;
  document.getElementById("fab-list")?.classList.remove("open");
  renderSheet(p);
  const wrap = document.getElementById("sheet-wrap");
  if (wrap) wrap.hidden = false;
}

function closeSheet() {
  if (sheet === "pair") document.getElementById("sheet")?.replaceChildren();
  sheet = "";
  const wrap = document.getElementById("sheet-wrap");
  if (wrap) wrap.hidden = true;
}

function replaceWarning(): string {
  const id = addPrefill.id.trim().toUpperCase();
  const old = plants.find((p) => p.id === id);
  if (!old?.key || old.key === addPrefill.key.trim().toLowerCase()) return "";
  return `<p class="error small">${esc(id)} is already on this phone with a different pairing key.
    Adding it again replaces the key. Only do this if you got the link from your own plant's setup page.</p>`;
}

function addView(): string {
  return `${header("Add a plant", true)}
    <main>
      ${addPrefill.key ? "" : discoverCard()}
      <form class="card" id="add-form">
        <h2>Connect via cloud</h2>
        <p class="muted">Find these on your plant's Wi-Fi setup page (tap the plant 5 times quickly to open it).</p>
        <label for="pid">Device ID</label>
        <input id="pid" name="id" placeholder="PB-E50284" autocapitalize="characters" autocomplete="off" value="${esc(addPrefill.id)}" required>
        <label for="pkey">Pairing key</label>
        <input id="pkey" name="key" placeholder="8 letters/numbers" autocapitalize="none" autocomplete="off" value="${esc(addPrefill.key)}" required>
        ${replaceWarning()}
        ${addError ? `<p class="error">${esc(addError)}</p>` : ""}
        <button class="btn" type="submit">Add plant</button>
      </form>
    </main>`;
}

function settingsView(): string {
  return `${header("Settings", true)}
    <main>
      <form class="card" id="pass-form">
        <h2>Cloud login</h2>
        <p class="muted">Enter the password of the <b>${MQTT_USER}</b> login from the EMQX console. It is stored only on this phone.</p>
        <label for="pass">App password</label>
        <input id="pass" name="pass" type="password" autocomplete="off" required>
        <button class="btn" type="submit">Save & connect</button>
        <p class="muted small">Status: ${connState === "online" ? "connected" : connState === "auth" ? "login needed" : connState}</p>
      </form>
      <div class="card"><h2>App version</h2>
        <p class="muted small">Build <b>${esc(BUILD_ID)}</b>${updateMsg ? ` · ${esc(updateMsg)}` : ""}</p>
        <button class="btn ghost" type="button" data-check-update>Check for updates</button></div>
      <div class="card"><h2>About</h2><p class="muted small">Plant Buddy app · ${plants.length} plant${plants.length === 1 ? "" : "s"} paired.
        <br><a href="https://github.com/ratheesk/plant-buddy" target="_blank" rel="noopener">Source on GitHub</a>
        <br>Buddy's voice made with <a href="https://elevenlabs.io" target="_blank" rel="noopener">ElevenLabs</a>.</p></div>
    </main>`;
}

const guestClock = () => {
  const s = Math.ceil(guestLeft() / 1000);
  return `⏳ ${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

function guestOverView(): string {
  return `<main class="welcome">
      <div class="empty"><canvas width="600" height="600" id="welcome-buddy" aria-hidden="true"></canvas>
        <h2>Thanks for playing! 🌱</h2>
        <p class="muted">Your ${GUEST_MINUTES} minutes with Buddy are up.<br>Scan the QR code on the box again to play some more.</p></div>
    </main>`;
}

// End of a guest pass: close the cloud and Bluetooth links and show the "scan again" screen.
function endGuest() {
  client?.end(true);
  client = null;
  for (const [id, b] of bles) {
    b.disconnect();
    bles.delete(id);
  }
  closeSheet();
  render();
}

function render() {
  if (guestOver()) {
    unmountPlant();
    $app.innerHTML = guestOverView();
    const still = document.querySelector<HTMLCanvasElement>("#welcome-buddy");
    if (still) {
      const b = new Buddy(still, DEFAULT_LOOK);
      b.sleep();
      b.still();
    }
    return;
  }
  if (view === "plant") {
    const p = plants.find((x) => x.id === currentId);
    if (p) {
      if (mountedId === p.id && document.getElementById("buddy")) updatePlantScreen(p);
      else mountPlant(p);
      return;
    }
  }
  unmountPlant();
  $app.innerHTML = view === "add" ? addView() : view === "settings" ? settingsView() : listView();
  const preview = document.querySelector<HTMLCanvasElement>("#welcome-buddy");
  if (preview) new Buddy(preview, DEFAULT_LOOK).still();
}

// ---------- Routing ----------
function addPlant(idRaw: string, keyRaw: string): string | null {
  const id = idRaw.trim().toUpperCase();
  const key = keyRaw.trim().toLowerCase();
  if (!ID_RE.test(id)) return "The device ID looks like PB-E50284 (PB- and 6 letters/numbers).";
  if (!KEY_RE.test(key)) return "The pairing key is 8 letters/numbers, shown on the setup page.";
  const existing = plants.find((p) => p.id === id);
  if (existing) existing.key = key;
  else plants.push({ id, key });
  savePlants();
  if (!bles.get(id)?.linked) live.delete(id);
  subscribe(plants.find((p) => p.id === id)!);
  return null;
}

function route() {
  const h = location.hash;
  // A new guest scan while the app is open (same tab): start a fresh pass
  if (h.startsWith("#guest=")) {
    if (startGuest(h)) location.reload();
    return;
  }
  if (guest) {
    // guests only ever see their one plant
    if (h !== `#/plant/${guest.id}`) return void location.replace(`#/plant/${guest.id}`);
  }
  // Pairing link from the plant's setup page: #add=PB-XXXXXX&key=xxxxxxxx
  if (h.startsWith("#add=")) {
    // A link only fills in the form; nothing changes until the user taps "Add plant".
    const q = new URLSearchParams(h.slice(1));
    addPrefill = { id: (q.get("add") ?? "").slice(0, 12), key: (q.get("key") ?? "").slice(0, 12) };
    addError = "";
    keepPrefill = true;
    location.replace("#/add");
    return;
  }
  const m = h.match(/^#\/plant\/(PB-[0-9A-F]{6})$/);
  if (m) {
    view = "plant";
    currentId = m[1];
  } else if (h === "#/add") view = "add";
  else if (h === "#/settings") view = "settings";
  else view = "list";
  if (view !== "add" && !keepPrefill) {
    addError = "";
    addPrefill = { id: "", key: "" };
  }
  keepPrefill = false;
  render();
}

// ---------- Events ----------
$app.addEventListener("submit", (e) => {
  const form = e.target as HTMLFormElement;
  e.preventDefault();
  const data = new FormData(form);
  if (form.matches("#add-form")) {
    const id = String(data.get("id") ?? "");
    const key = String(data.get("key") ?? "");
    const err = addPlant(id, key);
    if (err) {
      addError = err;
      addPrefill = { id, key };
      render();
    } else location.hash = `#/plant/${id.trim().toUpperCase()}`;
  } else if (form.id === "pass-form") {
    localStorage.setItem(PASS_KEY, String(data.get("pass") ?? ""));
    connect();
    location.hash = "#/";
  }
});

$app.addEventListener("click", (e) => {
  const t = e.target as HTMLElement;
  if (t.closest("[data-fab]")) {
    fabOpen = !fabOpen;
    return render();
  }
  const voiceBtn = t.closest<HTMLElement>("[data-voice]");
  if (voiceBtn) {
    voice.setMode(NEXT_VOICE[voice.mode]);
    voiceBtn.outerHTML = voiceButton();
    soundPrompt();
    if (voice.enabled && buddy && !buddy.asleep) saySomethingSweet();
    return;
  }
  if (t.closest("#sound-on")) {
    // the pointerdown already unlocked the sound: greet, so it is clear that it works
    if (buddy && !buddy.asleep) say("Hi!");
    soundPrompt();
    return;
  }
  const sh = t.closest<HTMLElement>("[data-sheet]");
  if (sh) return openSheet(sh.dataset.sheet as typeof sheet);
  if (t.closest("[data-close]") || t.id === "sheet-wrap") return closeSheet();
  const lookBtn = t.closest<HTMLElement>("[data-look]");
  if (lookBtn) {
    const [part, value] = (lookBtn.dataset.look ?? "").split(":");
    const look = lookOf(mountedId);
    if (part === "hair" && isHairStyle(value)) look.hair = value;
    else if (part === "outfit" && isOutfit(value)) look.outfit = value;
    else if (part === "glow" && isGlow(value)) look.glow = value;
    else return;
    localStorage.setItem(lookKey(mountedId), JSON.stringify(look));
    if (buddy) {
      buddy.look = look;
      buddy.huddle(); // a happy wiggle to show off the new look
    }
    const p = plants.find((x) => x.id === mountedId);
    if (p) {
      const scroll = document.getElementById("sheet")?.scrollTop ?? 0;
      renderSheet(p);
      document.getElementById("sheet")?.scrollTo(0, scroll);
    }
    return;
  }
  if (t.id === "buddy" && buddy) {
    if (fabOpen) {
      fabOpen = false;
      return render();
    }
    // Buddy only reacts to the real plant. A tap on the screen just explains that.
    if (buddy.asleep && !live.get(mountedId)?.status) showHint("Waiting for Buddy. Try touching the plant.");
    else if (buddy.asleep) showHint("Shh… I'm sleeping. Touch the real plant to wake me 🌙");
    else showHint("Touch the real plant to play with me 🌱");
    return;
  }
  if (t.closest("[data-check-update]")) {
    updateMsg = "checking…";
    render();
    void checkNow().then((r) => {
      updateMsg = r === "updating" ? "new version found, downloading…" : r === "latest" ? "you have the latest version" : "can't check (offline?)";
      render();
    });
    return;
  }
  if (t.closest("[data-discover]")) return void bleConnect();
  const on = t.closest<HTMLElement>("[data-ble]");
  if (on) return void bleConnect(on.dataset.ble!);
  const off = t.closest<HTMLElement>("[data-ble-off]");
  if (off) {
    const id = off.dataset.bleOff!;
    bles.get(id)?.disconnect();
    bles.delete(id);
    bleSeq.delete(id);
    const last = live.get(id);
    if (last?.via === "Bluetooth") {
      last.live = false;
      last.status = undefined;
    }
    return render();
  }
  const btn = t.closest<HTMLElement>("[data-remove]");
  if (!btn) return;
  const id = btn.dataset.remove!;
  if (!confirm(`Remove ${plantName(plants.find((p) => p.id === id)!)} from this phone?`)) return;
  const p = plants.find((x) => x.id === id);
  if (p?.key) client?.unsubscribe(topicBase(p) + "+");
  plants = plants.filter((x) => x.id !== id);
  bles.get(id)?.disconnect();
  bles.delete(id);
  live.delete(id);
  savePlants();
  location.hash = "#/";
});

window.addEventListener("hashchange", route);
window.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && sheet) closeSheet();
});
// Refresh "updated x ago" text now and then
setInterval(() => {
  if (view === "plant" || view === "list") render();
}, 15000);

// With one plant, the app opens straight onto its buddy.
if (guest) {
  window.setInterval(() => {
    if (guestOver()) {
      if (client || bles.size || document.getElementById("buddy")) endGuest();
    } else document.getElementById("hud-guest")?.replaceChildren(guestClock());
  }, 1000);
}
if ((location.hash === "" || location.hash === "#/") && plants.length === 1) location.replace(`#/plant/${plants[0].id}`);
route();
connect();
