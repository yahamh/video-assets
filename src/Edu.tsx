import React, { useEffect, useState } from "react";
import { continueRender, delayRender, spring } from "remotion";
import { FPS, SANS } from "./look";
import { Timed } from "./Frame";

// The education format (lessons with "format": "edu", from lesson 063): full-frame pictures, no card, and captions in the
// style of the explainer Shorts we studied: bold white words in the bottom third that come up one by one with the voice, two
// lines at most, one yellow box on the key word of each phrase, and a box on every number.

export const EDU_YELLOW = "#FFC83D";
export const EDU_INK = "#16110a";
export const EDU_NAVY = "#0b1a33";
export const EDU_MUSIC = 0.631; // the music is 4 dB under the lessons' level

// How wide a text is, near enough to size a box around it (Inter Black: capitals and digits are wide, "." and spaces narrow).
export const textWidth = (s: string, size: number) =>
  size * [...s].reduce((w, c) => w + (/[A-Z]/.test(c) ? 0.74 : /\d/.test(c) ? 0.66 : c === " " ? 0.3 : /[.,'°:;]/.test(c) ? 0.34 : /[a-z]/.test(c) ? 0.62 : 0.55), 0);

const norm = (w: string) => w.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
const PUNCT = /[.,:;?!]$/;
const JOIN = new Set(["a", "an", "the", "of", "to", "in", "on", "at", "by", "for", "with", "and", "or", "but", "so", "is", "are", "its", "that", "this"]);

// Which words are boxed: the line's `key` entries and `box` entries (each a word or a few words in a row, matched without
// caring about capitals or punctuation, first match only) and every word with a digit in it. Words that share a box share a
// number; -1 is no box.
export const boxGroups = (words: Timed[], key: string[] = [], extra: string[] = []): number[] => {
  const norms = words.map((x) => norm(x.w));
  const group = words.map(() => -1);
  let g = 0;
  for (const entry of [...key, ...extra]) {
    const seq = String(entry).split(/\s+/).map(norm).filter(Boolean);
    if (!seq.length) continue;
    for (let i = 0; i + seq.length <= norms.length; i++) {
      if (seq.every((s, j) => norms[i + j] === s && group[i + j] < 0)) {
        seq.forEach((_, j) => (group[i + j] = g));
        g++;
        break;
      }
    }
  }
  words.forEach((x, i) => {
    if (group[i] < 0 && /\d/.test(x.w)) group[i] = g++;
  });
  return group;
};

// The line cut into phrases of two lines at most (about 30 letters), shown one after the other. A phrase ends at a comma or a
// full stop, or when the next word would not fit; a box never splits, and a small joining word ("the", "and") is not left
// hanging at the end of a phrase. Gives the word numbers of each phrase.
export const phrases = (words: Timed[], group: number[], maxChars = 30): number[][] => {
  const atoms: number[][] = [];
  words.forEach((_, i) => {
    const last = atoms[atoms.length - 1];
    if (last && group[i] >= 0 && group[last[last.length - 1]] === group[i]) last.push(i);
    else atoms.push([i]);
  });
  const chars = (list: number[][]) => list.reduce((n, a) => n + (n ? 1 : 0) + a.map((i) => words[i].w).join(" ").length, 0);
  const out: number[][] = [];
  let cur: number[][] = [];
  const close = () => {
    if (cur.length) out.push(cur.flat());
    cur = [];
  };
  for (const a of atoms) {
    if (cur.length && chars([...cur, a]) > maxChars) {
      const tail: number[][] = [];
      while (cur.length > 1 && cur[cur.length - 1].length === 1 && JOIN.has(norm(words[cur[cur.length - 1][0]].w)) && !PUNCT.test(words[cur[cur.length - 1][0]].w)) tail.unshift(cur.pop()!);
      close();
      cur = tail;
    }
    cur.push(a);
    if (PUNCT.test(words[a[a.length - 1]].w)) close();
  }
  close();
  return out;
};

const FONT = 76;

// One word: it holds its place before it is said (so the phrase never reflows), then pops up with a small overshoot.
// A word comes up in about 3 frames: it fades in as it rises a little (never a half-size, half-faded word sitting beside full ones).
// Inside a yellow box the words only fade in (the box does the popping), so a box never shows its words at different heights.
const POP = { damping: 16, stiffness: 520, mass: 0.4 };
const Word: React.FC<{ text: string; at: number; t: number; ink?: boolean }> = ({ text, at, t, ink }) => {
  const dt = t - at;
  const k = dt < 0 ? 0 : spring({ frame: dt * FPS, fps: FPS, config: POP });
  return (
    <span
      style={{
        display: "inline-block",
        opacity: dt < 0 ? 0 : Math.min(1, dt / 0.04),
        transform: ink ? undefined : `translateY(${(1 - k) * 12}px) scale(${0.88 + 0.12 * k})`,
        color: ink ? EDU_INK : "#ffffff",
        textShadow: ink ? "none" : OUTLINE,
      }}
    >
      {text}
    </span>
  );
};

// A dark edge round white letters so they read on bright 3D footage, and a soft shadow under it.
const OUTLINE = [
  ...[0, 45, 90, 135, 180, 225, 270, 315].map((a) => `${(Math.cos((a * Math.PI) / 180) * 5).toFixed(1)}px ${(Math.sin((a * Math.PI) / 180) * 5).toFixed(1)}px 0 rgba(8,10,20,0.94)`),
  "0 6px 18px rgba(0,0,0,0.6)",
  "0 0 34px rgba(0,0,0,0.45)",
].join(", ");

// The captions of one line: its words appear in time with the voice (`words` holds when each is said), a phrase at a time.
// `lead` is for the first line of the video: its first word is already up on the very first frame (the hook picture has its words).
// A yellow box grows with the words it holds: each boxed word brings its own part of the box, so a box is never drawn before
// its word is said, and never wider than the words that are showing.
export const EduCaptions: React.FC<{ words: Timed[]; keys?: string[]; box?: string[]; t: number; lead?: boolean }> = ({ words, keys, box, t, lead }) => {
  const group = boxGroups(words, keys, box);
  const list = phrases(words, group);
  const at = (i: number) => (lead && i === 0 ? -0.2 : words[i].a);
  let now = lead ? 0 : -1;
  list.forEach((p, i) => {
    if (t >= at(p[0]) - 0.03) now = i;
  });
  if (now < 0) return null;
  const p = list[now];
  // the words of the phrase, the ones that share a box together
  const parts: number[][] = [];
  p.forEach((i) => {
    const last = parts[parts.length - 1];
    if (last && group[i] >= 0 && group[last[0]] === group[i]) last.push(i);
    else parts.push([i]);
  });
  return (
    <div style={{ position: "absolute", left: 70, width: 940, top: 1262, height: 280, display: "flex", alignItems: "center", justifyContent: "center" }}>
      <div style={{ fontFamily: SANS, fontWeight: 900, fontSize: FONT, lineHeight: 1.2, letterSpacing: -0.5, textAlign: "center", textWrap: "balance" as never }}>
        {parts.map((part, n) => {
          const space = n > 0 ? " " : "";
          if (group[part[0]] < 0) {
            const i = part[0];
            return (
              <React.Fragment key={i}>
                {space}
                <Word text={words[i].w} at={at(i)} t={t} />
              </React.Fragment>
            );
          }
          const m = part.length;
          return (
            <React.Fragment key={part[0]}>
              {space}
              <span style={{ display: "inline-block", whiteSpace: "nowrap", margin: "0 0.02em" }}>
                {part.map((i, j) => {
                  const dt = t - at(i);
                  const k = dt < 0 ? 0 : spring({ frame: dt * FPS, fps: FPS, config: { damping: 12, stiffness: 560, mass: 0.4 } });
                  const first = j === 0;
                  const lastW = j === m - 1;
                  const r = m === 1 ? "14px" : first ? "14px 0 0 14px" : lastW ? "0 14px 14px 0" : "0";
                  return (
                    <span key={i} style={{ display: "inline-block", position: "relative", padding: `0 ${lastW ? "0.2em" : "0.3em"} 0 ${first ? "0.2em" : "0"}`, opacity: dt < 0 ? 0 : Math.min(1, dt / 0.04) }}>
                      <span style={{ position: "absolute", inset: "0.04em 0 0.02em 0", background: EDU_YELLOW, borderRadius: r, transform: first ? `scale(${0.7 + 0.3 * k})` : undefined, boxShadow: "0 6px 18px rgba(0,0,0,0.35)" }} />
                      <span style={{ position: "relative", color: EDU_INK }}>{words[i].w}</span>
                    </span>
                  );
                })}
              </span>
            </React.Fragment>
          );
        })}
      </div>
    </div>
  );
};

// A dark scrim under the captions of a picture (a vertical gradient: clear at 48% of the height, 62% black from 69% down), so
// white words read on bright footage such as cream newsprint.
export const EduScrim: React.FC = () => (
  <div style={{ position: "absolute", left: 0, right: 0, top: "48%", bottom: 0, background: "linear-gradient(to bottom, rgba(0,0,0,0), rgba(0,0,0,0.62) 40%, rgba(0,0,0,0.66))" }} />
);

// Is a file of the public folder there? Asked once per file (a missing file makes the video component wait for ever, so a scene
// must not mount it before it knows). null while the answer is on its way, or when not asked. Education format scenes only.
const known = new Map<string, boolean>();
export const useAssetThere = (url: string, ask: boolean): boolean | null => {
  const [there, setThere] = useState<boolean | null>(known.get(url) ?? null);
  useEffect(() => {
    if (!ask || there !== null) return;
    const handle = delayRender(`Is ${url} there`);
    let live = true;
    fetch(url, { method: "HEAD" })
      .then((r) => r.ok)
      .catch(() => true) // an answer we can't read: let the component try, as everywhere else
      .then((ok) => {
        known.set(url, ok);
        if (live) setThere(ok);
        continueRender(handle);
      });
    return () => {
      live = false;
    };
  }, [url, ask, there]);
  return there;
};

// A big "?" that pops in over a picture (an SVG group, for a scene's own SVG).
export const EduQuestion: React.FC<{ t: number; at: number; x?: number; y?: number; size?: number }> = ({ t, at, x = 540, y = 640, size = 640 }) => {
  const dt = t - at;
  if (dt < 0) return null;
  const k = spring({ frame: dt * FPS, fps: FPS, config: { damping: 9, stiffness: 170, mass: 0.7 } });
  const wobble = Math.sin(dt * 6) * 4 * Math.exp(-dt * 1.8);
  return (
    <g transform={`translate(${x} ${y}) rotate(${-7 + wobble}) scale(${k})`} opacity={Math.min(1, dt / 0.06)}>
      <text textAnchor="middle" dy="0.36em" fontFamily={SANS} fontWeight={900} fontSize={size} fill={EDU_YELLOW} stroke="#0a0e1c" strokeWidth={size * 0.053} strokeLinejoin="round" paintOrder="stroke">
        ?
      </text>
    </g>
  );
};

// A small boxed label that pops in over a picture at (x, y), as shares of the frame (0 to 1). `pointer` draws a short leader line
// from the label down to the thing it names (px; the label sits above that, never on it).
export const EduLabel: React.FC<{ t: number; at: number; text: string; x: number; y: number; color?: string; pointer?: number }> = ({ t, at, text, x, y, color, pointer }) => {
  const dt = t - at;
  if (dt < 0) return null;
  const k = spring({ frame: dt * FPS, fps: FPS, config: { damping: 10, stiffness: 300, mass: 0.5 } });
  const size = 48;
  const w = textWidth(text, size) + 60;
  const h = size * 1.5;
  return (
    <g transform={`translate(${x * 1080} ${y * 1920}) scale(${k})`} opacity={Math.min(1, dt / 0.05)}>
      {pointer ? (
        <g stroke="#0a0e1c" strokeLinecap="round">
          <line x1={0} y1={h / 2} x2={0} y2={h / 2 + pointer} strokeWidth={13} />
          <line x1={0} y1={h / 2} x2={0} y2={h / 2 + pointer} strokeWidth={7} stroke={color ?? "#ffffff"} />
          <circle cx={0} cy={h / 2 + pointer} r={11} fill={color ?? "#ffffff"} strokeWidth={4} />
        </g>
      ) : null}
      <rect x={-w / 2} y={-h / 2} width={w} height={h} rx={14} fill={color ?? "#ffffff"} stroke="#0a0e1c" strokeWidth={5} />
      <text textAnchor="middle" dy="0.36em" fontFamily={SANS} fontWeight={900} fontSize={size} letterSpacing={1} fill={EDU_INK}>
        {text}
      </text>
    </g>
  );
};
