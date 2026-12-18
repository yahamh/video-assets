import React from "react";
import { AbsoluteFill, Freeze, Img, OffthreadVideo, spring, staticFile } from "remotion";
import { FPS, SANS, ease, easeOut, prog } from "../look";
import { EDU_INK, EDU_NAVY, EDU_YELLOW, textWidth, useAssetThere } from "../Edu";
import { SceneProps, num, str } from "./types";

type V = [number, number];

// Light inside a faceted stone, drawn as a section through it with exact geometry (education format). A ray rises through the
// flat bottom (the table, sitting on a newspaper) and meets a pavilion facet; at the facet it is bent by Snell's law or, past the
// critical angle, reflected whole. The path is traced from the stone's real shape, so every angle on screen is the true one.
// The diagram sits over the room of the 3D clips: a dimmed, softly blurred still of the desk and the newspaper that drifts slowly
// (public/clips/np-bg.png; until that picture exists, a frame of np-a.mp4 from before its stone drops in).
//
// Options:
//   mode     "enter" the ray rises and meets the facet, its angle (a box); "diamond" the limit of 24.4 degrees sweeps out and the
//            ray is past it (a box); "bounce" the ray's angle on it, the flash of a total reflection, a red cross where it cannot
//            leave, it crosses to the other facet and goes back down through the table; "glass" (n 1.5) the same ray is under the
//            limit (a box) and walks out; "shallow" (pavilion 30, crown 38, the ray tilted 10 degrees as light from paper is) the
//            ray meets the facet under the limit and leaks out of the pavilion, up toward the eye.
//            At most two numbers are on screen at once (the box, and n under the title).
//   cont     the scene carries on the diagram of the line before it, so it starts with the stone, the title and the ray as that
//            line left them, with no fade (true for diamond, bounce and glass unless false; enter and shallow arrive with a pop)
//   pavilion angle of the pavilion facets from the girdle plane, in degrees (40.75; 30 for "shallow")
//   crown    angle of the crown facets (34.5; 38 for "shallow")
//   n        refractive index (2.417 diamond, 1.5 glass); the critical angle is asin(1 / n)
//   table    width of the table as a share of the girdle (0.7), x  where the ray enters, as a share of the radius (0.3; 0.1 for
//            "shallow"), tilt  the ray's angle from the vertical inside the stone, in degrees (0; 10 for "shallow")
//   limitDigits  decimals in the critical angle's number (1; 0 for glass, so 41.8 reads 42)
//   title, sub   the two lines at the top (default: DIAMOND / n = 2.417, GLASS / n about 1.5)
//   label    "shallow" only: the boxed words (default "light leaks"), labelX and labelY where it is, 0 to 1 across the frame
//   at       when each beat happens, 0 to 1 across the line, to line the pictures up with the words; names per mode below
//   zoom     how far the picture pushes in around the ray's facet for the key moment (1.35), zoomAt [in from, in to, out from,
//            out to] when, 0 to 1 across the line; it is back to 1 at the line's end, so the next line cuts on from it
//   drift    [from, to] the room's slow push in over the line (1 to 1.08); lines that follow each other chain these
//   verdict  false leaves out the red "DARK" / green "CLEAR" tag beside the eye (bounce, glass); the eye itself is always there
//   (the eye is at the top of the stone, fixed while the picture pushes in; in glass and shallow the light that leaves reaches it)
// Everything is a pure function of the scene's clock t, easing in, and something moves in every second (the ray's light, the
// marching dashes, the glow, the sheen on the stone, the room); the scene works at any length.

const S = 455; // pixels per radius of the stone (a stone 940 wide, so the push in at the key moment still keeps its corners in the frame)
const K = S / 400; // the sizes below were drawn for 400
const CX = 540; // the stone's middle
const TY = 1010; // where the table (flat bottom) is (low enough for the eye above the stone, clear of the top bar and of the captions)
const START = 0.17; // the paper, below the table, where the ray starts (in radii)
const PAPER_H = 120;

const RAY = "#FFC83D";
const REFL = "#ffffff";
const EXIT = "#7CFC9A";
const RED = "#FF4D4D";
const STONE = "#1b4f72";
const EDGE = "#9fd2ff";

const rad = (d: number) => (d * Math.PI) / 180;
const deg = (r: number) => (r * 180) / Math.PI;
const sp = (p: V): V => [CX + p[0] * S, TY - p[1] * S];
const dot = (a: V, b: V) => a[0] * b[0] + a[1] * b[1];
const mix = (a: V, b: V, k: number): V => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k];
const plus = (a: V, d: V, l: number): V => [a[0] + d[0] * l, a[1] + d[1] * l];
const dist = (a: V, b: V) => Math.hypot(b[0] - a[0], b[1] - a[1]);

type Mode = "enter" | "diamond" | "bounce" | "glass" | "shallow";
type Def = { n: number; pav: number; crown: number; x: number; tilt: number; title: string; sub: string; zoom: [number, number, number, number]; at: Record<string, number> };
const MODES: Record<Mode, Def> = {
  enter: { n: 2.417, pav: 40.75, crown: 34.5, x: 0.3, tilt: 0, title: "DIAMOND", sub: "n = 2.417", zoom: [0.5, 0.66, 0.88, 1], at: { stone: 0.08, rise0: 0.04, rise1: 0.46, normal: 0.46, arc: 0.54, box: 0.64 } },
  diamond: { n: 2.417, pav: 40.75, crown: 34.5, x: 0.3, tilt: 0, title: "DIAMOND", sub: "n = 2.417", zoom: [0.26, 0.42, 0.86, 1], at: { stone: 0, limit0: 0.3, limit1: 0.7, red: 0.62, box: 0.7, flash: 2, cross: 2 } },
  bounce: { n: 2.417, pav: 40.75, crown: 34.5, x: 0.3, tilt: 0, title: "DIAMOND", sub: "n = 2.417", zoom: [0.38, 0.48, 0.56, 0.7], at: { stone: 0, lab: 0.24, flash0: 0.44, cross: 0.48, a0: 0.54, a1: 0.7, flash1: 0.7, b0: 0.7, b1: 0.84, out0: 0.84, out1: 0.97 } },
  glass: { n: 1.5, pav: 40.75, crown: 34.5, x: 0.3, tilt: 0, title: "GLASS", sub: "n about 1.5", zoom: [0.08, 0.22, 0.6, 0.74], at: { stone: 0, limit0: 0.1, limit1: 0.5, box: 0.54, out0: 0.66, out1: 0.9 } },
  shallow: { n: 2.417, pav: 30, crown: 38, x: 0.1, tilt: 10, title: "SHALLOW CUT", sub: "n = 2.417", zoom: [0.4, 0.5, 0.72, 0.86], at: { stone: 0.1, rise0: 0.06, rise1: 0.44, flash0: 0.44, out0: 0.5, out1: 0.78, label: 0.56 } },
};

// The stone's section, y up, radius 1, table (the flat bottom) at y = 0: table, right crown facet, right girdle wall, right
// pavilion facet, left pavilion facet, left girdle wall, left crown facet (edges 0 to 6), counter-clockwise.
const stone = (pav: number, crown: number, table: number, girdle: number): V[] => {
  const hc = (1 - table) * Math.tan(rad(crown));
  const top = hc + girdle + Math.tan(rad(pav));
  return [[-table, 0], [table, 0], [1, hc], [1, hc + girdle], [0, top], [-1, hc + girdle], [-1, hc]];
};

type Hit = { p: V; edge: number; n: V; ang: number; tir: boolean; out: V; refl: V };

// The ray from (x0, 0) going up (tilted by `tilt` degrees), followed through the stone: at each facet it is reflected whole when it
// meets it past the critical angle, else it leaves bent by Snell's law (sin out = n sin in) and the trace ends.
const trace = (P: V[], n: number, x0: number, tilt: number): Hit[] => {
  const crit = deg(Math.asin(1 / n));
  let pos: V = [x0, 0];
  let d: V = [Math.sin(rad(tilt)), Math.cos(rad(tilt))];
  const hits: Hit[] = [];
  for (let k = 0; k < 8; k++) {
    let best: { s: number; i: number } | null = null;
    for (let i = 0; i < P.length; i++) {
      const a = P[i];
      const b = P[(i + 1) % P.length];
      const ex = b[0] - a[0];
      const ey = b[1] - a[1];
      const den = d[0] * ey - d[1] * ex;
      if (Math.abs(den) < 1e-12) continue;
      const s = ((a[0] - pos[0]) * ey - (a[1] - pos[1]) * ex) / den;
      const u = ((a[0] - pos[0]) * d[1] - (a[1] - pos[1]) * d[0]) / den;
      if (s > 1e-6 && u >= -1e-9 && u <= 1 + 1e-9 && (!best || s < best.s)) best = { s, i };
    }
    if (!best) break;
    const a = P[best.i];
    const b = P[(best.i + 1) % P.length];
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const nrm: V = [(b[1] - a[1]) / l, -(b[0] - a[0]) / l]; // outward (the section runs counter-clockwise)
    const hit = plus(pos, d, best.s);
    const cosi = Math.max(-1, Math.min(1, dot(d, nrm)));
    const ang = deg(Math.acos(cosi));
    const refl: V = [d[0] - 2 * cosi * nrm[0], d[1] - 2 * cosi * nrm[1]];
    if (ang > crit) {
      hits.push({ p: hit, edge: best.i, n: nrm, ang, tir: true, out: refl, refl });
      pos = hit;
      d = refl;
    } else {
      const phi = Math.asin(Math.min(1, n * Math.sin(rad(ang))));
      const t: V = [d[0] - cosi * nrm[0], d[1] - cosi * nrm[1]];
      const tl = Math.hypot(t[0], t[1]);
      const out: V = tl > 1e-9 ? [Math.cos(phi) * nrm[0] + (Math.sin(phi) * t[0]) / tl, Math.cos(phi) * nrm[1] + (Math.sin(phi) * t[1]) / tl] : nrm;
      hits.push({ p: hit, edge: best.i, n: nrm, ang, tir: false, out, refl });
      break;
    }
  }
  return hits;
};

// ---- polylines: a ray is a few straight pieces; it is drawn up to a share of its length, and light runs along what is drawn
const polyLen = (q: V[]) => q.reduce((s, p, i) => (i ? s + dist(q[i - 1], p) : 0), 0);
const partialPoly = (q: V[], k: number): V[] => {
  const target = polyLen(q) * Math.min(1, Math.max(0, k));
  const out: V[] = [q[0]];
  let acc = 0;
  for (let i = 1; i < q.length; i++) {
    const d = dist(q[i - 1], q[i]);
    if (acc + d <= target + 1e-9) {
      out.push(q[i]);
      acc += d;
    } else {
      out.push(mix(q[i - 1], q[i], (target - acc) / d));
      break;
    }
  }
  return out;
};
const pointAt = (q: V[], at: number): V => {
  let acc = 0;
  for (let i = 1; i < q.length; i++) {
    const d = dist(q[i - 1], q[i]);
    if (acc + d >= at || i === q.length - 1) return mix(q[i - 1], q[i], d > 0 ? Math.min(1, Math.max(0, (at - acc) / d)) : 0);
    acc += d;
  }
  return q[0];
};

// A ray, with a soft glow that breathes and a bright dot at its tip while it travels.
const RayLine: React.FC<{ poly: V[]; color: string; width?: number; opacity?: number; head?: boolean; breathe: number }> = ({ poly, color, width = 11, opacity = 1, head, breathe }) => {
  if (poly.length < 2 || polyLen(poly) < 0.5) return null;
  const pts = poly.map((q) => q.join(",")).join(" ");
  const e = poly[poly.length - 1];
  return (
    <g opacity={opacity} strokeLinecap="round" strokeLinejoin="round" fill="none">
      <polyline points={pts} stroke={color} strokeWidth={width * 2.8} opacity={0.14 * breathe} />
      <polyline points={pts} stroke={color} strokeWidth={width * 1.7} opacity={0.3 * breathe} />
      <polyline points={pts} stroke={color} strokeWidth={width} />
      {head && <circle cx={e[0]} cy={e[1]} r={width * 1.3} fill="#ffffff" stroke="none" />}
    </g>
  );
};

// The flash of a total reflection: a ring that spreads and fades, and a short star.
const Flash: React.FC<{ p: V; dt: number }> = ({ p, dt }) => {
  if (dt < 0 || dt > 0.6) return null;
  const k = dt / 0.6;
  const r = (18 + 90 * easeOut(k)) * K * 0.9;
  return (
    <g opacity={1 - k} stroke="#ffffff" fill="none" strokeLinecap="round">
      <circle cx={p[0]} cy={p[1]} r={r} strokeWidth={10 * (1 - k) + 2} />
      <circle cx={p[0]} cy={p[1]} r={26 * K * (1 - k)} fill="#ffffff" stroke="none" opacity={0.9} />
      {[0, 45, 90, 135, 180, 225, 270, 315].map((a) => (
        <line key={a} x1={p[0] + Math.cos(rad(a)) * (r * 0.5)} y1={p[1] + Math.sin(rad(a)) * (r * 0.5)} x2={p[0] + Math.cos(rad(a)) * (r * 1.05 + 18)} y2={p[1] + Math.sin(rad(a)) * (r * 1.05 + 18)} strokeWidth={7} />
      ))}
    </g>
  );
};

// A boxed number, yellow with dark letters: the one number each beat is about.
const NumBox: React.FC<{ c: V; text: string; dt: number; size?: number }> = ({ c, text, dt, size = 64 }) => {
  if (dt < 0) return null;
  const k = spring({ frame: dt * FPS, fps: FPS, config: { damping: 10, stiffness: 300, mass: 0.5 } });
  const w = textWidth(text, size) + 50;
  const h = size * 1.4;
  return (
    <g transform={`translate(${c[0]} ${c[1]}) scale(${k})`} opacity={Math.min(1, dt / 0.05)}>
      <rect x={-w / 2} y={-h / 2} width={w} height={h} rx={15} fill={EDU_YELLOW} stroke="#0a0e1c" strokeWidth={5} />
      <text textAnchor="middle" dy="0.36em" fontFamily={SANS} fontWeight={900} fontSize={size} fill={EDU_INK}>
        {text}
      </text>
    </g>
  );
};

// A number as plain white letters with a dark edge, for the angle that is not the point of the beat.
const NumText: React.FC<{ c: V; text: string; dt: number; size?: number }> = ({ c, text, dt, size = 58 }) => {
  if (dt < 0) return null;
  const k = spring({ frame: dt * FPS, fps: FPS, config: { damping: 12, stiffness: 320, mass: 0.5 } });
  return (
    <text x={c[0]} y={c[1]} dy="0.36em" textAnchor="middle" fontFamily={SANS} fontWeight={900} fontSize={size} fill="#ffffff" stroke="#0a0e1c" strokeWidth={10} strokeLinejoin="round" paintOrder="stroke" opacity={Math.min(1, dt / 0.05)} transform={`translate(${c[0] * (1 - k)} ${c[1] * (1 - k)}) scale(${k})`}>
      {text}
    </text>
  );
};

const fmt = (v: number, d: number) => String(+v.toFixed(d));

// An arc round p from direction a1 to a2 (screen angles, in degrees), drawn up to the share k.
const arc = (p: V, a1: number, a2: number, r: number, k: number) => {
  const e = a1 + (a2 - a1) * k;
  const s: V = [p[0] + Math.cos(rad(a1)) * r, p[1] + Math.sin(rad(a1)) * r];
  const f: V = [p[0] + Math.cos(rad(e)) * r, p[1] + Math.sin(rad(e)) * r];
  return `M ${s[0]} ${s[1]} A ${r} ${r} 0 0 ${a2 > a1 ? 1 : 0} ${f[0]} ${f[1]}`;
};
const wedge = (p: V, a1: number, a2: number, r: number) => {
  const s: V = [p[0] + Math.cos(rad(a1)) * r, p[1] + Math.sin(rad(a1)) * r];
  const f: V = [p[0] + Math.cos(rad(a2)) * r, p[1] + Math.sin(rad(a2)) * r];
  return `M ${p[0]} ${p[1]} L ${s[0]} ${s[1]} A ${r} ${r} 0 0 ${a2 > a1 ? 1 : 0} ${f[0]} ${f[1]} Z`;
};
const angleOf = (d: V) => deg(Math.atan2(d[1], d[0]));

// The newspaper's lines of print, as little word-bars (x, y, width), left clear where the ray starts
const paperBars = (clearX: number): [number, number, number][] => {
  const out: [number, number, number][] = [];
  const widths = [120, 175, 88, 148, 105, 188, 125, 158];
  [34, 64, 94].forEach((y, row) => {
    let x = 50 + row * 26;
    for (let k = row * 3; x < 1020; k++) {
      const w = widths[k % widths.length];
      if (x + w > 1030) break;
      if (!(x + w > clearX - 62 && x < clearX + 62)) out.push([x, y, w]);
      x += w + 28;
    }
  });
  return out;
};

// The viewer's eye, looking down at the stone from above: a white almond with a blue iris, so "the light comes back up" and "the light
// goes back down" have someone to reach or miss.
const Eye: React.FC<{ c: V; k: number }> = ({ c, k }) => (
  <g transform={`translate(${c[0]} ${c[1]}) scale(${0.6 + 0.4 * k})`} opacity={k}>
    <path d="M -66 0 C -34 -50 34 -50 66 0 C 34 50 -34 50 -66 0 Z" fill="#ffffff" stroke="#0a0e1c" strokeWidth={7} strokeLinejoin="round" />
    <circle cx={0} cy={2} r={25} fill={EDGE} stroke="#0a0e1c" strokeWidth={5} />
    <circle cx={0} cy={2} r={11} fill="#0a0e1c" />
    <circle cx={8} cy={-6} r={5} fill="#ffffff" />
  </g>
);

// What the eye gets: a red cross and "DARK" when the light goes back down, a green tick and "CLEAR" when it walks out.
const Verdict: React.FC<{ c: V; text: string; ok: boolean; dt: number }> = ({ c, text, ok, dt }) => {
  if (dt < 0) return null;
  const k = spring({ frame: dt * FPS, fps: FPS, config: { damping: 10, stiffness: 300, mass: 0.5 } });
  const size = 54;
  const w = textWidth(text, size) + 150;
  const h = 88;
  const col = ok ? EXIT : RED;
  return (
    <g transform={`translate(${c[0]} ${c[1]}) scale(${k})`} opacity={Math.min(1, dt / 0.05)}>
      <rect x={-w / 2} y={-h / 2} width={w} height={h} rx={22} fill={col} stroke="#0a0e1c" strokeWidth={6} />
      <g transform={`translate(${-w / 2 + 58} 0)`} stroke="#0a0e1c" strokeWidth={12} strokeLinecap="round" strokeLinejoin="round" fill="none">
        {ok ? <polyline points="-20,2 -6,16 22,-16" /> : (<><line x1={-17} y1={-17} x2={17} y2={17} /><line x1={17} y1={-17} x2={-17} y2={17} /></>)}
      </g>
      <text x={34} textAnchor="middle" dy="0.36em" fontFamily={SANS} fontWeight={900} fontSize={size} letterSpacing={2} fill={EDU_INK}>
        {text}
      </text>
    </g>
  );
};

// The room behind the diagram: the desk and the newspaper of the 3D clips, dimmed to about a third, softly blurred, tinted navy,
// and drifting slowly. np-bg.png is a render of the room with no stone; until it is in public/clips, a frame of np-a.mp4 from
// before the stone drops in does the same job. With neither, the navy alone.
const Room: React.FC<{ t: number; dur: number; drift: [number, number] }> = ({ t, dur, drift }) => {
  const still = useAssetThere(staticFile("clips/np-bg.png"), true);
  const clip = useAssetThere(staticFile("clips/np-a.mp4"), still === false);
  const k = drift[0] + (drift[1] - drift[0]) * prog(t, 0, Math.max(0.01, dur));
  const style: React.CSSProperties = { position: "absolute", left: 0, top: 0, width: 1080, height: 1920, objectFit: "cover" };
  return (
    <AbsoluteFill style={{ background: EDU_NAVY, overflow: "hidden" }}>
      {(still === true || clip === true) && (
        <div style={{ position: "absolute", inset: 0, transform: `translate(${-(k - 1) * 320}px, ${-(k - 1) * 180}px) scale(${1.14 * k})`, filter: "blur(11px) brightness(0.55) saturate(0.8)" }}>
          {still === true ? (
            <Img src={staticFile("clips/np-bg.png")} style={style} />
          ) : (
            <Freeze frame={6}>
              <OffthreadVideo src={staticFile("clips/np-a.mp4")} muted style={style} />
            </Freeze>
          )}
        </div>
      )}
      <AbsoluteFill style={{ background: "rgba(11,26,51,0.52)" }} />
      <AbsoluteFill style={{ background: "radial-gradient(ellipse at 50% 38%, rgba(11,26,51,0) 35%, rgba(5,10,24,0.55) 100%)" }} />
    </AbsoluteFill>
  );
};

export const Rays: React.FC<SceneProps> = ({ t, dur, p }) => {
  const mode = (str(p.mode, "enter") in MODES ? str(p.mode, "enter") : "enter") as Mode;
  const def = MODES[mode];
  const n = num(p.n, def.n);
  const pav = num(p.pavilion, def.pav);
  const crown = num(p.crown, def.crown);
  const table = num(p.table, 0.7);
  const x0 = num(p.x, def.x);
  const tilt = num(p.tilt, def.tilt);
  const cont = typeof p.cont === "boolean" ? p.cont : mode === "diamond" || mode === "bounce" || mode === "glass";
  const at = { ...def.at, ...(p.at && typeof p.at === "object" ? (p.at as Record<string, number>) : {}) };
  const f = (name: string) => (at[name] ?? 0) * dur; // a beat, in seconds
  const grow = (a: string, b: string) => ease(prog(t, f(a), f(b)));
  const since = (name: string) => t - f(name);
  const crit = deg(Math.asin(1 / n));
  const limitDigits = num(p.limitDigits, 1);
  const driftArr = Array.isArray(p.drift) && p.drift.length === 2 ? (p.drift as number[]) : [1, 1.08];
  const drift: [number, number] = [num(driftArr[0], 1), num(driftArr[1], 1.08)];
  const breathe = 1 + 0.4 * Math.sin((t * 2 * Math.PI) / 1.4);

  // the stone and the ray's path through it
  const P = stone(pav, crown, table, 0.04);
  const hits = trace(P, n, x0, tilt);
  const poly = P.map((q) => sp(q).join(",")).join(" ");
  const h1 = hits[0];
  const P1 = sp(h1.p);
  const phi0 = Math.asin(Math.max(-1, Math.min(1, n * Math.sin(rad(tilt))))); // outside the table the ray leans more (Snell's law)
  const start = sp([x0 - START * Math.tan(phi0), -START]);
  const tableX = sp([x0, 0]);
  const nOut: V = [h1.n[0], -h1.n[1]]; // the facet's outward normal on screen
  const nIn: V = [-nOut[0], -nOut[1]];
  const aN = angleOf(nIn);
  const aR = angleOf([-Math.sin(rad(tilt)), Math.cos(rad(tilt))]); // back along the rising ray
  const side = aR > aN ? 1 : -1; // which way from the normal the ray lies
  const aLim = aN + side * crit;
  const aFar = aN + side * 90;
  const hx = aN > aR ? -1 : 1; // which side of the ray the normal lies on, on screen (-1 is left)

  const stoneIn = cont ? 1 : ease(prog(t, 0, Math.max(0.01, f("stone"))));
  const titleIn = cont ? 1 : ease(prog(t, 0, 0.25));
  const title = str(p.title, def.title);
  const sub = str(p.sub, mode === "enter" || mode === "diamond" || mode === "bounce" || mode === "shallow" ? def.sub : `n about ${fmt(n, 1)}`);
  const incText = `${fmt(h1.ang, 2)}°`;
  const limText = `${fmt(crit, limitDigits)}°`;

  // the legs of the ray on screen: from the paper (bent at the table when tilted), then between the facets, then out
  const pts: V[] = hits.map((h) => sp(h.p));
  const last = hits[hits.length - 1];
  const outLen = mode === "glass" ? 240 : mode === "shallow" ? 200 : 150;
  const outDir: V = [last.out[0], -last.out[1]];
  const exitEnd = plus(pts[pts.length - 1], outDir, outLen);
  const approach: V[] = tilt === 0 ? [start, pts[0]] : [start, tableX, pts[0]];
  const eyeC: V = [CX, sp(P[4])[1] - 108]; // the viewer's eye, above the top of the stone
  const eyeK = cont ? 1 : stoneIn;
  const zp = (v: V): V => [P1[0] + (v[0] - P1[0]) * z, P1[1] + (v[1] - P1[1]) * z]; // a point of the diagram once pushed in
  const legK = (i: number) => {
    switch (mode) {
      case "enter":
        return i === 0 ? grow("rise0", "rise1") : 0;
      case "bounce":
        return i === 0 ? 1 : i === 1 ? grow("a0", "a1") : i === 2 ? grow("b0", "b1") : 0;
      case "shallow":
        return i === 0 ? grow("rise0", "rise1") : 0;
      case "diamond":
        return i === 0 ? 1 : 0;
      default:
        return i === 0 ? 1 : 0;
    }
  };
  const exitK = mode === "bounce" || mode === "glass" || mode === "shallow" ? grow("out0", "out1") : 0;
  const legs: { q: V[]; k: number; color: string }[] = [{ q: approach, k: legK(0), color: RAY }];
  for (let i = 1; i < pts.length; i++) legs.push({ q: [pts[i - 1], pts[i]], k: legK(i), color: REFL });
  if (!last.tir) legs.push({ q: [pts[pts.length - 1], exitEnd], k: exitK, color: EXIT });
  const drawn = legs.map((l) => ({ ...l, q: partialPoly(l.q, l.k) }));
  const whole: V[] = drawn.filter((l) => l.k > 0).flatMap((l, i) => (i ? l.q.slice(1) : l.q));
  const wholeLen = polyLen(whole);

  // the facet that is hit lights up once the ray is there
  const arrived = mode === "enter" || mode === "shallow" ? t >= f("rise1") : true;
  const e0 = sp(P[h1.edge]);
  const e1 = sp(P[(h1.edge + 1) % P.length]);
  const facetK = mode === "enter" || mode === "shallow" ? ease(prog(t, f("rise1") - 0.15, f("rise1") + 0.1)) : 0.9;

  // the labels: the ray's angle and the limit, each away from the lines so nothing sits on top of anything else
  const incW = textWidth(incText, 64) + 50;
  const labelC: V = [P1[0] + hx * (incW / 2 + 26), P1[1] + 205 * K]; // "enter": the box next to the angle's arc
  const incC: V = [P1[0] - hx * (textWidth(incText, 58) / 2 + 34), P1[1] + 215 * K]; // "bounce": white, on the ray's far side
  const beyond = aN + (aN > aR ? 1 : -1) * 12;
  const limitC: V = plus(P1, [Math.cos(rad(beyond)), Math.sin(rad(beyond))], mode === "glass" ? 340 : 375); // the box beyond the normal
  const showsAngle = mode === "enter" || mode === "diamond" || mode === "bounce" || mode === "glass";
  const normalK = mode === "enter" ? grow("normal", "arc") : 1;
  const arcK = mode === "enter" ? grow("arc", "box") : mode === "bounce" ? 1 : mode === "diamond" || mode === "glass" ? 1 : 0;
  const sweep = mode === "diamond" || mode === "glass" ? grow("limit0", "limit1") : mode === "bounce" ? 1 : 0; // the limit line sweeps out from the normal
  const aNow = aN + (aLim - aN) * sweep;
  const redK = mode === "diamond" ? ease(prog(t, f("red"), f("red") + 0.12 * dur)) : mode === "glass" ? ease(prog(t, f("limit1") - 0.05 * dur, f("limit1") + 0.1 * dur)) : mode === "bounce" ? 1 : 0;
  const wedgeOn = mode === "diamond" || mode === "glass" || mode === "bounce";
  const wedgeA = mode === "bounce" ? 0.5 : 1;
  const dash = -t * 70;

  // the push in on the facet for the key moment, and back
  const zoomTo = num(p.zoom, 1.1);
  const zat = Array.isArray(p.zoomAt) && p.zoomAt.length === 4 ? (p.zoomAt as number[]) : def.zoom;
  const u = dur > 0 ? t / dur : 0;
  const z = 1 + (zoomTo - 1) * ease(prog(u, zat[0], zat[1])) * (1 - ease(prog(u, zat[2], zat[3])));

  // light that runs along the ray the whole time: three dots, a loop every 1.5 s
  const photons = wholeLen > 40 ? [0, 1 / 3, 2 / 3].map((o) => {
    const k = (t / 1.5 + o) % 1;
    return { c: pointAt(whole, k * wholeLen), a: Math.sin(Math.PI * k) ** 0.6 };
  }) : [];

  // the glint that sweeps across the stone every 3.4 s
  const gk = (t % 3.4) / 3.4;
  const gx = -420 + gk * 1900;

  return (
    <AbsoluteFill>
      <Room t={t} dur={dur} drift={drift} />
      <svg width={1080} height={1920} viewBox="0 0 1080 1920" style={{ position: "absolute", inset: 0 }}>
        <defs>
          <linearGradient id="rayStone" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#ffffff" stopOpacity={0.18} />
            <stop offset="1" stopColor="#ffffff" stopOpacity={0} />
          </linearGradient>
          <linearGradient id="raySheen" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0" stopColor="#ffffff" stopOpacity={0} />
            <stop offset="0.5" stopColor="#ffffff" stopOpacity={0.3} />
            <stop offset="1" stopColor="#ffffff" stopOpacity={0} />
          </linearGradient>
          <clipPath id="rayClip">
            <polygon points={poly} />
          </clipPath>
        </defs>

        {/* the heading: what the stone is made of */}
        <g opacity={titleIn}>
          <text x={540} y={250} textAnchor="middle" fontFamily={SANS} fontWeight={900} fontSize={72} letterSpacing={4} fill="#ffffff" stroke="#0a0e1c" strokeWidth={8} paintOrder="stroke" strokeLinejoin="round">
            {title}
          </text>
          <text x={540} y={312} textAnchor="middle" fontFamily={SANS} fontWeight={800} fontSize={50} fill={EDGE} stroke="#0a0e1c" strokeWidth={7} paintOrder="stroke" strokeLinejoin="round">
            {sub}
          </text>
        </g>

        <g transform={`translate(${P1[0]} ${P1[1]}) scale(${z}) translate(${-P1[0]} ${-P1[1]})`}>
          {/* the newspaper the stone stands on */}
          <g opacity={stoneIn}>
            <rect x={8} y={TY} width={1064} height={PAPER_H} rx={14} fill="#ece5d0" />
            {paperBars(start[0]).map(([x, y, w], i) => (
              <rect key={i} x={x} y={TY + y - 8} width={w} height={16} rx={8} fill="#3a372e" opacity={0.74} />
            ))}
            <text x={540} y={TY + PAPER_H + 64} opacity={Math.max(0, 1 - (z - 1) * 3)} textAnchor="middle" fontFamily={SANS} fontWeight={900} fontSize={52} letterSpacing={9} fill="#e6dcbc" stroke="#0a0e1c" strokeWidth={7} paintOrder="stroke" strokeLinejoin="round">
              NEWSPAPER
            </text>
            <circle cx={start[0]} cy={start[1]} r={19} fill={RAY} />
            <circle cx={start[0]} cy={start[1]} r={34 + 7 * Math.sin((t * 2 * Math.PI) / 1.4)} fill={RAY} opacity={0.3} />
          </g>

          {/* the stone */}
          <g opacity={stoneIn} transform={`translate(0 ${(1 - stoneIn) * 26})`}>
            <polygon points={poly} fill={STONE} fillOpacity={0.7} />
            <polygon points={poly} fill="url(#rayStone)" />
            <g clipPath="url(#rayClip)">
              <rect x={gx} y={TY - 640} width={130} height={760} fill="url(#raySheen)" transform={`rotate(16 ${gx} ${TY})`} />
              {wedgeOn && (
                <g opacity={wedgeA}>
                  <path d={wedge(P1, aN, aNow, 312)} fill={EXIT} fillOpacity={0.26} />
                  <path d={wedge(P1, aLim, aFar, 312)} fill={RED} fillOpacity={0.32 * redK} />
                </g>
              )}
            </g>
            <polygon points={poly} fill="none" stroke={EDGE} strokeOpacity={0.9} strokeWidth={7} strokeLinejoin="round" />
            {arrived && <line x1={e0[0]} y1={e0[1]} x2={e1[0]} y2={e1[1]} stroke={RAY} strokeWidth={11} strokeLinecap="round" opacity={0.55 + 0.45 * facetK} />}
            <line x1={sp(P[0])[0]} y1={TY} x2={sp(P[1])[0]} y2={TY} stroke="#ffffff" strokeWidth={9} strokeLinecap="round" opacity={0.9} />
          </g>

          {/* the normal and the angle of the ray to it */}
          {showsAngle && normalK > 0 && (
            <g opacity={(mode === "bounce" ? 0.7 : 1) * normalK} strokeLinecap="round">
              <line x1={plus(P1, nOut, 190)[0]} y1={plus(P1, nOut, 190)[1]} x2={plus(P1, nIn, 312)[0]} y2={plus(P1, nIn, 312)[1]} stroke="#ffffff" strokeWidth={7} strokeDasharray="18 16" strokeDashoffset={dash} opacity={0.85} />
            </g>
          )}
          {showsAngle && arcK > 0 && (
            <g>
              <path d={arc(P1, aR, aN, mode === "enter" ? 220 : 138, arcK)} fill="none" stroke="#ffffff" strokeWidth={8} strokeLinecap="round" />
              {mode === "enter" && <NumBox c={labelC} text={incText} dt={since("box")} />}
              {mode === "bounce" && <NumText c={incC} text={incText} dt={since("lab")} />}
            </g>
          )}

          {/* the limit: how far from the normal light can still leave (the line sweeps out from the normal) */}
          {sweep > 0 && (
            <g strokeLinecap="round">
              <line x1={P1[0]} y1={P1[1]} x2={plus(P1, [Math.cos(rad(aNow)), Math.sin(rad(aNow))], 375)[0]} y2={plus(P1, [Math.cos(rad(aNow)), Math.sin(rad(aNow))], 375)[1]} stroke="#ffffff" strokeWidth={8} strokeDasharray="5 22" strokeDashoffset={dash} />
              <path d={arc(P1, aN, aNow, 225, 1)} fill="none" stroke={EXIT} strokeWidth={8} strokeLinecap="round" />
            </g>
          )}
          {(mode === "diamond" || mode === "glass") && <NumBox c={limitC} text={limText} dt={since("box")} />}

          {/* the ray: yellow rising, white once reflected, green once it is outside; light runs along it */}
          {drawn.map((l, i) => (
            <RayLine key={i} poly={l.q} color={l.color} breathe={breathe} head={l.k > 0 && l.k < 1} />
          ))}
          {mode === "glass" && <RayLine poly={partialPoly([pts[0], plus(pts[0], [h1.refl[0], -h1.refl[1]], 230)], exitK)} color={REFL} width={8} opacity={0.35} breathe={1} />}
          {photons.map((ph, i) => (
            <g key={i} opacity={ph.a}>
              <circle cx={ph.c[0]} cy={ph.c[1]} r={22} fill="#ffffff" opacity={0.28} />
              <circle cx={ph.c[0]} cy={ph.c[1]} r={10} fill="#ffffff" />
            </g>
          ))}
          {arrived && (
            <circle cx={P1[0]} cy={P1[1]} r={20 + 8 * Math.sin((t * 2 * Math.PI) / 1.2)} fill={mode === "glass" || mode === "shallow" ? EXIT : RAY} opacity={0.3} />
          )}

          {/* bounce: the ray is past the limit, so the light is sent back and nothing leaves there */}
          {mode === "bounce" && (
            <g>
              <Flash p={P1} dt={since("flash0")} />
              {hits[1] && <Flash p={pts[1]} dt={since("flash1")} />}
              {since("cross") > 0 && (() => {
                const k = spring({ frame: since("cross") * FPS, fps: FPS, config: { damping: 10, stiffness: 260, mass: 0.6 } });
                const c = plus(P1, nOut, 215);
                return (
                  <g opacity={Math.min(1, since("cross") / 0.05)}>
                    <line x1={P1[0] + nOut[0] * 30} y1={P1[1] + nOut[1] * 30} x2={c[0]} y2={c[1]} stroke={RED} strokeWidth={8} strokeDasharray="5 18" strokeDashoffset={dash} strokeLinecap="round" />
                    <g transform={`translate(${c[0]} ${c[1]}) scale(${k})`} stroke={RED} strokeWidth={16} strokeLinecap="round">
                      <line x1={-40} y1={-40} x2={40} y2={40} stroke="#0a0e1c" strokeWidth={30} />
                      <line x1={40} y1={-40} x2={-40} y2={40} stroke="#0a0e1c" strokeWidth={30} />
                      <line x1={-40} y1={-40} x2={40} y2={40} />
                      <line x1={40} y1={-40} x2={-40} y2={40} />
                    </g>
                  </g>
                );
              })()}
            </g>
          )}
          {mode === "shallow" && <Flash p={P1} dt={since("flash0")} />}

        </g>

        {/* the viewer's eye (it stays put while the picture pushes in), and what reaches it */}
        <line x1={eyeC[0]} y1={eyeC[1] + 52} x2={eyeC[0]} y2={zp(sp(P[4]))[1] - 10} stroke="#ffffff" strokeWidth={5} strokeDasharray="3 13" strokeLinecap="round" opacity={0.55 * eyeK} />
        {(mode === "glass" || mode === "shallow") && exitK > 0.97 && (
          <line x1={zp(exitEnd)[0]} y1={zp(exitEnd)[1]} x2={eyeC[0] - 40} y2={eyeC[1] + 8} stroke={EXIT} strokeWidth={6} strokeDasharray="4 16" strokeDashoffset={dash} strokeLinecap="round" opacity={0.85} />
        )}
        <Eye c={eyeC} k={eyeK} />
        {mode === "bounce" && p.verdict !== false && <Verdict c={[eyeC[0] - 70 - (textWidth("DARK", 54) + 150) / 2 - 16, eyeC[1]]} text="DARK" ok={false} dt={t - 0.8 * dur} />}
        {mode === "glass" && p.verdict !== false && <Verdict c={[eyeC[0] + 70 + (textWidth("CLEAR", 54) + 150) / 2 + 16, eyeC[1]]} text="CLEAR" ok dt={t - 0.7 * dur} />}

        {mode === "shallow" && since("label") > 0 && <NumBox c={[num(p.labelX, 0.27) * 1080, num(p.labelY, 0.225) * 1920]} text={str(p.label, "light leaks")} dt={since("label")} size={56} />}
      </svg>
    </AbsoluteFill>
  );
};
