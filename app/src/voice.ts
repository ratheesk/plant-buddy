// Buddy's voice. Three modes:
// - "voice":  recorded clips of each phrase (ElevenLabs voice "Plant Buddy", in public/voice/,
//             precached for offline use). A phrase without a ready clip falls back to babble.
// - "babble": cute babble synthesised live with Web Audio. One short pitched blip per
//             syllable, coloured by its vowel. No audio files.
// - "off":    silent; the mouth still moves to the syllables.

const STORE_KEY = "pb-voice";
export type VoiceMode = "voice" | "babble" | "off";
const storedMode = (): VoiceMode => {
  const v = localStorage.getItem(STORE_KEY);
  return v === "off" || v === "babble" ? v : "voice";
};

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
  private output?: GainNode;
  private cues: { vowel: string; start: number; end: number }[] = [];
  private clock = () => performance.now() / 1000;
  private source?: AudioBufferSourceNode;
  private clipIndex?: Promise<Record<string, string>>;
  private clips = new Map<string, AudioBuffer>();
  mode: VoiceMode = storedMode();
  /** Called when sound becomes allowed or blocked (the audio context starts or stops running). */
  onUnlockChange?: () => void;
  get enabled() { return this.mode !== "off"; }
  /** True once the browser lets Buddy make sound (after a tap on the page). */
  get unlocked() { return this.ctx?.state === "running"; }

  /** Browsers only allow sound after a tap or key press: call from such a handler. */
  unlock() {
    if (!this.enabled) return;
    if (!this.ctx) {
      const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.ctx.onstatechange = () => this.onUnlockChange?.();
    }
    if (this.ctx.state === "suspended") void this.ctx.resume();
    if (this.mode === "voice") this.loadClips();
  }

  setMode(mode: VoiceMode) {
    this.mode = mode;
    localStorage.setItem(STORE_KEY, mode);
    if (mode !== "off") this.unlock();
    else {
      this.stop();
      void this.ctx?.suspend();
    }
  }

  // Fetch and decode every clip once (about 0.7 MB); the service worker caches the files.
  private loadClips() {
    const ctx = this.ctx;
    if (this.clipIndex || !ctx) return;
    const base = `${import.meta.env.BASE_URL}voice/`;
    this.clipIndex = fetch(`${base}index.json`)
      .then((r) => (r.ok ? r.json() : { clips: {} }))
      .then((j: { clips?: Record<string, string> }) => j.clips ?? {})
      .catch(() => ({}));
    void this.clipIndex.then(async (index) => {
      for (const [text, file] of Object.entries(index)) {
        try {
          const data = await (await fetch(base + file)).arrayBuffer();
          this.clips.set(text, await ctx.decodeAudioData(data));
        } catch {
          /* offline before the first visit, or a bad file: babble covers it */
        }
      }
    });
  }

  stop() {
    try { this.source?.stop(); } catch { /* already stopped */ }
    this.source = undefined;
    this.output?.disconnect();
    this.output = undefined;
    this.cues = [];
  }

  // Sample on each canvas frame so dropped frames never accumulate timing drift.
  mouth() {
    if (!this.cues.length) return;
    const now = this.clock();
    const cue = this.cues.find(c => now < c.end);
    if (!cue) {
      this.cues = [];
      return;
    }
    if (now < cue.start - 0.03) return { vowel: "", open: 0 };
    const attack = (now - cue.start + 0.03) / 0.05;
    const release = (cue.end - now) / (cue.end - cue.start - 0.02);
    return { vowel: cue.vowel, open: Math.sin(Math.min(1, attack, release) * Math.PI / 2) };
  }

  /** A new bubble replaces the previous phrase, including any pending syllables. */
  speak(text: string) {
    this.stop();
    if (document.hidden) return;
    const ctx = this.enabled && this.ctx?.state === "running" ? this.ctx : null;
    this.clock = ctx ? () => ctx.currentTime : () => performance.now() / 1000;
    const parts = syllables(text);
    if (!parts.length) return;

    const clip = this.mode === "voice" ? this.clips.get(text) : undefined;
    if (ctx && clip) return this.playClip(ctx, clip, parts);

    const question = text.trim().endsWith("?");
    const excited = text.trim().endsWith("!");
    const base = 520 * 2 ** ((Math.random() - 0.5) / 6);       // a small, high voice; slightly different each time
    const step = excited ? 0.085 : 0.1;
    // Give the bubble time to pop in and the first animation frame time to render.
    let t = this.clock() + 0.2;

    const out = this.output = ctx?.createGain();
    if (ctx && out) {
      out.gain.value = 0.22;
      out.connect(ctx.destination);
    }

    parts.forEach((p, i) => {
      const last = i === parts.length - 1;
      // Melody: gentle wobble, rising at the end of a question, a happy lift on "!"
      let f = base * 2 ** ((Math.sin(i * 1.7) * 2 + (Math.random() - 0.5) * 2) / 12);
      if (last && question) f *= 1.35;
      if (last && excited) f *= 1.18;
      const len = last ? step * 1.6 : step * 0.85;
      this.cues.push({ vowel: p.vowel, start: t, end: t + len });
      if (ctx && out) this.blip(ctx, out, t, f, len, VOWELS[p.vowel] ?? VOWELS.a, last && question);
      t += step + p.pause;
    });
  }

  // Plays a recorded phrase; the mouth follows its syllables spread over the spoken part.
  private playClip(ctx: AudioContext, clip: AudioBuffer, parts: { vowel: string }[]) {
    const t = ctx.currentTime + 0.2;
    const out = (this.output = ctx.createGain());
    out.gain.value = 0.9;
    out.connect(ctx.destination);
    const src = (this.source = ctx.createBufferSource());
    src.buffer = clip;
    src.connect(out);
    src.start(t);
    const spoken = Math.max(0.3, clip.duration - 0.25);   // the clips end with a short tail
    const step = spoken / parts.length;
    parts.forEach((p, i) => this.cues.push({ vowel: p.vowel, start: t + 0.05 + i * step, end: t + 0.05 + (i + 0.8) * step }));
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
