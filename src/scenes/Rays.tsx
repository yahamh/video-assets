import React from "react";
import { spring } from "remotion";
import { FPS, SANS, ease, easeOut, prog } from "../look";
import { EDU_INK, EDU_NAVY, EDU_YELLOW, textWidth } from "../Edu";
import { SceneProps, num, str } from "./types";

type V = [number, number];

// Light inside a faceted stone, drawn as a section through it with exact geometry (education format). A ray rises through the
// flat bottom (the table, sitting on a newspaper) and meets a pavilion facet; at the facet it is bent by Snell's law or, past the
// critical angle, reflected whole. The path is traced from the stone's real shape, so every angle on screen is the true one.
//
// Options:
//   mode     "enter" the ray rises and meets the facet, its angle shown; "diamond" the limit of 24.4 degrees, the ray is past it,
//            total reflection and a red cross where it cannot leave; "bounce" it crosses to the other facet and goes back down
//            through the table; "glass" (n 1.5) the same ray is under the limit and walks out; "shallow" (pavilion 30, crown 38)
//            a shallow cut: it reflects once and leaks out of the side.
//   pavilion angle of the pavilion facets from the girdle plane, in degrees (40.75; 30 for "shallow")
//   crown    angle of the crown facets (34.5; 38 for "shallow")
//   n        refractive index (2.417 diamond, 1.5 glass); the critical angle is asin(1 / n)
//   table    width of the table as a share of the girdle (0.7), x  where the ray enters, as a share of the radius (0.3)
//   limitDigits  decimals in the critical angle's number (1; 0 for glass, so 41.8 reads 42)
//   title, sub   the two lines at the top (default: DIAMOND / n = 2.417, GLASS / n = 1.5)
//   label    "shallow" only: the boxed words (default "shallow cut leaks")
//   at       when each beat happens, 0 to 1 across the line, to line the pictures up with the words; names per mode below
// Everything is a pure function of the scene's clock t, easing in; the scene works at any length.

const S = 400; // pixels per radius of the stone
const CX = 540; // the stone's middle
const TY = 1010; // where the table (flat bottom) is
const START = 0.15; // the paper, below the table, where the ray starts (in radii)

const RAY = "#FFC83D";
const REFL = "#ffffff";
const EXIT = "#7CFC9A";
const RED = "#FF4D4D";
const STONE = "#1b4f72";
const EDGE = "#9fd2ff";

// the newspaper's lines of print, as little word-bars (x, y, width), left clear where the ray starts
const PAPER: [number, number, number][] = (() => {
  const out: [number, number, number][] = [];
  const widths = [96, 140, 70, 118, 84, 150, 100, 126];
  [26, 52, 78].forEach((y, row) => {
    let x = 146 + row * 22;
    for (let k = row * 3; x < 920; k++) {
      const w = widths[k % widths.length];
      if (x + w > 930) break;
      if (!(x + w > 596 && x < 724)) out.push([x, y, w]);
      x += w + 24;
    }
  });
  return out;
})();

const rad = (d: number) => (d * Math.PI) / 180;
const deg = (r: number) => (r * 180) / Math.PI;
const sp = (p: V): V => [CX + p[0] * S, TY - p[1] * S];
const dot = (a: V, b: V) => a[0] * b[0] + a[1] * b[1];
const mix = (a: V, b: V, k: number): V => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k];
const plus = (a: V, d: V, l: number): V => [a[0] + d[0] * l, a[1] + d[1] * l];
const dist = (a: V, b: V) => Math.hypot(b[0] - a[0], b[1] - a[1]);

type Mode = "enter" | "diamond" | "bounce" | "glass" | "shallow";
const MODES: Record<Mode, { n: number; pav: number; crown: number; title: string; sub: string; at: Record<string, number> }> = {
  enter: { n: 2.417, pav: 40.75, crown: 34.5, title: "DIAMOND", sub: "n = 2.417", at: { stone: 0.1, rise0: 0.1, rise1: 0.5, normal: 0.48, arc: 0.56, box: 0.7 } },
  diamond: { n: 2.417, pav: 40.75, crown: 34.5, title: "DIAMOND", sub: "n = 2.417", at: { stone: 0.08, limit0: 0.28, limit1: 0.5, box: 0.46, flash: 0.7, cross: 0.76 } },
  bounce: { n: 2.417, pav: 40.75, crown: 34.5, title: "DIAMOND", sub: "n = 2.417", at: { stone: 0.08, flash0: 0.04, a0: 0.1, a1: 0.42, flash1: 0.42, b0: 0.42, b1: 0.72, out0: 0.72, out1: 0.94 } },
  glass: { n: 1.5, pav: 40.75, crown: 34.5, title: "GLASS", sub: "n = 1.5", at: { stone: 0.08, limit0: 0.26, limit1: 0.48, box: 0.44, out0: 0.58, out1: 0.84 } },
  shallow: { n: 2.417, pav: 30, crown: 38, title: "DIAMOND", sub: "n = 2.417", at: { stone: 0.1, rise0: 0.06, rise1: 0.3, flash0: 0.3, a0: 0.3, a1: 0.55, out0: 0.55, out1: 0.82, label: 0.4 } },
};

// The stone's section, y up, radius 1, table (the flat bottom) at y = 0: table, right crown facet, right girdle wall, right
// pavilion facet, left pavilion facet, left girdle wall, left crown facet (edges 0 to 6), counter-clockwise.
const stone = (pav: number, crown: number, table: number, girdle: number): V[] => {
  const hc = (1 - table) * Math.tan(rad(crown));
  const top = hc + girdle + Math.tan(rad(pav));
  return [[-table, 0], [table, 0], [1, hc], [1, hc + girdle], [0, top], [-1, hc + girdle], [-1, hc]];
};

type Hit = { p: V; edge: number; n: V; ang: number; tir: boolean; out: V };

// The ray from (x0, 0) going up, followed through the stone: at each facet it is reflected whole when it meets it past the
// critical angle, else it leaves bent by Snell's law (sin out = n sin in) and the trace ends.
const trace = (P: V[], n: number, x0: number): Hit[] => {
  const crit = deg(Math.asin(1 / n));
  let pos: V = [x0, 0];
  let d: V = [0, 1];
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
    if (ang > crit) {
      const out: V = [d[0] - 2 * cosi * nrm[0], d[1] - 2 * cosi * nrm[1]];
      hits.push({ p: hit, edge: best.i, n: nrm, ang, tir: true, out });
      pos = hit;
      d = out;
    } else {
      const phi = Math.asin(Math.min(1, n * Math.sin(rad(ang))));
      const t: V = [d[0] - cosi * nrm[0], d[1] - cosi * nrm[1]];
      const tl = Math.hypot(t[0], t[1]);
      const out: V = tl > 1e-9 ? [Math.cos(phi) * nrm[0] + (Math.sin(phi) * t[0]) / tl, Math.cos(phi) * nrm[1] + (Math.sin(phi) * t[1]) / tl] : nrm;
      hits.push({ p: hit, edge: best.i, n: nrm, ang, tir: false, out });
      break;
    }
  }
  return hits;
};

// A ray from a to b, drawn up to the share k of its length, with a soft glow and a bright dot at its tip while it travels.
const Ray: React.FC<{ a: V; b: V; k: number; color: string; width?: number; opacity?: number }> = ({ a, b, k, color, width = 9, opacity = 1 }) => {
  if (k <= 0) return null;
  const e = mix(a, b, Math.min(1, k));
  const travelling = k < 1;
  return (
    <g opacity={opacity} strokeLinecap="round" fill="none">
      <line x1={a[0]} y1={a[1]} x2={e[0]} y2={e[1]} stroke={color} strokeWidth={width * 2.6} opacity={0.16} />
      <line x1={a[0]} y1={a[1]} x2={e[0]} y2={e[1]} stroke={color} strokeWidth={width * 1.6} opacity={0.3} />
      <line x1={a[0]} y1={a[1]} x2={e[0]} y2={e[1]} stroke={color} strokeWidth={width} />
      {travelling && <circle cx={e[0]} cy={e[1]} r={width * 1.3} fill="#ffffff" stroke="none" />}
    </g>
  );
};

// The flash of a total reflection: a ring that spreads and fades, and a short star.
const Flash: React.FC<{ p: V; dt: number }> = ({ p, dt }) => {
  if (dt < 0 || dt > 0.55) return null;
  const k = dt / 0.55;
  const r = 16 + 78 * easeOut(k);
  return (
    <g opacity={1 - k} stroke="#ffffff" fill="none" strokeLinecap="round">
      <circle cx={p[0]} cy={p[1]} r={r} strokeWidth={9 * (1 - k) + 2} />
      <circle cx={p[0]} cy={p[1]} r={22 * (1 - k)} fill="#ffffff" stroke="none" opacity={0.9} />
      {[0, 45, 90, 135, 180, 225, 270, 315].map((a) => (
        <line key={a} x1={p[0] + Math.cos(rad(a)) * (r * 0.5)} y1={p[1] + Math.sin(rad(a)) * (r * 0.5)} x2={p[0] + Math.cos(rad(a)) * (r * 1.05 + 16)} y2={p[1] + Math.sin(rad(a)) * (r * 1.05 + 16)} strokeWidth={6} />
      ))}
    </g>
  );
};

// A boxed number, yellow with dark letters: the one number each beat is about.
const NumBox: React.FC<{ c: V; text: string; dt: number; size?: number }> = ({ c, text, dt, size = 58 }) => {
  if (dt < 0) return null;
  const k = spring({ frame: dt * FPS, fps: FPS, config: { damping: 10, stiffness: 300, mass: 0.5 } });
  const w = textWidth(text, size) + 46;
  const h = size * 1.4;
  return (
    <g transform={`translate(${c[0]} ${c[1]}) scale(${k})`} opacity={Math.min(1, dt / 0.05)}>
      <rect x={-w / 2} y={-h / 2} width={w} height={h} rx={14} fill={EDU_YELLOW} stroke="#0a0e1c" strokeWidth={5} />
      <text textAnchor="middle" dy="0.36em" fontFamily={SANS} fontWeight={900} fontSize={size} fill={EDU_INK}>
        {text}
      </text>
    </g>
  );
};

// A number as plain white letters with a dark edge, for the angles that are not the point of the beat.
const NumText: React.FC<{ c: V; text: string; opacity: number; size?: number }> = ({ c, text, opacity, size = 50 }) => (
  <text x={c[0]} y={c[1]} dy="0.36em" textAnchor="middle" fontFamily={SANS} fontWeight={900} fontSize={size} fill="#ffffff" stroke="#0a0e1c" strokeWidth={9} strokeLinejoin="round" paintOrder="stroke" opacity={opacity}>
    {text}
  </text>
);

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

export const Rays: React.FC<SceneProps> = ({ t, dur, p }) => {
  const mode = (str(p.mode, "enter") in MODES ? str(p.mode, "enter") : "enter") as Mode;
  const def = MODES[mode];
  const n = num(p.n, def.n);
  const pav = num(p.pavilion, def.pav);
  const crown = num(p.crown, def.crown);
  const table = num(p.table, 0.7);
  const x0 = num(p.x, 0.3);
  const at = { ...def.at, ...(p.at && typeof p.at === "object" ? (p.at as Record<string, number>) : {}) };
  const f = (name: string) => (at[name] ?? 0) * dur; // a beat, in seconds
  const grow = (a: string, b: string) => ease(prog(t, f(a), f(b)));
  const since = (name: string) => t - f(name);
  const crit = deg(Math.asin(1 / n));
  const limitDigits = num(p.limitDigits, 1);

  // the stone and the ray's path through it
  const P = stone(pav, crown, table, 0.04);
  const hits = trace(P, n, x0);
  const poly = P.map((q) => sp(q).join(",")).join(" ");
  const start = sp([x0, -START]);
  const h1 = hits[0];
  const P1 = sp(h1.p);
  const nOut: V = [h1.n[0], -h1.n[1]]; // the facet's outward normal on screen
  const nIn: V = [-nOut[0], -nOut[1]];
  const down: V = [0, 1]; // back along the rising ray
  const aN = angleOf(nIn);
  const aR = angleOf(down);
  const side = aR > aN ? 1 : -1; // which way from the normal the ray lies
  const aLim = aN + side * crit;
  const aFar = aN + side * 90;

  const stoneIn = mode === "enter" || t < f("stone") ? ease(prog(t, 0, Math.max(0.01, f("stone")))) : 1;
  const incidence = fmt(h1.ang, 2);
  const limitText = fmt(crit, limitDigits);
  const title = str(p.title, def.title);
  const sub = str(p.sub, `n = ${fmt(n, 3)}`);

  // the points of the path on screen: the ray from the paper, then each reflection; a leaving ray goes on from the last one
  const pts: V[] = [start, ...hits.map((h) => sp(h.p))];
  const last = hits[hits.length - 1];
  const outLen = mode === "glass" ? 270 : mode === "shallow" ? 150 : 130;
  const outDir: V = [last.out[0], -last.out[1]];
  const exitEnd = plus(pts[pts.length - 1], outDir, outLen);
  const segK = (i: number) => {
    switch (mode) {
      case "enter":
        return i === 0 ? grow("rise0", "rise1") : 0;
      case "diamond":
        return i === 0 ? 1 : i === 1 ? Math.min(1, 150 / dist(pts[1], pts[2] ?? pts[1])) * ease(prog(t, f("flash"), f("flash") + 0.18 * dur)) : 0;
      case "bounce":
        return i === 0 ? 1 : i === 1 ? grow("a0", "a1") : i === 2 ? grow("b0", "b1") : 0;
      case "shallow":
        return i === 0 ? grow("rise0", "rise1") : i === 1 ? grow("a0", "a1") : 0;
      default:
        return i === 0 ? 1 : 0;
    }
  };
  const exitK = mode === "bounce" || mode === "glass" || mode === "shallow" ? grow("out0", "out1") : 0;
  const hitColor = (i: number) => (i === 0 ? RAY : REFL);

  // the facet that is hit lights up once the ray is there
  const arrived = mode === "enter" ? t >= f("rise1") : mode === "shallow" ? t >= f("rise1") : true;
  const e0 = sp(P[h1.edge]);
  const e1 = sp(P[(h1.edge + 1) % P.length]);

  // the labels: the ray's angle and the limit, each away from the lines so nothing sits on top of anything else
  const hx = aN > aR ? -1 : 1; // which side of the ray the normal lies on, on screen (-1 is left)
  const incText = `${incidence}°`;
  const limText = `${limitText}°`;
  const incW = textWidth(incText, 58) + 46;
  const labelC: V = [P1[0] + hx * (incW / 2 + 24), P1[1] + 205]; // "enter": the box next to the angle's arc
  const incC: V = [P1[0] - hx * (textWidth(incText, 50) / 2 + 32), P1[1] + 218]; // diamond, glass: white, on the ray's far side
  const beyond = aN + (aN > aR ? 1 : -1) * 12;
  const limitC: V = plus(P1, [Math.cos(rad(beyond)), Math.sin(rad(beyond))], mode === "glass" ? 275 : 300); // the box beyond the normal
  const arcK = mode === "enter" ? grow("arc", "box") : 1;
  const limitK = mode === "diamond" || mode === "glass" ? grow("limit0", "limit1") : 0;
  const bigArc = 180;
  const shows = mode === "enter" || mode === "diamond" || mode === "glass";

  return (
    <svg width={1080} height={1920} viewBox="0 0 1080 1920" style={{ position: "absolute", inset: 0 }}>
      <defs>
        <radialGradient id="rayBg" cx="0.5" cy="0.42" r="0.75">
          <stop offset="0" stopColor="#12294d" />
          <stop offset="1" stopColor={EDU_NAVY} />
        </radialGradient>
        <linearGradient id="rayStone" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#ffffff" stopOpacity={0.16} />
          <stop offset="1" stopColor="#ffffff" stopOpacity={0} />
        </linearGradient>
        <clipPath id="rayClip">
          <polygon points={poly} />
        </clipPath>
      </defs>
      <rect width={1080} height={1920} fill="url(#rayBg)" />

      {/* the heading: what the stone is made of */}
      <g opacity={ease(prog(t, 0, 0.3))}>
        <text x={540} y={262} textAnchor="middle" fontFamily={SANS} fontWeight={900} fontSize={70} letterSpacing={4} fill="#ffffff">
          {title}
        </text>
        <text x={540} y={330} textAnchor="middle" fontFamily={SANS} fontWeight={800} fontSize={48} fill={EDGE}>
          {sub}
        </text>
      </g>

      {/* the newspaper the stone stands on */}
      <g opacity={stoneIn}>
        <rect x={110} y={TY} width={860} height={104} rx={12} fill="#ece5d0" />
        {PAPER.map(([x, y, w], i) => (
          <rect key={i} x={x} y={TY + y - 7} width={w} height={14} rx={7} fill="#3a372e" opacity={0.74} />
        ))}
        <text x={540} y={TY + 104 + 62} textAnchor="middle" fontFamily={SANS} fontWeight={900} fontSize={44} letterSpacing={8} fill="#d9cfae">
          NEWSPAPER
        </text>
        <circle cx={start[0]} cy={start[1]} r={17} fill={RAY} />
        <circle cx={start[0]} cy={start[1]} r={32} fill={RAY} opacity={0.3} />
      </g>

      {/* the stone */}
      <g opacity={stoneIn} transform={`translate(0 ${(1 - stoneIn) * 24})`}>
        <polygon points={poly} fill={STONE} fillOpacity={0.7} />
        <polygon points={poly} fill="url(#rayStone)" />
        <g clipPath="url(#rayClip)">
          {limitK > 0 && (
            <g opacity={limitK}>
              <path d={wedge(P1, aN, aLim, 250)} fill={EXIT} fillOpacity={0.22} />
              <path d={wedge(P1, aLim, aFar, 250)} fill={RED} fillOpacity={0.3} />
            </g>
          )}
        </g>
        <polygon points={poly} fill="none" stroke={EDGE} strokeOpacity={0.9} strokeWidth={6} strokeLinejoin="round" />
        {arrived && <line x1={e0[0]} y1={e0[1]} x2={e1[0]} y2={e1[1]} stroke={RAY} strokeWidth={10} strokeLinecap="round" opacity={mode === "enter" ? ease(prog(t, f("rise1") - 0.15, f("rise1") + 0.1)) : 0.9} />}
        <line x1={sp(P[0])[0]} y1={TY} x2={sp(P[1])[0]} y2={TY} stroke="#ffffff" strokeWidth={8} strokeLinecap="round" opacity={0.9} />
      </g>

      {/* the normal and the angle of the ray to it */}
      {shows && (mode === "enter" ? grow("normal", "arc") : stoneIn) > 0 && (
        <g opacity={mode === "enter" ? grow("normal", "arc") : stoneIn} strokeLinecap="round">
          <line x1={plus(P1, nOut, 150)[0]} y1={plus(P1, nOut, 150)[1]} x2={plus(P1, nIn, 250)[0]} y2={plus(P1, nIn, 250)[1]} stroke="#ffffff" strokeWidth={6} strokeDasharray="16 14" opacity={0.8} />
        </g>
      )}
      {shows && arcK > 0 && (
        <g>
          <path d={arc(P1, aR, aN, mode === "enter" ? 175 : 110, arcK)} fill="none" stroke="#ffffff" strokeWidth={7} strokeLinecap="round" />
          {mode === "enter" ? <NumBox c={labelC} text={incText} dt={since("box")} /> : <NumText c={incC} text={incText} opacity={ease(prog(t, 0, 0.3))} />}
        </g>
      )}

      {/* the limit: how far from the normal light can still leave */}
      {limitK > 0 && (
        <g opacity={limitK} strokeLinecap="round">
          <line x1={P1[0]} y1={P1[1]} x2={plus(P1, [Math.cos(rad(aLim)), Math.sin(rad(aLim))], 300)[0]} y2={plus(P1, [Math.cos(rad(aLim)), Math.sin(rad(aLim))], 300)[1]} stroke="#ffffff" strokeWidth={7} strokeDasharray="4 18" />
          <path d={arc(P1, aN, aLim, bigArc, limitK)} fill="none" stroke={EXIT} strokeWidth={7} strokeLinecap="round" />
        </g>
      )}
      {(mode === "diamond" || mode === "glass") && <NumBox c={limitC} text={limText} dt={since("box")} />}

      {/* the ray: yellow rising, white once reflected, green once it is outside */}
      {pts.slice(0, -1).map((a, i) => (
        <Ray key={i} a={a} b={pts[i + 1]} k={segK(i)} color={hitColor(i)} />
      ))}
      {mode !== "enter" && !last.tir && <Ray a={pts[pts.length - 1]} b={exitEnd} k={exitK} color={EXIT} />}
      {mode === "glass" && <Ray a={pts[1]} b={plus(pts[1], [-Math.sin(2 * rad(pav)), Math.cos(2 * rad(pav))], 170)} k={exitK} color={REFL} width={7} opacity={0.35} />}

      {/* diamond: the ray is past the limit, so the light is sent back and nothing leaves */}
      {mode === "diamond" && (
        <g>
          <Flash p={P1} dt={since("flash")} />
          {since("cross") > 0 && (() => {
            const k = spring({ frame: since("cross") * FPS, fps: FPS, config: { damping: 10, stiffness: 260, mass: 0.6 } });
            const c = plus(P1, nOut, 175);
            return (
              <g opacity={Math.min(1, since("cross") / 0.05)}>
                <line x1={P1[0] + nOut[0] * 24} y1={P1[1] + nOut[1] * 24} x2={c[0]} y2={c[1]} stroke={RED} strokeWidth={7} strokeDasharray="4 16" strokeLinecap="round" />
                <g transform={`translate(${c[0]} ${c[1]}) scale(${k})`} stroke={RED} strokeWidth={14} strokeLinecap="round">
                  <line x1={-34} y1={-34} x2={34} y2={34} stroke="#0a0e1c" strokeWidth={26} />
                  <line x1={34} y1={-34} x2={-34} y2={34} stroke="#0a0e1c" strokeWidth={26} />
                  <line x1={-34} y1={-34} x2={34} y2={34} />
                  <line x1={34} y1={-34} x2={-34} y2={34} />
                </g>
              </g>
            );
          })()}
        </g>
      )}
      {mode === "bounce" && (
        <g>
          <Flash p={P1} dt={since("flash0")} />
          {hits[1] && <Flash p={sp(hits[1].p)} dt={since("flash1")} />}
        </g>
      )}
      {mode === "shallow" && (
        <g>
          <Flash p={P1} dt={since("flash0")} />
          {t >= f("label") && <NumBox c={[540, 500]} text={str(p.label, "shallow cut leaks")} dt={since("label")} size={62} />}
        </g>
      )}
    </svg>
  );
};
