"""Sözlem bölüjisi + PDF çykaryjy barlagy. Ulanyş (backend/ içinden): python tests/test_sentences.py"""
import os
import sys
import tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
sys.stdout.reconfigure(encoding="utf-8")

import pymupdf as fitz  # PyMuPDF

import sentences as S

ABBR = ["b.m.", "we ş.m.", "ş.m.", "ýa-da", "s.", "sah.", "g.", "ý.", "dr.", "prof."]
ok = True


def check(cond, msg):
    global ok
    print(("  ✓ " if cond else "  ✗ ") + msg)
    ok = ok and bool(cond)


def split(t):
    return [s for s, _ in S.split_sentences(t, ABBR)]


print("Bölüji")
r = split("Daň atdy. Çopan sürüni sürdi! Näme üçin? Sebäbi howa sowukdy… Ýöne gitdi.")
check(len(r) == 5, f"5 sözlem: {r}")
r = split("Ol alma, nar, üzüm we ş.m. satyn aldy. Soň öýe gitdi.")
check(len(r) == 2 and r[0].endswith("ş.m. satyn aldy."), f"'we ş.m.' bölünmedi: {r}")
r = split("Kitaplar, depderler b.m. stoluň üstünde ýatyrdy. Men olary aldym.")
check(len(r) == 2, f"'b.m.' bölünmedi: {r}")
r = split("G. Gurbanow şeýle ýazdy. Ol meşhur şahyrdy.")
check(len(r) == 2 and r[0].startswith("G. Gurbanow"), f"initial bölünmedi: {r}")
r = split("Bahasy 3.5 manat boldy. Ol 25% arzanlady.")
check(len(r) == 2 and "3.5" in r[0], f"onluk san bölünmedi: {r}")
r = split("«Men öýe gitdim.» Ol şeýle diýdi. Soň ol çykdy.")
check(len(r) == 3 and r[0] == "«Men öýe gitdim.»", f"dyrnak içindäki gepleşik: {r}")
r = split("«Men gitdim», — diýip ol jogap berdi. Soň oturdy.")
check(len(r) == 2 and r[0].endswith("berdi."), f"dialog (aýyrma bilen): {r}")
r = split("«Gitdim.» — diýdi ol. Soň geldi.")
check(len(r) == 2 and r[0] == "«Gitdim.» — diýdi ol.", f"gepleşikden soň awtor sözi: {r}")
r = split("Ol 1999-njy ýylda doguldy. Ýaz geldi.")
check(len(r) == 2, f"san + -njy: {r}")
r = split("Ýa-da şol ýerde galdy ýa-da gitdi. Ýa-da... ýok.")
check(r[0] == "Ýa-da şol ýerde galdy ýa-da gitdi.", f"ýa-da: {r}")
r = split("Çagalar oýnaýardy.   Ejem   çörek bişirýärdi.")
check(r == ["Çagalar oýnaýardy.", "Ejem çörek bişirýärdi."], f"boşluklar: {r}")
r = split("Ýaşulular çaýhanada oturdy. Säher uly boldy.")  # NFC: a + birleşýän aksent
check(all("̈" not in x for x in r), "NFC normalize")
check(S.analyze_sentence("Ol 25 ýaşynda.")["has_digit"] and not S.analyze_sentence("Ol ýaşady.")["has_digit"], "san bilen sözlem")
check(S.analyze_sentence("Привет мир")["non_latin"] and not S.analyze_sentence("Äçž ňöşüý ÄÇŽ")["non_latin"], "Latyn däl harplar")

print("PDF çykaryjy")
tmp = tempfile.mkdtemp()
pdf = os.path.join(tmp, "kitap.pdf")
FONT = next((str(f) for f in (Path("C:/Windows/Fonts/arial.ttf"), Path("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf")) if f.exists()), None)
doc = fitz.open()
ORD = ['Birinji', 'Ikinji', 'Üçünji', 'Dördünji', 'Bäşinji']
body = [
    "Garagum çöli Türkmenistanyň çäkleriniň dörtden üç bölegini tutýar.",
    "Ilkinji gezek görende ol tükeniksiz we jan-",
    "syz ýaly bolup görünýär, emma bu pikir aldawdyr.",
    "Ýaz aýlarynda çäge depeleriniň arasy ýaşyl öwüsýär.",
    "Çölüň ýaşaýjylary üçin suw hemişe iň gymmatly baýlyk bolupdyr.",
    "Gadymy guýular nesilden-nesle geçýär.",
]
for p in range(5):
    page = doc.new_page()
    page.insert_text((72, 40), "Saýlanan eserler · Garagum", fontsize=9, fontfile=FONT, fontname="F0")          # baş setir (gaýtalanýar)
    y = 100
    for line in [ORD[p] + ' sahypanyň ilkinji sözlemi şu ýerde ýazylýar.'] + body[:-1] + [ORD[p] + ' sahypanyň soňky sözlemi, nesilden-nesle.']:
        page.insert_text((72, y), line, fontsize=10, fontfile=FONT, fontname="F0")
        y += 16
    page.insert_text((300, 800), str(p + 1), fontsize=9, fontfile=FONT, fontname="F0")                          # sahypa belgisi
doc.save(pdf)
ext = S.extract_pdf(Path(pdf))
check(ext.pages == 5, f"5 sahypa ({ext.pages})")
check("Saýlanan eserler" not in ext.text, "gaýtalanýan baş setir aýryldy")
check("jansyz" in ext.text and "jan-" not in ext.text, "setir soňundaky defis birleşdirildi (jan-syz → jansyz)")
sents = S.build(ext, ABBR)
check(len(sents) == 30, f"{len(sents)} sözlem çykaryldy")
check(sents[0]["text"].startswith("Birinji") and sents[0]["page"] == 1 and sents[-1]["page"] == 5, f"sahypa belgileri: {sents[0]['page']}..{sents[-1]['page']}")
check(not any(s["text"].strip().isdigit() for s in sents), "sahypa belgisi sözlem bolmady")
check("nesilden-nesle" in ext.text, "içki defis saklandy")
print("\nNETIJE:", "HEMMESI GEÇDI" if ok else "ÝALŇYŞLYK BAR")
sys.exit(0 if ok else 1)
