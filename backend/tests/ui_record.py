"""Adım 4 UI barlagy: Edge (sahte mikrofon) + CDP. Serwer (8000) we Vite (5173) açyk bolmaly.
Ulanyş (backend/ içinden): python tests/ui_record.py   -> ../shots/ui-*.png"""
import base64
import json
import os
import shutil
import subprocess
import sys
import tempfile
import time
import urllib.request
import uuid
from pathlib import Path

import pymupdf as fitz
from websockets.sync.client import connect

sys.stdout.reconfigure(encoding="utf-8")
ROOT = Path(__file__).resolve().parents[2]
SHOTS = ROOT / "shots"
SHOTS.mkdir(exist_ok=True)
EDGE = r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe"
BASE = "http://127.0.0.1:8000"


def api(method, path, body=None, raw=None, ctype=None):
    data = raw if raw is not None else (json.dumps(body, ensure_ascii=False).encode() if body is not None else None)
    h = {"Content-Type": ctype or "application/json"} if data is not None else {}
    r = urllib.request.Request(BASE + path, data, h, method=method)
    with urllib.request.urlopen(r) as resp:
        return json.loads(resp.read() or b"null")


ok = True


def check(c, m):
    global ok
    print(("  ✓ " if c else "  ✗ ") + m)
    ok = ok and bool(c)


# ---- taslama + PDF
base = tempfile.mkdtemp()
proj = os.path.join(base, "türkmen-ui-test")
api("POST", "/api/project/create", {"path": proj})
api("PUT", "/api/settings", {"filter_min_words": 4, "sentence_mode": "seq", "auto_stop": False})
font = next(str(f) for f in (Path("C:/Windows/Fonts/arial.ttf"),) if f.exists())
pdf = os.path.join(base, "kitap.pdf")
doc = fitz.open()
lines = ["Daň atanda çopan sürüsini Köpetdagyň eteklerine sürdi.", "Mekdebiň öňündäki baglar güýzüň gelmegi bilen sary öwüşginlere büründi.",
         "Bazarda gawun, garpyz we üzüm bol bolupdyr, ýöne bahasy ýokary.", "Ejem her anna güni tamdyrda çörek bişirýär.", "Çagalar howluda top oýnap, gün ýaşýança öýe girmediler."]
pg = doc.new_page()
for i, ln in enumerate(lines):
    pg.insert_text((72, 80 + 18 * i), ln, fontsize=10, fontname="F0", fontfile=font)
doc.save(pdf)
b = uuid.uuid4().hex
body = (f'--{b}\r\nContent-Disposition: form-data; name="file"; filename="kitap.pdf"\r\nContent-Type: application/pdf\r\n\r\n').encode() + open(pdf, "rb").read() + f"\r\n--{b}--\r\n".encode()
sm = api("POST", "/api/sources", raw=body, ctype=f"multipart/form-data; boundary={b}")
print("PDF:", sm["source"]["extracted"], "sözlem")

# ---- Edge
ud = tempfile.mkdtemp()
edge = subprocess.Popen([EDGE, "--headless=new", "--disable-gpu", f"--user-data-dir={ud}", "--remote-debugging-port=9333", "--window-size=1440,1060",
                         "--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream", "--autoplay-policy=no-user-gesture-required", "about:blank"],
                        stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
try:
    for _ in range(40):
        try:
            tabs = json.load(urllib.request.urlopen("http://127.0.0.1:9333/json"))
            page = next(t for t in tabs if t["type"] == "page")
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

    def key(k, code, vk):
        for t in ("keyDown", "keyUp"):
            cdp("Input.dispatchKeyEvent", type=t, key=k, code=code, windowsVirtualKeyCode=vk, text=k if len(k) == 1 and t == "keyDown" else "")

    def shot(name):
        r = cdp("Page.captureScreenshot", format="png")
        (SHOTS / f"{name}.png").write_bytes(base64.b64decode(r["data"]))

    cdp("Page.enable"); cdp("Runtime.enable")
    cdp("Emulation.setDeviceMetricsOverride", width=1440, height=1060, deviceScaleFactor=1, mobile=False)
    cdp("Page.navigate", url="http://localhost:5173/#/sozlem")
    time.sleep(4)
    txt = lambda: js("document.querySelector('section[aria-label=\"Okaljak sözlem\"] p')?.textContent")  # noqa: E731
    first = txt()
    check(first and first.startswith("Daň atanda"), f"ilkinji sözlem (yzygiderli): {first}")
    check(js("document.body.innerText.includes('Taýýar. Başlamak üçin')"), "mikrofon taýýar (sahte enjam birikdi)")
    shot("ui-ready")

    key(" ", "Space", 32)
    time.sleep(2.2)
    check(js("document.body.innerText.includes('ÝAZYLÝAR')"), "Space → ÝAZYLÝAR")
    check(js("document.querySelector('aside').style.opacity") == "0.28", "ýazgy wagty gapdal paneli solýar (fokus režimi)")
    shot("ui-recording")
    key(" ", "Space", 32)
    time.sleep(2.5)
    check(js("document.body.innerText.includes('BARLAG')"), "Space → BARLAG")
    check(js("document.body.innerText.includes('Awtomatik barlag')") and js("document.body.innerText.includes('Awtomatik kesiljek ümsümlik')"), "kalite çipleri + kesiljek ümsümlik görünýär")
    shot("ui-review")
    key("Enter", "Enter", 13)
    time.sleep(2)
    c = api("GET", "/api/clips?page_size=5")
    check(c["total"] == 1, f"Enter → klip kabul edildi ({c['total']})")
    if c["items"]:
        it = c["items"][0]
        check(it["text"].startswith("Daň atanda") and os.path.exists(os.path.join(proj, "clips", it["file"])) and os.path.exists(os.path.join(proj, "clips", it["file"][:-4] + ".txt")), f"{it['file']} + .txt ýazyldy; status {it['status']}; {it['duration']} sek")
        check(os.path.exists(os.path.join(proj, "clips", ".orig", it["file"])), ".orig saklandy")
    second = txt()
    check(second and second != first and second.startswith("Mekdebiň"), f"indiki sözlem: {second}")
    check(js("document.body.innerText.includes('sözlem ýazyldy')") and "1" in str(js("document.querySelectorAll('aside section')[2].innerText")), "seans sanawjysy 1")

    # skip + retry + edit
    key("ArrowRight", "ArrowRight", 39)
    time.sleep(1.2)
    third = txt()
    check(third and third.startswith("Bazarda"), f"→ geçdi: {third}")
    sm = api("GET", "/api/sources/summary")
    check(sm["skipped"] == 1 and sm["recorded"] == 1, f"summary skipped {sm['skipped']} / recorded {sm['recorded']}")
    key("e", "KeyE", 69)
    time.sleep(0.6)
    check(js("!!document.querySelector('textarea[aria-label=\"Sözlem teksti\"]')"), "E → tekst redaktory açyldy")
    shot("ui-edit")
    # awtomatik duruzmak (sahte enjam sekuntda bir gezek bip berýär: bip -> ümsümlik)
    api("PUT", "/api/settings", {"auto_stop": True, "silence_hold_s": 0.3, "silence_threshold_db": -40})
    cdp("Page.navigate", url="http://localhost:5173/#/sozlem"); cdp("Page.reload"); time.sleep(4)
    key(" ", "Space", 32)
    time.sleep(0.8)
    check(js("document.body.innerText.includes('ÝAZYLÝAR') || document.body.innerText.includes('BARLAG')"), "ýazga başlady (auto_stop açyk)")
    time.sleep(3.5)
    check(js("document.body.innerText.includes('BARLAG')"), "ümsümlikden soň ýazgy özi saklandy (BARLAG)")
    shot("ui-autostop")
    key("r", "KeyR", 82)
    time.sleep(0.6)
    check(js("document.body.innerText.includes('ÝAZYLÝAR') || document.body.innerText.includes('BARLAG')"), "R → täzeden ýazýar (awto duruzmak tizlik bilen BARLAG-a geçip biler)")
    key(" ", "Space", 32)
    time.sleep(1.5)
    # Veri Seti-ä geç: klip tablisada
    cdp("Page.navigate", url="http://localhost:5173/#/toplum")
    time.sleep(3)
    check(js("document.querySelectorAll('[role=row]').length") >= 2, "Veri Setde täze klip görünýär")
    shot("ui-toplum")
    ws.close()
finally:
    edge.terminate()
    time.sleep(1)
    shutil.rmtree(ud, ignore_errors=True)
print("\nNETIJE:", "HEMMESI GEÇDI" if ok else "ÝALŇYŞLYK BAR")
sys.exit(0 if ok else 1)
