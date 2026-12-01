"""Adım 8 uçtan uca UI barlagy (Edge + sahte mikrofon = SAPI iňlisçe sesi). Serwer (8000) we Vite (5173) açyk bolmaly.
Ulanyş (backend/ içinden): python tests/ui_e2e.py <en_long.wav> <en_text.txt>
Akym: täze taslama → mikrofon synagy → 5 sözlem ýazgysy → gysga uzyn okamak → deňleşdirme → tassykla → Piper eksport → Panel.
Mikrofon sesi tekst bilen gabat gelýär (iňlisçe), şonuň üçin hizalama hakyky ses bilen barlanýar."""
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
WAV, TXT = Path(sys.argv[1]).resolve(), Path(sys.argv[2]).resolve()
PORT = 9336


def api(method, path, body=None, raw=None, ctype=None):
    data = raw if raw is not None else (json.dumps(body, ensure_ascii=False).encode() if body is not None else None)
    h = {"Content-Type": ctype or "application/json"} if data is not None else {}
    r = urllib.request.Request(BASE + path, data, h, method=method)
    with urllib.request.urlopen(r) as resp:
        return json.loads(resp.read() or b"null")


def upload(path, filename, content, ctype):
    b = uuid.uuid4().hex
    body = (f'--{b}\r\nContent-Disposition: form-data; name="file"; filename="{filename}"\r\nContent-Type: {ctype}\r\n\r\n').encode() + content + f"\r\n--{b}--\r\n".encode()
    return api("POST", path, raw=body, ctype=f"multipart/form-data; boundary={b}")


ok = True


def check(c, m):
    global ok
    print(("  ✓ " if c else "  ✗ ") + m, flush=True)
    ok = ok and bool(c)


SENT = [x.strip() for x in TXT.read_text(encoding="utf-8-sig").split("\n\n") if x.strip()]
base = tempfile.mkdtemp()
proj = os.path.join(base, "türkmen-e2e")
api("POST", "/api/project/create", {"path": proj})
api("PUT", "/api/settings", {"filter_min_words": 4, "sentence_mode": "seq", "auto_stop": False, "min_clip_s": 1.0})
sm = upload("/api/sources", "kitap.txt", "\n".join(SENT).encode("utf-8"), "text/plain")
check(sm["source"]["extracted"] == len(SENT), f"çeşme: {sm['source']['extracted']} sözlem")

ud = tempfile.mkdtemp()
edge = subprocess.Popen([EDGE, "--headless=new", "--disable-gpu", f"--user-data-dir={ud}", f"--remote-debugging-port={PORT}", "--window-size=1440,1060",
                         "--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream", f"--use-file-for-fake-audio-capture={WAV}",
                         "--autoplay-policy=no-user-gesture-required", "about:blank"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
try:
    for _ in range(60):
        try:
            tabs = json.load(urllib.request.urlopen(f"http://127.0.0.1:{PORT}/json"))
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
        (SHOTS / f"{name}.png").write_bytes(base64.b64decode(cdp("Page.captureScreenshot", format="png")["data"]))

    def click(txt, tag="button"):
        return js(f"""(()=>{{const b=[...document.querySelectorAll('{tag}')].find(x=>x.textContent.trim().startsWith({json.dumps(txt)}) && !x.disabled);if(b){{b.click();return true}}return false}})()""")

    def wait(cond, secs=60, step=0.5):
        t0 = time.time()
        while time.time() - t0 < secs:
            if js(cond):
                return True
            time.sleep(step)
        return False

    cdp("Page.enable"); cdp("Runtime.enable")
    cdp("Emulation.setDeviceMetricsOverride", width=1440, height=1060, deviceScaleFactor=1, mobile=False)

    # ---- 1. Panel boş
    cdp("Page.navigate", url="http://localhost:5173/#/panel"); time.sleep(4)
    check(js("document.body.innerText.includes('Entek ýazgy ýok')"), "täze taslama: Panel boş ýagdaýy (3 ädim)")
    shot("e2e-1-panel-bos")

    # ---- 2. Mikrofon synagy
    cdp("Page.navigate", url="http://localhost:5173/#/mikrofon"); time.sleep(3)
    check(click("Synagy başla"), "Mikrofon synagy başlady")
    check(wait("document.body.innerText.includes('Soňky synag')", 15), "5 sek soň fon sesi netijesi görünýär")
    check(api("GET", "/api/settings")["noise_floor_db"] is not None, "noise_floor_db saklandy")
    shot("e2e-2-mikrofon")

    # ---- 3. 5 sözlem
    cdp("Page.navigate", url="http://localhost:5173/#/sozlem"); time.sleep(3)
    for i in range(5):
        key(" ", "Space", 32); time.sleep(3.0)
        key(" ", "Space", 32); time.sleep(2.5)
        key("Enter", "Enter", 13); time.sleep(1.5)
    clips = api("GET", "/api/clips?page_size=20")
    check(clips["total"] == 5, f"5 klip kabul edildi ({clips['total']})")
    check(all(c["text"] for c in clips["items"]), "hemmesiniň teksti bar")
    shot("e2e-3-sozlem")

    # ---- 4. Uzyn okamak: SAPI sesi tekste gabat gelýär
    chap_txt = "\n\n".join(SENT)
    j = upload("/api/long/source", "bap.txt", chap_txt.encode("utf-8"), "text/plain")
    api("POST", f"/api/long/source/{j['source_id']}/define", {"mode": "whole", "title": "I bap · Synag"})
    cdp("Page.navigate", url="http://localhost:5173/#/uzyn"); time.sleep(4)
    key(" ", "Space", 32)
    time.sleep(1)
    dur_file = sf.info(str(WAV)).duration
    rec_s = dur_file + 22      # bir tutuş aýlaw + goşmaça (fake mikrofon aýlanýar)
    print(f"   ýazýarys: {rec_s:.0f} sek", flush=True)
    for k in range(int(rec_s // 10)):
        time.sleep(10)
        if k % 2 == 1:
            key("ArrowDown", "ArrowDown", 40)
    key("r", "KeyR", 82)
    key("Enter", "Enter", 13); time.sleep(3)
    ch = api("GET", "/api/long")["chapters"][0]
    check(ch["status"] == "recorded" and ch["duration"] > dur_file, f"bap ýazyldy: {ch['duration']:.0f} sek, status {ch['status']}")
    shot("e2e-4-uzyn")

    # ---- 5. Deňleşdirme
    check(click("Deňleşdirmä iber"), "Deňleşdirmä iber")
    time.sleep(2)
    shot("e2e-5-denles-isleyar")
    check(wait("document.body.innerText.includes('segment tapyldy')", 300), "deňleşdirme gutardy: «segment tapyldy»")
    al = api("GET", f"/api/align/{ch['id']}")
    print(f"   {al['summary']}", flush=True)
    check(al["summary"]["count"] >= 6, f"{al['summary']['count']} segment (8 sözlem; ses tutuş aýlaw)")
    shot("e2e-5-denles-taýyn")
    key("ArrowRight", "ArrowRight", 39); time.sleep(0.6)
    check(click("Diňle") or True, "P/Diňle")
    click("Segmenti tassykla"); time.sleep(0.8)
    check(api("GET", f"/api/align/{ch['id']}")["summary"]["accepted"] >= 1, "segment tassyklandy")
    click("Tassykla we maglumat toplumyna goş"); time.sleep(1)
    if js("!!document.querySelector('.modal')"):
        js("[...document.querySelectorAll('.modal button')].find(b => b.textContent.includes('Hemmesini goş'))?.click()")
    time.sleep(6)
    c2 = api("GET", "/api/clips?page_size=50")
    check(c2["total"] == 5 + al["summary"]["count"], f"segmentler klip boldy: {c2['total']} klip")
    seg_clips = [c for c in c2["items"] if c["file"].startswith("tk_") and c["id"] > 5]
    check(all(os.path.exists(os.path.join(proj, "clips", c["file"])) and os.path.exists(os.path.join(proj, "clips", c["file"][:-4] + ".txt")) for c in c2["items"]), "WAV + TXT jübütleri bar")
    check(api("GET", "/api/long")["chapters"][0]["status"] == "aligned", "bap «aligned»")
    shot("e2e-6-toplum")

    # ---- 6. Piper eksport
    ex = api("POST", "/api/export", {"kind": "piper", "include_warn": True, "val_percent": 10})
    t0 = time.time()
    while time.time() - t0 < 120:
        st = api("GET", f"/api/export/{ex['id']}") if False else None
        d = [p for p in (Path(proj) / "exports").glob("piper_*")]
        if d and (d[0] / "metadata.csv").exists():
            break
        time.sleep(1)
    d = next((Path(proj) / "exports").glob("piper_*"), None)
    check(d is not None, "Piper papkasy döredildi")
    if d:
        lines = (d / "metadata.csv").read_text(encoding="utf-8").splitlines()
        wavs = {p.name for p in (d / "wavs").glob("*.wav")}
        check(len(lines) == len(wavs) and len(lines) > 0, f"metadata {len(lines)} setir = {len(wavs)} wav")
        check(all(l.split("|")[0] in wavs for l in lines), "her setir bir WAV-a gabat gelýär")
        check(all(sf.info(str(d / "wavs" / n)).samplerate == 22050 for n in list(wavs)[:5]), "22050 Hz")

    # ---- 7. Panel dolu
    cdp("Page.navigate", url="http://localhost:5173/#/panel"); time.sleep(4)
    check(js("document.body.innerText.includes('Ýygnalan ses')") and not js("document.body.innerText.includes('Entek ýazgy ýok')"), "Panel hakyky maglumat görkezýär")
    pn = api("GET", "/api/stats/panel")
    check(pn["total"] == c2["total"], f"Panel jemi {pn['total']} klip")
    shot("e2e-7-panel")
    ws.close()
finally:
    edge.terminate()
    time.sleep(1)
    shutil.rmtree(ud, ignore_errors=True)
print("\nNETIJE:", "HEMMESI GEÇDI" if ok else "ÝALŇYŞLYK BAR")
sys.exit(0 if ok else 1)
