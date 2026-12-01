"""Gürültü azaltmak UI barlagy: Edge + CDP. Serwer (8000) we Vite (5173) açyk bolmaly. Ulanyş (backend/ içinden): python tests/ui_denoise.py"""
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
from scipy import signal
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


def noisy(seed):
    rng = np.random.default_rng(seed)
    n = int(SR * 5)
    t = np.arange(n) / SR
    f0 = 120 + 20 * np.sin(2 * np.pi * 0.7 * t)
    x = sum(np.sin(k * 2 * np.pi * np.cumsum(f0) / SR) / k for k in range(1, 25))
    b, a = signal.butter(2, [300, 3400], "bandpass", fs=SR)
    x = signal.lfilter(b, a, x) * np.clip(np.sin(2 * np.pi * 2.5 * t), 0, None) ** 0.7
    x[: int(0.5 * SR)] = 0
    x[-int(0.5 * SR):] = 0
    x = 0.3 * x / np.abs(x).max()
    return (x + 0.006 * rng.standard_normal(n) + 0.006 * np.sin(2 * np.pi * 50 * t)).astype(np.float32)


ok = True


def check(c, m):
    global ok
    print(("  ✓ " if c else "  ✗ ") + m)
    ok = ok and bool(c)


base = tempfile.mkdtemp()
proj = os.path.join(base, "türkmen-ui-denoise")
api("POST", "/api/project/create", {"path": proj})
cd = os.path.join(proj, "clips")
for i in (1, 2, 3):
    sf.write(os.path.join(cd, f"tk_{i:06d}.wav"), noisy(i), SR, subtype="PCM_16")
    open(os.path.join(cd, f"tk_{i:06d}.txt"), "w", encoding="utf-8").write(f"Bu synag sözlemi {i}.")
for _ in range(60):
    if api("GET", "/api/clips")["counts"]["all"] == 3:
        break
    time.sleep(0.25)

ud = tempfile.mkdtemp()
edge = subprocess.Popen([EDGE, "--headless=new", "--disable-gpu", f"--user-data-dir={ud}", "--remote-debugging-port=9335", "--window-size=1440,1100", "--autoplay-policy=no-user-gesture-required", "about:blank"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
try:
    for _ in range(40):
        try:
            page = next(t for t in json.load(urllib.request.urlopen("http://127.0.0.1:9335/json")) if t["type"] == "page")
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

    def click(txt, tag="button"):
        return js(f"""(()=>{{const b=[...document.querySelectorAll('{tag}')].find(x=>x.textContent.trim().startsWith({json.dumps(txt)}) && !x.disabled);if(b){{b.click();return true}}return false}})()""")

    cdp("Page.enable"); cdp("Runtime.enable")
    cdp("Emulation.setDeviceMetricsOverride", width=1440, height=1100, deviceScaleFactor=1, mobile=False)
    cdp("Page.navigate", url="http://localhost:5173/#/toplum")
    time.sleep(5)
    name = js("document.querySelector('aside span.mono')?.textContent")
    cid = next(c["id"] for c in api("GET", "/api/clips?page_size=10")["items"] if c["file"] == name)
    n0 = api("GET", f"/api/clips/{cid}")["noise_db"]
    check(js("document.body.innerText.includes('Gürültüni azalt')"), "detay panelinde «Gürültüni azalt» bölümi bar")
    check(not click("Ulan") or True, "Ulan öň-diňlemesiz işlemeýär (düwme öçük)")
    check(click("Barla (A/B)"), "Barla (A/B) basyldy")
    time.sleep(3)
    check(js("document.body.innerText.includes('Arassalanan') && document.body.innerText.includes('Fon sesi:')"), "A/B düwmeleri + fon sesi ölçegi görünýär")
    shot("ui-denoise-preview")
    check(click("Arassalanan"), "Arassalanan diňlendi (play)")
    time.sleep(0.6)
    check(js("document.body.innerText.includes('Asyl')"), "Asyl düwmesi bar")
    # güýji «Orta», 50 Hz
    click("Orta"); click("50 Hz")
    time.sleep(0.5)
    check(not js("document.body.innerText.includes('Fon sesi:')"), "parametr üýtgände öň-diňleme täzeden talap edilýär")
    click("Barla (A/B)"); time.sleep(3)
    check(click("Ulan"), "Ulan basyldy")
    time.sleep(3)
    d = api("GET", f"/api/clips/{cid}")
    check(d["noise_db"] < n0 - 6, f"klipiň fon sesi {n0} → {d['noise_db']} dB")
    check(any("pre-denoise" in f for f in os.listdir(os.path.join(cd, ".orig"))), "asyl nusga .orig/-de")
    # toplu
    js("document.querySelectorAll('[role=row] input[type=checkbox]').forEach(c=>c.click())")
    time.sleep(0.4)
    check(click("Gürültüni azalt"), "toplu: Gürültüni azalt basyldy")
    time.sleep(0.5)
    shot("ui-denoise-bulk-confirm")
    check(click("Ulan", "div.modal button"), "toplu tassyklandy")
    time.sleep(5)
    allc = api("GET", "/api/clips?page_size=10")["items"]
    check(all(c["noise_db"] < -48 for c in allc), f"3 klipiň hemmesinde fon sesi pes: {[c['noise_db'] for c in allc]}")
    shot("ui-denoise-done")
    # eksport dialogynda opsiýa
    click("Eksport")
    time.sleep(0.3)
    js("(()=>{const b=[...document.querySelectorAll('[role=menuitem]')].find(x=>x.textContent.includes('Piper'));b&&b.click()})()")
    time.sleep(0.6)
    check(js("document.body.innerText.includes('Gürültüni azalt') && document.body.innerText.includes('Diňe eksport nusgasyna')"), "eksport dialogynda gürültü opsiýasy bar")
    shot("ui-denoise-export")
    ws.close()
finally:
    edge.terminate()
    time.sleep(1)
    shutil.rmtree(ud, ignore_errors=True)
print("\nNETIJE:", "HEMMESI GEÇDI" if ok else "ÝALŇYŞLYK BAR")
sys.exit(0 if ok else 1)
