export const reactions = [
  "cuddle", "leap", "giggle", "wink", "dance", "kiss", "bow", "wave",
  "bounce", "shy", "stretch", "twinkle", "skip", "flap", "nod", "sway",
] as const;
type Reaction = typeof reactions[number];

// Draw without replacement, including across the boundary between two rounds.
export class ReactionBag {
  private remaining: Reaction[] = [];
  private last?: Reaction;

  next(): Reaction {
    if (!this.remaining.length) this.remaining = [...reactions];
    const pool = this.remaining.filter(item => item !== this.last);
    const pick = pool[Math.floor(Math.random() * pool.length)];
    this.remaining.splice(this.remaining.indexOf(pick), 1);
    this.last = pick;
    return pick;
  }
}

export function pose(name: Reaction, t: number) {
  const ease = (start: number, end: number) => {
    const x = Math.max(0, Math.min(1, (t - start) / (end - start)));
    return x * x * (3 - 2 * x);
  };
  const hold = ease(0, .42) - ease(1.78, 2.32);
  const beat = (rate: number) => hold * Math.sin(rate * t);
  const hop = (start: number, end: number) => {
    const f = ease(start, end);
    return 4 * f * (1 - f);
  };
  let x = 0, tilt = 0, squat = 0, lift = 0, arms = 0, alternate = 0;
  let smile = 0, wink = 0, hug = 0, turn = 0, kick = 0, kiss = 0;
  switch (name) {
    case "cuddle":
      hug = ease(0, .55) - ease(1.48, 1.95);
      break;
    case "leap":
      squat = hop(.05, .55) + .7 * hop(1.37, 1.82);
      lift = hop(.45, 1.48);
      break;
    case "giggle":
      smile = hold; squat = Math.abs(beat(11)); tilt = .09 * beat(11); arms = -1.1 * hold;
      break;
    case "wink":
      wink = ease(.3, .55) - ease(1.26, 1.55);
      tilt = .22 * hold; arms = alternate = .82 * hold;
      break;
    case "dance":
      x = 27 * beat(7); kick = beat(7); alternate = .83 * beat(7);
      arms = .88 * hold; tilt = -.16 * beat(7); squat = .5 * Math.abs(beat(7));
      break;
    case "kiss":
      kiss = ease(.16, .46) - ease(1, 1.35);
      smile = kiss; tilt = -.14 * hold; arms = -1.95 * kiss + .78 * hop(1, 1.9);
      break;
    case "bow":
      squat = 1.7 * hold; arms = -1.74 * hold; smile = hold; tilt = -.09 * hold;
      break;
    case "wave":
      arms = .75 * hold + .21 * beat(14); alternate = -arms; tilt = -.12 * hold;
      break;
    case "bounce":
      lift = .46 * hop(.1, .77) + .69 * hop(.77, 1.44) + .88 * hop(1.44, 2.16);
      squat = .7 * (hop(.62, .9) + hop(1.29, 1.56) + hop(2, 2.33));
      break;
    case "shy":
      hug = .87 * hold; tilt = .21 * hold; turn = -13 * hold;
      wink = .8 * hop(.38, 1.25);
      break;
    case "stretch":
      arms = 1.73 * hold; squat = -.57 * hold; tilt = .16 * beat(3); smile = hold;
      break;
    case "twinkle":
      arms = 1.12 * hold; tilt = .13 * beat(5); turn = 10 * beat(5);
      break;
    case "skip":
      x = 37 * beat(4.6); kick = beat(4.6);
      lift = .62 * (hop(0, .7) + hop(.7, 1.4) + hop(1.4, 2.1));
      tilt = .18 * beat(4.6);
      break;
    case "flap":
      lift = .48 * hold; arms = .27 * hold + .54 * beat(17); kick = .6 * beat(10);
      break;
    case "nod":
      squat = .75 * (hop(.13, .92) + hop(.98, 1.77)); smile = squat; tilt = .12 * beat(4);
      break;
    case "sway":
      tilt = .28 * beat(4); x = 13 * beat(4); arms = .64 * hold; alternate = .6 * beat(4);
      break;
  }
  return { x, tilt, squat, lift, arms, alternate, smile, wink, hug, turn, kick, kiss };
}
