"""Sesli kitap import + baş/soň kesmek (model gerek däl). TestClient bilen: python tests/test_bookimport.py"""
import sys
import tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import numpy as np
import soundfile as sf
from fastapi.testclient import TestClient

from app.db import manager
from app.main import app

sys.stdout.reconfigure(encoding="utf-8")
ok = True


def check(c, m):
    global ok
    print(("  ✓ " if c else "  ✗ ") + m)
    ok = ok and bool(c)


tmp = Path(tempfile.mkdtemp())
SR = 16000
sf.write(tmp / "kitap.wav", (np.sin(np.arange(SR * 20) * 0.05) * 0.3).astype("float32"), SR)           # 20 sek mono
sf.write(tmp / "stereo.flac", (np.random.RandomState(0).randn(SR * 5, 2) * 0.05).astype("float32"), SR)  # stereo → mono
TXT = "Birinji paragraf bu ýerde.\r\nIkinji paragraf şu ýerde.\r\nÜçünji paragraf, ä ç ž ň ö ş ü ý."

with TestClient(app) as c:
    manager.create(str(tmp / "proj"), "t")
    up = lambda name, data, ct: (name, data, ct)
    r = c.post("/api/long/import", files={"audio": ("kitap.wav", (tmp / "kitap.wav").read_bytes(), "audio/wav"),
                                          "text_file": ("kitap.txt", TXT.encode("utf-8"), "text/plain")}, data={"title": "Synag"})
    j = r.json()
    check(r.status_code == 200 and j["origin"] == "import" and j["status"] == "recorded", f"import: {r.status_code} {j.get('name')} {j.get('status')}")
    check(abs(j["duration"] - 20) < 0.05 and j["sample_rate"] == SR and j["channels"] == 1, f"ses: {j['duration']} sek, {j['sample_rate']} Hz, mono")
    check(j["paragraphs"] == 3, f"bir setirli tekst 3 paragraf boldy: {j['paragraphs']}")
    check("ä ç ž ň ö ş ü ý" in j["text"], "Türkmen harplary UTF-8 saklandy")
    rid = j["id"]
    check(c.get("/api/long").json()["source"] is None, "import çeşmesi «Uzyn okamak» çeşmesine goşulmady")

    r = c.post("/api/long/import", files={"audio": ("stereo.flac", (tmp / "stereo.flac").read_bytes(), "audio/flac")}, data={"text": "Ýeterlik uzyn tekst bu ýerde ýazylýar."})
    check(r.status_code == 200 and r.json()["channels"] == 1, "stereo flac → mono")
    r = c.post("/api/long/import", files={"audio": ("x.wav", b"not audio", "audio/wav")}, data={"text": "Ýeterlik uzyn tekst bu ýerde ýazylýar."})
    check(r.status_code == 400, f"bozuk ses → 400 ({r.json().get('detail', '')[:50]})")
    r = c.post("/api/long/import", files={"audio": ("kitap.wav", (tmp / "kitap.wav").read_bytes(), "audio/wav")}, data={"text": "gysga"})
    check(r.status_code == 400, "gysga tekst → 400")
    r = c.post("/api/long/import", files={"audio": ("a.exe", b"x", "application/octet-stream")}, data={"text": "Ýeterlik uzyn tekst bu ýerde ýazylýar."})
    check(r.status_code == 400, "goldanmaýan görnüş → 400")

    r = c.post(f"/api/long/{rid}/trim", json={"start": 0, "end": 0})
    check(r.status_code == 400, "üýtgeşmesiz kesmek → 400")
    r = c.post(f"/api/long/{rid}/trim", json={"start": 19.5, "end": 0})
    check(r.status_code == 400, "1 sek-dan az galýan kesmek → 400")
    r = c.post(f"/api/long/{rid}/trim", json={"start": 3.0, "end": 17.0})
    t = r.json()
    check(r.status_code == 200 and abs(t["duration"] - 14.0) < 0.05, f"kesmek: {t.get('duration')} sek")
    wav = Path(manager.path) / "long" / f"{t['name']}.wav"
    check(abs(sf.info(str(wav)).duration - 14.0) < 0.05, "diskdäki WAV kesildi")
    bak = list((Path(manager.path) / "long" / ".orig").glob("*pre-trim*"))
    check(len(bak) == 1 and abs(sf.info(str(bak[0])).duration - 20.0) < 0.05, "asyl 20 sek-lyk nusga .orig/ içinde")
    x_old, _ = sf.read(str(bak[0])); x_new, _ = sf.read(str(wav))
    check(np.allclose(x_old[3 * SR + 100: 3 * SR + 200], x_new[100:200], atol=1e-3), "kesilen ses 3,0 sek-dan başlaýar (mazmun gabat gelýär)")
    check(c.get(f"/api/long/{rid}/peaks?n=50").json()["duration"] > 13.9, "peaks täze uzynlyga laýyk")

print("\nNETIJE:", "HEMMESI GEÇDI" if ok else "ÝALŇYŞLYK BAR")
sys.exit(0 if ok else 1)
