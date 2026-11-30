"""Adım 4 barlagy (serwer açykka): PDF ýüklemek, sözlem saýlamak, ýazgyny barlamak/kabul etmek, çalyşmak.
Ulanyş (backend/ içinden): python tests/live_record.py"""
import io
import json
import os
import shutil
import sys
import tempfile
import urllib.request
import uuid
from pathlib import Path

import numpy as np
import pymupdf as fitz
import soundfile as sf

sys.stdout.reconfigure(encoding="utf-8")
BASE = "http://127.0.0.1:8000"
SR = 44100


def req(method, path, body=None, raw=None, ctype=None):
    data = raw if raw is not None else (json.dumps(body, ensure_ascii=False).encode() if body is not None else None)
    h = {"Content-Type": ctype or ("application/json" if body is not None else "application/octet-stream")} if data is not None else {}
    r = urllib.request.Request(BASE + path, data, h, method=method)
    try:
        with urllib.request.urlopen(r) as resp:
            return resp.status, json.loads(resp.read() or b"null")
    except urllib.error.HTTPError as e:
        return e.code, json.loads(e.read() or b"{}")


def upload(path, file):
    b = uuid.uuid4().hex
    body = (f'--{b}\r\nContent-Disposition: form-data; name="file"; filename="{os.path.basename(file)}"\r\nContent-Type: application/pdf\r\n\r\n').encode() + open(file, "rb").read() + f"\r\n--{b}--\r\n".encode()
    return req("POST", path, raw=body, ctype=f"multipart/form-data; boundary={b}")


def wav_bytes(x, subtype="PCM_16"):
    buf = io.BytesIO()
    sf.write(buf, x, SR, format="WAV", subtype=subtype)
    return buf.getvalue()


def speech(dur, lead, tail, amp=0.25, seed=1):
    rng = np.random.default_rng(seed)
    n = int(SR * dur)
    t = np.arange(n) / SR
    x = amp * np.sin(2 * np.pi * 180 * t) * (0.6 + 0.4 * np.sin(2 * np.pi * 4 * t))
    x[: int(lead * SR)] = 0
    x[n - int(tail * SR):] = 0
    return (x + 0.0004 * rng.standard_normal(n)).astype(np.float32)


ok = True


def check(c, m):
    global ok
    print(("  ✓ " if c else "  ✗ ") + m)
    ok = ok and bool(c)


base = tempfile.mkdtemp()
proj = os.path.join(base, "türkmen-record-test")
assert req("POST", "/api/project/create", {"path": proj})[0] == 200

# --- PDF
font = next(str(f) for f in (Path("C:/Windows/Fonts/arial.ttf"), Path("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf")) if f.exists())
pdf = os.path.join(base, "saýlanan eserler.pdf")
doc = fitz.open()
lines = [
    "Daň atanda çopan sürüsini Köpetdagyň eteklerine sürdi.",
    "Mekdebiň öňündäki baglar güýzüň gelmegi bilen sary öwüşginlere büründi.",
    "Ol 1999-njy ýylda Aşgabatda doguldy we şol ýerde ösdi.",
    "Gysga söz.",
    "Bazarda gawun, garpyz we üzüm bol bolupdyr, ýöne bahasy ýokary.",
    "Привет мир это тест на другой алфавит здесь.",
    "Ejem her anna güni tamdyrda çörek bişirýär.",
    "Çagalar howluda top oýnap, gün ýaşýança öýe girmediler.",
]
for pno in range(2):
    pg = doc.new_page()
    y = 80
    for ln in lines[pno * 4:(pno + 1) * 4]:
        pg.insert_text((72, y), ln, fontsize=10, fontname="F0", fontfile=font); y += 18
doc.save(pdf)

print("1) PDF ýüklemek")
st, r = upload("/api/sources", pdf)
check(st == 200 and r["source"]["extracted"] == 8, f"8 sözlem çykaryldy: {r['source']}")
check(os.path.exists(os.path.join(proj, "sources", "saylanan-eserler.pdf")), "PDF sources/ içinde (ASCII slug at)")
check(r["removed"]["numbers"] == 1 and r["removed"]["non_latin"] == 1 and r["removed"]["length"] == 1, f"elenenler: {r['removed']}")
check(r["kept"] == 5 and r["remaining"] == 5, f"süzgüçden soň {r['kept']} / galan {r['remaining']}")
st, bad = upload("/api/sources", os.path.join(base, "nope.pdf")) if False else (0, None)

print("2) Sözlem saýlamak: ýzygiderli / tötänleýin / gaýtalanmaz")
items = req("GET", "/api/sentences/pick?n=3&mode=seq")[1]["items"]
check([x["words"] >= 4 for x in items] and items[0]["text"].startswith("Daň atanda") and items[0]["page"] == 1, f"seq: {[x['text'][:15] for x in items]}")
ex = ",".join(str(x["id"]) for x in items[:1])
nxt = req("GET", f"/api/sentences/pick?n=1&mode=seq&exclude={ex}")[1]["items"][0]
check(nxt["id"] != items[0]["id"] and nxt["id"] == items[1]["id"], "exclude bilen indiki sözlem")
rnd_ids = {req("GET", "/api/sentences/pick?n=1&mode=random")[1]["items"][0]["id"] for _ in range(25)}
check(len(rnd_ids) > 1 and len(rnd_ids) <= 5, f"random: {len(rnd_ids)} dürli sözlem")

print("3) Metni düzetmek (diňe şu ýazgy üçin)")
s1 = items[0]
st, d = req("PATCH", f"/api/sentences/{s1['id']}", {"text": "Daň atanda çopan sürüsini sürdi."})
check(d["edited"] and d["text"].startswith("Daň atanda çopan sürüsini sürdi") and d["original"] != d["text"], "edited_text saklandy, asyl üýtgemedi")

print("4) Ýazgyny barlamak (trim + kalite)")
rec = speech(6.0, lead=0.9, tail=1.1)
st, a = req("POST", "/api/record/analyze", raw=wav_bytes(rec))
check(st == 200 and abs(a["trim_lead"] - 0.75) < 0.06 and abs(a["trim_tail"] - 0.95) < 0.08, f"kesiljek başy {a['trim_lead']} / soňy {a['trim_tail']} (garaşylýan ≈0,75/0,95)")
check(abs(a["duration"] - (6.0 - a["trim_lead"] - a["trim_tail"])) < 0.02 and 0.12 < a["lead_silence"] < 0.2, f"kesilen süre {a['duration']}; baş ümsümlik {a['lead_silence']} (≈0,15)")
check(a["quality"] == "ok" and len(a["peaks"]) == 120, f"kalite {a['quality']}, 120 peaks")
st, a2 = req("POST", "/api/record/analyze", raw=wav_bytes(np.clip(speech(5, .5, .5, amp=1.8), -1, 1)))
check(a2["quality"] == "bad" and any(r["code"] == "clipping" for r in a2["reasons"]), f"klipping tapyldy: {[r['text'] for r in a2['reasons']]}")

print("5) Kabul etmek: klips/ WAV + TXT + .orig + DB")
st, acc = req("POST", f"/api/record/accept?sentence_id={s1['id']}", raw=wav_bytes(rec, "PCM_24"))
clip = acc["clip"]
w = os.path.join(proj, "clips", clip["file"])
check(st == 200 and clip["file"] == "tk_000001.wav" and os.path.exists(w), f"clips/{clip['file']}")
check(open(w[:-4] + ".txt", encoding="utf-8").read().strip() == "Daň atanda çopan sürüsini sürdi.", ".txt = düzedilen tekst (UTF-8)")
check(os.path.exists(os.path.join(proj, "clips", ".orig", clip["file"])) and sf.info(os.path.join(proj, "clips", ".orig", clip["file"])).duration > 5.9, "asyl kesilmedik ýazgy .orig/ içinde")
i = sf.info(w)
check(i.subtype == "PCM_24" and i.samplerate == SR and i.channels == 1 and abs(i.duration - clip["duration"]) < 0.01 and i.duration < 4.5, f"kesilen WAV: {i.subtype} {i.samplerate} Hz {i.duration:.2f} sek")
check(clip["status"] == "ok" and clip["text"] == "Daň atanda çopan sürüsini sürdi.", "DB: status ok, tekst bar")
check(acc["summary"]["recorded"] == 1 and acc["summary"]["remaining"] == 4, f"summary: recorded {acc['summary']['recorded']}, remaining {acc['summary']['remaining']}")
ids = [x["id"] for x in req("GET", "/api/sentences/pick?n=10&mode=seq")[1]["items"]]
check(s1["id"] not in ids, "kabul edilen sözlem gaýtalanmady")
cl = req("GET", "/api/clips?page_size=10")[1]
check(cl["total"] == 1 and cl["items"][0]["file"] == "tk_000001.wav", "Veri Seti API-sinde görünýär")

print("6) Geçmek we çalyşmak (Täzeden ýaz)")
st, sm = req("POST", f"/api/sentences/{items[1]['id']}/skip")
check(sm["skipped"] == 1 and sm["remaining"] == 3, f"skip: skipped {sm['skipped']}, remaining {sm['remaining']}")
rec2 = speech(5.0, 0.6, 0.7, seed=2)
st, acc2 = req("POST", f"/api/record/accept?replace_clip_id={clip['id']}", raw=wav_bytes(rec2))
check(st == 200 and acc2["clip"]["file"] == "tk_000001.wav" and acc2["clip"]["id"] != clip["id"], f"täze klip şol at bilen çalşyldy (id {clip['id']} → {acc2['clip']['id']})")
check(any(f.endswith(".wav") for f in os.listdir(os.path.join(proj, "trash", "clips"))), "öňki klip trash/clips/-e gitdi")
check(acc2["clip"]["text"] == "Daň atanda çopan sürüsini sürdi.", "tekst öňki klipden miras galdy")
check(req("GET", "/api/clips?page_size=10")[1]["total"] == 1, "Veri Setde diňe täze klip")

print("7) Aýratyn halatlar")
st, r = req("POST", "/api/record/accept", raw=wav_bytes(np.zeros(SR * 2, dtype=np.float32)))
check(st == 400, f"diňe ümsümlik kabul edilmedi ({st}: {r.get('detail')})")
st, r = req("POST", "/api/record/analyze", raw=b"not a wav")
check(st == 400, "WAV däl → 400")
st, r = req("PUT", "/api/settings", {"filter_min_words": 2, "filter_no_numbers": False})
sm = req("GET", "/api/sources/summary")[1]
check(sm["removed"]["numbers"] == 0 and sm["kept"] > 5 - 0, f"süzgüç üýtgedi → kept {sm['kept']}, remaining {sm['remaining']}")

print("\nNETIJE:", "HEMMESI GEÇDI" if ok else "ÝALŇYŞLYK BAR")
shutil.rmtree(base, ignore_errors=True)
sys.exit(0 if ok else 1)
