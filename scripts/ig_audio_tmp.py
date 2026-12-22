#!/usr/bin/env python3
"""Throwaway, read only: searches Instagram's own music library through Zernio and measures the previews (tempo, loudness, how it builds).
Saves names, ids and numbers only, never the audio."""
import json, os, subprocess, sys, urllib.parse, urllib.request
from concurrent.futures import ThreadPoolExecutor
KEY=os.environ["ZERNIO_API_KEY"]; URL=(os.environ.get("ZERNIO_API_URL") or "https://zernio.com/api/v1").rstrip("/"); os.makedirs("analysis4",exist_ok=True)
def call(path):
    r=urllib.request.Request(URL+path); r.add_header("Authorization","Bearer "+KEY)
    try:
        with urllib.request.urlopen(r,timeout=60) as x: return json.loads(x.read() or b"{}")
    except urllib.error.HTTPError as e: return {"_error":e.code,"_body":e.read()[:400].decode(errors="replace")}
    except Exception as e: return {"_error":"net","_body":str(e)[:200]}
acc=[a["_id"] for a in call("/accounts").get("accounts",[]) if a.get("platform")=="instagram"][0]
Q=[l.strip() for l in open("ig-audio-queries.txt") if l.strip()]
def find(q):
    p={"audioType":"music"}
    if q!="*": p["q"]=q
    return q,call(f"/accounts/{acc}/instagram/audio?"+urllib.parse.urlencode(p))
T={}; err={}
with ThreadPoolExecutor(4) as ex:
    for q,r in ex.map(find,Q):
        if "_error" in r: err[q]=r; print("ERR",q,r); continue
        L=r.get("audio") or []; print(q,len(L))
        for i,a in enumerate(L):
            t=T.setdefault(a["audioId"],{k:a.get(k) for k in("audioId","title","displayArtist","durationInMs","isAdsEligible")}|{"q":[],"dl":a.get("downloadUrl")}); t["q"].append([q,i])
def measure(t):
    try:
        import numpy as np, librosa
        f=f"/tmp/{t['audioId']}.m4a"; urllib.request.urlretrieve(t["dl"],f)
        subprocess.run(["ffmpeg","-v","error","-y","-i",f,"-t","40","-ac","1","-ar","22050",f+".wav"],check=True)
        y,sr=librosa.load(f+".wav",sr=22050); h=512; o=librosa.onset.onset_strength(y=y,sr=sr,hop_length=h); tempo,beats=librosa.beat.beat_track(onset_envelope=o,sr=sr,hop_length=h)
        S=np.abs(librosa.stft(y,n_fft=2048)); fr=librosa.fft_frequencies(sr=sr,n_fft=2048); P=S**2; s=int(sr/h)
        sec=lambda x:[float(np.round(np.mean(x[i:i+2*s]),2)) for i in range(0,len(x)-s,2*s)]
        t.update(prev=round(len(y)/sr,1),tempo=round(float(np.atleast_1d(tempo)[0]),1),beats=[round(float(b),2) for b in librosa.frames_to_time(beats,sr=sr,hop_length=h)[:80]],
            db=[round(float(20*np.log10(np.sqrt(np.mean(y[i:i+2*sr]**2))+1e-6)),1) for i in range(0,len(y)-sr,2*sr)],onset=sec(o),
            low=round(float(P[fr<150].sum()/P.sum()),3),voice=round(float(P[(fr>300)&(fr<3000)].sum()/P.sum()),3),high=round(float(P[fr>5000].sum()/P.sum()),4),cent=round(float(np.mean(librosa.feature.spectral_centroid(S=S,sr=sr)))))
    except Exception as e: t["merr"]=str(e)[:160]
    t.pop("dl",None); return t
L=sorted(T.values(),key=lambda t:min(i for _,i in t["q"]))[:220]
with ThreadPoolExecutor(4) as ex: L=list(ex.map(measure,L))
json.dump({"n":len(T),"err":err,"tracks":L},open("analysis4/ig-audio.json","w"),separators=(",",":")); print("tracks",len(T),"measured",sum("tempo" in t for t in L))
