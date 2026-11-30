"""Adım 5 UI barlagy: wavesurfer kesgiç tutawaçlary, Kes / Asyl nusga, Eksport dialogy. Edge + CDP.
Serwer (8000) we Vite (5173) açyk bolmaly. Ulanyş (backend/ içinden): python tests/ui_export.py -> ../shots/ui-*.png"""
import base64
import json
import os
import shutil
import subprocess
import sys
import tempfile
import time
import urllib.request
from pathlib import Path

import numpy as np
import soundfile as sf
from websockets.sync.client import connect

sys.stdout.reconfigure(encoding="utf-8")
ROOT = Path(__file__).resolve().parents[2]
SHOTS = ROOT / "shots"
SHOTS.mkdir(exist_ok=True)
EDGE = r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe"
BASE = "http://127.0.0.1:8000"
SR = 44100


def api(method, path, body=None):
    data = json.dumps(body, ensure_ascii=False).encode() if body is not None else None
    r = urllib.request.Request(BASE + path, data, {"Content-Type": "application/json"} if data else {}, method=method)
    with urllib.request.urlopen(r) as resp:
        return json.loads(resp.read() or b"null")


def speech(dur, amp=0.35, lead=0.5, tail=0.6, seed=1):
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


base = tempfile.mkdtemp()
proj = os.path.join(base, "türkmen-ui-export")
api("POST", "/api/project/create", {"path": proj})
cd = os.path.join(proj, "clips")
T = ["Mekdebiň öňündäki baglar güýzüň gelmegi bilen sary we gyzyl öwüşginlere büründi.", "Ejem her anna güni tamdyrda çörek bişirýär.", "Çagalar howluda top oýnap, gün ýaşýança öýe girmediler.", "Ýaşulular çaýhanada oturyp, köne wakalary ýatlaýardylar."]
for i, tx in enumerate(T, 1):
    sf.write(os.path.join(cd, f"tk_{i:06d}.wav"), speech(5 + i, seed=i), SR, subtype="PCM_16")
    open(os.path.join(cd, f"tk_{i:06d}.txt"), "w", encoding="utf-8").write(tx)
for _ in range(60):
    if api("GET", "/api/clips")["counts"]["all"] == 4:
        break
    time.sleep(0.25)

ud = tempfile.mkdtemp()
edge = subprocess.Popen([EDGE, "--headless=new", "--disable-gpu", f"--user-data-dir={ud}", "--remote-debugging-port=9334", "--window-size=1440,1060", "about:blank"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
try:
    for _ in range(40):
        try:
            page = next(t for t in json.load(urllib.request.urlopen("http://127.0.0.1:9334/json")) if t["type"] == "page")
            break
        except Exception:
            time.sleep(0.25)
    ws = connect(page["webSocketDebuggerUrl"], max_size=None)
    mid = 0

    def cdp(method, **params):
        global mid
        mid += 1
        ws.send(json.dumps({"id": mid, "method": method, "params": params}))
        while True:
            m = json.loads(ws.recv())
            if m.get("id") == mid:
                return m.get("result", {})

    def js(expr):
        return cdp("Runtime.evaluate", expression=expr, returnByValue=True, awaitPromise=True).get("result", {}).get("value")

    def shot(name):
        (SHOTS / f"{name}.png").write_bytes(base64.b64decode(cdp("Page.captureScreenshot", format="png")["data"]))

    def click_text(txt, tag="button"):
        return js(f"""(()=>{{const b=[...document.querySelectorAll('{tag}')].find(x=>x.textContent.trim().startsWith({json.dumps(txt)}) && !x.disabled);if(b){{b.click();return true}}return false}})()""")

    cdp("Page.enable"); cdp("Runtime.enable")
    cdp("Emulation.setDeviceMetricsOverride", width=1440, height=1060, deviceScaleFactor=1, mobile=False)
    cdp("Page.navigate", url="http://localhost:5173/#/toplum")
    time.sleep(5)
    shot("ui-toplum-load")
    rows = js("document.querySelectorAll('[role=row]').length")
    check(rows == 5, f"tabliсada 4 klip ({rows - 1})")
    # saýlanan = iň täzesi (tk_000004)? — ady okaýarys
    name = js("document.querySelector('aside span.mono')?.textContent")
    cid = next(c["id"] for c in api("GET", "/api/clips?page_size=10")["items"] if c["file"] == name)
    d0 = api("GET", f"/api/clips/{cid}")["duration"]
    # wavesurfer + region tutawaçlary (shadow DOM)
    time.sleep(2)
    info = js("""(()=>{const host=document.querySelector('aside div[style*="inset"] div');const all=[...document.querySelectorAll('aside *')].filter(e=>e.shadowRoot);
      const sr=all[0]?.shadowRoot; if(!sr) return null; const hs=[...sr.querySelectorAll('[part~="region-handle"]')];
      return {n:hs.length, rects:hs.map(h=>{const r=h.getBoundingClientRect();return [r.x,r.y,r.width,r.height]})}})()""")
    check(info and info["n"] == 2, f"wavesurfer region tutawaçlary: {info and info['n']}")
    shot("ui-trim-before")
    # sol tutawaçy sag tarap süýşür
    x, y, w, h = info["rects"][0]
    cx, cy = x + w / 2, y + h / 2
    cdp("Input.dispatchMouseEvent", type="mouseMoved", x=cx, y=cy)
    cdp("Input.dispatchMouseEvent", type="mousePressed", x=cx, y=cy, button="left", clickCount=1)
    for k in range(1, 9):
        cdp("Input.dispatchMouseEvent", type="mouseMoved", x=cx + k * 8, y=cy, buttons=1)
    cdp("Input.dispatchMouseEvent", type="mouseReleased", x=cx + 64, y=cy, button="left", clickCount=1)
    time.sleep(0.5)
    lead_txt = js("[...document.querySelectorAll('aside span')].find(s=>s.textContent.startsWith('Başy kesilýär'))?.textContent")
    check(lead_txt and not lead_txt.startswith("Başy kesilýär: 0,00"), f"tutawaç süýşürildi: {lead_txt}")
    shot("ui-trim-drag")
    check(click_text("Kes"), "Kes basyldy")
    time.sleep(2)
    d1 = api("GET", f"/api/clips/{cid}")
    check(d1["duration"] < d0 - 0.1 and d1["has_orig"], f"klip kesildi: {d0:.2f} → {d1['duration']:.2f} sek, .orig bar")
    check(os.path.exists(os.path.join(cd, ".orig", name)) and abs(sf.info(os.path.join(cd, ".orig", name)).duration - d0) < 0.01, "asyl nusga .orig/ içinde (üýtgemedik)")
    check(click_text("Asyl nusga"), "Asyl nusga basyldy")
    time.sleep(2)
    d2 = api("GET", f"/api/clips/{cid}")
    check(abs(d2["duration"] - d0) < 0.01, f"asyl dikeldildi: {d2['duration']:.2f} sek")

    # normalizasiýa (toplu)
    js("document.querySelector('[role=row] input[type=checkbox]').click()")
    time.sleep(0.3)
    check(click_text("Täzeden normalizasiýa et"), "toplu normalizasiýa basyldy")
    time.sleep(2)
    check(any("pre-norm" in f for f in os.listdir(os.path.join(cd, ".orig"))), "normalizasiýadan öň nusga .orig/-de")

    # Eksport
    click_text("Eksport")
    time.sleep(0.4)
    shot("ui-export-menu")
    check(click_text("Piper formaty", "button[role=menuitem]") or js("(()=>{const b=[...document.querySelectorAll('[role=menuitem]')].find(x=>x.textContent.includes('Piper'));b&&b.click();return !!b})()"), "menýuda Piper saýlandy")
    time.sleep(0.8)
    check(js("document.body.innerText.includes('Eksporta girýär')"), "dialog: eksporta girjek klip sany görünýär")
    shot("ui-export-dialog")
    check(click_text("Eksport et"), "Eksport et")
    time.sleep(4)
    check(js("document.body.innerText.includes('Eksport tamamlandy')"), "eksport tamamlandy (WebSocket)")
    shot("ui-export-done")
    out = next((os.path.join(proj, "exports", d) for d in os.listdir(os.path.join(proj, "exports")) if d.startswith("piper_")), None)
    check(out and len(os.listdir(os.path.join(out, "wavs"))) == 4 and os.path.exists(os.path.join(out, "metadata.csv")), f"exports/{os.path.basename(out) if out else None}: 4 WAV + metadata.csv")
    # statistika dialogy
    click_text("Bolýar")
    time.sleep(0.4)
    click_text("Eksport")
    time.sleep(0.3)
    js("(()=>{const b=[...document.querySelectorAll('[role=menuitem]')].find(x=>x.textContent.includes('Statistika'));b&&b.click()})()")
    time.sleep(0.5)
    click_text("Eksport et")
    time.sleep(3)
    check(js("document.body.innerText.includes('Harp gurşawy')"), "statistika: harp gurşawy görkezildi")
    shot("ui-export-stats")
    ws.close()
finally:
    edge.terminate()
    time.sleep(1)
    shutil.rmtree(ud, ignore_errors=True)
print("\nNETIJE:", "HEMMESI GEÇDI" if ok else "ÝALŇYŞLYK BAR")
sys.exit(0 if ok else 1)
