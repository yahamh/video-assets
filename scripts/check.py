"""Checks stories and render lessons before they are made: the shape of the JSON, the length, the words, and repeats.

Usage: python3 scripts/check.py stories/*.json lessons/*.json
Prints every problem and exits 1 if there is one. WRITING.md (and WRITING-LESSONS.md for lessons) has the rules behind
each check.
"""
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SCENES = {p.stem.lower() for p in (ROOT / "src" / "scenes").glob("*.tsx")} - {"types", "end"}
READ_WPS, PAD_S, END_S = 3.4, 0.25, 2.0  # as in src/story.ts (voice A reads about 3.4 words a second)
LENGTH = {"story": (30.0, 40.0), "lesson": (30.0, 45.0)}
# The education format ("format": "edu", lessons from 063): George reads about 2.5 words a second, there is no end card (the
# last picture stays EDU_END_S after the last line), and voice.py speeds the reading up by at most 1.15 or slows it down by
# at most 0.9 to land between 36 and 46 s.
EDU_WPS, EDU_END_S, EDU_LENGTH, EDU_TEMPO = 2.5, 1.2, (36.0, 46.0), (0.9, 1.15)
EDU_LINE_WORDS = 18
RAYS_MODES = {"enter", "diamond", "bounce", "glass", "shallow"}
FOLDERS = {"story": "stories", "lesson": "lessons"}
LESSON_FIRST = {"compare", "photo", "clip"}  # a lesson opens on a real render: the 3D file turning into it, or the render itself
RENDERS = ROOT / "public" / "renders"
IMG = ROOT / "public" / "img"
# ali, 20 Nov 2026: "completely different pieces and changes every video, you can even include images from online of the
# subjects". From this story on every story shows its real subject and varies its hero stone (WRITING.md, "Pieces and pictures").
REAL_FROM = 310
# ali, 20 Nov 2026 ("Try all and see which one is the best"): from story 310 the three new looks take turns, one per story,
# and every story draws its own properly built piece in 3D (src/styles/newlook.tsx, gem3d.tsx; WRITING.md, "The three looks").
NEWLOOK_FROM = 310
NEW_LOOKS = ["jewelbox", "deco", "gouache"]
NEW_KINDS = {"hook", "piece", "title", "real"}
PIECES = {"ring", "eternity", "band", "bracelet", "necklace", "strand", "pearl", "earrings", "brooch", "egg", "rough", "stone"}
STONE_NAMES = {"sapphire", "ruby", "emerald", "diamond", "amethyst", "topaz", "aquamarine", "morganite", "citrine", "peridot", "tanzanite", "pink", "yellow", "blue"}
CUT_NAMES = {"round", "oval", "pear", "marquise", "heart", "cushion", "emerald", "step", "baguette", "asscher", "radiant", "princess", "square"}
METAL_NAMES = {"platinum", "yellow", "rose"}
PIECE_NUM = {"halo", "prongs", "shoulder", "petals", "stones"}
IMG_OK = {"pd": "public domain, CC0 or the Met's Open Access", "by": "CC BY, with the credit on screen and in the caption"}  # CC BY-SA never without ali's word
IMG_HOSTS = ("https://commons.wikimedia.org/", "https://www.metmuseum.org/")
# Words and phrases that make a story sound machine-written (WRITING.md, "How it should sound").
BANNED = [
    "imagine", "little did", "in a world", "here's the twist", "but here's", "here's the thing", "here's why",
    "here's the kicker", "fast forward", "dive in", "delve", "tapestry", "testament", "shrouded", "legendary", "iconic",
    "breathtaking", "stunning", "unveil", "embark", "let that sink in", "you won't believe", "mind-blowing", "insane",
    "crazy", "secret no one", "history buffs", "journey of", "timeless", "elegance", "exquisite", "masterpiece",
    "nestled", "realm", "plot twist", "wait for it", "vibrant", "pivotal", "captivating", "intricate", "underscore",
    "crucial", "rich history", "serves as", "stands as", "boasts", "quietly", "no accident", "the result?",
    "the answer?", "what happened next", "but that wasn't", "and that's when", "it's not just", "not only",
    "artificial intelligence", " ai ", "a.i.",
]


THEMES = {"cream", "watercolor", "mint", "blush", "sky"}
# ali, 5 Nov 2026: "Stop doing one color ink". These print the picture in one or two inks; the renderer still has them for the
# videos already posted, but no story uses them any more.
ONE_INK = {"midnight", "blueprint", "riso", "oldprint", "sunset"}
ONE_INK_FROM = 26  # stories 001-025 were posted before that, in the looks they have
# Things only the paper style draws (WRITING.md, "The paper look adds a few options"): a story in the low-poly or the
# dark gold line look can't use them.
_THINGS = {"ring", "carrot", "opal", "round-pearl", "clam", "hen", "bees", "tiara", "coronet", "claddagh", "brooch"}
_PAPER_VALUES = {
    "show": _THINGS, "item": _THINGS, "stone": _THINGS, "setting": {"garden", "field", "lab"},
    "piece": {"claddagh", "spheres", "opal", "carrot"}, "outfit": {"casual"}, "prop": {"ringbox", "shovel", "carrot", "pearl"},
}
_PAPER_KEYS = {"toneTo", "garden", "mystery", "strands", "plain", "coronet", "sceptre", "ground", "prongs", "empty"}


def paper_only(scene):
    """What in one scene only the paper style can draw."""
    out = []
    for k, v in scene.items():
        if k in _PAPER_KEYS:
            out.append(f'"{k}"')
        if k == "shape" and v in ("plain", "rough") and scene.get("kind") in ("hook", "cut"):
            out.append(f'shape "{v}"')
        if k in _PAPER_VALUES and v in _PAPER_VALUES[k]:
            out.append(f'{k} "{v}"')
    for p in scene.get("cast") or []:
        for k in ("outfit", "prop"):
            if p.get(k) in _PAPER_VALUES[k]:
                out.append(f'{k} "{p[k]}"')
    for p in scene.get("pieces") or []:
        if p.get("shape") == "rough" and scene.get("kind") == "cut":
            out.append('piece shape "rough"')
    return out


def look(s):
    """The look a story is drawn in: the dark gold line drawing, low poly, or the paper style in one of its themes."""
    if s.get("style") == "paper":
        return "paper-" + (s.get("theme") or "cream")
    return s.get("style") or "drawn"


def rotation():
    """From story 020 on, no story looks like either of the two before it (ali, 3 Nov 2026: rotate the looks)."""
    by = {}
    for p in (ROOT / "stories").glob("*.json"):
        s = json.loads(p.read_text())
        if s.get("number") is not None:
            by[s["number"]] = look(s)
    out = []
    for n in sorted(by):
        if n < 20:
            continue
        for back in (1, 2):
            if by.get(n - back) == by[n]:
                out.append(f"story {n} looks like story {n - back} ({by[n]}): rotate the looks, never the same one twice in three stories")
                break
    return out


_ALL = {}


def all_stories():
    if not _ALL:
        for p in (ROOT / "stories").glob("*.json"):
            d = json.loads(p.read_text())
            if d.get("number") is not None:
                _ALL[d["number"]] = d
    return _ALL


def hero(s):
    """What the story's first picture shows, for the 'never the same stone twice running' rule."""
    for l in s.get("lines", []):
        sc = l.get("scene") or {}
        if sc.get("kind") in ("real", "title"):
            continue
        return (sc.get("piece") or sc.get("item") or sc.get("show") or sc.get("stone"), sc.get("shape"), (sc.get("tone") or sc.get("color") or "").lower())
    return None


def piece_problems(d, where):
    """What is wrong with one piece definition (the story's own `piece`, or a piece scene's own settings)."""
    out = []
    if d.get("piece") is not None and d["piece"] not in PIECES:
        out.append(f"{where}: piece {d['piece']!r} isn't one of {', '.join(sorted(PIECES))}")
    if d.get("stone") is not None and str(d["stone"]).lower() not in STONE_NAMES:
        out.append(f"{where}: stone {d['stone']!r} isn't one of {', '.join(sorted(STONE_NAMES))}")
    if d.get("halo_stone") is not None and str(d["halo_stone"]).lower() not in STONE_NAMES:
        out.append(f"{where}: halo_stone {d['halo_stone']!r} isn't one of {', '.join(sorted(STONE_NAMES))}")
    if d.get("cut") is not None and str(d["cut"]).lower() not in CUT_NAMES:
        out.append(f"{where}: cut {d['cut']!r} isn't one of {', '.join(sorted(CUT_NAMES))}")
    if d.get("metal") is not None and d["metal"] not in METAL_NAMES:
        out.append(f"{where}: metal {d['metal']!r} isn't one of {', '.join(sorted(METAL_NAMES))}")
    for k in PIECE_NUM:
        top = 60 if k == "stones" else 24
        if d.get(k) is not None and (not isinstance(d[k], int) or isinstance(d[k], bool) or not 0 <= d[k] <= top):
            out.append(f"{where}: {k} should be a whole number from 0 to {top}")
    return out


def piece_key(s):
    """The story's hero: (piece kind, what it is set with: stone or pearl/egg tone, cut, metal), from the story's `piece`
    plus the first scene that draws a piece with its own settings."""
    d = dict(s.get("piece") or {})
    for l in s.get("lines", []):
        sc = l.get("scene") or {}
        if sc.get("kind") in ("real", "title"):
            continue
        d.update({k: v for k, v in sc.items() if k in ("piece", "stone", "cut", "metal", "tone")})
        break
    kind = d.get("piece") or "ring"
    made = str(d.get("stone") or d.get("tone") or "").lower() or None
    return (kind, made, str(d.get("cut") or "").lower() or None, d.get("metal"))


def newlook_checks(s, say):
    """The three new looks (jewelbox, deco, gouache): scenes they can draw, the piece, and not the same stone again."""
    d = s.get("piece")
    if not isinstance(d, dict) or not d:
        say('missing "piece": the story\'s hero piece, like {"piece": "ring", "stone": "emerald", "cut": "emerald", "metal": "platinum", "halo": 8}')
    else:
        for m in piece_problems(d, "piece"):
            say(m)
    for i, l in enumerate(s["lines"], 1):
        sc = l.get("scene") or {}
        kind = sc.get("kind")
        if kind not in NEW_KINDS:
            say(f"line {i}: scene {kind!r} doesn't exist in the {s.get('style')} look; use {', '.join(sorted(NEW_KINDS))}")
        if kind in ("piece", "hook"):
            for m in piece_problems(sc, f"line {i}"):
                say(m)
        if kind == "title" and not str(sc.get("text", "")).strip():
            say(f"line {i}: a title card needs its big word in text")
        if kind == "title" and len(str(sc.get("text", ""))) > 14:
            say(f"line {i}: title text is {len(sc['text'])} letters, keep it to 14 or fewer so it fills the frame")
    pieces = [l for l in s["lines"] if (l.get("scene") or {}).get("kind") in ("piece", "hook")]
    if not pieces:
        say("a story in this look needs at least one piece scene")
    shown = {}
    for l in pieces:
        sc = l["scene"]
        d = dict(s.get("piece") or {})
        if sc.get("piece") and sc["piece"] != d.get("piece"):
            d = {"metal": d.get("metal")}
        d.update({k: v for k, v in sc.items() if k in ("piece", "stone", "cut", "metal", "tone", "halo", "stones", "petals")})
        key = (d.get("piece") or "ring", str(d.get("stone") or d.get("tone") or "").lower(), str(d.get("cut") or "").lower(), d.get("metal"))
        shown[key] = shown.get(key, 0) + 1
    if any(n > 2 for n in shown.values()):
        say("the same piece (kind, stone, cut and metal) on more than 2 lines: change the piece, stone, cut or metal from line to line, or show a real picture")
    mine = piece_key(s)
    prev = []
    for back in (1, 2, 3):
        o = all_stories().get(s["number"] - back)
        if o and o["number"] >= NEWLOOK_FROM and o.get("piece"):
            prev.append(piece_key(o))
    for k in prev:
        if mine[1] and k[1] == mine[1] and mine[0] == k[0]:
            say(f"the first piece ({mine[0]}, {mine[1]}) is the same as a story just before: pick another stone or another kind of piece")
            break
    if mine[1] and mine[0] not in ("pearl", "egg") and any(k[1] == mine[1] and k[0] not in ("pearl", "egg") for k in prev):
        say(f"the first stone ({mine[1]}) was in one of the 3 stories before this: ali asked for a different stone every video")
    if len(prev) >= 2 and all(k[0] == mine[0] for k in prev[:2]):
        say(f"three {mine[0]} stories in a row: pick another kind of piece ({', '.join(sorted(PIECES))})")


def real_pictures(path, s, say):
    """The real photographs a story shows (public/img): each one needs its license worked out and its credit shown."""
    imgs = {i.get("src"): i for i in s.get("images") or []}
    scenes = [l.get("scene") or {} for l in s["lines"] if (l.get("scene") or {}).get("kind") == "real"]
    for sc in scenes:
        src = sc.get("src")
        i = imgs.get(src)
        if not isinstance(src, str) or not (IMG / src).is_file():
            say(f"a real scene names public/img/{src}, which isn't there")
        if not i:
            say(f"real picture {src}: add it to the story's images (src, license, cls, artist, page, credit)")
            continue
        if i.get("cls") not in IMG_OK:
            say(f"real picture {src}: license class {i.get('cls')!r} isn't allowed (only {', '.join(IMG_OK)}; CC BY-SA, NC, ND, fair use and unknown are out)")
        if not str(i.get("page", "")).startswith(IMG_HOSTS):
            say(f"real picture {src}: page should be its Wikimedia Commons or Met page, the proof of the license")
        if not i.get("license") or not i.get("artist"):
            say(f"real picture {src}: write down its license and its artist")
        if i.get("cls") == "by":
            if not sc.get("credit"):
                say(f"real picture {src} is CC BY: the scene needs a credit line on screen")
            if i.get("credit") and i["credit"] not in s["post"].get("caption", ""):
                say(f"real picture {src} is CC BY: put {i['credit']!r} in post.caption")
    for src in imgs:
        for n, other in all_stories().items():
            if n != s["number"] and any(j.get("src") == src for j in other.get("images") or []):
                say(f"picture {src} was already used in story {n}")
    return len(scenes)


def _norm(w):
    return re.sub(r"[^\w]", "", w.lower())


def edu_line(say, i, line, text):
    """The education format's own fields on one line: key and box (words of the caption, boxed in yellow), and the scenes."""
    words = [_norm(w) for w in text.split()]
    for field in ("key", "box"):
        v = line.get(field)
        if v is None:
            continue
        if not isinstance(v, list) or not all(isinstance(x, str) and x.strip() for x in v):
            say(f"line {i}: {field} should be a list of words from the caption")
            continue
        for entry in v:
            seq = [_norm(w) for w in entry.split() if _norm(w)]
            if not any(words[k:k + len(seq)] == seq for k in range(len(words) - len(seq) + 1)):
                say(f"line {i}: {field} {entry!r} isn't in the caption {text!r}")
    if not line.get("key") and not re.search(r"\d", text):
        say(f"line {i}: give key, the word or words to box in yellow (a number is boxed by itself)")
    sc = line.get("scene") or {}
    if sc.get("kind") == "rays":
        if sc.get("mode", "enter") not in RAYS_MODES:
            say(f"line {i}: rays mode {sc.get('mode')!r} isn't one of {', '.join(sorted(RAYS_MODES))}")
        for k in ("pavilion", "crown", "n", "table", "x", "tilt", "limitDigits", "zoom", "labelX", "labelY"):
            if k in sc and (not isinstance(sc[k], (int, float)) or isinstance(sc[k], bool)):
                say(f"line {i}: rays {k} should be a number")
        if "cont" in sc and not isinstance(sc["cont"], bool):
            say(f"line {i}: rays cont should be true or false")
        for k, size in (("drift", 2), ("zoomAt", 4)):
            if k in sc and not (isinstance(sc[k], list) and len(sc[k]) == size and all(isinstance(v, (int, float)) and not isinstance(v, bool) for v in sc[k])):
                say(f"line {i}: rays {k} should be a list of {size} numbers")
    if sc.get("kind") == "clip" and "skip" in sc and (not isinstance(sc["skip"], (int, float)) or isinstance(sc["skip"], bool) or sc["skip"] < 0):
        say(f"line {i}: clip skip should be a number of seconds, 0 or more")
    ov = sc.get("overlay")
    if ov is not None:
        if sc.get("kind") != "clip" or not isinstance(ov, dict):
            say(f"line {i}: overlay is an object on a clip scene ({{q: true, labels: [...]}})")
        else:
            for lab in ov.get("labels") or []:
                ok = isinstance(lab, dict) and isinstance(lab.get("text"), str) and all(isinstance(lab.get(k), (int, float)) and 0 <= lab[k] <= 1 for k in ("x", "y", "at"))
                if not ok:
                    say(f"line {i}: each overlay label needs text, x, y and at (0 to 1)")
                kf = lab.get("kf") if isinstance(lab, dict) else None
                if kf is not None and not (isinstance(kf, list) and kf and all(isinstance(k, list) and len(k) == 3 and all(isinstance(v, (int, float)) and 0 <= v <= 1 for v in k) for k in kf)):
                    say(f"line {i}: a label's kf is a list of [u, x, y] (each 0 to 1)")


def check(path, seen):
    problems = []
    say = lambda m: problems.append(f"{path.name}: {m}")
    try:
        s = json.loads(path.read_text())
    except json.JSONDecodeError as e:
        return [f"{path.name}: not valid JSON ({e})"]
    for key in ("id", "number", "title", "lines", "sources", "post"):
        if key not in s:
            say(f"missing {key}")
    if problems:
        return problems
    series = "lesson" if s.get("series") == "lesson" else "story"
    edu = s.get("format") == "edu"
    if s.get("format") not in (None, "edu"):
        say(f'format {s.get("format")!r} isn\'t one I know: leave it out or use "edu"')
    if edu and series != "lesson":
        say('format "edu" is for lessons (series "lesson")')
    if path.stem != s["id"]:
        say(f"file name should be {s['id']}.json")
    if path.parent.name != FOLDERS[series]:
        say(f"a {series} goes in {FOLDERS[series]}/ (series is {s.get('series')!r})")
    if series == "lesson" and not re.fullmatch(r"lesson-\d{3}-[a-z0-9-]+", s["id"]):
        say("id should look like lesson-012-bezel-setting")
    if series == "story" and not re.fullmatch(r"\d{3,4}-[a-z0-9-]+", s["id"]):
        say("id should look like 012-hope-diamond")
    if len({u for u in s["sources"] if u.startswith("http")}) < 2:
        say("needs at least two source links")
    music = f"music-{'lesson-' if series == 'lesson' else ''}{s['number']:03d}.wav"
    if s.get("music") != music:
        say(f"music should be {music} (the workflow makes it)")
    if series == "story":
        if s["number"] < 7 and s.get("style") is not None:
            say("stories 001 to 006 are the dark gold line drawing: no style")
        elif 7 <= s["number"] < 14 and s.get("style") != "lowpoly":
            say('style should be "lowpoly" (stories 007 to 013)')
        elif s["number"] >= NEWLOOK_FROM:
            want = NEW_LOOKS[(s["number"] - NEWLOOK_FROM) % 3]
            if s.get("style") != want:
                say(f'style should be "{want}" (the three new looks take turns from story {NEWLOOK_FROM}: jewelbox, deco, gouache; this is number {s["number"]})')
        elif s["number"] >= 14 and s.get("style") not in (None, "paper", "lowpoly", "drawn"):
            say('style should be "paper", "lowpoly" or "drawn" (the dark gold line drawing)')
        if s.get("theme") is not None and (s.get("style") != "paper" or s["theme"] not in THEMES) and not (s["number"] < ONE_INK_FROM and s["theme"] in ONE_INK):
            say(("theme " + str(s["theme"]) + " prints the picture in one or two inks, which ali ruled out (5 Nov 2026): use ") if s.get("theme") in ONE_INK
                else "theme is only for the paper style and one of " if s.get("style") == "paper" else "theme is only for the paper style, one of ")
            problems[-1] += ", ".join(sorted(THEMES))
        if s.get("style") in ("lowpoly", "paper") and any((l.get("scene") or {}).get("show") == "sandwich" for l in s["lines"]):
            say(f"the sandwich hook only exists drawn: pick another hook for a {s['style']} story")
        if s.get("style") != "paper" and s.get("style") not in NEW_LOOKS:
            for l in s["lines"]:
                for what in paper_only(l.get("scene") or {}):
                    say(f"{what} only exists in the paper style: change it or use the paper style for this story")
    if series == "story" and s["number"] >= NEWLOOK_FROM:
        newlook_checks(s, say)
    reals = real_pictures(path, s, say) if series == "story" else 0
    if series == "story" and s["number"] >= REAL_FROM:
        if not reals and not s.get("no_real_image"):
            say('no real picture: show the actual subject (a "real" scene from public/img, found with scripts/fetch_images.py), or set "no_real_image" to the reason none is free to use')
        if sum(1 for l in s["lines"] if (l.get("scene") or {}).get("kind") == "title") > 3:
            say("more than 3 text cards: use a piece, a person or a real picture on the other lines")
        mine = hero(s) if s["number"] < NEWLOOK_FROM else None
        for back in (1, 2, 3):
            o = all_stories().get(s["number"] - back)
            if mine and o and mine[0] and mine == hero(o):
                say(f"the first picture ({mine[0]}, {mine[1]}, {mine[2]}) is the same as story {o['number']}'s: pick another piece, cut or color that fits this subject")
                break
        gems = {}
        for l in s["lines"]:
            sc = l.get("scene") or {}
            if (sc.get("item") or sc.get("show") or sc.get("stone")) == "gem":
                k = (sc.get("shape"), (sc.get("tone") or sc.get("color") or "").lower())
                gems[k] = gems.get(k, 0) + 1
        if any(n > 2 for n in gems.values()):
            say("the same plain gem (shape and color) three times: a story that needs a different stone on every line shows the real piece instead")
    total = END_S
    speech = fixed = 0.0  # education format: seconds of voice at EDU_WPS, and of pads, holds and the end
    spoken = " ".join(l.get("say") or l.get("text", "") for l in s["lines"])
    sentences = [x.split() for x in re.split(r"(?<=[.!?])\s+", spoken.strip()) if x.strip()]
    tiny = [" ".join(x) for x in sentences if len(x) < 4]
    if len(tiny) > 1 and not edu:  # the education format chains short beats on purpose ("Same shape. Same size. So why?")
        say(f"too many tiny sentences ({' / '.join(tiny)}): a string of fragments sounds machine-made, join them")
    for a, b in zip(sentences, sentences[1:]):
        if len(a) < 6 and len(b) < 6 and not edu:
            say(f"two short sentences in a row ({' '.join(a)} / {' '.join(b)}): join them or give one more to say")
    if sentences and sum(map(len, sentences)) / len(sentences) < 7:
        say("sentences average under 7 words: it reads like a list of punchlines, let some run on")
    if re.search(r"\bnot\b[^.]*\bbut\b|\bit'?s not\b", spoken.lower()):
        say("'not X but Y' or 'it's not X' is the clearest sign of machine writing, say the thing itself")
    threes = re.findall(r"\b\w+(?: \w+)?, \w+(?: \w+)?,? and \w+", spoken)
    if [m for m in threes if not re.search(r"hundred|thousand|million", m)]:
        say("a list of three: keep the real number of things, or pick the one that matters")
    for i, line in enumerate(s["lines"], 1):
        text, spoken = line.get("text", ""), line.get("say") or line.get("text", "")
        kind = (line.get("scene") or {}).get("kind")
        if kind not in SCENES:
            say(f"line {i}: unknown scene {kind!r} (have {', '.join(sorted(SCENES))})")
        scene = line.get("scene") or {}
        if kind == "clip":  # a 3D clip made with Blender: public/clips/<src>, and how long that file runs
            src = scene.get("src")
            if not isinstance(src, str) or not (ROOT / "public" / "clips" / src).is_file():
                say(f"line {i}: there's no public/clips/{src}")
            if not isinstance(scene.get("seconds"), (int, float)) or not 1 <= scene["seconds"] <= 12:
                say(f"line {i}: a clip needs `seconds`, how long its file runs (1 to 12)")
        for pic in [scene.get(k) for k in ("src", "before", "after")] + list(scene.get("srcs") or []):
            if kind in ("real", "clip"):
                break  # real pictures live in public/img and are checked by real_pictures()
            if isinstance(pic, str) and pic and not (RENDERS / pic).is_file():
                say(f"line {i}: there's no public/renders/{pic}")
        n = len(text.split())
        top = EDU_LINE_WORDS if edu else 12
        if n > top:
            say(f"line {i}: {n} words, keep a line to {top} or fewer")
        if re.search(r"\d", spoken) or re.search(r"\b[IVXLC]{2,}\b", spoken):
            say(f"line {i}: write numbers and Roman numerals out in 'say' ({spoken!r})")
        if re.search(r"[—–!]" if edu else r"[—–!?]", text + spoken):  # a question is the point of an education video's third line
            say(f"line {i}: no dashes, exclamation marks{'' if edu else ' or questions'}")
        if edu:
            edu_line(say, i, line, text)
        low = f" {text.lower()} {spoken.lower()} "
        for b in BANNED:
            if b in low:
                say(f"line {i}: {b.strip()!r} sounds made up or salesy, say it plainly")
        ends = re.search(r"[.!?][\"')\]]*$", spoken.strip())
        if edu:
            speech += len(spoken.split()) / EDU_WPS
            fixed += (PAD_S if ends else 0) + (line.get("hold") or 0)
        else:
            total += len(spoken.split()) / READ_WPS + (PAD_S if ends else 0) + (line.get("hold") or 0)
    if edu:
        lo, hi = EDU_LENGTH
        fixed += EDU_END_S
        fast, slow = speech / EDU_TEMPO[1] + fixed, speech / EDU_TEMPO[0] + fixed
        if fast > hi:
            say(f"runs about {speech + fixed:.0f} s and {fast:.0f} s even read 15% faster, aim for {lo:.0f} to {hi:.0f}")
        elif slow < lo:
            say(f"runs about {speech + fixed:.0f} s and only {slow:.0f} s even read 10% slower, aim for {lo:.0f} to {hi:.0f}")
    else:
        lo, hi = LENGTH[series]
        if not lo <= total <= hi:
            say(f"runs about {total:.0f} s, aim for {lo:.0f} to {hi:.0f}")
    hook = s.get("hook") or {}
    words = len(str(hook.get("text", "")).split())
    if edu:
        pass  # no hook words: the picture and the first caption are the hook
    elif not 3 <= words <= 7:
        say(f"hook.text needs 3 to 7 words (has {words})")
    elif s["lines"] and hook["text"] != s["lines"][0].get("text"):
        say("the first line should read out the hook text, word for word")
    for g in hook.get("gold", []):
        if g.lower() not in hook.get("text", "").lower():
            say(f"hook.gold word {g!r} isn't in the hook text")
    first = s["lines"][0].get("scene", {}).get("kind") if s["lines"] else None
    if series == "story" and first not in ("hook", "real"):
        say("the first scene should be kind 'hook' (the payoff, big and moving) or a 'real' picture of the subject")
    if series == "lesson" and first not in LESSON_FIRST:
        say("a lesson's first scene should be compare (the 3D file turning into its render), photo (a render) or clip (a 3D clip)")
    if series == "lesson":
        yt = str(s["post"].get("youtube_title", ""))
        if not 10 <= len(yt) <= 70 or "#" in yt:
            say("post.youtube_title needs 10 to 70 characters and no hashtags")
    if any(l.get("scene", {}).get("kind") == "hook" for l in s["lines"][1:]):
        say("only the first scene is a hook")
    tags = s["post"].get("hashtags", [])
    if not 3 <= len(tags) <= 6:
        say("use 3 to 6 hashtags")
    topic = s.get("topic", "").strip().lower()
    if not topic:
        say("missing topic (the jewel or event, as a few words, used to stop repeats)")
    elif topic in seen and seen[topic] != s["id"]:
        say(f"topic {topic!r} was already told in {seen[topic]}")
    else:
        seen[topic] = s["id"]
    return problems


def main():
    seen = {}
    for p in sorted([*(ROOT / "stories").glob("*.json"), *(ROOT / "lessons").glob("*.json")]):
        t = json.loads(p.read_text()).get("topic", "").strip().lower()
        if t and t not in seen:
            seen[t] = p.stem
    # no arguments: check every story and lesson, so a bare run never says "all good" about nothing
    files = sys.argv[1:] or sorted(str(p) for p in [*(ROOT / "stories").glob("*.json"), *(ROOT / "lessons").glob("*.json")])
    problems = [m for arg in files for m in check(Path(arg), seen)]
    if any("/stories/" in str(Path(a).resolve()) for a in files):
        problems += rotation()
    print("\n".join(problems) or "all good")
    sys.exit(1 if problems else 0)


if __name__ == "__main__":
    main()
