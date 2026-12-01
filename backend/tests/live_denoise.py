"""Gürültü azaltmak API barlagy (serwer açykka). Ulanyş (backend/ içinden): python tests/live_denoise.py"""
import json
import os
import shutil
import sys
import tempfile
import threading
import time
import urllib.request

import numpy as np
import soundfile as sf
from scipy import signal
from websockets.sync.client import connect

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
sys.stdout.reconfigure(encoding="utf-8")
import quality as Q  # noqa: E402  (backend/ sys.path-da bolmaly: python tests/... -> cwd=backend)

BASE = "http://127.0.0.1:8000"
SR = 44100


def req(method, path, body=None, headers=None, raw=False):
    data = json.dumps(body, ensure_ascii=False).encode() if body is not None else None
    h = {"Content-Type": "application/json"} if data else {}
    h.update(headers or {})
    r = urllib.request.Request(BASE + path, data, h, method=method)
    try:
        with urllib.request.urlopen(r) as resp:
            b = resp.read()
            return resp.status, (b if raw else json.loads(b or b"null")), resp.headers
    except urllib.error.HTTPError as e:
        b = e.read()
        return e.code, (b if raw else json.loads(b or b"{}")), e.headers


def speechlike(dur, seed=1):
    n = int(SR * dur)
    t = np.arange(n) / SR
    f0 = 120 + 20 * np.sin(2 * np.pi * 0.7 * t)
    ph = 2 * np.pi * np.cumsum(f0) / SR
    x = sum(np.sin(k * ph) / k for k in range(1, 25))
    b, a = signal.butter(2, [300, 3400], "bandpass", fs=SR)
    x = signal.lfilter(b, a, x) * np.clip(np.sin(2 * np.pi * 2.5 * t), 0, None) ** 0.7
    x[: int(0.5 * SR)] = 0
    x[-int(0.5 * SR):] = 0
    return (0.3 * x / np.abs(x).max()).astype(np.float32)


def noisy_clip(seed):
    rng = np.random.default_rng(seed)
    c = speechlike(5.0)
    t = np.arange(len(c)) / SR
    return (c + 0.006 * rng.standard_normal(len(c)) + 0.006 * np.sin(2 * np.pi * 50 * t) + 0.01 * np.sin(2 * np.pi * 30 * t)).astype(np.float32)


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


base = tempfile.mkdtemp()
proj = os.path.join(base, "türkmen-denoise-test")
assert req("POST", "/api/project/create", {"path": proj})[0] == 200
cd = os.path.join(proj, "clips")
for i in (1, 2, 3):
    sf.write(os.path.join(cd, f"tk_{i:06d}.wav"), noisy_clip(i), SR, subtype="PCM_16")
    open(os.path.join(cd, f"tk_{i:06d}.txt"), "w", encoding="utf-8").write(f"Bu synag sözlemi {i}, şeýle ýaly.")
wait(lambda: req("GET", "/api/clips")[1]["counts"]["all"] == 3)
cl = {c["file"]: c for c in req("GET", "/api/clips?page_size=10")[1]["items"]}
c1 = cl["tk_000001.wav"]
check(any(r["code"] == "noise_high" for r in c1["reasons"]), f"başlangyç: fon sesi ýokary duýduryşy bar ({c1['noise_db']} dB)")

print("1) Öň-diňleme (klip üýtgemeýär)")
mt0 = os.path.getmtime(os.path.join(cd, "tk_000001.wav"))
st, pv, _ = req("POST", f"/api/clips/{c1['id']}/denoise-preview", {"strength": "light", "highpass": True, "hum_hz": 50})
check(st == 200 and pv["noise_after_db"] < pv["noise_before_db"] - 5, f"fon sesi {pv['noise_before_db']} → {pv['noise_after_db']} dB")
check(os.path.getmtime(os.path.join(cd, "tk_000001.wav")) == mt0 and not os.path.exists(os.path.join(cd, ".orig")), "klip faýly üýtgemedi, .orig döredilmedi")
st, wav, h = req("GET", pv["url"], raw=True)
check(st == 200 and wav[:4] == b"RIFF", "preview WAV hyzmaty 200")
st, part, h = req("GET", pv["url"], headers={"Range": "bytes=0-99"}, raw=True)
check(st == 206 and len(part) == 100, f"preview Range → {st}")
check(req("POST", f"/api/clips/{c1['id']}/denoise-preview", {"strength": "hard"})[0] == 400, "näbelli güýç → 400")

print("2) Ulanmak: asyl saklanýar, kalite täzelenýär")
before, _ = sf.read(os.path.join(cd, "tk_000001.wav"))
st, d, _ = req("POST", f"/api/clips/{c1['id']}/denoise", {"strength": "light", "highpass": True, "hum_hz": 50})
after, _ = sf.read(os.path.join(cd, "tk_000001.wav"))
check(st == 200 and len(after) == len(before), "klip arassalandy, uzynlyk deň")
check(Q.frame_noise_db(after, SR) < Q.frame_noise_db(before, SR) - 5, f"faýlda fon sesi {Q.frame_noise_db(before, SR):.1f} → {Q.frame_noise_db(after, SR):.1f} dBFS")
orig, _ = sf.read(os.path.join(cd, ".orig", "tk_000001.wav"))
check(np.allclose(orig, before, atol=1e-4), ".orig/tk_000001.wav = ilkinji asyl nusga")
check(any("pre-denoise" in f for f in os.listdir(os.path.join(cd, ".orig"))), "pre-denoise nusgasy .orig/-de")
check(not any(r["code"] == "noise_high" for r in d["reasons"]), f"arassalanan klipde fon sesi duýduryşy ýok ({[r['text'] for r in d['reasons']]})")
st, rv, _ = req("POST", f"/api/clips/{c1['id']}/revert-trim")
back, _ = sf.read(os.path.join(cd, "tk_000001.wav"))
check(st == 200 and np.allclose(back, before, atol=1e-4), "«Asyl nusga» arassalamany yzyna aldy")

print("3) Toplu arassalamak")
ids = [cl["tk_000002.wav"]["id"], cl["tk_000003.wav"]["id"]]
st, r, _ = req("POST", "/api/clips/bulk", {"ids": ids, "action": "denoise", "options": {"strength": "medium", "highpass": True, "hum_hz": 0}})
x2, _ = sf.read(os.path.join(cd, "tk_000002.wav"))
check(st == 200 and r["done"] == 2 and not r["errors"], f"bulk denoise: {r}")
check(Q.frame_noise_db(x2, SR) < Q.frame_noise_db(noisy_clip(2), SR) - 8, f"orta güýç: fon sesi {Q.frame_noise_db(x2, SR):.1f} dBFS")
st, r, _ = req("POST", "/api/clips/bulk", {"ids": ids, "action": "denoise", "options": {"strength": "bad"}})
check(r["done"] == 0 and len(r["errors"]) == 2, "bulk näbelli güýç → ýalňyşlyk")

print("4) Eksportda gürültüni azaltmak (clips/ üýtgemeýär)")
req("POST", "/api/clips/bulk", {"ids": [c1["id"]], "action": "status", "status": "ok"})
for cid in ids:
    req("POST", "/api/clips/bulk", {"ids": [cid], "action": "status", "status": "ok"})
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
snap = {f: open(os.path.join(cd, f), "rb").read() for f in os.listdir(cd) if f.endswith(".wav")}
req("POST", "/api/export", {"kind": "piper", "denoise": None})
r0 = wait(lambda: next((e["data"] for e in events if e["event"] == "export.done"), None), 90)
events.clear()
req("POST", "/api/export", {"kind": "piper", "denoise": "light"})
r1 = wait(lambda: next((e["data"] for e in events if e["event"] == "export.done"), None), 90)
a0, _ = sf.read(os.path.join(r0["dir"], "wavs", "tk_000001.wav"))
a1, _ = sf.read(os.path.join(r1["dir"], "wavs", "tk_000001.wav"))
n0, n1 = Q.frame_noise_db(a0, 22050), Q.frame_noise_db(a1, 22050)
check(r1["denoise"] == "light" and n1 < n0 - 4, f"eksportda fon sesi {n0:.1f} → {n1:.1f} dBFS (loudness normalize bilen deň derejede)")
check(all(open(os.path.join(cd, f), "rb").read() == b for f, b in snap.items()), "eksport clips/ faýllaryny üýtgetmedi")
stop = True
print("\nNETIJE:", "HEMMESI GEÇDI" if ok else "ÝALŇYŞLYK BAR")
shutil.rmtree(base, ignore_errors=True)
sys.exit(0 if ok else 1)
