"""Adım 5 barlagy (serwer açykka): kesmek/yzyna almak, normalizasiýa, Piper/STT/statistika eksporty.
Ulanyş (backend/ içinden): python tests/live_export.py"""
import csv
import json
import os
import shutil
import sys
import tempfile
import threading
import time
import urllib.request

import numpy as np
import pyloudnorm as pyln
import soundfile as sf
from websockets.sync.client import connect

sys.stdout.reconfigure(encoding="utf-8")
BASE = "http://127.0.0.1:8000"
SR = 44100


def req(method, path, body=None):
    data = json.dumps(body, ensure_ascii=False).encode() if body is not None else None
    r = urllib.request.Request(BASE + path, data, {"Content-Type": "application/json"} if data else {}, method=method)
    try:
        with urllib.request.urlopen(r) as resp:
            return resp.status, json.loads(resp.read() or b"null")
    except urllib.error.HTTPError as e:
        return e.code, json.loads(e.read() or b"{}")


def speech(dur, amp=0.25, lead=0.3, tail=0.35, seed=1):
    rng = np.random.default_rng(seed)
    n = int(SR * dur)
    t = np.arange(n) / SR
    env = (0.5 + 0.5 * np.sin(2 * np.pi * 3 * t)) ** 2
    x = amp * env * np.sin(2 * np.pi * 180 * t) * (1 + 0.3 * np.sin(2 * np.pi * 700 * t))
    x[: int(lead * SR)] = 0
    x[n - int(tail * SR):] = 0
    return (x + 0.0004 * rng.standard_normal(n)).astype(np.float32)


ok = True


def check(c, m):
    global ok
    print(("  ✓ " if c else "  ✗ ") + m)
    ok = ok and bool(c)


def wait(cond, timeout=15):
    t0 = time.time()
    while time.time() - t0 < timeout:
        v = cond()
        if v:
            return v
        time.sleep(0.2)
    return None


base = tempfile.mkdtemp()
proj = os.path.join(base, "türkmen-export-test")
assert req("POST", "/api/project/create", {"path": proj})[0] == 200
cdir = os.path.join(proj, "clips")
T = ["Mekdebiň öňündäki baglar güýzüň gelmegi bilen sary we gyzyl öwüşginlere büründi.", "Ejem her anna güni tamdyrda çörek bişirýär, onuň ysy | bütin köçä ýaýraýar.",
     "Çagalar howluda top oýnap, gün ýaşýança öýe girmediler.", "Ýaşulular çaýhanada oturyp, köne wakalary ýatlaýardylar.", "Bazarda gawun, garpyz we üzüm bol bolupdyr.",
     "Daň atanda çopan sürüsini Köpetdagyň eteklerine sürdi.", "Kitaphananyň täze binasy şäheriň merkezinde ýerleşýär.", "Gyşda dag ýollary gar bilen örtülýär.",
     "Ýaz aýlarynda çäge depeleriniň arasy ýaşyl öwüsýär.", "Gijelerine asman şeýle bir arassa bolýar.", "Bu žurnalyň täze sanynda makala çap edildi.", "Näme üçin ol gitdi?"]
for i, tx in enumerate(T, 1):
    sf.write(os.path.join(cdir, f"tk_{i:06d}.wav"), speech(3 + (i % 4), amp=0.3 + 0.02 * i, seed=i), SR, subtype="PCM_16")
    open(os.path.join(cdir, f"tk_{i:06d}.txt"), "w", encoding="utf-8").write(tx)
sf.write(os.path.join(cdir, "tk_000013.wav"), np.clip(speech(4, amp=1.8, seed=13), -1, 1), SR, subtype="PCM_16")  # klipping -> bad
open(os.path.join(cdir, "tk_000013.txt"), "w", encoding="utf-8").write("Bu klip klipping bilen.")
sf.write(os.path.join(cdir, "tk_000014.wav"), speech(4, lead=0.02, tail=0.03, seed=14), SR, subtype="PCM_16")  # warn
open(os.path.join(cdir, "tk_000014.txt"), "w", encoding="utf-8").write("Bu klipiň ümsümligi gysga.")
sf.write(os.path.join(cdir, "tk_000015.wav"), speech(4, seed=15), SR, subtype="PCM_16")                          # tekstsiz
wait(lambda: req("GET", "/api/clips")[1]["counts"]["all"] == 15)
cl = {c["file"]: c for c in req("GET", "/api/clips?page_size=50")[1]["items"]}
check(len(cl) == 15 and cl["tk_000013.wav"]["status"] == "bad" and cl["tk_000014.wav"]["status"] == "warn" and cl["tk_000015.wav"]["status"] == "none", "15 klip: ok/warn/bad/none garyşyk")

print("1) Kesmek (.orig) we yzyna almak")
c1 = cl["tk_000001.wav"]
d0 = c1["duration"]
st, r = req("POST", f"/api/clips/{c1['id']}/trim", {"start": 0.25, "end": d0 - 0.25})
check(st == 200 and abs(r["clip"]["duration"] - (d0 - 0.5)) < 0.01, f"trim: {d0} → {r['clip']['duration']} sek")
check(r["clip"]["has_orig"] and os.path.exists(os.path.join(cdir, ".orig", "tk_000001.wav")), "asyl .orig/ içinde")
check(sf.info(os.path.join(cdir, ".orig", "tk_000001.wav")).duration > d0 - 0.01, "asyl .orig uzynlygy üýtgemedi")
st, r2 = req("POST", f"/api/clips/{c1['id']}/revert-trim")
check(st == 200 and abs(r2["duration"] - d0) < 0.01, f"revert-trim → {r2['duration']} sek")
check(req("POST", f"/api/clips/{c1['id']}/trim", {"start": 1.0, "end": 1.1})[0] == 400, "gaty gysga aralyk → 400")
check(req("POST", f"/api/clips/{c1['id']}/trim", {"start": 2, "end": 1})[0] == 400, "nädogry aralyk → 400")

print("2) Normalizasiýa (asyl saklanýar)")
c2 = cl["tk_000002.wav"]
before, _ = sf.read(os.path.join(cdir, "tk_000002.wav"))
st, r = req("POST", "/api/clips/bulk", {"ids": [c2["id"]], "action": "normalize"})
after, _ = sf.read(os.path.join(cdir, "tk_000002.wav"))
lf = pyln.Meter(SR).integrated_loudness(after)
check(st == 200 and r["done"] == 1 and abs(lf - (-20)) < 1.0 or 20 * np.log10(np.abs(after).max()) > -1.3, f"LUFS {pyln.Meter(SR).integrated_loudness(before):.1f} → {lf:.1f} (maksat −20 / peak ≤ −1)")
check(20 * np.log10(np.abs(after).max()) <= -0.9, f"peak {20*np.log10(np.abs(after).max()):.2f} dBFS ≤ −1")
check(any("pre-norm" in f for f in os.listdir(os.path.join(cdir, ".orig"))), "normalizasiýadan öň nusga .orig/-de")

print("3) Piper eksporty (WebSocket ilerleme bilen)")
events = []
stop = False


def listen():
    with connect("ws://127.0.0.1:8000/ws") as ws:
        ws.recv()
        while not stop:
            try:
                events.append(json.loads(ws.recv(timeout=0.5)))
            except TimeoutError:
                pass
            except Exception:
                break


threading.Thread(target=listen, daemon=True).start()
time.sleep(0.5)
pv = req("GET", "/api/export-preview?include_warn=false")[1]
check(pv["selected"] == 12 and pv["total"] == 15, f"preview: {pv['selected']} / {pv['total']} (diňe tekstli OK)")
st, job = req("POST", "/api/export", {"kind": "piper"})
res = wait(lambda: next((e["data"] for e in events if e["event"] == "export.done"), None), 60)
check(st == 200 and res is not None, "export.done geldi")
prog = [e["data"]["pct"] for e in events if e["event"] == "export.progress"]
check(len(prog) >= 12 and prog == sorted(prog) and prog[-1] == 100, f"ilerleme {len(prog)} wakada, 0→{prog[-1] if prog else None}")
out = res["dir"]
files = sorted(os.listdir(os.path.join(out, "wavs")))
check(len(files) == 12 and "tk_000013.wav" not in files and "tk_000014.wav" not in files and "tk_000015.wav" not in files, f"12 WAV (bad/warn/tekstsiz goşulmady)")
raw = open(os.path.join(out, "metadata.csv"), "rb").read()
text = raw.decode("utf-8")
lines = text.strip("\n").split("\n")
check(not raw.startswith(b"\xef\xbb\xbf") and len(lines) == 12 and all(l.count("|") == 1 for l in lines), f"metadata.csv: UTF-8 (BOM ýok), 12 setir, her setirde 1 '|' (tekstdäki '|' aýryldy)")
check(all(l.split("|")[0] in files for l in lines) and {l.split("|")[0] for l in lines} == set(files), "her setir bir WAV-a gabat gelýär, artykmaç faýl ýok")
check(lines[0].split("|")[1].startswith("Mekdebiň öňündäki") and "ýaýraýar" in text, "Türkmen harplary UTF-8")
bad = []
for f in files:
    i = sf.info(os.path.join(out, "wavs", f))
    if (i.samplerate, i.channels, i.subtype) != (22050, 1, "PCM_16"):
        bad.append((f, i.samplerate, i.channels, i.subtype))
check(not bad, f"hemme WAV 22050 Hz / mono / PCM_16 {bad[:2]}")
x, sr = sf.read(os.path.join(out, "wavs", files[3]))
check(abs(pyln.Meter(sr).integrated_loudness(x) - (-20)) < 1.5 and np.abs(x).max() <= 0.9, f"loudness normalize: {pyln.Meter(sr).integrated_loudness(x):.1f} LUFS, peak {20*np.log10(np.abs(x).max()):.1f} dB")
check(abs(sf.info(os.path.join(out, "wavs", files[0])).duration - next(c for c in req('GET', '/api/clips?page_size=50')[1]['items'] if c['file'] == files[0])['duration']) < 0.01, "resample süre saklady")
st, again = req("POST", "/api/export", {"kind": "piper", "include_warn": True})
res2 = wait(lambda: [e["data"] for e in events if e["event"] == "export.done"][1:] and [e["data"] for e in events if e["event"] == "export.done"][-1], 60)
check(res2 and res2["count"] == 13, f"include_warn → {res2['count'] if res2 else None} klip (HTTP {st}: {again})")

print("4) STT eksporty")
events.clear()
req("POST", "/api/export", {"kind": "stt", "val_percent": 20})
res = wait(lambda: next((e["data"] for e in events if e["event"] == "export.done"), None), 60)
out = res["dir"]
tr = list(csv.reader(open(os.path.join(out, "train.csv"), encoding="utf-8")))
va = list(csv.reader(open(os.path.join(out, "val.csv"), encoding="utf-8")))
check(tr[0] == ["path", "text"] and va[0] == ["path", "text"] and len(tr) - 1 + len(va) - 1 == 12 and len(va) > 1, f"train {len(tr)-1} / val {len(va)-1}")
check(not ({r[0] for r in tr[1:]} & {r[0] for r in va[1:]}), "train/val kesişmeýär")
check(all(sf.info(os.path.join(out, r[0])).samplerate == 16000 for r in tr[1:] + va[1:]), "hemme WAV 16000 Hz")

print("5) Statistika hasabaty")
events.clear()
req("POST", "/api/export", {"kind": "stats"})
res = wait(lambda: next((e["data"] for e in events if e["event"] == "export.done"), None), 60)
st_ = json.load(open(os.path.join(res["dir"], "stats.json"), encoding="utf-8"))
check(st_["clips"] == 15 and st_["by_status"]["bad"] == 1 and st_["by_status"]["none"] == 1, f"klip {st_['clips']}, ýagdaýlar {st_['by_status']}")
check(sum(st_["duration_histogram"].values()) == 15, "paýlanyş jemi 15")
check(st_["char_coverage"]["ý"] > 0 and st_["char_coverage"]["ž"] > 0 and st_["char_coverage"]["ň"] > 0, f"harp gurşawy: ý={st_['char_coverage']['ý']} ž={st_['char_coverage']['ž']} ň={st_['char_coverage']['ň']}; ýok: {st_['missing_letters']}")
check(os.path.exists(os.path.join(res["dir"], "clips.csv")) and os.path.exists(os.path.join(res["dir"], "char_coverage.csv")), "clips.csv + char_coverage.csv")
check(req("POST", "/api/export", {"kind": "xyz"})[0] == 400, "näbelli format → 400")

stop = True
print("\nNETIJE:", "HEMMESI GEÇDI" if ok else "ÝALŇYŞLYK BAR")
shutil.rmtree(base, ignore_errors=True)
sys.exit(0 if ok else 1)
