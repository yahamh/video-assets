"""Books every finished video through Zernio: the stories on Instagram, TikTok and YouTube, the render lessons on
YouTube only, and the videos made elsewhere (uploads/: an id starting "yt-", "ft-" or "gs-", its .json and .mp4 side by
side, schedule.json "series" -> "upload", "feature" or "gemsize") on their series' platforms.

Runs at the end of every "Make videos" run. A video is finished when its release exists. Each finished
video that isn't booked yet goes to the next free time of its series in schedule.json (UTC: "times" and
"platforms" for the stories, "series" -> "lesson" for the lessons), after the last one of that series booked
and at least 30 minutes from now, in number order; they're booked soonest first, so if the plan's post limit stops
a run, the posts due next went in. Zernio holds the post and publishes it at that time, so nothing has to run then. posts.json keeps what was booked: id -> at, zernio_id, platforms.

schedule.json "fill_gaps": true books a new story at the first free time ahead (not only after the last booked one),
"platform_times": {platform: ["HH:MM"]} leaves a story off the platforms that don't take a post at that time,
and "caps": {platform: n} keeps each platform at n posts from this repo in any 24 hours (the stories give way).
A video's own .json may carry "platforms": [...] (an uploads/ video that goes to some platforms of its series only).
Videos listed in schedule.json "now" post the moment they're made instead (one already booked for later comes off
Zernio and posts right away).
A remade story that is booked but not posted yet comes off Zernio and is booked again at the same time
with the new video. schedule.json "move" sends booked videos to new times (and platforms), and "skip_youtube" keeps a
series off YouTube for a while, when YouTube's 10 uploads a day are needed for other videos; "youtube_later" then
puts such a video up on YouTube alone at a later time. "youtube_text" swaps one sentence of a live YouTube video's
description (Zernio's edit for our posts, its direct mode for videos uploaded elsewhere). Each run also asks Zernio how the posts that were due went out and keeps that in
posts.json (status, and each platform's link or error); a post that failed anywhere fails the run once.
A platform that refused a post over a limit (YouTube's daily upload limit, Zernio's rate limit) gets the video again,
alone, booked for after the limit lifts, up to three tries and at most RETRY_PER_DAY a day: posts.json keeps the
latest under "retry". A
video that can't post now because the account is rate limited waits for the next run (Zernio refuses even a booking
for later while the limit lasts); a rate limit doesn't fail the run.
schedule.json "drop" lists Zernio post ids booked by mistake (a video booked twice); they come off Zernio, and a post that
posts.json holds is never dropped. A run in GitHub Actions first moves its checkout up to the tip of stories (a run that
waited behind another one starts from an older commit and would book the same videos again).
schedule.json "hold": [ids] are made but never booked (a sample that waits for a yes); take the id out to book it.
schedule.json "stop": ["story"] stops a series on purpose (ali, 17 Dec 2026: the voiced history stories): its posts that are
booked but not yet posted come off Zernio and out of posts.json, and none of it is booked or tried again; posts already
out stay, other series are untouched.
Without ZERNIO_API_KEY, or with "paused": true in schedule.json, nothing is booked or checked.

  python3 scripts/post.py [--remade "001-cullinan ..."] [--dry-run]
"""
import argparse
import datetime as dt
import glob
import hashlib
import json
import os
import re
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
POSTS = os.path.join(ROOT, "posts.json")
LEAD = dt.timedelta(minutes=30)
DONE = {"published", "partial", "failed", "cancelled"}
RETRY_PER_DAY = 3  # re-posts after a limit, per UTC day: YouTube lets an unverified channel upload 10 videos a day
UTC = dt.timezone.utc


def iso(t):
    return t.astimezone(UTC).strftime("%Y-%m-%dT%H:%M:%SZ")


def parse(s):
    return dt.datetime.strptime(s, "%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=UTC)


def next_slot(after, times):
    """The first posting time strictly after `after`."""
    day = after.date()
    for _ in range(3):
        for hm in sorted(times):
            h, m = map(int, hm.split(":"))
            t = dt.datetime(day.year, day.month, day.day, h, m, tzinfo=UTC)
            if t > after:
                return t
        day += dt.timedelta(days=1)
    raise ValueError("schedule.json has no posting times")


def next_free_slot(after, times, used):
    """The first posting time after `after` that isn't in `used` (the ISO times a series already has booked)."""
    t = next_slot(after, times)
    while iso(t) in used:
        t = next_slot(t, times)
    return t


def over_cap(booked, t, cap):
    """True if one more post at `t` would put more than `cap` posts into some 24 hours (a platform's daily limit),
    counting `booked`, the times the account already has a post."""
    day = dt.timedelta(hours=24)
    near = sorted([u for u in booked if abs(u - t) < day] + [t])
    return any(sum(1 for u in near if w <= u < w + day) > cap for w in near if w <= t < w + day)


def lifts(at, text):
    """When a platform that refused a post at `at` over a limit takes posts again (10 minutes to spare), or None
    when the refusal wasn't about a limit."""
    if re.search(r"exceeded the number of videos", text, re.I):  # YouTube's daily upload limit, in its own words
        return at + dt.timedelta(hours=24, minutes=10)
    if not re.search(r"limit", text, re.I):
        return None
    if m := re.search(r"rateLimitedUntil\W+(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d)", text):
        return parse(m.group(1) + "Z") + dt.timedelta(minutes=10)
    if m := re.search(r"wait (\d+) minutes", text):
        return at + dt.timedelta(minutes=int(m.group(1)) + 10)
    if m := re.search(r"wait (\d+)h (\d+)m", text):
        return at + dt.timedelta(hours=int(m.group(1)), minutes=int(m.group(2)) + 10)
    return at + dt.timedelta(hours=24, minutes=10)


class Zernio:
    def __init__(self, key, url):
        self.key, self.url = key, url.rstrip("/")

    def call(self, method, path, body=None, headers=None):
        for attempt in range(3):
            req = urllib.request.Request(self.url + path, method=method,
                                         data=None if body is None else json.dumps(body).encode())
            req.add_header("Authorization", f"Bearer {self.key}")
            req.add_header("Content-Type", "application/json")
            for k, v in (headers or {}).items():
                req.add_header(k, v)
            try:
                with urllib.request.urlopen(req, timeout=120) as r:
                    return json.loads(r.read() or b"{}")
            except urllib.error.HTTPError as e:
                text = e.read()[:500].decode(errors="replace")
                if e.code < 500 or attempt == 2:
                    raise RuntimeError(f"Zernio said {e.code} to {method} {path}: {text}") from None
            except (urllib.error.URLError, TimeoutError):
                if attempt == 2:
                    raise
            time.sleep(10 * (attempt + 1))

    def upload(self, path):
        """Puts the video in Zernio's storage and returns its public URL."""
        name = os.path.basename(path)
        got = self.call("POST", "/media/presign",
                        {"filename": name, "contentType": "video/mp4", "size": os.path.getsize(path)})
        with open(path, "rb") as f:
            data = f.read()
        for attempt in range(3):
            req = urllib.request.Request(got["uploadUrl"], data=data, method="PUT")
            req.add_header("Content-Type", "video/mp4")  # storage, not the API: no Authorization header
            try:
                with urllib.request.urlopen(req, timeout=600):
                    return got["publicUrl"]
            except (urllib.error.URLError, TimeoutError):
                if attempt == 2:
                    raise
                time.sleep(10 * (attempt + 1))

    def accounts(self, wanted, known):
        """The account to post to on each wanted platform. The id in schedule.json wins while it's connected;
        otherwise the platform's only connected account. A platform with none, or several unknown ones, is left out."""
        data = self.call("GET", "/accounts")
        live = {}
        for a in data.get("accounts", []) if isinstance(data, dict) else data:
            if a.get("isActive") is not False:
                live.setdefault(a.get("platform"), []).append(a.get("_id") or a.get("id"))
        use = {}
        for p in wanted:
            ids = live.get(p) or []
            if known.get(p) in ids:
                use[p] = known[p]
            elif len(ids) == 1:
                use[p] = ids[0]
            elif ids:
                print(f"::warning::{p}: {len(ids)} accounts in Zernio and none is the one in schedule.json; skipped")
            else:
                print(f"::warning::{p} isn't connected in Zernio; skipped")
        return use


def check(z, posts, now):
    """Asks Zernio how each post that was due went out and records it once Zernio has finished with it.
    Returns the ids of the posts that failed anywhere."""
    bad = []
    for sid, p in posts.items():
        r = p.get("retry")
        if r and r.get("status") not in DONE and parse(r["at"]) <= now - dt.timedelta(minutes=20):
            try:
                post = (lambda g: g.get("post") or g)(z.call("GET", f"/posts/{r['zernio_id']}"))
            except RuntimeError as e:
                print(f"::warning::couldn't ask Zernio about the second try of {sid}: {e}")
                post = {}
            if post.get("status") in DONE:
                r["status"] = post["status"]
                for e in post.get("platforms") or []:
                    name = e.get("platform") or "?"
                    ok = e.get("status") in ("published", "success")
                    err = e.get("errorMessage") or e.get("error") or e.get("status")
                    p.setdefault("out", {})[name] = (e.get("platformPostUrl") or "published") if ok else f"{e.get('status')}: {err}"[:300]
                if all(str(v).startswith("http") or v == "published" for v in p["out"].values()):
                    p["status"] = "published"
                else:
                    p["status"] = "partial"
                print(f"{sid}, second try ({r['at']}): {r['status']}; " + ", ".join(f"{k} {v}" for k, v in p["out"].items()))
        # a published post whose link Zernio didn't have yet (TikTok can lag) is asked about again for two days
        no_link = p.get("status") == "published" and any(not str(v).startswith("http") for v in (p.get("out") or {}).values())
        if no_link and parse(p["at"]) > now - dt.timedelta(days=2):
            try:
                post = (lambda g: g.get("post") or g)(z.call("GET", f"/posts/{p['zernio_id']}"))
                for e in post.get("platforms") or []:
                    if e.get("platformPostUrl"):
                        p["out"][e.get("platform") or "?"] = e["platformPostUrl"]
            except RuntimeError as e:
                print(f"::warning::couldn't ask Zernio about {sid}: {e}")
            continue
        if p.get("status") in DONE or parse(p["at"]) > now - dt.timedelta(minutes=20):
            continue
        try:
            got = z.call("GET", f"/posts/{p['zernio_id']}")
        except RuntimeError as e:
            print(f"::warning::couldn't ask Zernio about {sid}: {e}")
            continue
        post = got.get("post") or got
        status, out, wrong = post.get("status") or "unknown", {}, []
        for e in post.get("platforms") or []:
            name = e.get("platform") or "?"
            out[name] = e.get("platformPostUrl") or e.get("status") or ""
            if status in ("partial", "failed", "cancelled") and e.get("status") not in ("published", "success"):
                err = e.get("errorMessage") or e.get("error") or e.get("errorDetails") or e.get("status")
                out[name] = f"{e.get('status')}: {err}"[:300]
                wrong.append(name)
        if status not in DONE:
            if parse(p["at"]) < now - dt.timedelta(hours=6):
                print(f"::warning::{sid} was due at {p['at']} and is still '{status}' in Zernio")
            continue
        p["status"], p["out"] = status, out
        print(f"{sid} ({p['at']}): {status}; " + ", ".join(f"{k} {v}" for k, v in out.items()))
        if status != "published" or wrong:
            print(f"::error::{sid} didn't go out everywhere: {status}, {', '.join(wrong) or 'see Zernio'}")
            bad.append(sid)
    return bad


def stats(z):
    """Prints how the latest posts did (views, likes and so on, as Zernio reports them), for the run log. Best effort:
    Zernio may not have numbers for every platform, or may want its analytics add-on."""
    try:
        got = z.call("GET", "/analytics?limit=60")
    except Exception as e:
        print(f"Couldn't read Zernio analytics ({e})")
        return
    rows = got if isinstance(got, list) else next((got[k] for k in ("posts", "data", "items", "analytics") if isinstance(got.get(k), list)), None)
    if rows is None:
        print("Zernio analytics:", json.dumps(got)[:3000])
        return
    print(f"Zernio analytics, {len(rows)} posts:")
    keys = ("views", "impressions", "reach", "likes", "comments", "shares", "saves", "engagementRate")
    # Zernio has had no numbers for TikTok posts (every metric 0): once per run, show one whole row to see what it does say
    # (a status, a sync time) so the reason can be found (ali, 5 Nov 2026: "what has performed best on TikTok?").
    for r in rows:
        if str(r.get("platform")) == "tiktok":
            print("  TikTok row as Zernio sends it:", json.dumps({k: v for k, v in r.items() if k not in ("content", "thumbnailUrl")})[:900])
            break
    for r in rows:
        nums = r.get("analytics") or r.get("metrics") or r
        line = ", ".join(f"{k} {nums[k]}" for k in keys if isinstance(nums, dict) and nums.get(k) not in (None, 0, ""))
        where = r.get("platform") or ",".join(sorted({str(x.get("platform")) for x in r.get("platforms") or [] if isinstance(x, dict)}))
        when = str(r.get("publishedAt") or r.get("scheduledFor") or "")[:16]
        text = " ".join(str(r.get("content") or "").split())[:50]
        print(f"  {when} {where}: {line or json.dumps(nums)[:200]} | {text} | {r.get('platformPostUrl') or r.get('_id') or ''}")


def payload(story, url, slot, accounts, intro=""):  # slot None: post right away; intro: a first line for the series
    post = story["post"]
    if "intro" in post:  # a video can leave out its series' first line or write its own (18 Dec 2026: the newspaper test is no render lesson)
        intro = post["intro"]
    text = (intro.strip() + "\n\n" if intro.strip() else "") + post["caption"].strip() + "\n\n" + " ".join(post["hashtags"])
    title = post.get("youtube_title") or story["hook"]["text"]
    platforms = []
    for name, account in accounts.items():
        entry = {"platform": name, "accountId": account}
        if name == "youtube":
            entry["platformSpecificData"] = {"title": title[:100], "visibility": "public", "madeForKids": False,
                                             "containsSyntheticMedia": False, "categoryId": "27"}  # Education
        if name == "instagram" and post.get("instagram_cover_ms"):  # the frame shown as the Reel's cover (22 Dec 2026: a film that opens in the dark)
            entry["platformSpecificData"] = {"thumbOffset": int(post["instagram_cover_ms"])}
        if name == "instagram" and post.get("instagram_audio_id"):  # a song from Instagram's own library (ali 22 Dec 2026: "choose ig music"); the video file itself is silent
            entry.setdefault("platformSpecificData", {})["audioConfiguration"] = {"audioId": str(post["instagram_audio_id"]), "audioVolume": 100}
        platforms.append(entry)
    body = {"content": text, "mediaItems": [{"url": url, "type": "video"}], "platforms": platforms}
    body.update({"publishNow": True} if slot is None else {"scheduledFor": iso(slot), "timezone": "UTC"})
    if "tiktok" in accounts:
        body["tiktokSettings"] = {"privacy_level": "PUBLIC_TO_EVERYONE", "allow_comment": True, "allow_duet": True,
                                  "allow_stitch": True, "content_preview_confirmed": True,
                                  "express_consent_given": True}
    return body


UPLOADS = os.path.join(ROOT, "uploads")


UPLOAD_SERIES = {"yt-": "upload", "ft-": "feature", "gs-": "gemsize"}  # uploads/ id prefix -> its series in schedule.json


def series_of(sid):
    if sid.startswith("lesson-"):
        return "lesson"
    return next((s for p, s in UPLOAD_SERIES.items() if sid.startswith(p)), "story")


def video_jsons():
    return glob.glob(os.path.join(ROOT, "stories", "*.json")) + glob.glob(os.path.join(ROOT, "lessons", "*.json")) \
        + glob.glob(os.path.join(UPLOADS, "*.json"))


def plan(sched, series):
    """The posting times and platforms of a series: schedule.json's own for the stories, "series" overrides others
    (and may say "from": no booking before that UTC time)."""
    own = (sched.get("series") or {}).get(series) or {}
    return own.get("times") or sched["times"], own.get("platforms") or sched["platforms"]


def no_youtube(sched, series, at):
    """schedule.json "skip_youtube": {series: [from, until]} leaves YouTube out of that series' posts booked between
    the two times, so YouTube's 10 uploads a day go to other videos."""
    span = (sched.get("skip_youtube") or {}).get(series)
    return bool(span) and parse(span[0]) <= at < parse(span[1])


def save(posts):
    with open(POSTS, "w") as f:
        json.dump(dict(sorted(posts.items())), f, indent=2)
        f.write("\n")


def output(**kw):
    if os.environ.get("GITHUB_OUTPUT"):
        with open(os.environ["GITHUB_OUTPUT"], "a") as f:
            for k, v in kw.items():
                f.write(f"{k}={v}\n")


CATEGORY_IDS = {"Howto & Style": "26", "Education": "27", "Science & Technology": "28", "People & Blogs": "22"}


def live_youtube(vid):
    """A YouTube video's description, title, tags and category as its public page shows them now, or None."""
    req = urllib.request.Request(f"https://www.youtube.com/watch?v={vid}&hl=en", headers={
        "User-Agent": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36",
        "Accept-Language": "en-US,en;q=0.9", "Cookie": "CONSENT=YES+1; SOCS=CAI"})
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            page = r.read().decode("utf-8", "replace")
        mark = "ytInitialPlayerResponse = "
        d, _ = json.JSONDecoder().raw_decode(page, page.index(mark) + len(mark))
    except Exception as e:
        print(f"  couldn't read youtube.com/watch?v={vid} ({str(e)[:200]})")
        return None
    v = d.get("videoDetails") or {}
    if "shortDescription" not in v:
        print(f"  youtube.com/watch?v={vid} shows no description ({(d.get('playabilityStatus') or {}).get('status')})")
        return None
    cat = ((d.get("microformat") or {}).get("playerMicroformatRenderer") or {}).get("category")
    return dict(description=v["shortDescription"], title=v.get("title"), tags=v.get("keywords") or [], category=cat)


def youtube_text(z, sched, posts, dry_run):
    """schedule.json "youtube_text": [{video, post?, old, new}] swaps one sentence of a YouTube video's description, as
    it reads on YouTube now, and keeps the rest. A video posted through Zernio ("post": its id in posts.json) is edited
    as that post; one uploaded elsewhere goes through Zernio's direct mode, with its current title and tags sent back
    unchanged. An entry with "description" (and "title", "tags", "categoryId") is for a video YouTube won't show us
    and Zernio didn't post: that whole description goes up as it is. Once the old sentence is gone, the entry does
    nothing. Never fails the run."""
    yt = None
    for it in sched.get("youtube_text") or []:
        vid, old, new = it["video"], it["old"], it["new"]
        zid = (posts.get(it.get("post") or "") or {}).get("zernio_id")
        live = live_youtube(vid)
        desc = live and live["description"]
        if desc is None and zid:  # the page didn't load: the text Zernio posted
            try:
                got = z.call("GET", f"/posts/{zid}")
                desc = (got.get("post") or got).get("content")
            except Exception as e:
                print(f"  couldn't read Zernio post {zid} ({e})")
        if desc is None and it.get("description"):
            # YouTube can't be read from here and Zernio didn't post it: our own copy of the whole description, with
            # the new sentence, goes up as it is, with the title, tags and category it was uploaded with.
            text = it["description"]
            if old in text or new not in text:
                print(f"::warning::youtube_text {vid}: its description must have the new sentence and not the old one")
                continue
            body = {"platform": "youtube", "videoId": vid, "description": text}
            body.update({k: it[k] for k in ("title", "tags", "categoryId") if it.get(k)})
            if dry_run:
                print(f"Would set the description of youtube.com/watch?v={vid} to our copy:\n{text}")
                continue
            try:
                body["accountId"] = yt = yt or z.accounts(["youtube"], sched.get("accounts", {})).get("youtube")
                res = z.call("POST", "/posts/_/update-metadata", body)
                print(f"Set the description of youtube.com/watch?v={vid} from our copy: {json.dumps(res)[:300]}")
            except Exception as e:
                print(f"::warning::couldn't edit the description of youtube.com/watch?v={vid}: {e}")
            continue
        if desc is None:
            print(f"::warning::couldn't read the description of youtube.com/watch?v={vid}; not edited this run")
            continue
        if old not in desc:
            print(f"YouTube {vid}: the old sentence is gone; the new one is " + ("there" if new in desc else "NOT there"))
            continue
        text = desc.replace(old, new)
        if dry_run:
            print(f"Would edit the description of youtube.com/watch?v={vid}:\n{text}")
            continue
        try:
            if zid:
                res = z.call("POST", f"/posts/{zid}/edit", {"platform": "youtube", "content": text})
            elif live:
                if yt is None:
                    yt = z.accounts(["youtube"], sched.get("accounts", {})).get("youtube")
                body = {"platform": "youtube", "videoId": vid, "accountId": yt, "description": text}
                if live["title"]:
                    body["title"] = live["title"]
                if live["tags"]:
                    body["tags"] = live["tags"]
                if CATEGORY_IDS.get(live["category"]):
                    body["categoryId"] = CATEGORY_IDS[live["category"]]
                res = z.call("POST", "/posts/_/update-metadata", body)
            else:
                continue
            print(f"Edited the description of youtube.com/watch?v={vid}: {json.dumps(res)[:300]}")
        except Exception as e:
            print(f"::warning::couldn't edit the description of youtube.com/watch?v={vid}: {e}")


def catch_up():
    """Moves a GitHub Actions checkout up to the tip of the stories branch before anything is read or booked.

    A run that waited behind another one (the "make" concurrency group) checks out the commit that started it, not the
    branch's tip, so its posts.json lacks what the run before it just saved and it books those videos a second time
    (run 53, 6 Nov 2026: 073 to 075 went into Zernio twice and its own Save then conflicted). Returns False when the tip
    can't be reached or the checkout can't move up to it: then nothing is booked this run (the next run books it)."""
    if not os.environ.get("GITHUB_ACTIONS"):
        return True
    try:
        subprocess.run(["git", "fetch", "-q", "--depth=50", "origin", "stories"], check=True, cwd=ROOT)
        subprocess.run(["git", "merge", "-q", "--ff-only", "origin/stories"], check=True, cwd=ROOT)
    except (subprocess.CalledProcessError, OSError) as e:
        print(f"::error::couldn't move this checkout up to the tip of stories, so nothing is booked in this run: {e}")
        return False
    return True


def drop_booked_twice(z, sched, posts, dry_run):
    """schedule.json "drop": Zernio post ids that were booked by mistake (a video booked twice) come off Zernio. A post
    that posts.json holds is never dropped; one that is already gone (404) is fine, so the list can stay."""
    held = {p.get("zernio_id") for p in posts.values()}
    for zid in sched.get("drop", []):
        if zid in held:
            print(f"::warning::{zid} is the booking posts.json holds; not taken off Zernio")
        elif dry_run:
            print(f"Would take post {zid} off Zernio")
        else:
            try:
                z.call("DELETE", f"/posts/{zid}")
                print(f"Took post {zid} off Zernio (booked twice)")
            except RuntimeError as e:
                if " 404 " in str(e):
                    print(f"Post {zid} is already off Zernio")
                else:
                    print(f"::warning::couldn't take post {zid} off Zernio: {e}")


def stop_series(z, sched, posts, now, dry_run):
    """schedule.json "stop": ["story"]: a series that was stopped on purpose. Its posts that are booked but not yet
    posted come off Zernio and out of posts.json (each in 404-safe fashion), and nothing of it is booked again. Posts
    already out, or due within 10 minutes, are left as they are; other series are never touched."""
    stopped = set(sched.get("stop") or [])
    if not stopped:
        return stopped
    for sid in list(posts):
        p = posts[sid]
        if series_of(sid) not in stopped or p.get("status"):
            continue
        if parse(p["at"]) <= now + dt.timedelta(minutes=10):
            continue
        r = p.get("retry") or {}
        ids = [p.get("zernio_id")] + ([r.get("zernio_id")] if r and r.get("status") not in DONE else [])
        if dry_run:
            print(f"Would take {sid} ({p['at']}) off Zernio: its series is stopped")
            continue
        ok = True
        for zid in filter(None, ids):
            try:
                z.call("DELETE", f"/posts/{zid}")
            except RuntimeError as e:
                if " 404 " not in str(e):
                    print(f"::warning::couldn't take {sid} off Zernio, so it stays booked for {p['at']}: {e}")
                    ok = False
        if ok:
            print(f"Took {sid} ({p['at']}) off Zernio: its series is stopped")
            del posts[sid]
            save(posts)
    return stopped


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--remade", default="")
    ap.add_argument("--dry-run", action="store_true")
    args = ap.parse_args()

    if not catch_up():
        return 1
    with open(os.path.join(ROOT, "schedule.json")) as f:
        sched = json.load(f)
    if sched.get("paused"):
        print("Posting is paused in schedule.json; nothing booked.")
        return 0
    key = os.environ.get("ZERNIO_API_KEY", "")
    if not key and not args.dry_run:
        print("::notice::No ZERNIO_API_KEY secret yet, so no video is booked.")
        return 0
    z = Zernio(key, os.environ.get("ZERNIO_API_URL") or "https://zernio.com/api/v1")
    posts = json.load(open(POSTS)) if os.path.exists(POSTS) else {}
    now = dt.datetime.now(UTC)
    if not args.dry_run:  # the plan and how much of its post limit is used, for the run log
        try:
            print("Zernio usage:", json.dumps(z.call("GET", "/usage"))[:600])
        except Exception as e:
            print(f"Couldn't read Zernio usage ({e})")
        stats(z)
    youtube_text(z, sched, posts, args.dry_run)
    bad = [] if args.dry_run else check(z, posts, now)
    if bad or any(p.get("status") for p in posts.values()):
        save(posts)
    drop_booked_twice(z, sched, posts, args.dry_run)
    stopped = stop_series(z, sched, posts, now, args.dry_run)
    held = set(sched.get("hold") or [])  # made but never booked: samples waiting for ali's yes

    # A remade video that hasn't gone out yet replaces the booked one, at the same time.
    keep_slot = {}
    for sid in args.remade.split():
        old = posts.get(sid)
        if not old:
            continue
        if parse(old["at"]) <= now + dt.timedelta(minutes=10):
            print(f"::warning::{sid} was already posted at {old['at']}; the new video isn't posted again")
            continue
        if args.dry_run:
            print(f"Would take {sid} off Zernio and book it again at {old['at']}")
        else:
            try:
                z.call("DELETE", f"/posts/{old['zernio_id']}")
            except RuntimeError as e:
                if " 404 " not in str(e):
                    print(f"::warning::couldn't take the old {sid} off Zernio, so it stays as booked: {e}")
                    continue
        keep_slot[sid] = parse(old["at"])
        del posts[sid]
        save(posts)

    # A video put in "now" after it was booked for later comes off Zernio and posts right away instead.
    for sid in sched.get("now", []):
        old = posts.get(sid)
        if not old or old.get("status") or parse(old["at"]) <= now + dt.timedelta(minutes=10):
            continue
        if args.dry_run:
            print(f"Would take {sid} off Zernio ({old['at']}) and post it now")
            continue
        try:
            z.call("DELETE", f"/posts/{old['zernio_id']}")
        except RuntimeError as e:
            if " 404 " not in str(e):
                print(f"::warning::couldn't take {sid} off Zernio, so it stays booked for {old['at']}: {e}")
                continue
        print(f"Took {sid} off Zernio ({old['at']}); it posts now")
        del posts[sid]
        save(posts)

    made = set(subprocess.run(["gh", "release", "list", "--limit", "20000", "--json", "tagName", "--jq",
                               ".[].tagName"], check=True, capture_output=True, text=True).stdout.split())
    made |= {os.path.basename(f)[:-4] for f in glob.glob(os.path.join(UPLOADS, "*.mp4"))}  # made elsewhere
    stories = []
    for f in video_jsons():
        s = json.load(open(f))
        if s["id"] in made and s["id"] not in posts and series_of(s["id"]) not in stopped and s["id"] not in held:
            stories.append(s)
    stories.sort(key=lambda s: (series_of(s["id"]), s["number"]))
    if not stories:
        print("Every finished video is booked.")

    wanted = sorted({p for series in ("story", "lesson", *UPLOAD_SERIES.values()) for p in plan(sched, series)[1]})
    every = z.accounts(wanted, sched.get("accounts", {})) if not args.dry_run \
        else {p: sched.get("accounts", {}).get(p) or "dry-run" for p in wanted}
    if not every:
        print("::error::no account to post to is connected in Zernio")
        return 1
    # each series books after its own last post
    lasts = {}
    for sid, p in list(posts.items()) + [(sid, {"at": iso(t)}) for sid, t in keep_slot.items()]:
        lasts[series_of(sid)] = max(lasts.get(series_of(sid), now + LEAD), parse(p["at"]))
    for series, own in (sched.get("series") or {}).items():  # "from": a series' first booking is no sooner than this
        if own.get("from"):
            lasts[series] = max(lasts.get(series, now + LEAD), parse(own["from"]))
    taken = {}  # series -> the ISO times it already has a post at (for "fill_gaps")
    for sid, p in list(posts.items()) + [(sid, {"at": iso(t)}) for sid, t in keep_slot.items()]:
        taken.setdefault(series_of(sid), set()).add(p["at"])
    # Every video gets its time first (each series after its own last post), then they're booked soonest first, so
    # when the plan's post limit cuts a run short, the posts that did go in are the next ones due across the series.
    queue = []
    for s in stories:
        sid, series = s["id"], series_of(s["id"])
        times, platforms = plan(sched, series)
        if s.get("platforms"):  # a video made elsewhere can name its own platforms in its .json (16 Dec 2026)
            platforms = s["platforms"]
        accounts = {p: a for p, a in every.items() if p in platforms}
        if not accounts:
            print(f"::warning::{sid}: none of {', '.join(platforms)} is connected in Zernio; not booked")
            continue
        slot, right_away = keep_slot.get(sid), sid in sched.get("now", [])
        if right_away:
            slot = None
        elif slot is None or slot <= now + LEAD:
            if series == "story" and sched.get("fill_gaps"):  # the first free time ahead, not only after the last booked
                slot = next_free_slot(now + LEAD, times, taken.setdefault(series, set()))
                taken[series].add(iso(slot))
                lasts[series] = max(lasts.get(series, now + LEAD), slot)
            else:
                slot = lasts[series] = next_slot(max(lasts.get(series, now + LEAD), now + LEAD), times)
        # "platform_times": {platform: [HH:MM]} (and "youtube_times", the same for YouTube) keep a story off the
        # platforms that don't take a post at this time, so each stays under its own daily limit.
        only = dict(sched.get("platform_times") or {})
        if sched.get("youtube_times"):
            only.setdefault("youtube", sched["youtube_times"])
        if series == "story" and slot:
            accounts = {p: a for p, a in accounts.items() if p not in only or slot.strftime("%H:%M") in only[p]}
        if no_youtube(sched, series, slot or now):
            accounts = {p: a for p, a in accounts.items() if p != "youtube"}
        if not accounts:
            print(f"::warning::{sid}: no platform takes a post at {iso(slot) if slot else 'now'}; not booked")
            continue
        queue.append((slot or now, s, series, slot, accounts))
    # "caps": {platform: posts} is the most posts one account gets in any 24 hours from this repo (below the
    # platform's own limit, which Zernio's other posts share). Lessons and the other series count first, and a
    # story leaves a platform that is full around its time, so the stories give way, never the lessons.
    caps = sched.get("caps") or {}
    if caps:
        known = {pl: [] for pl in caps}
        for p in posts.values():
            for pl in p.get("platforms") or []:
                if pl in known:
                    known[pl].append(parse(p["at"]))
        for when, s, series, slot, accounts in queue:
            if series != "story" or s["id"] in keep_slot:
                for pl in accounts:
                    if pl in known:
                        known[pl].append(when)
        capped = []
        for when, s, series, slot, accounts in sorted(queue, key=lambda q: (q[0], q[1]["id"])):
            if series == "story" and s["id"] not in keep_slot:
                kept = {}
                for pl, acc in accounts.items():
                    if pl in known and over_cap(known[pl], when, caps[pl]):
                        print(f"::notice::{s['id']}: {pl} already has {caps[pl]} posts in 24 hours around {iso(when)}; not posted there")
                        continue
                    if pl in known:
                        known[pl].append(when)
                    kept[pl] = acc
                accounts = kept
            if accounts:
                capped.append((when, s, series, slot, accounts))
            else:
                print(f"::warning::{s['id']}: every platform is full around {iso(when)}; not booked this run")
        queue = capped
    queue.sort(key=lambda q: (q[0], q[1]["id"]))
    booked, failed = [], int(bool(bad))
    run = os.environ.get("GITHUB_RUN_ID") or int(now.timestamp())  # a retry in this run is the same post, a later run isn't
    def book(s, series, slot, accounts, tmp, tag=""):
        """Uploads a video and books it in Zernio; returns the Zernio post id and the time it posts."""
        sid = s["id"]
        path = os.path.join(UPLOADS, f"{sid}.mp4")
        if not os.path.exists(path):
            subprocess.run(["gh", "release", "download", sid, "-p", f"{sid}.mp4", "-D", tmp, "--clobber"], check=True)
            path = os.path.join(tmp, f"{sid}.mp4")
        with open(path, "rb") as f:
            digest = hashlib.sha256(f.read()).hexdigest()[:16]
        url = z.upload(path)
        intro = ((sched.get("series") or {}).get(series) or {}).get("intro", "")
        try:
            res = z.call("POST", "/posts", payload(s, url, slot, accounts, intro), {"Idempotency-Key": f"story-{sid}{tag}-{digest}-{run}"})
            made_post = res.get("post") or res
            return made_post.get("_id") or made_post.get("id") or "", slot
        except RuntimeError as e:
            # The same post already went in (a retry Zernio had taken): it's this one.
            if " 409 " in str(e) and (zid := re.search(r'"existingPostId"\s*:\s*"([0-9a-f]+)"', str(e))):
                return zid.group(1), slot
            raise

    with tempfile.TemporaryDirectory() as tmp:
        # Platforms that refused a post over a limit get it once more, alone, after the limit lifts.
        retried = {}
        for p in posts.values():
            if p.get("retry"):
                day = p["retry"]["at"][:10]
                retried[day] = retried.get(day, 0) + 1
        found = {}
        for f in video_jsons():
            found[os.path.basename(f)[:-5]] = f

        # Videos in "move" go to a new time (and platforms, when given). The new booking goes in first and the old one
        # comes off Zernio after, so a refused booking (a rate limit) leaves the old one as it was for the next run.
        for key, want in (sched.get("move") or {}).items():
            sid, again = key.split("#")[0], key.endswith("#retry")
            want = want if isinstance(want, dict) else {"at": want}
            old = (posts.get(sid) or {}).get("retry") if again else posts.get(sid)
            if not old or old.get("status") or sid not in found:
                continue
            at, platforms = parse(want["at"]), want.get("platforms") or old["platforms"]
            if old["at"] == want["at"] and sorted(platforms) == sorted(old["platforms"]):
                continue
            if min(parse(old["at"]), at) <= now + dt.timedelta(minutes=10):
                print(f"::warning::{key} is too close to posting to move from {old['at']} to {want['at']}; it stays")
                continue
            accounts = {k: a for k, a in every.items() if k in platforms}
            if args.dry_run:
                print(f"Would move {key} from {old['at']} to {want['at']} on {', '.join(accounts)}")
                continue
            try:
                zid, _ = book(json.load(open(found[sid])), series_of(sid), at, accounts, tmp, "-again-moved" if again else "-moved")
            except Exception as e:
                print(f"::notice::{key} stays at {old['at']} for now: {e}")
                failed |= int(" 429 " not in str(e))
                continue
            try:
                z.call("DELETE", f"/posts/{old['zernio_id']}")
            except RuntimeError as e:
                if " 404 " not in str(e):  # never leave it booked twice: the new one comes off instead
                    print(f"::error::couldn't take {key} off Zernio at {old['at']}, so it stays there: {e}")
                    z.call("DELETE", f"/posts/{zid}")
                    failed = 1
                    continue
            old.update({"at": iso(at), "zernio_id": zid, "platforms": list(accounts)})
            save(posts)
            print(f"Moved {key} to {iso(at)} on {', '.join(accounts)} (Zernio post {zid})")

        # "youtube_later": {id: time}: a video that went out without YouTube (skip_youtube kept it off), or that YouTube
        # refused, goes up there alone at that time. It's kept and checked like a second try.
        for sid, want in (sched.get("youtube_later") or {}).items():
            p = posts.get(sid)
            if not p or sid not in found or p.get("retry") or "youtube" not in every:
                continue
            refused = p.get("status") in DONE and not str((p.get("out") or {}).get("youtube", "")).startswith("http")
            if "youtube" in p["platforms"] and not refused:
                continue
            at = parse(want)
            if at <= now + LEAD:
                print(f"::warning::{sid} can't go up on YouTube at {want}, that's too soon; give it a later time")
                continue
            if args.dry_run:
                print(f"Would post {sid} on youtube at {want}")
                continue
            try:
                zid, _ = book(json.load(open(found[sid])), series_of(sid), at, {"youtube": every["youtube"]}, tmp, "-youtube")
            except Exception as e:
                print(f"::notice::{sid} isn't booked on YouTube yet: {e}")
                failed |= int(" 429 " not in str(e))
                continue
            p["retry"] = {"at": iso(at), "zernio_id": zid, "platforms": ["youtube"], "tries": 1}
            save(posts)
            retried[iso(at)[:10]] = retried.get(iso(at)[:10], 0) + 1
            print(f"Booked {sid} on youtube for {iso(at)} (Zernio post {zid})")

        todo = []
        for sid, p in posts.items():
            r = p.get("retry") or {}
            if r and (r.get("status") not in DONE or r.get("tries", 1) >= 3):
                continue
            if p.get("status") not in ("partial", "failed") or sid not in found or series_of(sid) in stopped:
                continue
            at = parse(r.get("at") or p["at"])
            refused = {k: lifts(at, str(v)) for k, v in (p.get("out") or {}).items() if not str(v).startswith("http") and v != "published"}
            if refused and all(refused.values()):
                todo.append((series_of(sid) != "lesson", p["at"], sid, max(refused.values()), sorted(refused), r.get("tries", 0) + 1))
        todo.sort()  # lessons first (YouTube is their only home), then the oldest
        last = now + LEAD
        for _, _, sid, lift, names, tries in todo:
            when = max(lift, last, now + LEAD)
            while retried.get(iso(when)[:10], 0) >= RETRY_PER_DAY:
                when = dt.datetime.combine(when.date() + dt.timedelta(days=1), dt.time(13, 10), UTC)
            accounts = {k: a for k, a in every.items() if k in names}
            if not accounts:
                continue
            if args.dry_run:
                print(f"Would post {sid} again on {', '.join(accounts)} at {iso(when)}")
                continue
            try:
                s = json.load(open(found[sid]))
                zid, when = book(s, series_of(sid), when, accounts, tmp, "-again")
                posts[sid]["retry"] = {"at": iso(when), "zernio_id": zid, "platforms": list(accounts), "tries": tries}
                save(posts)
                retried[iso(when)[:10]] = retried.get(iso(when)[:10], 0) + 1
                last = when + dt.timedelta(minutes=20)
                print(f"Booked {sid} again on {', '.join(accounts)} for {iso(when)} (Zernio post {zid})")
            except Exception as e:
                if " 429 " in str(e):
                    print(f"::notice::{sid} waits for the rate limit to lift before it's posted again: {e}")
                    continue
                print(f"::error::{sid} wasn't booked again: {e}")
                failed = 1

        for _, s, series, slot, accounts in queue:
            sid = s["id"]
            when = "now" if slot is None else iso(slot)
            if args.dry_run:
                print(f"Would book {sid} for {when} on {', '.join(accounts)}")
                continue
            try:
                zid, slot = book(s, series, slot, accounts, tmp)
                when = "now" if slot is None else iso(slot)
                posts[sid] = {"at": iso(slot or dt.datetime.now(UTC)), "zernio_id": zid, "platforms": list(accounts)}
                save(posts)
                booked.append(sid)
                print(f"Booked {sid} for {when} on {', '.join(accounts)} (Zernio post {zid})")
            except Exception as e:  # one video failing mustn't stop the others; it's tried again next run
                if " 429 " in str(e):
                    print(f"::notice::{sid} waits for the rate limit to lift: {e}")
                    continue
                print(f"::error::{sid} wasn't booked: {e}")
                failed = 1
                if " 403 " in str(e) or " 402 " in str(e):  # the plan's post limit: the rest would fail the same way
                    print("::error::Zernio refused the post (plan limit?); the rest wait for the next run")
                    break
    # Posts that went out right away: wait for Zernio to finish them, so posts.json gets their links in this run.
    waiting = [sid for sid in booked if sid in sched.get("now", []) and parse(posts[sid]["at"]) <= dt.datetime.now(UTC)]
    for _ in range(40):
        if not waiting:
            break
        time.sleep(30)
        failed |= int(bool(check(z, posts, dt.datetime.now(UTC) + dt.timedelta(minutes=21))))
        save(posts)
        waiting = [sid for sid in waiting if posts[sid].get("status") not in DONE]
    for sid in waiting:
        print(f"::warning::{sid} wasn't done in Zernio after 20 minutes; the next run records it")
    output(booked=" ".join(booked))
    return failed


if __name__ == "__main__":
    sys.exit(main())
