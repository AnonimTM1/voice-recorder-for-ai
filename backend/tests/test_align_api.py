"""Hizalama redaktirleme API-sy (model gerek däl): birleşdir / böl / poz / serhet / tassykla we goş. TestClient bilen."""
import json
import sys
import tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import numpy as np
import soundfile as sf
from fastapi.testclient import TestClient

from app.db import manager
from app.main import app
from app.models import LongRecording, Segment

sys.stdout.reconfigure(encoding="utf-8")
SR = 22050
ok = True


def check(c, m):
    global ok
    print(("  ✓ " if c else "  ✗ ") + m)
    ok = ok and bool(c)


def words(txt, t0, dt, sc=0.9):
    out, t = [], t0
    for w in txt.split():
        out.append([w, round(t, 3), round(t + dt * 0.8, 3), sc, w.lower(), 1.0])
        t += dt
    return out


tmp = Path(tempfile.mkdtemp(prefix="align_api_"))
manager.create(str(tmp / "p"), "t")
with TestClient(app) as c:
    manager.open(str(tmp / "p"))
    # 30 sek-lyk ses (sinus, sözlem-sözlem tapawutly ýygylyk) we 4 segment
    t = np.arange(SR * 30) / SR
    x = (0.3 * np.sin(2 * np.pi * 220 * t)).astype("float32")
    sf.write(str(tmp / "p" / "long" / "bap-01.wav"), x, SR, subtype="PCM_16")
    texts = ["Köpetdag günorta serhet boýunça uzalyp gidýär.", "Onuň iň belent depesi üç müň metrden ýokary.", "Dag eteklerinde gadymy obalar ýerleşýär.", "Ýazyna jülgeler gyzyl lälelerden doly bolýar."]
    with manager.session() as s:
        r = LongRecording(name="bap-01", title="I bap", text="\n\n".join(texts), status="recorded", duration=30.0, sample_rate=SR, channels=1, bit_depth="16", filename="bap-01.wav", align_state="done", align_progress=100)
        s.add(r); s.commit(); s.refresh(r)
        rid = r.id
        for i, tx in enumerate(texts):
            a = 1 + i * 7
            s.add(Segment(recording_id=rid, idx=i, start=a, end=a + 5.5, text=tx, heard=tx.lower(), words=json.dumps(words(tx, a, 0.7), ensure_ascii=False), confidence=0.95 if i != 2 else 0.5, flagged=(i == 2), flag_reason="Pes ynam 0.50" if i == 2 else ""))
        s.commit()
    p = c.get(f"/api/align/{rid}").json()
    check(p["summary"]["count"] == 4 and p["summary"]["low"] == 1, f"4 segment, 1 pes ynamly: {p['summary']}")
    ids = [g["id"] for g in p["segments"]]
    lst = c.get("/api/long").json()["chapters"][0]; check(lst["low"] == 1, "menü rozeti üçin low = 1")

    # birleşdir (#1 + #2)
    r1 = c.post(f"/api/align/segments/{ids[0]}/merge"); check(r1.status_code == 200 and len(r1.json()["segments"]) == 3, "birleşdir → 3 segment")
    m = r1.json()["segments"][0]
    check(m["text"] == texts[0] + " " + texts[1] and abs(m["end"] - (1 + 7 + 5.5)) < 1e-6 and len(m["words"]) == len((texts[0] + " " + texts[1]).split()), "tekst/söz/wagt birleşdi")
    check([g["n"] for g in r1.json()["segments"]] == [1, 2, 3], "nomerler täzelendi")
    # böl (wagt bilen): birleşen segmentiň ortasynda
    sid = m["id"]
    r2 = c.post(f"/api/align/segments/{sid}/split", json={"t": 5.0}); check(r2.status_code == 200 and len(r2.json()["segments"]) == 4, "böl (t=5,0) → 4 segment")
    a, b = r2.json()["segments"][0], r2.json()["segments"][1]
    check(abs(a["end"] - 5.0) < 1e-6 and abs(b["start"] - 5.0) < 1e-6 and (a["text"] + " " + b["text"]) == texts[0] + " " + texts[1], f"bölüniş: «{a['text'][:30]}…» | «{b['text'][:30]}…»")
    # awtomatik bölmek (wagtsyz) sözleriň iň uly aralygynda
    r3 = c.post(f"/api/align/segments/{b['id']}/split", json={}); check(r3.status_code == 200 and len(r3.json()["segments"]) == 5, "awtomatik böl → 5 segment")
    # serhet süýşürmek
    segs = r3.json()["segments"]
    L, R = segs[0], segs[1]
    r4 = c.post(f"/api/align/{rid}/bounds", json={"changes": [{"id": L["id"], "start": L["start"], "end": L["end"] + 0.4}, {"id": R["id"], "start": R["start"] + 0.4, "end": R["end"]}]})
    check(r4.status_code == 200 and abs(r4.json()["segments"][0]["end"] - (L["end"] + 0.4)) < 1e-6, "serhet 0,4 sek süýşdi")
    bad = c.post(f"/api/align/{rid}/bounds", json={"changes": [{"id": L["id"], "start": 4.0, "end": 4.1}]}); check(bad.status_code == 400, "0,2 sek-dan gysga segment ret edildi")
    # tekst düzeltmek + tassykla
    g = r4.json()["segments"][0]
    r5 = c.patch(f"/api/align/segments/{g['id']}", json={"text": "Täze tekst bilen."}); check(r5.json()["segments"][0]["text"] == "Täze tekst bilen.", "tekst üýtgedildi")
    r6 = c.patch(f"/api/align/segments/{g['id']}", json={"accepted": True}); check(r6.json()["summary"]["accepted"] == 1, "tassyklandy")
    # poz
    last = r6.json()["segments"][-1]
    r7 = c.delete(f"/api/align/segments/{last['id']}"); check(len(r7.json()["segments"]) == 4, "poz → 4 segment")
    # tassykla we goş
    n_seg = len(r7.json()["segments"])
    r8 = c.post(f"/api/align/{rid}/commit", json={"include_flagged": True}); check(r8.status_code == 200 and r8.json()["added"] == n_seg, f"commit: {r8.json().get('added')} klip")
    files = sorted((tmp / "p" / "clips").glob("*.wav"))
    check(len(files) == n_seg and all(f.with_suffix(".txt").exists() for f in files), f"clips/: {len(files)} WAV + TXT")
    d0 = sf.info(str(files[0])); check(d0.samplerate == SR and d0.subtype == "PCM_16", "format saklandy (22050 Hz · PCM_16)")
    txt0 = files[0].with_suffix(".txt").read_text(encoding="utf-8").strip(); check(txt0 == "Täze tekst bilen.", f"TXT UTF-8: {txt0}")
    cl = c.get("/api/clips?page_size=20").json(); check(cl["total"] == n_seg, f"bazada {cl['total']} klip"); check(all(i["text"] for i in cl["items"]), "tekstli klipler")
    with manager.session() as s:
        from sqlmodel import select
        sg = s.exec(select(Segment).where(Segment.recording_id == rid)).all(); check(all(x.clip_id for x in sg), "segmentler klip bilen baglandy")
    check(c.get(f"/api/long/{rid}").json()["status"] == "aligned", "bap «aligned»")
    again = c.patch(f"/api/align/segments/{ids[0]}", json={"text": "x"}); check(again.status_code in (404, 409), "goşulan segment gulplanýar")
    r9 = c.post(f"/api/align/{rid}/commit", json={"include_flagged": True}); check(r9.status_code == 400, "gaýtadan commit: goşular ýaly segment ýok")
print("\nNETIJE:", "HEMMESI GEÇDI" if ok else "ÝALŇYŞLYK BAR")
sys.exit(0 if ok else 1)
