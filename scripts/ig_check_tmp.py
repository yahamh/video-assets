#!/usr/bin/env python3
"""Throwaway, read only: are these Instagram posts still there? Zernio's record + Instagram's public embed page, next to a post known to be live."""
import json, os, urllib.error, urllib.parse, urllib.request
KEY = os.environ.get("ZERNIO_API_KEY", "")
URL = (os.environ.get("ZERNIO_API_URL") or "https://zernio.com/api/v1").rstrip("/")
def get(u, h=None):
    try:
        with urllib.request.urlopen(urllib.request.Request(u, headers=h or {}), timeout=40) as r:
            return r.status, r.read().decode(errors="replace")
    except urllib.error.HTTPError as e:
        return e.code, e.read()[:600].decode(errors="replace")
    except Exception as e:
        return "net", str(e)[:200]
out = {}
for line in open("ig-check.txt"):
    if not line.strip() or line.startswith("#"):
        continue
    name, zid, code = line.split()
    r = {}
    s, b = get(f"{URL}/posts/{zid}", {"Authorization": f"Bearer {KEY}"})
    try:
        p = json.loads(b); p = p.get("post") or p
        r["zernio"] = [s, p.get("status"), [{k: x.get(k) for k in ("platform", "status", "platformPostId", "platformPostUrl", "errorMessage", "deletedAt")} for x in p.get("platforms", [])]]
    except Exception:
        r["zernio"] = [s, b[:300]]
    s, b = get(f"{URL}/analytics?" + urllib.parse.urlencode({"postId": zid}), {"Authorization": f"Bearer {KEY}"})
    try:
        d = json.loads(b)
        r["analytics"] = [s, {k: d.get(k) for k in ("status", "message", "error", "syncStatus")}, [{"platform": x.get("platform"), "status": x.get("status"), "syncStatus": x.get("syncStatus"), "error": x.get("errorMessage"), "views": (x.get("analytics") or {}).get("views"), "skip": (x.get("analytics") or {}).get("reelsSkipRate")} for x in d.get("platformAnalytics") or d.get("platforms") or []]]
    except Exception:
        r["analytics"] = [s, b[:300]]
    s, b = get(f"https://www.instagram.com/reel/{code}/embed/captioned/", {"User-Agent": "Mozilla/5.0"})
    r["embed"] = [s, len(b), "broken or the post may have been removed" in b or "EmbedIsBroken" in b, "trygema" in b]
    out[name] = r
    print(name, json.dumps(r)[:1500])
json.dump(out, open("analysis4/ig-check.json", "w"), indent=1)
