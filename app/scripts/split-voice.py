"""Cut one ElevenLabs recording of all phrases into Buddy's voice clips.

How the clips are made:
  1. In ElevenLabs (website or the ElevenLabs MCP), generate speech with the "Plant Buddy"
     voice for every phrase of src/reactions.ts, in order, separated by " ... ".
  2. Download the mp3 and run:  python scripts/split-voice.py <recording.mp3>
It cuts at the longest pauses (one fewer than the number of phrases) and writes
public/voice/<hash>.mp3 plus public/voice/index.json. Needs ffmpeg on the PATH.
"""
import hashlib, json, os, re, subprocess, sys

APP = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
OUT = os.path.join(APP, "public", "voice")
VOICE_ID, MODEL = "XSn6hc3jcEdF7ht3WdoJ", "eleven_v4"

def phrases():
    src = open(os.path.join(APP, "src", "reactions.ts"), encoding="utf-8").read()
    block = re.search(r"export const phrases\s*=\s*\[([\s\S]*?)\]", src).group(1)
    return [json.loads('"%s"' % m) for m in re.findall(r'"((?:[^"\\]|\\.)*)"', block)]

def main(rec):
    lines = phrases()
    log = subprocess.run(["ffmpeg", "-hide_banner", "-i", rec, "-af", "silencedetect=noise=-40dB:d=0.18", "-f", "null", "-"],
                         capture_output=True, text=True).stderr
    h, m, s = re.search(r"Duration: (\d+):(\d+):([\d.]+)", log).groups()
    total = int(h) * 3600 + int(m) * 60 + float(s)
    starts = [float(x) for x in re.findall(r"silence_start: ([\d.]+)", log)]
    ends = [(float(a), float(b)) for a, b in re.findall(r"silence_end: ([\d.]+) \| silence_duration: ([\d.]+)", log)]
    pauses = [(a, e, d) for a, (e, d) in zip(starts, ends)]
    inner = [p for p in pauses if p[0] > 0.05 and p[1] < total - 0.05]
    if len(inner) < len(lines) - 1:
        sys.exit(f"Found only {len(inner)} pauses for {len(lines)} phrases: is the recording complete?")
    cuts = sorted(sorted(inner, key=lambda p: -p[2])[: len(lines) - 1])
    kept = max((p[2] for p in inner if p not in cuts), default=0)
    print(f"shortest cut pause {min(c[2] for c in cuts):.2f}s, longest pause kept inside a phrase {kept:.2f}s")
    head = next((p[1] for p in pauses if p[0] <= 0.05), 0.0)
    tail = next((p[0] for p in pauses if p[1] >= total - 0.05), total)
    bounds = [head] + [x for c in cuts for x in (c[0], c[1])] + [tail]
    os.makedirs(OUT, exist_ok=True)
    index = {}
    for i, text in enumerate(lines):
        a, b = max(0, bounds[2 * i] - 0.05), bounds[2 * i + 1] + 0.15
        name = hashlib.sha1(text.encode()).hexdigest()[:12] + ".mp3"
        index[text] = name
        subprocess.run(["ffmpeg", "-hide_banner", "-loglevel", "error", "-y", "-ss", f"{a:.3f}", "-to", f"{b:.3f}", "-i", rec,
                        "-ac", "1", "-b:a", "64k", "-af", f"afade=t=out:st={b - a - 0.08:.3f}:d=0.08", os.path.join(OUT, name)], check=True)
        print(f"{b - a:5.2f}s  {text}")
    # Keep extra clips that aren't phrases (e.g. the wake-up "Hi!"), recorded separately
    old = os.path.join(OUT, "index.json")
    if os.path.exists(old):
        for text, name in json.load(open(old, encoding="utf-8")).get("clips", {}).items():
            if text not in index and os.path.exists(os.path.join(OUT, name)):
                index[text] = name
    with open(os.path.join(OUT, "index.json"), "w", encoding="utf-8") as f:
        json.dump({"voice": VOICE_ID, "model": MODEL, "clips": index}, f, ensure_ascii=False, indent=1)
    print(f"{len(lines)} clips in public/voice/. Listen to a few before publishing.")

if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    main(sys.argv[1])
