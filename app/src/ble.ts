// Bluetooth LE link to a Plant Buddy (read-only). Chrome on Android / desktop only;
// Safari on iPhone has no Web Bluetooth, so the app falls back to the cloud there.
// Must match the UUIDs in firmware/plant_buddy_wifi/plant_buddy_wifi.ino.
const SVC = "8e7a0001-6c1d-4f3b-9a5e-706c62756479";
const STATE = "8e7a0002-6c1d-4f3b-9a5e-706c62756479";
const INFO = "8e7a0003-6c1d-4f3b-9a5e-706c62756479";

export type BleState = {
  on: boolean;
  index: number;
  rgb: [number, number, number];
  batt_mv: number;
  touchSeq: number;
};

export type BleEvents = {
  onState: (s: BleState) => void;
  onLink: (linked: boolean) => void;
};

export const bleSupported = () => typeof navigator !== "undefined" && !!navigator.bluetooth;

function parseState(v: DataView): BleState {
  return {
    on: v.getUint8(0) === 1,
    index: v.getUint8(1),
    rgb: [v.getUint8(2), v.getUint8(3), v.getUint8(4)],
    batt_mv: v.getUint16(5, true),
    touchSeq: v.getUint8(7),
  };
}

export class PlantBle {
  private device?: BluetoothDevice;
  private wanted = false;
  private retry?: number;
  linked = false;

  constructor(private plantId: string, private ev: BleEvents) {}

  /** Must be called from a tap (browser rule): shows Chrome's device picker for this plant only. */
  async pick(): Promise<void> {
    const name = `PlantBuddy-${this.plantId.slice(3)}`;
    this.device = await navigator.bluetooth.requestDevice({
      filters: [{ name }],
      optionalServices: [SVC],
    });
    this.device.addEventListener("gattserverdisconnected", () => this.lost());
    this.wanted = true;
    await this.link();
  }

  private async link(): Promise<void> {
    if (!this.device?.gatt) return;
    const server = await this.device.gatt.connect();
    const svc = await server.getPrimaryService(SVC);

    // The id characteristic is plain text "PB-XXXXXX" (short on purpose: one BLE packet)
    const id = new TextDecoder().decode(await (await svc.getCharacteristic(INFO)).readValue()).trim();
    if (id !== this.plantId) {
      server.disconnect();
      throw new Error(`That device is ${id.slice(0, 12)}, not ${this.plantId}.`);
    }

    const st = await svc.getCharacteristic(STATE);
    st.addEventListener("characteristicvaluechanged", () => {
      if (st.value && st.value.byteLength >= 8) this.ev.onState(parseState(st.value));
    });
    await st.startNotifications();
    const first = await st.readValue();
    if (first.byteLength >= 8) this.ev.onState(parseState(first));

    this.linked = true;
    this.ev.onLink(true);
  }

  // Plant went to sleep or out of range: keep trying quietly while the page is open.
  private lost() {
    this.linked = false;
    this.ev.onLink(false);
    if (!this.wanted) return;
    clearTimeout(this.retry);
    this.retry = window.setTimeout(async () => {
      try {
        await this.link();
      } catch {
        this.lost();
      }
    }, 5000);
  }

  disconnect() {
    this.wanted = false;
    clearTimeout(this.retry);
    this.device?.gatt?.disconnect();
    this.linked = false;
  }
}
