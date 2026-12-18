import React, { useEffect, useState } from "react";
import { AbsoluteFill, OffthreadVideo, continueRender, delayRender, staticFile } from "remotion";
import { BG, DISPLAY, GOLD, GOLD_LIGHT, IVORY, SANS, popped } from "../look";
import { EDU_NAVY, EduLabel, EduQuestion } from "../Edu";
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
// In the education format (edu): while the file is missing the scene shows a dark background instead of failing, and
// overlay ({q: true, qAt, labels: [{text, x, y, at}]}) draws a big "?" that pops in at `qAt` (0 to 1 across the line) and small
// boxed labels (x and y 0 to 1 across the frame, at 0 to 1 across the line, color optional) over the picture.
// Education format only: is the clip file there? Asked once per file (a missing clip makes the video component wait for ever, so
// the scene must not mount it); until the answer comes, and when the file is missing, the scene shows its dark background.
const known = new Map<string, boolean>();
const useClipThere = (url: string, ask: boolean): boolean => {
  const [there, setThere] = useState<boolean | null>(ask ? (known.get(url) ?? null) : true);
  useEffect(() => {
    if (!ask || there !== null) return;
    const handle = delayRender(`Is ${url} there`);
    let live = true;
    fetch(url, { method: "HEAD" })
      .then((r) => r.ok)
      .catch(() => true) // an answer we can't read: let the video component try, as everywhere else
      .then((ok) => {
        known.set(url, ok);
        if (live) setThere(ok);
        continueRender(handle);
      });
    return () => {
      live = false;
    };
  }, [url, ask, there]);
  return there === true;
};

export const Clip: React.FC<SceneProps> = ({ t, dur, p, hook, edu }) => {
  const src = str(p.src, "");
  const there = useClipThere(staticFile(`clips/${src}`), !!edu);
  const secs = num(p.seconds, dur);
  const rate = Math.min(2, Math.max(0.5, secs / dur));
  const label = hook ? "" : str(p.label, "");
  const chips = (Array.isArray(p.chips) ? (p.chips as Chip[]) : []).slice(0, 6);
  const counter = Array.isArray(p.counter) ? (p.counter as Count[]) : [];
  const u = dur > 0 ? t / dur : 0;
  const now = counter.filter((c) => u >= c.at).slice(-1)[0];
  const since = now ? (u - now.at) * dur : 0;
  const ov = edu ? ({ ...p, ...(p.overlay && typeof p.overlay === "object" ? (p.overlay as Record<string, unknown>) : {}) } as { q?: unknown; qAt?: unknown; labels?: unknown }) : {};
  const labels = (Array.isArray(ov.labels) ? (ov.labels as { text: string; x: number; y: number; at: number; color?: string }[]) : []).slice(0, 6);
  return (
    <AbsoluteFill style={{ background: edu ? EDU_NAVY : BG }}>
      {there && <OffthreadVideo src={staticFile(`clips/${src}`)} playbackRate={rate} muted style={{ width: 1080, height: 1920 }} />}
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
        {edu && ov.q === true && <EduQuestion t={t} at={num(ov.qAt, 0.35) * dur} />}
        {labels.map((l, i) => (
          <EduLabel key={i} t={t} at={num(l.at, 0.2) * dur} text={String(l.text)} x={num(l.x, 0.5)} y={num(l.y, 0.5)} color={l.color} />
        ))}
      </svg>
    </AbsoluteFill>
  );
};
