import "./style.css";
import mqtt, { type MqttClient } from "mqtt";
import { BUILD_ID, checkNow } from "./updates";
import { COLOR_NAMES, MQTT_URL, MQTT_USER } from "./config";
import { PlantBle, bleSupported, type BleState } from "./ble";

// ---------- Types ----------
type Plant = { id: string; key: string };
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
const savePlants = () => localStorage.setItem(PLANTS_KEY, JSON.stringify(plants));
const password = () => localStorage.getItem(PASS_KEY) || "";

let plants: Plant[] = loadPlants();
const live = new Map<string, Live>(); // by plant id

// ---------- Helpers ----------
const $app = document.getElementById("app")!;
const ID_RE = /^PB-[0-9A-F]{6}$/;
const KEY_RE = /^[a-z2-9]{8}$/;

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
  const pass = password();
  if (!pass) {
    connState = "auth";
    render();
    return;
  }
  connState = "connecting";
  client = mqtt.connect(MQTT_URL, {
    username: MQTT_USER,
    password: pass,
    clientId: `pb-app-${Math.random().toString(16).slice(2, 10)}`,
    reconnectPeriod: 3000,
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
  client?.subscribe(topicBase(p) + "+", { qos: 1 });
}

function onMessage(topic: string, payload: Uint8Array, packet: { retain?: boolean }) {
  const parts = topic.split("/"); // plantbuddy / ID-KEY / sub
  const plant = plants.find((p) => `${p.id}-${p.key}` === parts[1]);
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
      pulse(plant.id);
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
  if (view !== "add" && view !== "settings") render();
}

async function bleConnect(id: string) {
  bleError = "";
  bles.get(id)?.disconnect();
  const link = new PlantBle(id, {
    onState: (b) => onBleState(id, b),
    onLink: () => render(),
  });
  bles.set(id, link);
  try {
    await link.pick();
  } catch (e) {
    const err = e as DOMException;
    // NotFoundError = the picker was closed without choosing a device
    if (err.name !== "NotFoundError") bleError = err.message || "Bluetooth connection failed.";
    if (!link.linked) bles.delete(id);
  }
  render();
}

function bleCard(p: Plant): string {
  if (!bleSupported())
    return `<p class="muted small">Bluetooth needs Chrome on Android or a computer. On iPhone the app uses the cloud.</p>`;
  const link = bles.get(p.id);
  if (link?.linked)
    return `<div class="card ble-row"><span>🔵 Connected by Bluetooth</span>
      <button class="link" data-ble-off="${p.id}">Disconnect</button></div>`;
  if (link)
    return `<div class="card ble-row"><span class="muted">Bluetooth: waiting for the plant… (touch it to wake it)</span>
      <button class="link" data-ble-off="${p.id}">Stop</button></div>`;
  return `<button class="btn ghost" data-ble="${p.id}">Connect via Bluetooth</button>
    ${bleError ? `<p class="error small">${esc(bleError)}</p>` : ""}`;
}

// ---------- Views ----------
type View = "list" | "plant" | "add" | "settings";
let view: View = "list";
let currentId = "";
let pulseId = "";
let addError = "";
let addPrefill = { id: "", key: "" };
let keepPrefill = false;
let updateMsg = "";

function pulse(id: string) {
  pulseId = id;
  setTimeout(() => (pulseId = pulseId === id ? "" : pulseId), 900);
}

function banner(): string {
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
    <main>
      ${cards || `<div class="empty"><div class="orb big" style="--r:47;--g:143;--b:70"></div>
        <p>No plants yet.</p><p class="muted">Set up your Plant Buddy's Wi-Fi, then add it here with its ID and pairing key.</p></div>`}
      <a class="btn" href="#/add">+ Add a plant</a>
    </main>`;
}

function plantView(): string {
  const p = plants.find((x) => x.id === currentId);
  if (!p) return listView();
  const l = live.get(p.id) ?? {};
  const st = l.state;
  const status = statusOf(p);
  const lit = isLit(p);
  const colour = st ? COLOR_NAMES[st.index] : "–";
  const caption = !st
    ? "Waiting for your plant…"
    : lit
      ? colour
      : `${STATUS_TEXT[status]} · last colour ${colour.toLowerCase()}`;

  return `${header(esc(plantName(p)), true)}${banner()}
    <main class="center">
      <div class="stage">
        <div class="orb huge ${lit ? "lit" : "dim"} ${pulseId === p.id ? "pulse" : ""}" style="${orbStyle(p)}"></div>
      </div>
      <p class="caption">${esc(caption)}</p>
      <p class="muted">${lit ? "Touch the plant to change the colour" : status === "asleep" ? "Touch the plant to wake it" : ""}</p>
      <div class="card stats">
        <div><small>Status</small><b class="st-${status}">${STATUS_TEXT[status]}</b></div>
        <div><small>Battery</small><b>${batteryText(st?.batt_mv)}</b></div>
        <div><small>Updated${l.live && l.via ? " · " + l.via : ""}</small><b>${l.live ? ago(l.seenAt) : st ? "earlier" : "–"}</b></div>
      </div>
      ${bleCard(p)}
      <p class="muted small">${p.id} · firmware ${esc(st?.fw || "–")}</p>
      <button class="btn ghost danger" data-remove="${p.id}">Remove this plant</button>
    </main>`;
}

function replaceWarning(): string {
  const id = addPrefill.id.trim().toUpperCase();
  const old = plants.find((p) => p.id === id);
  if (!old || old.key === addPrefill.key.trim().toLowerCase()) return "";
  return `<p class="error small">${esc(id)} is already on this phone with a different pairing key.
    Adding it again replaces the key. Only do this if you got the link from your own plant's setup page.</p>`;
}

function addView(): string {
  return `${header("Add a plant", true)}
    <main>
      <form class="card" id="add-form">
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
        <br><a href="https://github.com/ratheesk/plant-buddy" target="_blank" rel="noopener">Source on GitHub</a></p></div>
    </main>`;
}

function render() {
  $app.innerHTML =
    view === "plant" ? plantView() : view === "add" ? addView() : view === "settings" ? settingsView() : listView();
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
  live.delete(id);
  subscribe(plants.find((p) => p.id === id)!);
  return null;
}

function route() {
  const h = location.hash;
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
  if (form.id === "add-form") {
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
  if (t.closest("[data-check-update]")) {
    updateMsg = "checking…";
    render();
    void checkNow().then((r) => {
      updateMsg = r === "updating" ? "new version found, downloading…" : r === "latest" ? "you have the latest version" : "can't check (offline?)";
      render();
    });
    return;
  }
  const on = t.closest<HTMLElement>("[data-ble]");
  if (on) return void bleConnect(on.dataset.ble!);
  const off = t.closest<HTMLElement>("[data-ble-off]");
  if (off) {
    bles.get(off.dataset.bleOff!)?.disconnect();
    bles.delete(off.dataset.bleOff!);
    return render();
  }
  const btn = t.closest<HTMLElement>("[data-remove]");
  if (!btn) return;
  const id = btn.dataset.remove!;
  if (!confirm(`Remove ${plantName(plants.find((p) => p.id === id)!)} from this phone?`)) return;
  const p = plants.find((x) => x.id === id);
  if (p) client?.unsubscribe(topicBase(p) + "+");
  plants = plants.filter((x) => x.id !== id);
  bles.get(id)?.disconnect();
  bles.delete(id);
  live.delete(id);
  savePlants();
  location.hash = "#/";
});

window.addEventListener("hashchange", route);
// Refresh "updated x ago" text now and then
setInterval(() => {
  if (view === "plant" || view === "list") render();
}, 15000);

route();
connect();
