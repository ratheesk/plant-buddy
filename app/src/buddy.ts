// The animated Plant Buddy character (canvas drawing).
// Its dress takes the real plant's LED colour, and it sleeps / wakes / hops with
// the plant. Everything is drawn on a 600x600 design grid, scaled to the canvas.

import { pose, reactions, ShuffleBag } from "./reactions";

export const HAIR_STYLES = {
  fringe: "Leafy fringe",
  single: "Single leaf",
  curl: "Curly sprout",
  flowers: "Flower crown",
  tails: "Leafy pigtails",
  tuft: "Baby leaves",
} as const;
export type HairStyle = keyof typeof HAIR_STYLES;
export const isHairStyle = (v: unknown): v is HairStyle => typeof v === "string" && Object.hasOwn(HAIR_STYLES, v);

export const OUTFITS = {
  petal: "Petal fairy",
  star: "Starry night",
  berry: "Strawberry",
  ribbon: "Ribbon tutu",
} as const;
export type Outfit = keyof typeof OUTFITS;
export const isOutfit = (v: unknown): v is Outfit => typeof v === "string" && Object.hasOwn(OUTFITS, v);

export const GLOWS = { soft: "Soft", off: "Off" } as const;
export type Glow = keyof typeof GLOWS;
export const isGlow = (v: unknown): v is Glow => typeof v === "string" && Object.hasOwn(GLOWS, v);

export type Look = { hair: HairStyle; outfit: Outfit; glow: Glow };
export const DEFAULT_LOOK: Look = { hair: "fringe", outfit: "petal", glow: "soft" };

/** Dress colour: hue (deg) and saturation (% — 0 means white). */
export type Dress = { h: number; s: number };
export const DEFAULT_DRESS: Dress = { h: 155, s: 72 }; // mint, as in the reference art

/** The plant's LED colour as a dress colour. Near-white LEDs give a white dress. */
export function dressFromRgb([r, g, b]: [number, number, number]): Dress {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  if (max === 0) return DEFAULT_DRESS;
  if (max - min < 40) return { h: 0, s: 0 };
  const d = max - min;
  let h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  h = (h * 60 + 360) % 360;
  return { h, s: 72 };
}

export const sameDress = (a: Dress, b: Dress) => Math.abs(a.h - b.h) < 1 && a.s === b.s;

type Mode = "idle" | "sleep" | "wake" | "change" | "huddle";

const smooth = (x: number, a: number, b: number) => {
  const v = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return v * v * (3 - 2 * v);
};

export class Buddy {
  private c: CanvasRenderingContext2D;
  private k: number; // canvas px per design unit
  private mode: Mode = "idle";
  private readonly bag = new ShuffleBag(reactions);
  private reaction: Parameters<typeof pose>[0] = "cuddle";
  private epoch = performance.now();
  private from: Dress = DEFAULT_DRESS;
  private to: Dress = DEFAULT_DRESS;
  private raf = 0;
  mouthCue?: () => { vowel: string; open: number } | undefined;
  look: Look;

  constructor(canvas: HTMLCanvasElement, look: Look = DEFAULT_LOOK) {
    this.c = canvas.getContext("2d")!;
    this.k = canvas.width / 600;
    this.look = { ...look };
  }

  get dress(): Dress {
    return this.to;
  }
  get asleep(): boolean {
    return this.mode === "sleep";
  }

  private set(mode: Mode) {
    this.mode = mode;
    this.epoch = performance.now();
  }

  /** A live colour change starts a reaction and transitions to the new dress. */
  setDress(d: Dress, animate: boolean) {
    if (sameDress(d, this.to)) return;
    if (animate && this.mode !== "sleep") {
      this.from = this.to;
      this.to = d;
      this.startReaction();
    } else {
      this.from = this.to = d;
    }
  }

  sleep() {
    if (this.mode === "sleep") return;
    this.from = this.to;
    this.set("sleep");
  }

  wake() {
    if (this.mode === "sleep") this.set("wake");
  }

  react() {
    if (this.mode === "idle") this.startReaction();
  }

  /** The plant is being held: a giggle, without changing the dress. */
  giggle() {
    if (this.mode !== "idle") return;
    this.reaction = "giggle";
    this.set("change");
  }

  private startReaction() {
    this.reaction = this.bag.next();
    this.set("change");
  }

  /** Wardrobe preview. */
  huddle() {
    if (this.mode === "idle") this.set("huddle");
  }

  start() {
    const loop = (now: number) => {
      const t = (now - this.epoch) / 1000;
      // finished one-shot animations settle back to idle
      if ((this.mode === "change" && t > 2.6) || (this.mode === "huddle" && t > 2.2) || (this.mode === "wake" && t > 3.2)) {
        this.from = this.to;
        this.set("idle");
      }
      this.draw((now - this.epoch) / 1000, now / 1000);
      this.raf = requestAnimationFrame(loop);
    };
    this.raf = requestAnimationFrame(loop);
  }

  stop() {
    cancelAnimationFrame(this.raf);
  }

  /** One still frame (for the hairstyle previews). */
  still(g = 0.6) {
    this.draw(0, g);
  }

  // ---------------------------------------------------------------- drawing
  // t = seconds since the current mode began, g = global seconds (breathing, sway).
  private draw(t: number, g: number) {
    const c = this.c;
    const mode = this.mode;
    const ramp = (a: number, b: number) => smooth(t, a, b);
    const s = mode === "sleep" ? ramp(0.52, 1.95) : mode === "wake" ? 1 - ramp(0, 1.1) : 0;
    const active = mode === "change" || mode === "huddle";
    const wave = (a: number, b: number) => (active ? ramp(a, b) : 0);
    const change = mode === "change" ? wave(0.42, 1.18) : 0;
    const reaction = mode === "change" ? this.reaction : "cuddle";
    const move = pose(reaction, active ? t : 0);
    const hug = move.hug;
    const squeeze = hug * (wave(0.44, 0.73) - wave(0.73, 1) + wave(1, 1.27) - wave(1.27, 1.63));
    const nuzzle = hug * Math.sin((t - 0.35) * 5);
    const jump = move.lift;
    const land = move.squat;
    const h = s + hug;
    const b = Math.sin(g * Math.PI * 0.8);
    const bt = g % 4.6;
    const blink = mode === "idle" ? smooth(bt, 4.3, 4.4) - smooth(bt, 4.4, 4.54) : 0;
    const { from, to } = this;
    const cloth = (l: number, k = change) => {
      const hue = from.h + (((to.h - from.h + 540) % 360) - 180) * k;
      const sat = from.s + (to.s - from.s) * k;
      return `hsl(${hue} ${sat}% ${l}%)`;
    };
    const K = this.k;
    const base = () => c.setTransform(1.3 * K, 0, 0, 1.3 * K, 300 * K, 332 * K);

    c.setTransform(1, 0, 0, 1, 0, 0);
    c.globalAlpha = 1;
    c.clearRect(0, 0, c.canvas.width, c.canvas.height); // transparent: the page supplies the backdrop
    base();
    const glow = this.look.glow;
    if (glow !== "off") {
      // aura in the dress colour, brighter when hopping, dimmer asleep
      c.save();
      c.globalCompositeOperation = "screen";
      c.globalAlpha = (0.56 + 0.11 * b + 0.22 * jump + 0.12 * squeeze) * (1 - 0.5 * s);
      // The canvas ends at y=206 in Buddy coordinates. Fade fully before the edge.
      const centreY = 8 - 30 * jump;
      const radius = 190;
      this.oval(0, centreY, radius, radius, this.light(0, centreY, radius, cloth(62), cloth(32), "transparent"));
      c.restore();
    }
    // ground glow in the dress colour
    c.save();
    c.translate(move.x, 141);
    c.scale(1 - 0.14 * jump, 0.18);
    c.globalAlpha = glow === "off" ? 0.12 : 0.68 - 0.32 * jump;
    this.oval(0, 0, 150, 150, this.light(0, 0, 150, cloth(40), "#071912aa", "#07191200"));
    c.restore();
    c.translate(move.x, 138 - jump * 38);
    c.scale(
      1 + 0.06 * h + 0.055 * land + 0.02 * squeeze,
      1 - 0.21 * h + 0.021 * b + 0.02 * jump - 0.065 * land - 0.035 * squeeze,
    );
    // feet
    for (const i of [-1, 1]) {
      c.save();
      c.translate(i * (26 - 10 * h + 10 * move.kick * i), -16 - 6 * h - 14 * Math.max(0, i * move.kick));
      c.rotate(-i * (0.1 + 0.4 * jump + 0.4 * h));
      this.oval(0, 0, 15, 21, this.light(-3, 9, 27, "#cce955", "#82bb27", "#427521"));
      c.restore();
    }
    // outfit
    const settle = mode === "change" ? wave(2.08, 2.3) - wave(2.3, 2.58) : 0;
    if (this.look.outfit === "petal") this.petalDress(cloth, change, h, jump, land, b, nuzzle, squeeze, settle);
    else this.costume(cloth, h, jump, land, b, nuzzle, settle, g);
    // head, hair, face
    c.save();
    c.translate(5 * nuzzle, -192 + 23 * h + 3 * squeeze);
    c.rotate(move.tilt + 0.16 * s + 0.027 * b + 0.08 * jump + 0.13 * nuzzle);
    const turn = move.turn + 5 * nuzzle + 3 * s;
    this.head(h, squeeze, jump, turn);
    this.drawHair(g, s, hug, jump, land);
    c.translate(turn, -3 * h - 3 * squeeze + 2 * jump);
    c.scale(1 - 0.035 * h, 1 - 0.04 * squeeze);
    this.face(Math.min(1, Math.max(blink, s * 1.45, hug * 1.4, jump * 2.5, move.smile)),
      Math.min(1, hug + jump + move.smile + move.wink), s, hug, move.wink, move.kiss,
      mode === "wake" ? ramp(.91, 1.16) - ramp(1.16, 1.56) : 0);
    c.restore();
    // leaf hands
    const greeting = mode === "wake" ? ramp(0.85, 1.3) - ramp(2.63, 3.18) : 0;
    for (const side of [-1, 1]) {
      const wag = greeting * (1.48 + 0.37 * Math.sin(12 * (t - 1.3) + side * 0.45));
      this.leafHand(side, h, jump, land, b, squeeze, nuzzle, g, wag + move.arms + side * move.alternate);
    }
    // collar in the outfit colour (hidden while curled up)
    c.save();
    c.translate(0, -115 + 25 * h);
    c.globalAlpha = Math.max(0, 1 - h);
    for (const side of [-1, 1]) {
      c.save();
      c.scale(side, 1);
      c.shadowColor = "#164f3940";
      c.shadowBlur = 5;
      c.shadowOffsetY = 3;
      this.path("M0 1 Q24 1 42 -7 C39 10 23 23 0 7Z", this.grad(c.createLinearGradient(0, -6, 0, 16), cloth(70), "#fffef1"));
      c.restore();
    }
    c.restore();
    // chest flower
    c.save();
    c.translate(0, -115 + 25 * h);
    c.rotate(0.11 * b + 0.45 * jump);
    for (let i = 0; i < 6; i++) {
      c.rotate(Math.PI / 3);
      this.oval(0, 10, 6.5, 9, this.light(0, 14, 13, "white", "#fffcd7", "#e7cc81"));
    }
    this.oval(0, 0, 7, 7, this.light(-2, -3, 10, "#fff5a3", "#ffcd42", "#e08a17"));
    c.restore();
    base();
    // Let the sprout unfold before the greeting pops up beside it.
    if (greeting > 0) {
      c.save();
      const pop = greeting + 0.12 * Math.sin(Math.PI * greeting);
      c.translate(-124, -166 + 3 * Math.sin(t * 5) + 14 * (1 - greeting));
      c.scale(pop, pop);
      c.globalAlpha = greeting;
      c.shadowColor = "#09241666";
      c.shadowBlur = 10 * K;
      c.shadowOffsetY = 4 * K;
      this.path("M-22 -29 H22 A29 29 0 0 1 51 0 Q51 17 37 24 Q38 35 46 42 Q26 41 17 29 H-22 A29 29 0 0 1 -22 -29Z", "#fffdf0");
      c.shadowColor = "transparent";
      c.fillStyle = "#20563b";
      c.font = "bold 35px system-ui, sans-serif";
      c.textAlign = "center";
      c.fillText("Hi!", 0, 12);
      c.restore();
    }
    // sleepy z's
    for (let i = 0; i < 3; i++) {
      const f = (g * 0.4 + i / 3) % 1;
      c.globalAlpha = s * Math.sin(Math.PI * f) ** 2;
      c.fillStyle = "#defbbf";
      c.font = "bold " + (15 + 14 * f) + "px system-ui";
      c.fillText("z", 93 + 32 * f + 6 * Math.sin(f * 6), -32 - 101 * f);
    }
    c.globalAlpha = 1;
    // Two little flurries, one for each squeeze. Keep the centre clear for the smile.
    if (active && reaction === "kiss") {
      const f = ramp(.91, 2.2);
      c.save();
      c.translate(11 + 120 * f, -21 - 128 * f);
      c.globalAlpha = ramp(.91, 1.15) - ramp(1.72, 2.2);
      c.scale(.6 + f * 1.55, .6 + f * 1.55);
      this.path("M0 10 C-24 -6 -8 -18 0 -8 C8 -18 24 -6 0 10", "#ff789d");
      this.oval(-6, -6, 2, 2, "#fff1e2");
      c.restore();
    }
    if (active && ["cuddle","shy","wink","sway"].includes(reaction)) for (let i = 0; i < 12; i++) {
      const side = i % 2 ? -1 : 1;
      const lane = Math.floor(i / 2) % 3;
      const start = 0.28 + (i % 6) * 0.061 + (i >= 6 ? 0.54 : 0);
      const f = (t - start) / (1.04 - lane * 0.045);
      if (f <= 0 || f >= 1) continue;
      const sway = Math.sin(f * Math.PI * 2 + i * 1.7);
      const size = (1.28 - lane * 0.26) * (0.65 + 0.45 * Math.sin(Math.PI * f));
      const colour = ["#ff789d", "#ffb5cd", "#ff9090"][i % 3];
      c.save();
      c.translate(side * (116 + lane * 27 + 15 * Math.sin(Math.PI * f) + 9 * sway),
        22 - f * (222 - lane * 26));
      c.rotate(side * (0.18 + 0.29 * sway));
      c.globalAlpha = smooth(f, 0, 0.16) * (1 - smooth(f, 0.65, 1));
      c.scale(size, size);
      c.shadowBlur = 12 * K;
      c.shadowColor = colour;
      this.path("M0 10 C-24 -6 -8 -18 0 -8 C8 -18 24 -6 0 10", colour);
      c.shadowBlur = 0;
      this.oval(-6, -6, 2, 2, "#fff1e2");
      c.restore();
    }
    // sparkles while the dress changes
    if (mode === "change" && (!sameDress(from, to) || reaction === "twinkle"))
      for (let i = 0; i < 9; i++) {
        const a = (i * Math.PI * 2) / 9 + 0.25 * jump;
        c.save();
        c.translate(Math.cos(a) * (124 + 45 * jump), 19 + 127 * Math.sin(a) - 28 * jump);
        const k = (wave(1.38, 1.93) - wave(2, 2.56)) * (0.76 + 0.24 * Math.cos(i + 8 * g));
        c.scale(k, k);
        c.shadowBlur = 14;
        c.shadowColor = cloth(78);
        this.path("M0 -12 Q1 -1 8 0 Q1 1 0 12 Q-1 1 -8 0 Q-1 -1 0 -12", "white");
        c.restore();
      }
    c.globalAlpha = 1;
  }

  // ---------------------------------------------------------------- helpers
  private oval(x: number, y: number, w: number, h: number, color: string | CanvasGradient) {
    const c = this.c;
    c.fillStyle = color;
    c.beginPath();
    c.ellipse(x, y, w, h, 0, 0, Math.PI * 2);
    c.fill();
  }
  private path(d: string, color: string | CanvasGradient) {
    this.c.fillStyle = color;
    this.c.fill(new Path2D(d));
  }
  private grad(g: CanvasGradient, ...colors: string[]) {
    colors.forEach((v, i) => g.addColorStop(i / (colors.length - 1), v));
    return g;
  }
  private light(x: number, y: number, r: number, ...colors: string[]) {
    return this.grad(this.c.createRadialGradient(x, y, 0, x, y, r), ...colors);
  }

  private leaf() {
    const c = this.c;
    this.path("M0 0 C12 -39 68 -47 108 -17 C85 16 34 27 0 0", this.grad(c.createLinearGradient(0, -35, 8, 16), "#ecff90", "#aad937", "#69ad29", "#30751c"));
    this.path("M0 0 Q48 -17 105 -17 Q50 -12 0 3", "#f7ffa688");
    for (const x of [24, 43, 62]) {
      c.save();
      c.translate(x, -x * 0.24);
      this.path("M0 0 Q3 -11 15 -18 Q5 -9 2 0 Q14 10 23 10 Q12 12 0 0", "#fcffba40");
      c.restore();
    }
  }

  private petalDress(
    cloth: (l: number, k?: number) => string,
    change: number, h: number, jump: number, land: number, b: number, nuzzle: number, squeeze: number, settle: number,
  ) {
    const c = this.c;
    c.save();
    c.translate(0, -126 + 15 * h);
    c.scale(1 + 0.08 * h + 0.12 * jump + 0.045 * land, 1 - 0.09 * h - 0.06 * jump + 0.035 * settle);
    // Both tiers share a neckline. Outer petals trail the centre as Buddy lands.
    for (const lower of [true, false]) {
      for (const i of [-2, 2, -1, 1, 0]) {
        c.save();
        const side = Math.abs(i);
        const flutter = side * (2 * b + 4 * settle + 3 * squeeze) + i * 3 * nuzzle;
        const x = i * (lower ? 34 : 37) + 3 * nuzzle;
        const y = (lower ? 97 : 75) - side * side * 5 + flutter - 3 * side * jump;
        const w = lower ? 31 : 34;
        const petal = new Path2D();
        petal.moveTo(i * 9, -8);
        petal.bezierCurveTo(i * 17 - w * 0.44, 17, x - w * 0.45, y - 22, x - w, y);
        petal.bezierCurveTo(x - w * 0.8, y + 31, x + w * 0.8, y + 31, x + w, y);
        petal.bezierCurveTo(x + w * 0.45, y - 22, i * 17 + w * 0.44, 17, i * 9, -8);
        petal.closePath();
        const k = Math.max(0, Math.min(1, change * 1.65 - (lower ? 0 : 0.32) - side * 0.14));
        const tone = (l: number) => cloth(l - (lower ? 10 : 0), k);
        c.shadowColor = "#193f3859";
        c.shadowBlur = 9;
        c.shadowOffsetY = 5;
        c.fillStyle = this.grad(c.createLinearGradient(0, 0, 0, y + 24), tone(43), tone(59), tone(72), tone(90));
        c.fill(petal);
        c.shadowColor = "transparent";
        c.clip(petal);
        const fold = c.createLinearGradient(x - w, y, x + w, y - ((x - i * 9) * 2 * w) / y);
        c.fillStyle = this.grad(fold, "#163f4533", "#ffffff16", "#ffffff62", "#ffffff0a", "#163f4538");
        c.fillRect(-130, -10, 260, 155);
        c.lineWidth = 4;
        c.strokeStyle = "#ffffed96";
        c.stroke(petal);
        c.beginPath();
        c.moveTo(i * 10, 5);
        c.quadraticCurveTo(x * 0.75, y * 0.7, x, y + 13);
        c.strokeStyle = "#fffffa52";
        c.lineWidth = 1.5;
        c.stroke();
        if (!lower)
          for (const j of [-1, 0, 1]) this.oval(x + j * 8, y + 12 - 3 * Math.abs(j), j ? 1.6 : 2.4, j ? 1.6 : 2.4, "#fffdeedf");
        c.restore();
      }
    }
    c.restore();
  }

  private costume(
    cloth: (l: number, k?: number) => string,
    h: number, jump: number, land: number, b: number, nuzzle: number, settle: number, g: number,
  ) {
    const c = this.c;
    c.save();
    c.translate(0, -121 + 17 * h);
    c.scale(1 + 0.1 * h + 0.13 * jump + 0.06 * land, 1 - 0.12 * h - 0.09 * jump + 0.04 * settle);
    c.transform(1, 0, 0.04 * b + 0.06 * nuzzle, 1, 0, 0);
    const satin = this.grad(c.createLinearGradient(-87, 0, 87, 0), ...[33, 56, 79, 61, 39].map((l) => cloth(l)));
    const outfit = this.look.outfit;
    if (outfit === "berry") {
      this.path("M-34 0 C-115 22 -90 109 0 111 C90 109 115 22 34 0Z", satin);
      for (let row = 0; row < 3; row++)
        for (let j = -2; j <= 2; j++) {
          const x = j * (row === 2 ? 20 : 26);
          this.oval(x, 47 + row * 23 - x * x * 0.002, 2.7, 5, "#fff4a5");
        }
      for (let i = -2; i <= 2; i++) {
        c.save();
        c.rotate(i * 0.52);
        c.scale(0.47, 0.52);
        c.rotate(1.72);
        this.leaf();
        c.restore();
      }
    } else if (outfit === "star") {
      this.path("M-28 0 Q-55 60 -110 87 Q0 140 110 87 Q55 60 28 0Z", this.grad(c.createLinearGradient(0, 0, 0, 118), cloth(25), cloth(45), cloth(31), cloth(72)));
      this.path("M-110 87 Q0 140 110 87 Q0 131 -110 87", "#ffefa4");
      for (let j = -3; j <= 3; j++) {
        c.save();
        c.translate(j * 25, 85 - j * j * 2.1);
        c.scale(1 + 0.18 * Math.sin(g * Math.PI + 2 * j), 1);
        if (this.look.glow !== "off") {
          c.shadowBlur = 13;
          c.shadowColor = "#fff3a8";
        }
        this.path("M0 -10 L2 -2 7 0 2 2 0 10 -2 2 -7 0 -2 -2Z", "#fffad9");
        c.restore();
      }
      this.path("M8 29 A17 17 0 1 0 17 54 A16 16 0 0 1 8 29", "#ffe697");
    } else {
      // ribbon tutu
      for (let tier = 2; tier >= 0; tier--) {
        c.save();
        c.translate(0, 37 + tier * 21);
        c.scale(0.72 + tier * 0.16, 1);
        c.shadowBlur = 6;
        c.shadowColor = "#18283959";
        this.path("M-45 -39 Q-73 -6 -105 9 Q-85 38 -61 23 Q-50 44 -23 29 Q0 50 23 29 Q50 44 61 23 Q85 38 105 9 Q73 -6 45 -39Z", satin);
        c.restore();
      }
      for (const side of [-1, 1]) {
        c.save();
        c.scale(side, 1);
        this.path("M0 33 L33 76 32 61 47 61 9 32Z", "#fff1ce");
        this.path("M0 31 C54 -4 58 59 0 36Z", "#fff9ed");
        c.restore();
      }
      this.oval(0, 34, 9, 9, cloth(42));
    }
    c.restore();
  }

  // Mitten-like leaf hands: the shoulder stays on the dress while the soft tip
  // folds over the chest in a cuddle and opens wide on a jump.
  private leafHand(side: number, h: number, jump: number, land: number, breath: number, squeeze: number, nuzzle: number, g: number, wag: number) {
    const c = this.c;
    const fold = Math.sin(Math.PI * h);
    const sway = Math.sin(1.2 * Math.PI * g + side * 0.55);
    const reach = 1 - 0.28 * fold + 0.04 * jump;
    const curl = 6 + 9 * h + 5 * squeeze - 12 * jump + 2 * sway;
    c.save();
    c.scale(side, 1);
    c.translate(55 + 20 * h, -119 + 23 * h - 8 * fold - 4 * squeeze);
    c.rotate(0.98 - wag + 2.13 * h - 1.57 * jump + 0.12 * land + 0.05 * breath + 0.04 * sway + side * (0.12 * h + 0.05 * nuzzle));
    c.scale(reach, 1 + 0.11 * h);
    const hand = new Path2D();
    hand.moveTo(-5, 0);
    hand.bezierCurveTo(3, -18, 31, -26, 53, -19);
    hand.bezierCurveTo(68, -31, 83, -22, 78, -10);
    hand.bezierCurveTo(100, -11, 101, 10 + curl, 80, 14 + curl);
    hand.bezierCurveTo(66, 17 + curl, 53, 15, 42, 14);
    hand.bezierCurveTo(23, 15, 3, 12, -5, 0);
    hand.closePath();
    c.shadowColor = "#1c431f55";
    c.shadowBlur = 9;
    c.shadowOffsetY = 5;
    c.fillStyle = this.grad(c.createLinearGradient(35, -25, 27, 22), "#d4f770", "#95d43a", "#63ad29", "#388326");
    c.fill(hand);
    c.shadowColor = "transparent";
    c.clip(hand);
    this.oval(78, curl, 30, 30, this.light(78, curl, 30, "#d3f96b", "#a5e34388", "#abeb4400"));
    c.strokeStyle = "#edffaf77";
    c.lineWidth = 3;
    c.stroke(hand);
    c.lineCap = "round";
    c.lineWidth = 2;
    c.beginPath();
    c.moveTo(2, 0);
    c.quadraticCurveTo(43, -9, 75, curl);
    c.stroke();
    c.stroke(new Path2D("M22 -2 Q30 -12 39 -14 M33 -2 Q42 7 50 8"));
    this.oval(83, curl - 4, 4, 2.5, "#f5ffcd9c");
    c.restore();
  }

  private blossom(x: number, y: number, size: number, pink: boolean) {
    const c = this.c;
    c.save();
    c.translate(x, y);
    c.scale(size, size);
    for (let i = 0; i < 5; i++) {
      c.rotate((Math.PI * 2) / 5);
      this.oval(0, -9, 7, 10, this.light(-2, -14, 14, "#fff", pink ? "#ffafc8" : "#fff6be", pink ? "#ec659c" : "#ffcf75"));
    }
    this.oval(0, 0, 7, 7, this.light(-2, -3, 10, "#fff5a3", "#ffcd42", "#e08a17"));
    c.restore();
  }

  private drawHair(g: number, s: number, hug: number, jump: number, land: number) {
    const c = this.c;
    const sway = Math.sin(1.2 * Math.PI * g);
    const bounce = 0.34 * land + 0.14 * jump + 0.18 * hug;
    c.save();
    c.translate(1, -78);
    const tilt = 0.08 * sway + bounce + 0.48 * s;
    const shoot = (x: number, y: number, angle: number, size: number, side = 1) => {
      c.save();
      c.translate(x, y);
      c.scale(side, 1);
      c.rotate(angle);
      c.scale(size, size);
      this.leaf();
      c.restore();
    };
    const style = this.look.hair;
    if (style === "single") {
      shoot(0, 0, -0.32 + tilt + 0.41 * s, 0.91);
    } else if (style === "curl") {
      c.save();
      c.rotate(tilt);
      c.strokeStyle = "#92cc3e";
      c.lineWidth = 6;
      c.lineCap = "round";
      c.stroke(new Path2D("M0 1 C-42 -54 39 -70 32 -34 C29 -17 8 -26 17 -36"));
      c.restore();
      shoot(0, 0, 0.1 + tilt, 0.53, -1);
    } else if (style === "flowers") {
      for (const side of [-1, 1]) shoot(42 * side, 12, 0.13 + tilt * 0.62, 0.46, side);
      for (const i of [-2, 2, -1, 1, 0]) this.blossom(i * 29, 4 * i * i + 2 * sway + 5 * hug, 1.15 - 0.14 * Math.abs(i), i % 2 === 0);
    } else if (style === "tails") {
      for (const side of [-1, 1]) {
        shoot(60 * side, 19, -0.45 + tilt, 0.58, side);
        shoot(60 * side, 19, 0.57 + tilt, 0.65, side);
        this.blossom(60 * side, 19, 0.66, true);
      }
    } else if (style === "tuft") {
      for (const [side, angle, size] of [[1, 0.36, 0.58], [-1, 0.14, 0.56], [1, -0.7, 0.51], [-1, -0.88, 0.36], [1, 1.03, 0.34]])
        shoot(0, 0, angle + tilt * 0.68, size, side);
    } else {
      // leafy fringe: two springy shoots behind, shorter tips in front
      for (const side of [-1, 1]) {
        c.save();
        c.scale(side, 1);
        c.rotate(side === 1 ? -0.39 + 0.87 * s + 0.074 * sway + bounce : -0.19 + 0.54 * s - 0.09 * sway + 0.65 * bounce);
        c.scale(side === 1 ? 0.82 : 0.55, side === 1 ? 0.86 : 0.63);
        this.leaf();
        c.restore();
      }
      const drift = 0.045 * Math.sin(1.2 * Math.PI * g - 0.6) + 0.14 * land;
      for (const [side, size, angle] of [[-1, 0.66, 0.68], [1, 0.71, 0.64], [-1, 0.48, 1.26]]) {
        c.save();
        c.scale(side, 1);
        c.rotate(angle + drift * side + 0.12 * s - 0.12 * jump);
        c.scale(size, 0.72);
        c.shadowColor = "#365e244a";
        c.shadowBlur = 6;
        c.shadowOffsetY = 5;
        this.path("M0 0 C18 -34 80 -33 107 -8 C87 -9 76 13 45 16 Q14 18 0 0", this.grad(c.createLinearGradient(0, -24, 0, 16), "#e2fc72", "#a0d937", "#559f2e"));
        c.shadowColor = "transparent";
        this.path("M4 0 Q52 -14 99 -9 Q56 -12 4 3", "#f6ffad80");
        c.restore();
      }
    }
    c.restore();
  }

  private head(tuck: number, squeeze: number, jump: number, turn: number) {
    const c = this.c;
    const lift = 6 * tuck + 4 * squeeze;
    const width = 96 + 3 * tuck + 2 * squeeze - 3 * jump;
    const chin = 81 - lift + 3 * jump;
    const temple = width - 11;
    const skin = new Path2D();
    skin.moveTo(0, -83);
    skin.bezierCurveTo(48, -83, temple - 13, -54 - lift * 0.5, temple, -18 - lift * 0.5);
    skin.bezierCurveTo(temple + 6, -1.4 - lift * 0.5, width, 5 - lift, width, 20 - lift);
    skin.bezierCurveTo(width, 57 - lift, 54, chin, turn, chin);
    skin.bezierCurveTo(-54, chin, -width, 57 - lift, -width, 20 - lift);
    skin.bezierCurveTo(-width, 5 - lift, -temple - 6, -1.4 - lift * 0.5, -temple, -18 - lift * 0.5);
    skin.bezierCurveTo(-temple + 13, -54 - lift * 0.5, -48, -83, 0, -83);
    skin.closePath();
    c.save();
    c.shadowBlur = this.look.glow === "off" ? 0 : 24;
    c.shadowColor = "#b5f45166";
    c.fillStyle = this.grad(c.createRadialGradient(-33, -42, 4, 0, 3, 99), "#faffc4", "#e8ff92", "#d5f773", "#b3db4b", "#82b639");
    c.fill(skin);
    c.shadowBlur = 0;
    c.clip(skin);
    c.fillStyle = this.grad(c.createLinearGradient(0, 20, 0, chin), "#ffdd8700", "#ffce771c", "#64902d75");
    c.fillRect(-110, 20, 220, 70);
    for (const side of [-1, 1]) {
      const x = side * (width - 26);
      const y = 27 - lift;
      this.oval(x, y, 40, 37, this.light(x, y, 39, "#fffab471", "#ffeca833", "#ffefad00"));
    }
    c.strokeStyle = "#f6ffba73";
    c.lineWidth = 4;
    c.stroke(skin);
    c.translate(-58, -38);
    c.rotate(-0.88);
    this.oval(0, 0, 23, 12, this.light(0, 0, 23, "#ffffffad", "#ffffff48", "#ffffff00"));
    this.oval(-25, 1, 3, 3, "#ffffff99");
    c.restore();
  }

  private face(blink: number, joy: number, s: number, hug: number, wink: number, kiss: number, hi: number) {
    const c = this.c;
    for (const i of [-1, 1]) {
      c.save();
      const closed = i === 1 ? Math.max(blink, wink) : blink;
      c.translate(i * 39, 14);
      this.oval(i * 16, 18, 24, 15, this.light(i * 16, 18, 22, "#ff886dcc", "#ff98775c", "#ff917300"));
      c.globalAlpha = hug;
      this.oval(i * 16, 17, 27, 17, this.light(i * 16, 17, 27, "#ff7195cf", "#ff859700"));
      c.globalAlpha = 1;
      for (const j of [-1, 0, 1]) this.oval(i * 16 + j * 4, 18, 1, 2.3, "#ffeed790");
      c.scale(1, 1 - 0.99 * closed);
      c.globalAlpha = 1 - closed ** 4;
      this.oval(0, 0, 10.5, 12.8, this.grad(c.createLinearGradient(0, -9, 0, 13), "#201824", "#392521", "#99612a"));
      this.oval(0, -1, 8.6, 10, "#24191c");
      this.oval(-3, -5, 3.9, 4, "white");
      this.oval(4, 4, 1.9, 2, "#fff6d4");
      c.restore();
      c.save();
      c.translate(i * 39, 14);
      c.globalAlpha = closed;
      c.lineCap = "round";
      c.strokeStyle = "#392519";
      c.lineWidth = 3.8;
      c.beginPath();
      c.moveTo(-10, 0);
      c.quadraticCurveTo(0, closed * (11 - 23 * joy), 10, 0);
      c.stroke();
      c.restore();
    }
    const cue = this.mouthCue?.();
    if (cue || hi > 0) {
      const open = cue?.open ?? hi;
      const vowel = cue?.vowel ?? "i";
      const rounded = vowel === "o" || vowel === "u";
      const wide = /[iey]/.test(vowel);
      const width = 9 + open * (rounded ? -2.5 : wide ? 5 : 2);
      const height = 1.6 + open * (wide ? 5 : 8);
      c.save();
      c.translate(0, 27 + open * 2);
      c.scale(width, height);
      const lips = new Path2D(rounded
        ? "M-1 0 C-1 -1.2 1 -1.2 1 0 C1 1.35 -1 1.35 -1 0"
        : "M-1 -.45 Q0 -.15 1 -.45 C1 1.5 -1 1.5 -1 -.45");
      c.fillStyle = "#582632";
      c.fill(lips);
      c.clip(lips);
      this.oval(0, .96, .82, .56, "#ff948b");
      c.restore();
      return;
    }
    c.save();
    c.translate(0, 27);
    c.scale(1 - 0.65 * s - 0.65 * kiss, 1 - 0.48 * s + 0.22 * joy);
    c.globalAlpha = 1 - hug;
    this.path("M-10 -3 Q0 0 10 -3 C11 12 -10 12 -10 -3", "#64352b");
    this.path("M-7 4 Q0 -1 7 4 Q0 12 -7 4", "#ff9181");
    c.restore();
    c.save();
    c.globalAlpha = hug;
    c.lineCap = "round";
    c.strokeStyle = "#633729";
    c.lineWidth = 3;
    c.stroke(new Path2D("M-9 27 Q-5 34 0 27 Q5 34 9 27"));
    c.restore();
  }
}
