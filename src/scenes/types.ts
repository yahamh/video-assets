// What every scene gets: its own clock (seconds since the scene started), its length, and its settings from the story.
// hook is true for the first scene while the hook words cover the top of the frame (scenes that care keep below them).
// edu is true in the education format (src/Edu.tsx), where a clip has a dark fallback while its file is missing and can carry
// the "?" and label overlay; left out everywhere else.
export type SceneProps = { t: number; dur: number; p: Record<string, unknown>; hook?: boolean; edu?: boolean };

export const str = (v: unknown, d: string) => (typeof v === "string" && v.length ? v : d);
export const num = (v: unknown, d: number) => (typeof v === "number" && Number.isFinite(v) ? v : d);
