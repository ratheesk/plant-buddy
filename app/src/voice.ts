// Buddy's voice: cute babble synthesised live with Web Audio. One short pitched blip
// per syllable, coloured by its vowel, so each phrase in the speech bubble "sounds" like
// itself without real words. No audio files, no network, works offline.

const STORE_KEY = "pb-voice";

// Rough vowel formants (Hz), scaled up for a small voice
const VOWELS: Record<string, [number, number]> = {
  a: [1100, 1700], e: [700, 2500], i: [450, 2900], o: [700, 1100], u: [500, 1000], y: [450, 2700],
};

/** Splits text into syllable-ish chunks: each vowel group starts a new blip. */
export function syllables(text: string): { vowel: string; pause: number }[] {
  const out: { vowel: string; pause: number }[] = [];
  for (const word of text.toLowerCase().split(/\s+/)) {
    // A leading "y" before a vowel is a consonant ("you", "yay")
    const groups = (word.replace(/^y(?=[aeiou])/, "").match(/[aeiouy]+/g) ?? []).map((g) =>
      /^(ou|oo|ew)/.test(g) ? "u" : /^(ea|ee|ie)/.test(g) ? "i" : g,
    );
    // Silent trailing "e" ("smile", "love") doesn't get its own blip
    if (groups.length > 1 && /[^aeiouy]e$/.test(word.replace(/[^a-z]/g, ""))) groups.pop();
    groups.forEach((g) => out.push({ vowel: g[0], pause: 0 }));
    if (out.length) out[out.length - 1].pause = /[,.!?…]$/.test(word) ? 0.16 : 0.05;
  }
  return out;
}

class BuddyVoice {
  private ctx: AudioContext | null = null;
  private busyUntil = 0;
  enabled = localStorage.getItem(STORE_KEY) !== "off";

  /** Browsers only allow sound after a tap or key press: call from such a handler. */
  unlock() {
    if (!this.enabled) return;
    if (!this.ctx) {
      const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
    }
    if (this.ctx.state === "suspended") void this.ctx.resume();
  }

  setEnabled(on: boolean) {
    this.enabled = on;
    localStorage.setItem(STORE_KEY, on ? "on" : "off");
    if (on) this.unlock();
    else void this.ctx?.suspend();
  }

  /** Babble a phrase. Silently does nothing until the page has been tapped once. */
  speak(text: string) {
    const ctx = this.ctx;
    if (!this.enabled || !ctx || ctx.state !== "running" || document.hidden) return;
    const parts = syllables(text);
    if (!parts.length) return;

    const question = text.trim().endsWith("?");
    const excited = text.trim().endsWith("!");
    const base = 520 * 2 ** ((Math.random() - 0.5) / 6);       // a small, high voice; slightly different each time
    const step = excited ? 0.085 : 0.1;
    let t = Math.max(ctx.currentTime + 0.02, this.busyUntil);

    const out = ctx.createGain();
    out.gain.value = 0.22;
    out.connect(ctx.destination);

    parts.forEach((p, i) => {
      const last = i === parts.length - 1;
      // Melody: gentle wobble, rising at the end of a question, a happy lift on "!"
      let f = base * 2 ** ((Math.sin(i * 1.7) * 2 + (Math.random() - 0.5) * 2) / 12);
      if (last && question) f *= 1.35;
      if (last && excited) f *= 1.18;
      const len = last ? step * 1.6 : step * 0.85;
      this.blip(ctx, out, t, f, len, VOWELS[p.vowel] ?? VOWELS.a, last && question);
      t += step + p.pause;
    });
    this.busyUntil = t;
    setTimeout(() => out.disconnect(), (t - ctx.currentTime + 0.5) * 1000);
  }

  private blip(ctx: AudioContext, out: AudioNode, t: number, f: number, len: number, [f1, f2]: [number, number], rise: boolean) {
    const osc = ctx.createOscillator();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(f * 0.94, t);
    osc.frequency.linearRampToValueAtTime(rise ? f * 1.25 : f, t + len * 0.7);   // little scoop up, cute
    const env = ctx.createGain();
    env.gain.setValueAtTime(0, t);
    env.gain.linearRampToValueAtTime(1, t + 0.012);
    env.gain.exponentialRampToValueAtTime(0.001, t + len);
    // Two band-pass "mouth" filters give the vowel its colour
    for (const [freq, gain] of [[f1 * 1.2, 1], [f2 * 1.2, 0.6]] as const) {
      const bp = ctx.createBiquadFilter();
      bp.type = "bandpass";
      bp.frequency.value = freq;
      bp.Q.value = 4;
      const g = ctx.createGain();
      g.gain.value = gain;
      osc.connect(bp).connect(g).connect(env);
    }
    const dry = ctx.createGain();     // some of the plain tone too, so it stays soft and round
    dry.gain.value = 0.45;
    osc.connect(dry).connect(env);
    env.connect(out);
    osc.start(t);
    osc.stop(t + len + 0.02);
  }
}

export const voice = new BuddyVoice();
