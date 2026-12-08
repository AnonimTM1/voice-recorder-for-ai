"""Ses akyşy açykka kesmek/pozmak işlemeli (Windows faýl gulpy). Öz serwerini aýratyn portda we
wagtlaýyn state faýly bilen açýar: işleýän programmaňa we taslamaňa degmeýär. Ulanyş: python tests/test_filelock.py"""
import json
import shutil
import socket
import sys
import tempfile
import threading
import time
import urllib.request
import uuid
from pathlib import Path

import numpy as np
import soundfile as sf

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
sys.stdout.reconfigure(encoding="utf-8")

import uvicorn

from app import db

tmp = Path(tempfile.mkdtemp())
db.STATE_FILE = tmp / "state.json"          # hakyky «soňky taslama» üýtgemeýär
from app.main import app  # noqa: E402

PORT = 8017
server = uvicorn.Server(uvicorn.Config(app, host="127.0.0.1", port=PORT, log_level="warning"))
threading.Thread(target=server.run, daemon=True).start()
BASE = f"http://127.0.0.1:{PORT}"
for _ in range(50):
    try:
        urllib.request.urlopen(BASE + "/api/health", timeout=1)
        break
    except Exception:
        time.sleep(0.2)

ok = True


def check(c, m):
    global ok
    print(("  ✓ " if c else "  ✗ ") + m)
    ok = ok and bool(c)


def req(method, path, body=None, raw=None, ctype="application/json"):
    data = raw if raw is not None else (json.dumps(body).encode() if body is not None else None)
    r = urllib.request.Request(BASE + path, data, {"Content-Type": ctype} if data is not None else {}, method=method)
    try:
        with urllib.request.urlopen(r, timeout=60) as resp:
            return resp.status, json.loads(resp.read() or b"null")
    except urllib.error.HTTPError as e:
        return e.code, e.read().decode("utf-8", "replace")[:300]


def hold_stream(path, rng="bytes=0-"):
    """Duruzylan pleýer ýaly: Range soraýar, azajyk okaýar we birikmäni açyk galdyrýar."""
    s = socket.create_connection(("127.0.0.1", PORT))
    s.setsockopt(socket.SOL_SOCKET, socket.SO_RCVBUF, 4096)
    s.sendall(f"GET {path} HTTP/1.1\r\nHost: x\r\nRange: {rng}\r\n\r\n".encode())
    head = s.recv(2000)
    return s, head


proj = tmp / "proj"
check(req("POST", "/api/project/create", {"path": str(proj)})[0] == 200, "wagtlaýyn taslama")

# uzyn kitap (≈ 60 MB WAV): akyş buferden uly bolmaly
SR = 44100
x = (0.2 * np.sin(2 * np.pi * 200 * np.arange(SR * 700) / SR)).astype(np.float32)
wav = tmp / "kitap.wav"
sf.write(wav, x, SR, subtype="PCM_16")
b = uuid.uuid4().hex
part = lambda n, f, v: f'--{b}\r\nContent-Disposition: form-data; name="{n}"' + (f'; filename="{f}"' if f else "") + "\r\n\r\n"  # noqa: E731
body = part("audio", "kitap.wav", None).encode() + wav.read_bytes() + b"\r\n" + part("text", None, None).encode() + "Bu synag teksti. Ol uzyn kitaba meňzeş.".encode() + f"\r\n--{b}--\r\n".encode()
st, rec = req("POST", "/api/long/import", raw=body, ctype=f"multipart/form-data; boundary={b}")
check(st == 200, f"kitap import ({st})")

print("1) Ses akyşy açykka kitaby kesmek")
s, head = hold_stream(f"/audio/long/{rec['id']}")
check(b" 206 " in head, "Range akyşy açyldy we açyk galdyrylýar")
time.sleep(1)
st, r = req("POST", f"/api/long/{rec['id']}/trim", {"start": 10, "end": 600})
check(st == 200 and abs(r["duration"] - 590) < 0.1, f"kesildi ({st}: {r['duration'] if st == 200 else r})")
check(any((proj / "long" / ".orig").glob("*pre-trim*.wav")), "asyl nusga long/.orig/-de")
check(not any((proj / "long").glob("*.trim.wav")), "wagtlaýyn faýl galmady")
s.close()

print("2) Klip akyşy açykka pozmak (trash) we Range dogrulygy")
sf.write(proj / "clips" / "tk_000001.wav", x[: SR * 200], SR, subtype="PCM_16")
cid = None
for _ in range(60):
    items = req("GET", "/api/clips")[1]["items"]
    if items:
        cid = items[0]["id"]
        break
    time.sleep(0.3)
raw = (proj / "clips" / "tk_000001.wav").read_bytes()
r = urllib.request.urlopen(urllib.request.Request(f"{BASE}/audio/{cid}", headers={"Range": "bytes=1048000-3200000"}))
check(r.status == 206 and r.read() == raw[1048000:3200001], "bölekler arasynda baýtlar dogry (1 MB serhedinden geçýär)")
r = urllib.request.urlopen(f"{BASE}/audio/{cid}")
check(r.status == 200 and r.read() == raw, "doly faýl 200, baýtma-baýt deň")
s, head = hold_stream(f"/audio/{cid}")
time.sleep(1)
st, res = req("DELETE", f"/api/clips/{cid}")
check(st == 200 and not (proj / "clips" / "tk_000001.wav").exists(), f"akyş açykka pozuldy → trash ({st})")
s.close()

server.should_exit = True
time.sleep(1)
from app import clips  # noqa: E402
clips.service.stop()
db.manager.engine and db.manager.engine.dispose()
shutil.rmtree(tmp, ignore_errors=True)
print("\nNETIJE:", "HEMMESI GEÇDI" if ok else "ÝALŇYŞLYK BAR")
sys.exit(0 if ok else 1)
