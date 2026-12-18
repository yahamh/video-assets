import type { Timed } from "./Frame";

// One story (or lesson) = an ordered list of lines. Each line is one stretch of voice, its captions, and one scene.
export type SceneSpec = { kind: string; [param: string]: unknown };
export type Sfx = { at: number; name: string; vol?: number };

export type Line = {
  text: string; // the caption
  say?: string; // what the voice reads, when it differs from the caption (numbers spelled out, for example)
  audio?: string; // public/ path of this line's voice
  seconds?: number; // length of that voice, filled in by the voice step
  pad?: number; // silence after the voice, filled in by the voice step (0 when the next line was read in the same breath)
  words?: Timed[]; // when each caption word is said, filled in by the voice step when it can tell
  hold?: number; // extra seconds on this scene after the line is read
  key?: string[]; // education format: the word(s) of the caption that get the one yellow box ("diamond", "flat bottom")
  box?: string[]; // education format: more words or phrases to box (numbers written as words); digits are always boxed
  sfx?: Sfx[]; // extra sound effects, seconds from the line's start
  scene: SceneSpec;
};

export type Story = {
  id: string;
  series?: string; // "lesson" for the render lessons (lessons/), left out for the jewelry stories
  number: number;
  title: string;
  format?: string; // "edu": the education look (src/Edu.tsx): full-frame pictures, big word-by-word captions, no card, no end card
  style?: string; // "paper" (src/paper, ali 30 Oct 2026, every story from 014 on), "lowpoly" (src/lp, 007 to 013); left out, the drawn look; "jewelbox", "deco" or "gouache" from story 310
  theme?: string; // paper look only (src/paper/themes.tsx, ali 3 Nov 2026): cream (the default), midnight, blueprint, riso, oldprint, sunset or watercolor
  piece?: Record<string, unknown>; // the three new looks (jewelbox, deco, gouache; stories 310 on): the story's hero piece (src/styles/newlook.tsx, PieceDef)
  plate?: string; // paper look: the story's name in italics under the plate header ("Crater of Diamonds")
  lines: Line[];
  music?: string;
  // The key and chords of the music, set by scripts/render.mjs (from scripts/tones.py), so the caption notes, the bells and
  // the shimmer are notes of the chord that is playing. Left out for the old dark and low-poly stories.
  tonal?: { dir: string; style: string; cap: string; bar: number; beats: number; bpm: number; key: number; mode: string; prog: number[][]; roots: number[] };
  hook?: { text: string; gold?: string[] }; // big words on the first frame, shown while the first line is read
  end?: { line?: string; handle?: string };
  post?: { caption: string; hashtags: string[] };
  sources: string[];
};

const READ_WPS = 3.4; // about how fast voice A reads
export const PAD_S = 0.25;
export const END_S = 2.0;
export const EDU_END_S = 0.5; // the education format has no end card: the last picture stays this long after the last line

export const speakSeconds = (l: Line) => l.seconds ?? (l.say ?? l.text).split(/\s+/).length / READ_WPS;
export const lineSeconds = (l: Line) => speakSeconds(l) + (l.pad ?? PAD_S) + (l.hold ?? 0);

export type Slot = { line: Line; start: number; len: number };

export const timeline = (story: Story) => {
  let at = 0;
  const edu = story.format === "edu";
  const slots: Slot[] = story.lines.map((line, i) => {
    // edu: the last picture carries on for EDU_END_S after its line, so the video ends on it
    const len = lineSeconds(line) + (edu && i === story.lines.length - 1 ? EDU_END_S : 0);
    const slot = { line, start: at, len };
    at += len;
    return slot;
  });
  return { slots, endStart: at, total: edu ? at : at + END_S };
};
