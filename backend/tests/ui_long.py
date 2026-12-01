"""Adım 6 UI barlagy: Edge (sahte mikrofon) + CDP. Serwer (8000) we Vite (5173) açyk bolmaly.
Ulanyş (backend/ içinden): python tests/ui_long.py   -> ../shots/ui-long-*.png
Barlag: tekst ýüklemek → baplary kesgitlemek → ýazga başlamak → ÝAZGYNYŇ ORTASYNDA sahypany täzelemek →
diskdäki sesiň galandygyny barlamak → dowam etmek → tamamlamak."""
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

import soundfile as sf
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


TXT = """I bap · Amyderýa

Amyderýa Türkmenistanyň iň uly derýasydyr. Ol Pamirden başlanýar we Aral deňzine tarap akýar.

Derýanyň boýunda gadymy şäherler ýerleşýär. Olaryň käbiri müň ýyldan gowrak wagt öň gurlupdyr.

Tomusda derýanyň suwy ýokary galýar. Ýaz aýlarynda bolsa kenarlar ýaşyl öwüsýär.

II bap · Köpetdag

Köpetdag günorta serhet boýunça uzalyp gidýär. Onuň depesi belentdir.
"""

base = tempfile.mkdtemp()
proj = os.path.join(base, "türkmen-long-test")
api("POST", "/api/project/create", {"path": proj})
api("PUT", "/api/settings", {"sample_rate": 44100})
b = uuid.uuid4().hex
body = (f'--{b}\r\nContent-Disposition: form-data; name="file"; filename="kitap.txt"\r\nContent-Type: text/plain\r\n\r\n').encode() + TXT.encode("utf-8") + f"\r\n--{b}--\r\n".encode()
j = api("POST", "/api/long/source", raw=body, ctype=f"multipart/form-data; boundary={b}")
check(j["needs_define"], "mazmunsyz tekst: baplary özüň kesgitle")
j = api("POST", f"/api/long/source/{j['source_id']}/define", {"mode": "pattern", "spec": "^[IVX]+ bap"})
check([c["name"] for c in j["chapters"]] == ["bap-01", "bap-02"], "2 bap döredildi")

ud = tempfile.mkdtemp()
edge = subprocess.Popen([EDGE, "--headless=new", "--disable-gpu", f"--user-data-dir={ud}", "--remote-debugging-port=9335", "--window-size=1440,1060",
                         "--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream", "--autoplay-policy=no-user-gesture-required", "about:blank"],
                        stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
try:
    for _ in range(40):
        try:
            tabs = json.load(urllib.request.urlopen("http://127.0.0.1:9335/json"))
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
    cdp("Page.navigate", url="http://localhost:5173/#/uzyn")
    time.sleep(4)
    check(js("document.body.innerText.includes('Amyderýa')"), "bap sanawy we ilkinji bap görünýär")
    check(js("document.body.innerText.includes('Paragraf 1 / 3')"), "paragraf sanawjysy 1 / 3")
    shot("ui-long-idle")

    key(" ", "Space", 32)
    time.sleep(7)
    check(js("document.body.innerText.includes('ÝAZYLÝAR')"), "Space → ÝAZYLÝAR")
    key("ArrowDown", "ArrowDown", 40)   # 1-nji paragrafyň 2-nji sözlemi
    key("ArrowDown", "ArrowDown", 40)   # 2-nji paragraf
    key("m", "KeyM", 77)
    time.sleep(1.5)
    shot("ui-long-recording")
    api_state = api("GET", "/api/long")["chapters"][0]
    check(api_state["status"] == "recording" and api_state["duration"] >= 4, f"5 sek-lyk bölekler diske ýazylýar: {api_state['duration']} sek")

    # TÄZELE (brauzer «çökdi»): ses diskde galmaly
    # beforeunload diyalogy (ýazgy wagty sahypa ýapylmasyn) — kabul edýäris
    mid += 1
    ws.send(json.dumps({"id": mid, "method": "Page.reload", "params": {}}))
    t0 = time.time()
    while time.time() - t0 < 10:
        m = json.loads(ws.recv())
        if m.get("method") == "Page.javascriptDialogOpening":
            check(m["params"]["type"] == "beforeunload", "ýazgy wagty sahypany ýapmazdan öň duýduryş (beforeunload)")
            cdp("Page.handleJavaScriptDialog", accept=True)
            break
    time.sleep(4)
    wavp = Path(proj) / "long" / "bap-01.wav"
    info = sf.info(str(wavp))
    check(info.duration >= 4 and info.samplerate == 44100, f"sahypa täzelenenden soň disk: {info.duration:.1f} sek, {info.samplerate} Hz (okalýar)")
    check(js("document.body.innerText.includes('Ýarym galan ýazgy')"), "bap «Ýarym galan ýazgy» diýip görkezilýär")
    key(" ", "Space", 32)
    time.sleep(1)
    check(js("document.body.innerText.includes('Ýarym galan ýazgy bar')"), "Space → dowam etmek / täzeden başlamak soragy")
    shot("ui-long-resume-dialog")
    js("[...document.querySelectorAll('.modal button')].find(b => b.textContent.includes('Dowam et'))?.click()")
    time.sleep(6)
    check(js("document.body.innerText.includes('ÝAZYLÝAR')"), "Dowam et → ýene ÝAZYLÝAR")
    key("r", "KeyR", 82)
    key(" ", "Space", 32)
    time.sleep(1.2)
    check(js("document.body.innerText.includes('ARAKESME')"), "Space → ARAKESME")
    key(" ", "Space", 32)
    time.sleep(2)
    key("Enter", "Enter", 13)
    time.sleep(3)
    d = api("GET", f"/api/long/{api_state['id']}")
    check(d["status"] == "recorded", f"Enter → bölüm tamamlandy ({d['status']})")
    info2 = sf.info(str(wavp))
    check(abs(info2.duration - d["duration"]) < 0.05 and info2.duration > info.duration, f"jemi {info2.duration:.1f} sek (täzelenmeden öňki {info.duration:.1f} sek-dan uzyn)")
    check(len(d["marker_list"]) == 2 and {m["kind"] for m in d["marker_list"]} == {"m", "again"}, f"belgiler saklandy: {[m['label'] for m in d['marker_list']]}")
    check(len(d["para_marks"]) >= 2, f"paragraf wagtlary: {d['para_marks']}")
    shot("ui-long-done")
    check(js("document.body.innerText.includes('TAMAMLANDY')") and js("!document.querySelector('button[disabled]') || ![...document.querySelectorAll('button')].find(b => b.textContent.includes('Deňleşdirmä iber'))?.disabled"), "Deňleşdirmä iber işjeňleşdi")
    ws.close()
finally:
    edge.terminate()
    time.sleep(1)
    shutil.rmtree(ud, ignore_errors=True)
print("\nNETIJE:", "HEMMESI GEÇDI" if ok else "ÝALŇYŞLYK BAR")
sys.exit(0 if ok else 1)
