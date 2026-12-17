import React from "react";
import { AbsoluteFill, OffthreadVideo, staticFile } from "remotion";
import { BG, DISPLAY, GOLD, GOLD_LIGHT, IVORY, SANS, popped } from "../look";
import { SceneProps, num, str } from "./types";

type Chip = { at: number; text: string; color?: string; x?: number };
type Count = { at: number; n: number | string };

// A 3D clip made with Blender (gpu-worker/lesson_pass.py), in public/clips, playing the whole length of its line. The
// clip is a pure function of its own progress, so it is played faster or slower to fit the voice (the voice is read
// after the clip is made) and every beat stays at the same share of the line.
// Options: src (a file in public/clips), seconds (how long the clip file runs), label (italic line near the top),
// chips ([{at, text, color, x?}]: a tag pops in at `at`, 0 to 1 across the line, under the stone. Without `x` it takes the
// place of the one before (the counter carries the running total); with `x` (0 to 1 across the frame, a label for a stone
// on that side) it stays; up to 6),
// counter ([{at, n}]: the big number at the top, changing at each `at`).
export const Clip: React.FC<SceneProps> = ({ t, dur, p, hook }) => {
  const src = str(p.src, "");
  const secs = num(p.seconds, dur);
  const rate = Math.min(2, Math.max(0.5, secs / dur));
  const label = hook ? "" : str(p.label, "");
  const chips = (Array.isArray(p.chips) ? (p.chips as Chip[]) : []).slice(0, 6);
  const counter = Array.isArray(p.counter) ? (p.counter as Count[]) : [];
  const u = dur > 0 ? t / dur : 0;
  const now = counter.filter((c) => u >= c.at).slice(-1)[0];
  const since = now ? (u - now.at) * dur : 0;
  return (
    <AbsoluteFill style={{ background: BG }}>
      <OffthreadVideo src={staticFile(`clips/${src}`)} playbackRate={rate} muted style={{ width: 1080, height: 1920 }} />
      <svg width={1080} height={1920} viewBox="0 0 1080 1920" style={{ position: "absolute" }}>
        {label && (
          <text x={540} y={250} textAnchor="middle" fontFamily={DISPLAY} fontStyle="italic" fontSize={58} fill={IVORY} opacity={popped(t, 0.15, 0.6)}>
            {label}
          </text>
        )}
        {now && (
          <text
            x={540}
            y={hook ? 640 : 520}
            textAnchor="middle"
            fontFamily={SANS}
            fontWeight={800}
            fontSize={230}
            fill={GOLD_LIGHT}
            stroke={BG}
            strokeWidth={14}
            paintOrder="stroke"
            opacity={popped(since, 0, 0.18)}
          >
            {String(now.n)}
          </text>
        )}
        {chips.map((c, i) => {
          const later = chips.slice(i + 1).some((d) => d.x === undefined && d.at <= u);
          if (c.x === undefined && later) return null;                 // the next tag has come
          const k = popped(t, c.at * dur, c.at * dur + 0.3);
          if (k <= 0) return null;
          const w = Math.max(230, c.text.length * 27 + 90);
          const cx = (c.x === undefined ? 0.5 : c.x) * 1080;
          const y = 1080;
          const col = c.color || GOLD;
          return (
            <g key={i} opacity={k} transform={`translate(0 ${(1 - k) * 24})`}>
              <rect x={cx - w / 2} y={y - 40} width={w} height={80} rx={40} fill={BG} fillOpacity={0.86} stroke={col} strokeWidth={4} />
              <circle cx={cx - w / 2 + 46} cy={y} r={15} fill={col} />
              <text x={cx - w / 2 + 78} y={y + 14} fontFamily={SANS} fontWeight={700} fontSize={40} fill={IVORY}>
                {c.text}
              </text>
            </g>
          );
        })}
      </svg>
    </AbsoluteFill>
  );
};
