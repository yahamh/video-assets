import React, { useEffect, useState } from "react";
import "@fontsource/inter/700.css";
import "@fontsource/inter/800.css";
import "@fontsource/inter/900.css";
import "@fontsource/playfair-display/400-italic.css";
import "@fontsource/playfair-display/700.css";
import "@fontsource/playfair-display/700-italic.css";
import "@fontsource/playfair-display/900.css";
import "@fontsource/space-mono/700.css";
import "@fontsource/instrument-serif/400-italic.css";
import { AbsoluteFill, Audio, Sequence, continueRender, delayRender, interpolate, staticFile, useCurrentFrame } from "remotion";
import { BG, FPS, clamp, easeOut, prog } from "./look";
import { Badge, Captions, HookText, Overlay, chunk, timeWords } from "./Frame";
import { EDU_MUSIC, EduCaptions } from "./Edu";
import { Story, speakSeconds, timeline } from "./story";
import { sceneSfx } from "./sfx";
import { TRIM, duck, musicDuck } from "./mix";
import { SceneProps } from "./scenes/types";
import { Parcel } from "./scenes/Parcel";
import { Mine } from "./scenes/Mine";
import { Ship } from "./scenes/Ship";
import { Gift } from "./scenes/Gift";
import { Cut } from "./scenes/Cut";
import { Crown } from "./scenes/Crown";
import { End } from "./scenes/End";
import { Reveal } from "./scenes/Reveal";
import { Journey } from "./scenes/Journey";
import { Stranger } from "./scenes/Stranger";
import { Title } from "./scenes/Title";
import { Jewel } from "./scenes/Jewel";
import { Portrait } from "./scenes/Portrait";
import { Cast } from "./scenes/Cast";
import { Hook } from "./scenes/Hook";
import { Photo } from "./scenes/Photo";
import { Compare } from "./scenes/Compare";
import { Clip } from "./scenes/Clip";
import { Rays } from "./scenes/Rays";
import { Grid } from "./scenes/Grid";
import { Steps } from "./scenes/Steps";
import { Mix } from "./scenes/Mix";
import { Real } from "./scenes/Real";
import { Piece } from "./scenes/Piece";
import { LookId, NewBadge, NewCaptions, NewEnd, NewHook, NewLookCtx, NewOverlay, PieceDef, isNewLook, newLookScene } from "./styles/newlook";
import { LOOKS } from "./styles/looks";
import { LpEnd } from "./lp/scenes";
import { lowPolyScene } from "./lp/registry";
import { paperScene } from "./paper/registry";
import { PaperEnd } from "./paper/scenes";
import { PaperBadge, PaperCaptions, PaperHook, PaperOverlay } from "./paper/frame";
import { CREAM, PAPER, PaperTone } from "./paper/kit";
import { PAPER_TONES, ThemeDefs, ThemeOverlay, ThemedScenes, ThemedUi } from "./paper/themes";

export const SCENES: Record<string, React.FC<SceneProps>> = {
  parcel: Parcel,
  mine: Mine,
  ship: Ship,
  gift: Gift,
  cut: Cut,
  crown: Crown,
  reveal: Reveal,
  journey: Journey,
  stranger: Stranger,
  title: Title,
  jewel: Jewel,
  portrait: Portrait,
  cast: Cast,
  hook: Hook,
  photo: Photo,
  compare: Compare,
  clip: Clip,
  rays: Rays,
  grid: Grid,
  steps: Steps,
  mix: Mix,
  real: Real,
  piece: Piece,
};

const f = (s: number) => Math.round(s * FPS);
const PUNCH_S = 0.3;

// One scene. It cuts in hard with a quick zoom settle and a flash, then keeps pushing in slowly.
// In the paper look the cut is softer: a small settle and a cream flash.
const SceneSlot: React.FC<{ kind: string; p: Record<string, unknown>; len: number; first: boolean; hook: boolean; look: string; idx: number; number: number; heroDef: PieceDef; edu?: boolean }> = ({ kind, p, len, first, hook, look, idx, number, heroDef, edu }) => {
  const t = useCurrentFrame() / FPS;
  const nl = isNewLook(look);
  const paper = look === "paper" || nl;
  const tone = React.useContext(PaperTone);
  const Scene = (look === "paper" && paperScene(kind, p)) || (look === "lowpoly" && lowPolyScene(kind, p)) || (nl && newLookScene(kind)) || SCENES[kind];
  if (!Scene) throw new Error(`Unknown scene "${kind}"`);
  const settle = first ? 1 : easeOut(prog(t, 0, PUNCH_S));
  // the education format cuts hard like the Shorts it follows: a small settle, no flash, no slow push (the clips move by themselves)
  const scale = edu ? 1 + 0.04 * (1 - settle) : paper ? (1.05 - 0.05 * settle) * (1 + 0.03 * Math.min(1, t / Math.max(1, len))) : (1.14 - 0.14 * settle) * (1 + 0.06 * Math.min(1, t / Math.max(1, len)));
  const flash = first || edu ? 0 : interpolate(t, [0, 0.12], [paper ? 0.4 : 0.55, 0], clamp);
  return (
    <AbsoluteFill style={nl ? { background: LOOKS[look as LookId].base } : look === "paper" ? { background: tone } : undefined}>
      <NewLookCtx.Provider value={{ look: (nl ? look : "jewelbox") as LookId, idx, number, hero: heroDef }}>
        <AbsoluteFill style={{ transform: `scale(${scale})` }}>
          <Scene t={t} dur={len} p={p} hook={hook} {...(edu ? { edu: true } : {})} />
        </AbsoluteFill>
      </NewLookCtx.Provider>
      {flash > 0 && <AbsoluteFill style={{ background: nl ? "#fff6dd" : paper ? CREAM : "#fff6dd", opacity: nl ? flash * 0.6 : flash }} />}
    </AbsoluteFill>
  );
};

const CaptionSlot: React.FC<{ text: string; speak: number; len: number; words?: { w: string; a: number; b: number }[]; paper: boolean; look: string }> = ({ text, speak, len, words, paper, look }) => {
  const t = useCurrentFrame() / FPS;
  if (isNewLook(look)) return <NewCaptions look={look} words={timeWords(text, speak, words)} t={t} end={len} />;
  const Caps = paper ? PaperCaptions : Captions;
  return <Caps words={timeWords(text, speak, words)} t={t} end={len} />;
};

// The education format's captions of one line: word by word with the voice, one yellow box on the line's key words.
const EduCaptionSlot: React.FC<{ text: string; speak: number; words?: { w: string; a: number; b: number }[]; keys?: string[]; box?: string[]; lead?: boolean }> = ({ text, speak, words, keys, box, lead }) => {
  const t = useCurrentFrame() / FPS;
  return <EduCaptions words={timeWords(text, speak, words)} keys={keys} box={box} t={t} lead={lead} />;
};

const SceneEnd: React.FC<{ p: Record<string, unknown>; look: string; number: number; heroDef: PieceDef }> = ({ p, look, number, heroDef }) => {
  const t = useCurrentFrame() / FPS;
  if (isNewLook(look)) {
    return (
      <NewLookCtx.Provider value={{ look, idx: 9, number, hero: heroDef }}>
        <AbsoluteFill>
          <NewEnd t={t} dur={2} p={p} look={look} />
          <AbsoluteFill style={{ background: "#fff6dd", opacity: interpolate(t, [0, 0.12], [0.3, 0], clamp) }} />
        </AbsoluteFill>
      </NewLookCtx.Provider>
    );
  }
  const Card = look === "paper" ? PaperEnd : look === "lowpoly" ? LpEnd : End;
  return (
    <AbsoluteFill>
      <Card t={t} dur={2} p={p} />
      <AbsoluteFill style={{ background: look === "paper" ? CREAM : "#fff6dd", opacity: interpolate(t, [0, 0.12], [0.5, 0], clamp) }} />
    </AbsoluteFill>
  );
};

export const StoryVideo: React.FC<{ story: Story }> = ({ story }) => {
  const frame = useCurrentFrame();
  const [fonts] = useState(() => delayRender("fonts"));
  useEffect(() => {
    Promise.all(
      ['800 80px "Inter"', '900 100px "Inter"', '700 30px "Inter"', 'italic 400 50px "Playfair Display"', 'italic 700 50px "Playfair Display"', '700 50px "Playfair Display"', '900 50px "Playfair Display"', '700 60px "Space Mono"', 'italic 400 100px "Instrument Serif"'].map((x) => document.fonts.load(x)),
    ).then(() => continueRender(fonts));
  }, [fonts]);

  const { slots, endStart, total } = timeline(story);
  // where a voice is speaking, for the sounds to duck under (src/mix.ts)
  const spoken = slots.filter((s) => s.line.audio).map((s) => [s.start, s.start + speakSeconds(s.line)] as const);
  const edu = story.format === "edu"; // the education look (src/Edu.tsx): full-frame pictures, new captions, no frame, badge, hook or end card
  const look = story.style ?? "drawn";
  const nl = isNewLook(look);
  const heroDef = ((story as unknown as { piece?: PieceDef }).piece ?? {}) as PieceDef;
  const paper = look === "paper";
  const bright = paper || nl;
  const theme = paper ? story.theme ?? "cream" : "cream";
  // the paper look trades the dark hits for light ones: a bell for the boom, a pop for an impact or a crack
  const BRIGHT: Record<string, string> = { boom: "bell", impact: "pop", crack: "pop", heartbeat: "pluck", creak: "drip", horn: "bell", steps: "pluck" };
  const t = frame / FPS;
  const voiced = slots.some((s) => s.line.audio);
  // the music sits 10 dB under the voice and a little lower still while it speaks (src/mix.ts); in the education format 4 dB
  // lower again, with a short tail (a second at the end instead of a second and a half)
  const musicVolume = (fr: number) =>
    interpolate(fr / FPS, [0, 0.3, total - (edu ? 0.9 : 1.5), total], [0, 1, 1, 0], clamp) * (voiced ? (edu ? 0.16 * EDU_MUSIC : 0.16) * musicDuck(fr / FPS, spoken) : 0.36);
  // the sound between two scenes changes from one to the next, and from one video to the next
  const TRANS = paper ? ["whoosh", "page", "swish", "whoosh2", "zip", "flutter"] : ["whoosh", "whoosh2", "swish", "flutter", "zip"];
  const trans = (i: number) => TRANS[(i * (TRANS.length - 1) + story.number) % TRANS.length];
  const sounds = slots.flatMap((s, i) => [
    ...(i > 0 ? [{ at: s.start - 0.06, name: trans(i), vol: edu ? 0.3 : 0.55 }] : []),
    ...sceneSfx(s.line.scene, s.len).map((x) => ({ ...x, at: s.start + x.at })),
    ...(s.line.sfx ?? []).map((x) => ({ ...x, at: s.start + x.at })),
  ]);
  if (!edu) sounds.push({ at: endStart - 0.06, name: "whoosh", vol: 0.5 }, { at: endStart + 0.1, name: "shimmer", vol: 0.6 });
  if (bright) {
    sounds.push({ at: endStart + 0.1, name: "bell", vol: 0.6 });
    // a soft pluck as each group of caption words comes up
    slots.forEach((s, i) => {
      if (i === 0 && story.hook) return;
      chunk(timeWords(s.line.text, speakSeconds(s.line), s.line.words)).forEach((g, j) => sounds.push({ at: s.start + g[0].a - 0.02, name: "pluck", vol: j % 2 ? 0.16 : 0.2 }));
    });
  }
  // The hook: a hit on the very first frame, the hook words instead of captions for the first line, and the series name
  // only once the hook has gone.
  const hook = edu ? undefined : story.hook;
  const hookOut = hook ? slots[0].len : 0;
  if (hook) sounds.push({ at: 0, name: "boom", vol: 0.75 }, { at: 0, name: "shimmer", vol: 0.7 });
  if (bright) sounds.forEach((x) => (x.name = BRIGHT[x.name] ?? x.name));
  // Which file each sound plays. With the key of the music known (story.tonal), the notes are notes of the chord that is
  // playing: caption plucks walk up and down the chord, bells ring on its root, the shimmer is in the key.
  const tonal = story.tonal;
  let note = 0;
  const played = sounds
    .filter((x) => x.at >= 0 && x.at < total)
    .sort((a, b) => a.at - b.at)
    .map((x) => {
      if (!tonal) return { x, src: `sfx/${x.name}.wav` };
      const bar = Math.floor(x.at / tonal.bar) % tonal.prog.length;
      if (x.name === "pluck" || x.name === "drip") {
        const notes = tonal.prog[bar];
        const per = Math.max(1, 2 * notes.length - 2);
        const j = note++ % per;
        return { x, src: `${tonal.dir}/n${notes[j < notes.length ? j : per - j]}.wav` };
      }
      if (x.name === "bell") return { x, src: `${tonal.dir}/bell-${tonal.roots[bar]}.wav` };
      if (x.name === "shimmer") return { x, src: `${tonal.dir}/shimmer.wav` };
      return { x, src: `sfx/${x.name}.wav` };
    });
  // the paper plate header stays from the first frame, like the top of a book's plate
  const Hook = paper ? PaperHook : HookText;
  const NL = nl ? (look as LookId) : null;
  const badge = Math.min(paper ? 1 : interpolate(t, [hookOut, hookOut + 0.3], [hook ? 0 : 1, 1], clamp), interpolate(t, [endStart - 0.1, endStart], [1, 0], clamp));

  return (
    <PaperTone.Provider value={PAPER_TONES[theme] ?? PAPER}>
    <AbsoluteFill style={{ background: NL ? LOOKS[NL].base : paper ? PAPER_TONES[theme] ?? PAPER : BG }}>
      {paper && theme !== "cream" ? <ThemeDefs /> : null}
      <ThemedScenes theme={theme}>
      {slots.map((s, i) => (
        <Sequence key={i} from={f(s.start)} durationInFrames={f(s.len)} layout="none">
          <SceneSlot kind={s.line.scene.kind} p={s.line.scene} len={s.len} first={i === 0} hook={i === 0 && !!hook} look={look} idx={i} number={story.number} heroDef={heroDef} edu={edu} />
        </Sequence>
      ))}
      {!edu && (
        <Sequence from={f(endStart)} layout="none">
          <SceneEnd p={story.end ?? {}} look={look} number={story.number} heroDef={heroDef} />
        </Sequence>
      )}
      </ThemedScenes>
      <ThemedUi theme={theme}>
      {!edu && (NL ? <NewOverlay look={NL} frame={frame} /> : paper ? <PaperOverlay frame={frame} /> : <Overlay frame={frame} />)}
      {!edu && (NL ? <NewBadge look={NL} number={story.number} opacity={badge} /> : paper ? <PaperBadge number={story.number} plate={story.plate} opacity={badge} /> : <Badge number={story.number} series={story.series} opacity={badge} />)}
      {hook && t < hookOut && NL && <NewHook look={NL} text={hook.text} gold={hook.gold ?? []} t={t} out={hookOut} />}
      {hook && t < hookOut && !NL && (
        <Hook text={hook.text} gold={hook.gold ?? []} t={t} out={hookOut} words={hook.text === slots[0].line.text ? timeWords(hook.text, speakSeconds(slots[0].line), slots[0].line.words) : undefined} />
      )}
      {slots.map((s, i) => (hook && i === 0 ? null :
        <Sequence key={`c${i}`} from={f(s.start)} durationInFrames={f(s.len)} layout="none">
          {edu ? (
            <EduCaptionSlot text={s.line.text} speak={speakSeconds(s.line)} words={s.line.words} keys={s.line.key} box={s.line.box} lead={i === 0} />
          ) : (
            <CaptionSlot text={s.line.text} speak={speakSeconds(s.line)} len={s.len} words={s.line.words} paper={paper} look={look} />
          )}
        </Sequence>
      ))}
      </ThemedUi>
      <ThemeOverlay theme={theme} />
      {slots.map((s, i) =>
        s.line.audio ? (
          <Sequence key={`v${i}`} from={f(s.start)} layout="none">
            <Audio src={staticFile(s.line.audio)} />
          </Sequence>
        ) : null,
      )}
      {played.map(({ x, src }, i) => {
        // quieter than the voice: the loud files trimmed, and all of them ducked while a line is read (src/mix.ts)
        const level = (x.vol ?? 1) * (TRIM[x.name] ?? 1) * (voiced ? 0.5 : 0.62);
        return (
          <Sequence key={`s${i}`} from={f(x.at)} layout="none">
            <Audio src={staticFile(src)} volume={voiced ? (fr: number) => level * duck(x.at + fr / FPS, spoken) : level} />
          </Sequence>
        );
      })}
      {story.music ? <Audio src={staticFile(story.music)} volume={musicVolume} /> : null}
    </AbsoluteFill>
    </PaperTone.Provider>
  );
};
