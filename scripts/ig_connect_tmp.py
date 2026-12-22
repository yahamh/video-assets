"""One-time: asks Zernio for the Facebook Login link that reconnects our Instagram account.
The link is saved encrypted (ig-connect-cert.pem), never in the log. Changes nothing by itself."""
import json, os, subprocess, urllib.request, urllib.parse, urllib.error
B = (os.environ.get("ZERNIO_API_URL") or "https://zernio.com/api/v1").rstrip("/")
H = {"Authorization": "Bearer " + os.environ["ZERNIO_API_KEY"], "User-Agent": "heygema-videos"}
ACC = "69bb5e606cb7b8cf4c811bcb"
def get(path):
    try:
        with urllib.request.urlopen(urllib.request.Request(B + path, headers=H), timeout=60) as r:
            return r.status, json.load(r)
    except urllib.error.HTTPError as e:
        return e.code, {"error": e.read().decode("utf8", "replace")[:400]}
out = {}
s, d = get("/accounts")
acc = next((a for a in d.get("accounts", []) if (a.get("_id") or a.get("id")) == ACC), None)
out["accounts_status"] = s
if acc:
    p = acc.get("profileId")
    pid = p.get("_id") or p.get("id") if isinstance(p, dict) else p
    out["account"] = {"id": ACC, "username": acc.get("username"), "platform": acc.get("platform"),
                      "isActive": acc.get("isActive"), "loginMethod": acc.get("loginMethod") or (acc.get("metadata") or {}).get("loginMethod")}
    perms = acc.get("permissions") or (acc.get("metadata") or {}).get("permissions") or []
    out["account"]["permissions"] = perms
    out["account"]["fields"] = sorted(acc)
    if os.environ.get("MODE") == "link":
        flat = json.dumps(perms)
        areas = ["posting", "analytics"] + (["comments"] if "comments" in flat or not perms else []) + (["messaging"] if "messages" in flat or "messaging" in flat else [])
        out["asked"] = areas  # what the account already allows today; never ads or leads
        q = urllib.parse.urlencode({"profileId": pid, "loginMethod": "facebook_login", "reconnectAccountId": ACC, "scopes": ",".join(areas)})
        s2, r = get("/connect/instagram?" + q)
        out["connect_status"] = s2
        out["keys"] = sorted(r)
        if r.get("authUrl"):
            out["host"] = urllib.parse.urlsplit(r["authUrl"]).netloc
            subprocess.run(["openssl", "cms", "-encrypt", "-aes256", "-binary", "-outform", "PEM",
                            "-out", "analysis4/ig-connect.pem", "ig-connect-cert.pem"], input=r["authUrl"].encode(), check=True)
        else:
            out["error"] = r.get("error")
os.makedirs("analysis4", exist_ok=True)
json.dump(out, open("analysis4/ig-connect.json", "w"), indent=1)
print(json.dumps(out, indent=1))
