#!/usr/bin/env python3
"""Throwaway, read only: second pass over Instagram's own songs (now for the two 27 s plug-in films). Scores mood, singing and genre with an open audio model (CLAP)
and how the song lifts at the film's reveal. Saves names, ids and numbers only, never the audio."""
import json, os, subprocess, urllib.parse, urllib.request, numpy as np
from concurrent.futures import ThreadPoolExecutor
KEY=os.environ["ZERNIO_API_KEY"]; URL=(os.environ.get("ZERNIO_API_URL") or "https://zernio.com/api/v1").rstrip("/"); ACC="69bb5e606cb7b8cf4c811bcb"
def call(path):
    r=urllib.request.Request(URL+path); r.add_header("Authorization","Bearer "+KEY)
    try:
        with urllib.request.urlopen(r,timeout=60) as x: return json.loads(x.read() or b"{}")
    except Exception as e: return {"_error":str(e)[:120]}
Q=[l.strip() for l in open("ig-audio2-queries.txt") if l.strip()]; T={}; err={}
with ThreadPoolExecutor(4) as ex:
    for q,r in ex.map(lambda q:(q,call(f"/accounts/{ACC}/instagram/audio?"+urllib.parse.urlencode({"audioType":"music","q":q}))),Q):
        if "_error" in r: err[q]=r["_error"]; continue
        for a in r.get("audio") or []:
            if a.get("downloadUrl") and (a.get("durationInMs") or 0)>=33000: T.setdefault(a["audioId"],{k:a.get(k) for k in("audioId","title","displayArtist","durationInMs","isAdsEligible")}|{"q":[],"dl":a["downloadUrl"]})["q"].append(q)
def load(t):
    try:
        f=f"/tmp/{t['audioId']}.m4a"; urllib.request.urlretrieve(t.pop("dl"),f)
        y=np.frombuffer(subprocess.run(["ffmpeg","-v","error","-i",f,"-t","33","-ac","1","-ar","48000","-f","f32le","-"],capture_output=True,check=True).stdout,np.float32)
        t["db"]=[round(float(20*np.log10(np.sqrt(np.mean(y[i:i+48000]**2))+1e-6)),1) for i in range(0,len(y)-47999,48000)]; t["_y"]=y
    except Exception as e: t["merr"]=str(e)[:100]
    return t
with ThreadPoolExecutor(12) as ex: L=[t for t in ex.map(load,list(T.values())[:420]) if "_y" in t and len(t["db"])>=32]
m=lambda t,a,b: float(np.mean(t["db"][a:b]))
def keep(t):
    a,b,c=m(t,0,3),m(t,4,14),m(t,15,27); t["lift"]=round(c-b,1); return t["db"][0]>-32 and a>-26 and min(t["db"][:27])>-30 and c-b>=-1.5
n=len(L); L=sorted([t for t in L if keep(t)],key=lambda t:-len(t["q"]))[:140]; print("found",len(T),"loaded",n,"kept",len(L))
import torch, librosa; from transformers import ClapModel, ClapProcessor
torch.set_num_threads(4); N="laion/clap-htsat-unfused"; M=ClapModel.from_pretrained(N).eval(); P=ClapProcessor.from_pretrained(N)
TX=["clean modern electronic instrumental music for a software product demo video","bright upbeat minimal electronic groove with a light beat","cool minimal house instrumental, stylish design brand film","a person singing with vocals","rap vocals, hip hop","lofi hip hop beat","cheerful corporate ukulele music, stock music","cheesy pop dance music","country or folk music with banjo","dark tense trailer music","bad quality, amateur music"]
KEYS=["demo","bright_groove","design_house","singing","rap","lofi","corporate","dance","folk","dark","bad"]
with torch.no_grad():
    te=M.get_text_features(**P(text=TX,return_tensors="pt",padding=True)); te=getattr(te,"pooler_output",te); te=te/te.norm(dim=-1,keepdim=True)
    for t in L:
        y=t["_y"]; w=[y[int(s*48000):int((s+10)*48000)] for s in(0,9,18)]
        for kw in("audio","audios"):
            try: x=P(**{kw:w},sampling_rate=48000,return_tensors="pt"); break
            except Exception as e: last=e
        ae=M.get_audio_features(**x); ae=getattr(ae,"pooler_output",ae); ae=ae/ae.norm(dim=-1,keepdim=True); s=(ae@te.T).numpy()
        t["clap"]={k:[round(float(v),3) for v in s[:,i]] for i,k in enumerate(KEYS)}
sd={k:round(float(np.std([np.mean(t["clap"][k]) for t in L])),4) for k in KEYS}; print("spread",sd)
def beats(t):
    y=librosa.resample(t.pop("_y"),orig_sr=48000,target_sr=22050); o=librosa.onset.onset_strength(y=y,sr=22050); tp,b=librosa.beat.beat_track(onset_envelope=o,sr=22050); b=librosa.frames_to_time(b,sr=22050)
    t["tempo"]=round(float(np.atleast_1d(tp)[0]),1); t["cuts"]=[round(float(b[np.argmin(abs(b-c))]-c),2) for c in(5,7.3,9.4,12.9,15.8,19.8,22)] if len(b) else None; return t
L=[beats(t) for t in L]
json.dump({"found":len(T),"err":err,"spread":sd,"tracks":L},open("analysis4/ig-audio2.json","w"),separators=(",",":")); print("saved",len(L))
