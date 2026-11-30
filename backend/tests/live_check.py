"""Adım 3 barlagy: işleýän serwere garşy (127.0.0.1:8000). Ulanyş: python tests/live_check.py

Täze taslama döredýär, clips/ içine el bilen WAV+TXT goýýar / üýtgedýär / pozýar we
tablisanyň (API) hem WebSocket-iň dogry jogap berýändigini barlaýar.
"""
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
from websockets.sync.client import connect

sys.stdout.reconfigure(encoding="utf-8")
BASE = "http://127.0.0.1:8000"
SR = 44100


def call(method, path, body=None, headers=None):
    data = json.dumps(body).encode() if body is not None else None
    h = {"Content-Type": "application/json"} if body is not None else {}
    h.update(headers or {})
    r = urllib.request.Request(BASE + path, data, h, method=method)
    try:
        with urllib.request.urlopen(r) as resp:
            raw = resp.read()
            return resp.status, (json.loads(raw) if resp.headers.get_content_type() == "application/json" else raw), resp.headers
    except urllib.error.HTTPError as e:
        return e.code, json.loads(e.read() or b"{}"), e.headers


def speech(dur, amp=0.25, lead=0.35, tail=0.4, noise=0.0005, seed=1):
    """Sözleýşe meňzeş: baş/soň ümsümlik + modulirlenen ton."""
    rng = np.random.default_rng(seed)
    n = int(SR * dur)
    t = np.arange(n) / SR
    env = (0.5 + 0.5 * np.sin(2 * np.pi * 3 * t)) ** 2
    x = amp * env * np.sin(2 * np.pi * 180 * t) * (1 + 0.3 * np.sin(2 * np.pi * 700 * t))
    x[: int(lead * SR)] = 0
    x[n - int(tail * SR):] = 0
    return (x + noise * rng.standard_normal(n)).astype(np.float32)


def write(clips, name, x, text=None):
    sf.write(os.path.join(clips, name + ".wav"), x, SR, subtype="PCM_16")
    if text is not None:
        with open(os.path.join(clips, name + ".txt"), "w", encoding="utf-8") as f:
            f.write(text)


def wait(cond, timeout=10, what=""):
    t0 = time.time()
    while time.time() - t0 < timeout:
        v = cond()
        if v:
            return v
        time.sleep(0.2)
    raise AssertionError("garaşylýan ýagdaý bolmady: " + what)


def clips(**q):
    qs = "&".join(f"{k}={v}" for k, v in q.items())
    return call("GET", "/api/clips?" + qs)[1]


def by_file(name):
    return next((c for c in clips(page_size=500)["items"] if c["file"] == name), None)


ok = True


def check(cond, msg):
    global ok
    print(("  ✓ " if cond else "  ✗ ") + msg)
    ok = ok and bool(cond)


base = tempfile.mkdtemp()
proj = os.path.join(base, "türkmen-clips-test")
st, _, _ = call("POST", "/api/project/create", {"path": proj, "name": "test"})
assert st == 200, "taslama döremedi"
cdir = os.path.join(proj, "clips")

events = []
stop = False


def listen():
    with connect("ws://127.0.0.1:8000/ws") as ws:
        ws.recv()  # hello
        while not stop:
            try:
                events.append(json.loads(ws.recv(timeout=0.5)))
            except TimeoutError:
                pass
            except Exception:
                break


threading.Thread(target=listen, daemon=True).start()
time.sleep(0.5)

print("1) Daşyndan faýl goşmak (WAV+TXT, TXT-siz, klipping, gaty gysga, pes ses)")
write(cdir, "tk_000001", speech(5.0), "Mekdebiň öňündäki baglar güýzüň gelmegi bilen sary we gyzyl öwüşginlere büründi.")
write(cdir, "tk_000002", speech(4.0, seed=2))                       # TXT ýok -> Tekstsiz
loud = np.clip(speech(4.0, amp=1.6, seed=3), -1, 1)                  # klipping
write(cdir, "tk_000003", loud, "Çagalar howluda top oýnap, gün ýaşýança öýe girmediler.")
write(cdir, "tk_000004", speech(0.15, lead=0.02, tail=0.02), "Gysga.")  # gaty gysga
write(cdir, "tk_000005", speech(4.0, amp=0.004, seed=5), "Ýaşulular çaýhanada oturyp, köne wakalary ýatlaýardylar.")  # pes ses
write(cdir, "tk_000006", speech(4.0, lead=0.02, tail=0.03, seed=6), "Bazarda gawun, garpyz we üzüm bol bolupdyr.")  # ümsümlik gysga
wait(lambda: clips()["counts"]["all"] == 6, 15, "6 klip DB-e düşmedi")
c = {n: by_file(f"tk_00000{n}.wav") for n in range(1, 7)}
check(c[1]["status"] == "ok", f"1: OK ({c[1]['status']}; sebäp: {[r['text'] for r in c[1]['reasons']]})")
check(c[2]["status"] == "none", "2: TXT ýok → Tekstsiz")
check(c[3]["status"] == "bad" and any(r["code"] == "clipping" for r in c[3]["reasons"]), f"3: klipping → Ret edildi ({[r['text'] for r in c[3]['reasons']]}; {c[3]['clip_samples']} nusga)")
check(c[4]["status"] == "bad" and any(r["code"] == "too_short" for r in c[4]["reasons"]), f"4: gaty gysga → Ret edildi ({[r['text'] for r in c[4]['reasons']]})")
check(c[5]["status"] in ("warn", "bad") and any("level" in r["code"] for r in c[5]["reasons"]), f"5: pes ses → ({c[5]['status']}; {[r['text'] for r in c[5]['reasons']]})")
check(c[6]["status"] == "warn" and {r["code"] for r in c[6]["reasons"]} >= {"lead_short", "tail_short"}, f"6: ümsümlik gysga → Duýduryş ({[r['text'] for r in c[6]['reasons']]})")
check(abs(c[1]["duration"] - 5.0) < 0.01 and c[1]["lufs"] is not None, f"süre {c[1]['duration']} sek, LUFS {c[1]['lufs']}")
check(abs(c[1]["lead_silence"] - 0.35) < 0.03 and abs(c[1]["tail_silence"] - 0.40) < 0.08, f"baş/soň ümsümlik {c[1]['lead_silence']}/{c[1]['tail_silence']} (garaşylýan 0,35/0,40; zarf soňy +0,05 sek ümsüm)")
check(c[1]["text"].startswith("Mekdebiň öňündäki") and "ü" in c[1]["text"], "Türkmen harflary UTF-8 saklandy")
check(any(e["event"] == "clip.changed" for e in events), f"WebSocket: clip.changed geldi ({sum(e['event']=='clip.changed' for e in events)} gezek)")

print("2) Süzgüç / gözleg / tertip / sahypalama")
check(clips(status="bad")["total"] == 2 or clips(status="bad")["total"] >= 2, f"status=bad → {clips(status='bad')['total']}")
check(clips(q="baglar")["total"] == 1, "gözleg «baglar» → 1")
check(clips(q="tk_000003")["total"] == 1, "gözleg faýl ady → 1")
check(clips(min_dur=3, max_dur=6)["total"] == 5, f"süre 3–6 sek → {clips(min_dur=3, max_dur=6)['total']}")
check([x["file"] for x in clips(sort="name", page_size=2)["items"]] == ["tk_000001.wav", "tk_000002.wav"], "tertip name, page_size=2")
check(clips(page_size=2)["pages"] == 3, "3 sahypa")

print("3) Peaks, mini dalga, ses hyzmaty (Range)")
p = call("GET", f"/api/clips/{c[1]['id']}/peaks?n=800")[1]
check(len(p["peaks"]) == 800 and max(p["peaks"]) > 0.1 and p["peaks"][0] < 0.01, "800 peaks, başy ümsüm")
check(len(c[1]["mini"]) == 20, "mini dalga 20 nokat")
st, body, h = call("GET", f"/audio/{c[1]['id']}", headers={"Range": "bytes=0-99"})
check(st == 206 and len(body) == 100 and h.get("Content-Range", "").startswith("bytes 0-99/"), f"Range → {st} {h.get('Content-Range')}")
st, body, h = call("GET", f"/audio/{c[1]['id']}")
check(st == 200 and body[:4] == b"RIFF", "doly WAV 200")

print("4) Metin üýtgetmek (.txt hem üýtgeýär) we elde .txt üýtgetmek")
st, d, _ = call("PATCH", f"/api/clips/{c[2]['id']}", {"text": "Täze tekst: şeýle bir sözlem."})
check(st == 200 and d["status"] == "ok", f"PATCH text → status {d['status']}")
check(open(os.path.join(cdir, "tk_000002.txt"), encoding="utf-8").read().strip() == "Täze tekst: şeýle bir sözlem.", ".txt faýl ýazyldy")
with open(os.path.join(cdir, "tk_000001.txt"), "w", encoding="utf-8") as f:
    f.write("El bilen üýtgedildi.")
wait(lambda: by_file("tk_000001.wav")["text"] == "El bilen üýtgedildi.", 10, ".txt üýtgemesi sinhronlanmady")
check(True, ".txt elde üýtgedildi → DB täzelendi")
os.remove(os.path.join(cdir, "tk_000001.txt"))
wait(lambda: by_file("tk_000001.wav")["status"] == "none", 10, ".txt pozulmasy")
check(True, ".txt pozuldy → Tekstsiz")

print("5) WAV-y üýtgetmek (täzeden analiz) we pozmak")
write(cdir, "tk_000001", np.clip(speech(5.0, amp=1.6, seed=9), -1, 1))
wait(lambda: any(r["code"] == "clipping" for r in by_file("tk_000001.wav")["reasons"]), 10, "üýtgän WAV täzeden analiz edilmedi")
check(True, "WAV çalşyldy → kalite täzeden hasaplandy (klipping)")
n0 = clips()["counts"]["all"]
os.remove(os.path.join(cdir, "tk_000004.wav"))
wait(lambda: clips()["counts"]["all"] == n0 - 1, 10, "pozulan faýl DB-den aýrylmady")
check(any(e["event"] == "clip.removed" for e in events), "faýl daşarda pozuldy → tablisadan aýryldy + clip.removed")

print("6) API bilen pozmak (trash/), yzyna almak, köpçülikleýin")
cid = by_file("tk_000003.wav")["id"]
st, _, _ = call("DELETE", f"/api/clips/{cid}")
tr = os.listdir(os.path.join(proj, "trash", "clips"))
check(st == 200 and not os.path.exists(os.path.join(cdir, "tk_000003.wav")) and any(f.endswith(".wav") for f in tr) and any(f.endswith(".txt") for f in tr), f"trash/clips/: {tr}")
time.sleep(1.2)
check(by_file("tk_000003.wav") is None and clips(trash="true")["total"] == 1, "tablisadan gitdi, trash görnüşinde 1")
check(call("POST", f"/api/clips/{cid}/restore")[0] == 200 and os.path.exists(os.path.join(cdir, "tk_000003.wav")), "restore → clips/ yzyna geldi")
time.sleep(1.2)
check(by_file("tk_000003.wav") is not None and not by_file("tk_000003.wav")["deleted"], "restore soň tablisada")
ids = [by_file(f"tk_00000{n}.wav")["id"] for n in (5, 6)]
r = call("POST", "/api/clips/bulk", {"ids": ids, "action": "status", "status": "bad"})[1]
check(r["done"] == 2 and by_file("tk_000005.wav")["status"] == "bad", "bulk status → bad")
r = call("POST", "/api/clips/bulk", {"ids": ids, "action": "status", "status": "auto"})[1]
check(by_file("tk_000006.wav")["status"] == "warn" and by_file("tk_000006.wav")["override"] is None, "bulk auto → awtomatik kalite yzyna (tk_000006: warn)")
r = call("POST", "/api/clips/bulk", {"ids": ids, "action": "delete"})[1]
time.sleep(1.2)
check(r["done"] == 2 and clips(trash="true")["total"] == 2, "bulk delete → trash")
call("POST", "/api/clips/bulk", {"ids": ids, "action": "restore"})
time.sleep(1.2)
check(clips()["counts"]["all"] == 5, f"bulk restore → {clips()['counts']['all']} klip")

stop = True
print("\nNETIJE:", "HEMMESI GEÇDI" if ok else "ÝALŇYŞLYK BAR")
shutil.rmtree(base, ignore_errors=True)
sys.exit(0 if ok else 1)
