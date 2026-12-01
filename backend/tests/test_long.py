"""Uzyn okamak backend: bap bölmek, bölek-bölek ýazgy, ýarym galan ýazgy, täzeden ýazmak. Serwer gerekmeýär (TestClient)."""
import sys, tempfile, json
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import numpy as np, soundfile as sf
from fastapi.testclient import TestClient
from app.main import app
from app.db import manager

SR = 22050
TXT = """I bap · Amyderýa

Amyderýa Türkmenistanyň iň uly derýasydyr. Ol Pamirden başlanýar.

Derýanyň boýunda gadymy şäherler ýerleşýär.

II bap · Köpetdag

Köpetdag günorta serhet boýunça uzalyp gidýär. Onuň depesi belentdir.
"""

def pcm(sec, f=220):
    t = np.arange(int(sec * SR)) / SR
    return (np.sin(2 * np.pi * f * t) * 0.3 * 32767).astype("<i2").tobytes()

def main():
    tmp = Path(tempfile.mkdtemp(prefix="long_test_"))
    manager.create(str(tmp / "proj"), "test")
    with TestClient(app) as c:
        manager.open(str(tmp / "proj"))
        f = tmp / "kitap.txt"; f.write_text(TXT, encoding="utf-8")
        r = c.post("/api/long/source", files={"file": ("kitap.txt", f.read_bytes(), "text/plain")}); assert r.status_code == 200, r.text
        j = r.json(); assert j["needs_define"] and not j["chapters"], j
        sid = j["source_id"]
        r = c.post(f"/api/long/source/{sid}/define", json={"mode": "pattern", "spec": r"^[IVX]+ bap"}); assert r.status_code == 200, r.text
        ch = r.json()["chapters"]; assert [x["name"] for x in ch] == ["bap-01", "bap-02"], ch
        assert ch[0]["title"].startswith("I bap") and ch[0]["paragraphs"] == 2 and ch[1]["paragraphs"] == 1, ch
        assert "ý" in ch[0]["title"] or "ý" in c.get(f"/api/long/{ch[0]['id']}").json()["text"]
        # sözlem ýazgysynyň aktiw çeşmesine täsir etmeli däl
        assert c.get("/api/sources/summary").json()["source"] is None
        rid = ch[0]["id"]
        r = c.post(f"/api/long/{rid}/start", json={"sample_rate": SR, "channels": 1, "bit_depth": "16"}); assert r.status_code == 200, r.text
        off = 0
        for i in range(3):
            b = pcm(5)
            r = c.post(f"/api/long/{rid}/chunk?offset={off}", content=b); assert r.status_code == 200, r.text
            off = r.json()["frames"]
        # gaýtadan iberme (retry) zyýan bermeli däl
        r = c.post(f"/api/long/{rid}/chunk?offset=0", content=pcm(5)); assert r.json()["frames"] == SR * 5
        off = SR * 5
        for i in range(2):
            r = c.post(f"/api/long/{rid}/chunk?offset={off}", content=pcm(5)); off = r.json()["frames"]
        assert off == SR * 15
        r = c.post(f"/api/long/{rid}/chunk?offset={off + 100}", content=pcm(1)); assert r.status_code == 409
        # «çökme»: finish ýok, faýl okalmaly
        p = tmp / "proj" / "long" / "bap-01.wav"
        info = sf.info(str(p)); assert info.samplerate == SR and info.channels == 1 and info.subtype == "PCM_16" and abs(info.duration - 15) < 0.01, info
        lst = c.get("/api/long").json()["chapters"][0]; assert lst["status"] == "recording" and abs(lst["duration"] - 15) < 0.05, lst
        # resume
        r = c.post(f"/api/long/{rid}/start", json={"sample_rate": SR, "channels": 1, "bit_depth": "16", "resume": True}); assert r.json()["resumed"] and r.json()["frames"] == SR * 15
        r = c.post(f"/api/long/{rid}/chunk?offset={SR*15}", content=pcm(5)); assert r.status_code == 200
        marks = {"markers": [{"id": 1, "t": 3.2, "kind": "m", "label": "M1 · 00:03"}, {"id": 2, "t": 12.0, "kind": "again", "label": "Täzeden okaldy · 00:12"}], "para_marks": [{"p": 0, "t": 0}, {"p": 1, "t": 9.5}]}
        r = c.post(f"/api/long/{rid}/finish", json=marks); assert r.status_code == 200, r.text
        d = r.json(); assert d["status"] == "recorded" and abs(d["duration"] - 20) < 0.01 and len(d["marker_list"]) == 2, d
        pk = c.get(f"/api/long/{rid}/peaks?n=200").json(); assert len(pk["peaks"]) >= 190 and max(pk["peaks"]) > 0.25, len(pk["peaks"])
        pk2 = c.get(f"/api/long/{rid}/peaks?n=50&start=5&end=10").json(); assert 45 <= len(pk2["peaks"]) <= 52
        a = c.get(f"/audio/long/{rid}", headers={"Range": "bytes=0-99"}); assert a.status_code == 206, a.status_code
        # täzeden ýazmak: köne faýl trash/long/-a gider
        r = c.post(f"/api/long/{rid}/start", json={"sample_rate": SR, "channels": 1, "bit_depth": "16"}); assert r.json()["trashed"], r.json()
        trashed = list((tmp / "proj" / "trash" / "long").glob("bap-01__*.wav")); assert len(trashed) == 1 and abs(sf.info(str(trashed[0])).duration - 20) < 0.01
        # tekst redaktirleme
        r = c.patch(f"/api/long/{rid}", json={"text": "Birinji paragraf.\n\nIkinji paragraf."}); assert r.status_code == 200 and r.json()["paragraphs"] == 2
        # 24 bit + stereo format
        rid2 = ch[1]["id"]
        c.post(f"/api/long/{rid2}/start", json={"sample_rate": 48000, "channels": 2, "bit_depth": "24"})
        c.post(f"/api/long/{rid2}/chunk?offset=0", content=b"\x00\x01\x02" * 2 * 48000)
        i2 = sf.info(str(tmp / "proj" / "long" / "bap-02.wav")); assert i2.subtype == "PCM_24" and i2.channels == 2 and abs(i2.duration - 1) < 0.01, i2
    print("test_long: OK")

main()
