#!/usr/bin/env python3
"""Throwaway, read only: post level numbers since 1 Dec and account level daily views, from Zernio, into analysis4/."""
import json, os, sys, time, urllib.error, urllib.parse, urllib.request
KEY = os.environ.get("ZERNIO_API_KEY", "")
URL = (os.environ.get("ZERNIO_API_URL") or "https://zernio.com/api/v1").rstrip("/")
OUT = "analysis4"
os.makedirs(OUT, exist_ok=True)
if not KEY:
    print("::error::no ZERNIO_API_KEY")
    sys.exit(1)


def call(path, params=None):
    q = ("?" + urllib.parse.urlencode(params)) if params else ""
    for attempt in range(3):
        req = urllib.request.Request(URL + path + q)
        req.add_header("Authorization", f"Bearer {KEY}")
        try:
            with urllib.request.urlopen(req, timeout=120) as r:
                return json.loads(r.read() or b"{}")
        except urllib.error.HTTPError as e:
            body = e.read()[:400].decode(errors="replace")
            if e.code == 429:
                time.sleep(20)
                continue
            if e.code in (202, 500, 502, 503) and attempt < 2:
                time.sleep(6)
                continue
            return {"_error": e.code, "_body": body}
        except Exception as e:
            if attempt == 2:
                return {"_error": "net", "_body": str(e)[:300]}
            time.sleep(5)
    return {"_error": "gave up"}


def save(name, obj):
    with open(os.path.join(OUT, name), "w") as f:
        json.dump(obj, f, separators=(",", ":"))
    print(f"saved {name} ({os.path.getsize(os.path.join(OUT, name))} bytes)")


acc = call("/accounts")
accounts = acc.get("accounts") or []
ids = {a["platform"]: a["_id"] for a in accounts}
save("accounts.json", [{"platform": a.get("platform"), "_id": a.get("_id"), "followers": a.get("followersCount") or a.get("followers")} for a in accounts])
print("platforms:", list(ids))

rows, page = [], 1
while page <= 30:
    got = call("/analytics", {"limit": 100, "page": page, "fromDate": "2026-12-01", "sortBy": "date", "order": "desc"})
    if "_error" in got:
        print("analytics page", page, got)
        break
    ps = got.get("posts") or []
    if page == 1:
        print("overview:", json.dumps(got.get("overview")), "pagination:", json.dumps(got.get("pagination")))
    for p in ps:
        if isinstance(p.get("content"), str):
            p["content"] = p["content"][:120]
        for k in ("thumbnailUrl", "retention", "retentionCurve", "audienceRetention"):
            p.pop(k, None)
    rows += ps
    pg = got.get("pagination") or {}
    print(f"page {page}: {len(ps)} posts")
    if len(ps) < 100 or pg.get("hasMore") is False:
        break
    page += 1
    time.sleep(0.5)
save("analytics.json", rows)

out = {}
for name, path, params in [
    ("ig-daily", "/analytics/instagram/account-insights", {"accountId": ids.get("instagram"), "metrics": "views,reach,profile_views", "metricType": "time_series"}),
    ("tt-daily", "/analytics/tiktok/account-insights", {"accountId": ids.get("tiktok"), "metrics": "video_views,profile_views,likes", "metricType": "time_series"}),
    ("fb-daily", "/analytics/facebook/page-insights", {"accountId": ids.get("facebook"), "metricType": "time_series"}),
    ("yt-daily", "/analytics/youtube/daily-views", {"accountId": ids.get("youtube")}),
]:
    out[name] = call(path, params)
    print(name, json.dumps(out[name])[:600], flush=True)
    time.sleep(1)
save("account.json", out)

# growth check: follower history and account totals, one call per metric group so a refused metric names itself
extra = {}
for name, path, params in [
    ("ig-followers", "/analytics/instagram/account-insights", {"accountId": ids.get("instagram"), "metrics": "follower_count", "metricType": "time_series"}),
    ("ig-reach", "/analytics/instagram/account-insights", {"accountId": ids.get("instagram"), "metrics": "reach", "metricType": "time_series"}),
    ("ig-totals", "/analytics/instagram/account-insights", {"accountId": ids.get("instagram"), "metrics": "views,profile_views,follows_and_unfollows", "metricType": "total_value"}),
    ("tt-followers", "/analytics/tiktok/account-insights", {"accountId": ids.get("tiktok"), "metrics": "follower_count", "metricType": "time_series"}),
    ("fb-followers", "/analytics/facebook/page-insights", {"accountId": ids.get("facebook"), "metrics": "page_follows,page_daily_follows,page_daily_unfollows_unique", "metricType": "time_series"}),
    ("yt-followers", "/analytics/youtube/channel-insights", {"accountId": ids.get("youtube"), "metrics": "subscribers", "metricType": "time_series"}),
    ("yt-channel", "/analytics/youtube/daily-views", {"accountId": ids.get("youtube"), "videoId": ""}),
]:
    extra[name] = call(path, params)
    print(name, json.dumps(extra[name])[:500], flush=True)
    time.sleep(1)
save("followers-series.json", extra)
print("done")
