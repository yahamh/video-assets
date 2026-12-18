import React from "react";
import { AbsoluteFill, Freeze, OffthreadVideo, staticFile } from "remotion";
import { BG, DISPLAY, FPS, GOLD, GOLD_LIGHT, IVORY, SANS, ease, popped, prog } from "../look";
import { EDU_NAVY, EduLabel, EduQuestion, EduScrim, useAssetThere } from "../Edu";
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
// overlay ({q: true, qAt, qX, qY, qSize, labels: [{text, x, y, at, kf, pointer}]}) draws a "?" that pops in at `qAt` (0 to 1 across the
// line; qX and qY 0 to 1 across the frame, qSize its height in px, 640 by default) and small boxed labels (x and y 0 to 1 across the
// frame, at 0 to 1 across the line, color optional) over the picture. A label that sits over a moving stone takes `kf`, its place
// at moments of the line ([[u, x, y], ...], u 0 to 1, in between it moves in a straight line), and `pointer` (px), a short line
// down from the label to the stone it names: the label stays above the stone, never on it. skip: seconds of the file left out at
// its start (a clip that opens on an empty picture; the rest is played across the line). zoom (a number, or [from, to] across the
// line, 1 by default) pushes the picture in around zoomX, zoomY (0.5, 0.43: the point of the frame that stays put); the labels
// loopTo, loopSkip, loopDur (education format, the last line): the first frame of another clip (np-a.mp4, from loopSkip seconds in) fades in over the
// last loopDur seconds of this line, so a replay of the video starts where it ends.
// move with it.
// focus ([[x, y], [x, y]], education format): in place of a fixed push-in point, the picture is pushed in (zoom) around a point that
// moves from the first place to the second (0 to 1 across the frame, in the clip's own picture) and keeps that point at the
// middle of the frame (as near as the picture's own edges allow), so a clip of two stones side by side can be pushed in on each
// in turn without cutting either at the edge. focusAt ([a, b], 0 to 1 across the line, 0.4 and 0.6 by default) is when it travels, focusTo ([x, y], 0.5 and 0.43) where
// on the frame the point is held.
export const Clip: React.FC<SceneProps> = ({ t, dur, p, hook, edu }) => {
  const src = str(p.src, "");
  // education format: a clip file that is missing (or not asked about yet) shows the dark background instead of failing
  const asked = useAssetThere(staticFile(`clips/${src}`), !!edu);
  const there = edu ? asked === true : true;
  const secs = num(p.seconds, dur);
  // skip: seconds of the file left out at its start (a clip that opens on an empty picture), the rest played across the line
  const skip = edu ? Math.min(Math.max(0, num(p.skip, 0)), Math.max(0, secs - 0.5)) : 0;
  const rate = Math.min(2, Math.max(0.5, (secs - skip) / dur));
  const label = hook ? "" : str(p.label, "");
  const chips = (Array.isArray(p.chips) ? (p.chips as Chip[]) : []).slice(0, 6);
  const counter = Array.isArray(p.counter) ? (p.counter as Count[]) : [];
  const u = dur > 0 ? t / dur : 0;
  const zr = edu ? (Array.isArray(p.zoom) && p.zoom.length === 2 ? [num(p.zoom[0], 1), num(p.zoom[1], 1)] : [num(p.zoom, 1), num(p.zoom, 1)]) : [1, 1];
  const zNow = zr[0] + (zr[1] - zr[0]) * ease(prog(u, 0, 1));
  // the point of the frame that stays put while pushing in: fixed (zoomX, zoomY), or worked out so a moving focus point sits at focusTo
  const fc = edu && Array.isArray(p.focus) && p.focus.length === 2 && p.focus.every((q) => Array.isArray(q) && q.length === 2) ? (p.focus as number[][]) : null;
  const fa = Array.isArray(p.focusAt) && p.focusAt.length === 2 ? [num(p.focusAt[0], 0.4), num(p.focusAt[1], 0.6)] : [0.4, 0.6];
  const fk = ease(prog(u, fa[0], fa[1]));
  const fx = fc ? num(fc[0][0], 0.5) + (num(fc[1][0], 0.5) - num(fc[0][0], 0.5)) * fk : 0.5;
  const fy = fc ? num(fc[0][1], 0.43) + (num(fc[1][1], 0.43) - num(fc[0][1], 0.43)) * fk : 0.43;
  const hold = Array.isArray(p.focusTo) && p.focusTo.length === 2 ? [num(p.focusTo[0], 0.5), num(p.focusTo[1], 0.43)] : [0.5, 0.43];
  // kept inside the frame (0 to 1) so the pushed-in picture always covers it: near an edge the point can't quite reach the middle
  const inFrame = (v: number) => Math.min(1, Math.max(0, v));
  const zOx = fc && zNow > 1.001 ? inFrame((zNow * fx - hold[0]) / (zNow - 1)) : num(p.zoomX, 0.5);
  const zOy = fc && zNow > 1.001 ? inFrame((zNow * fy - hold[1]) / (zNow - 1)) : num(p.zoomY, 0.43);
  // loopTo: another clip's first frame (after loopSkip seconds) fades in over the last loopDur seconds of the line, so the video ends on
  // the picture it begins with and a replay does not jump
  const loopTo = edu ? str(p.loopTo, "") : "";
  const loopSkip = Math.max(0, num(p.loopSkip, 0));
  const loopDur = Math.max(0.05, num(p.loopDur, 0.3));
  const loopK = loopTo ? ease(prog(t, dur - loopDur, dur)) : 0;
  const now = counter.filter((c) => u >= c.at).slice(-1)[0];
  const since = now ? (u - now.at) * dur : 0;
  const ov = edu ? ({ ...p, ...(p.overlay && typeof p.overlay === "object" ? (p.overlay as Record<string, unknown>) : {}) } as { q?: unknown; qAt?: unknown; qX?: unknown; qY?: unknown; qSize?: unknown; labels?: unknown }) : {};
  type Label = { text: string; x: number; y: number; at: number; color?: string; kf?: number[][]; pointer?: number };
  const labels = (Array.isArray(ov.labels) ? (ov.labels as Label[]) : []).slice(0, 6);
  // where a label is at this moment: its own place, or along its key frames
  const place = (l: Label): [number, number] => {
    const kf = Array.isArray(l.kf) ? l.kf.filter((k) => Array.isArray(k) && k.length === 3) : [];
    const zoomed = (x: number, y: number): [number, number] => [zOx + (x - zOx) * zNow, zOy + (y - zOy) * zNow];
    if (!kf.length) return zoomed(num(l.x, 0.5), num(l.y, 0.5));
    if (u <= kf[0][0]) return zoomed(kf[0][1], kf[0][2]);
    for (let i = 1; i < kf.length; i++) {
      if (u <= kf[i][0]) {
        const k = (u - kf[i - 1][0]) / Math.max(1e-6, kf[i][0] - kf[i - 1][0]);
        return zoomed(kf[i - 1][1] + (kf[i][1] - kf[i - 1][1]) * k, kf[i - 1][2] + (kf[i][2] - kf[i - 1][2]) * k);
      }
    }
    const e = kf[kf.length - 1];
    return zoomed(e[1], e[2]);
  };
  return (
    <AbsoluteFill style={{ background: edu ? EDU_NAVY : BG }}>
      {there && (
        <div style={{ position: "absolute", inset: 0, overflow: "hidden" }}>
          <div style={{ position: "absolute", inset: 0, transform: zNow !== 1 ? `scale(${zNow})` : undefined, transformOrigin: `${zOx * 100}% ${zOy * 100}%` }}>
            <OffthreadVideo src={staticFile(`clips/${src}`)} playbackRate={rate} {...(skip > 0 ? { startFrom: Math.round(skip * FPS) } : {})} muted style={{ width: 1080, height: 1920 }} />
          </div>
          {loopTo && loopK > 0 && (
            <div style={{ position: "absolute", inset: 0, opacity: loopK }}>
              <Freeze frame={0}>
                <OffthreadVideo src={staticFile(`clips/${loopTo}`)} {...(loopSkip > 0 ? { startFrom: Math.round(loopSkip * FPS) } : {})} muted style={{ width: 1080, height: 1920 }} />
              </Freeze>
            </div>
          )}
        </div>
      )}
      {edu && <EduScrim />}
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
        {edu && ov.q === true && <EduQuestion t={t} at={num(ov.qAt, 0.35) * dur} x={num(ov.qX, 0.5) * 1080} y={num(ov.qY, 640 / 1920) * 1920} size={num(ov.qSize, 640)} />}
        {labels.map((l, i) => {
          const [x, y] = place(l);
          return <EduLabel key={i} t={t} at={num(l.at, 0.2) * dur} text={String(l.text)} x={x} y={y} color={l.color} pointer={l.pointer} />;
        })}
      </svg>
    </AbsoluteFill>
  );
};
