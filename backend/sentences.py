"""PDF -> arassa tekst -> Türkmen sözlemleri. Çep we süzgüç düzgünleri.

PDF: PyMuPDF. Sahypa baş/aşaky setirleri (gaýtalanýan), sahypa belgileri aýrylýar, setir soňundaky defisler birleşdirilýär.
Bölüji: . ! ? … bilen; gysgaltmalar (konfigden), initiallar, sanlar, dialog we dyrnak içindäki gepleşikler hasaba alynýar. NFC.
"""
from __future__ import annotations

import bisect
import re
import unicodedata
from dataclasses import dataclass
from pathlib import Path

TK_LETTERS = set("äçžňöşüýÄÇŽŇÖŞÜÝ")
OPEN_Q = "\"“«‘„(['"
CLOSE_Q = "\"”»’)]'"
DASHES = "—–-"
_PAGE_NO = re.compile(r"^\s*[-–—]?\s*\d{1,4}\s*[-–—]?\s*$|^\s*(sah\.?|s\.|page)\s*\d+\s*$|^\s*\d+\s*/\s*\d+\s*$", re.I)


def nfc(t: str) -> str:
    return unicodedata.normalize("NFC", t)


# ---------------------------------------------------------------- PDF
@dataclass
class Extracted:
    pages: int
    text: str
    page_starts: list[int]   # her sahypanyň tekstdäki başlangyç ofseti


def extract_pdf(path: Path) -> Extracted:
    import fitz  # PyMuPDF

    doc = fitz.open(str(path))
    pages: list[list[str]] = []
    for page in doc:
        pages.append([ln.replace(" ", " ").strip() for ln in page.get_text("text").splitlines()])
    n = len(pages)

    # gaýtalanýan baş/aşaky setirleri tap
    def norm(s: str) -> str:
        return re.sub(r"\d+", "#", s.lower()).strip()

    counts: dict[str, int] = {}
    for lines in pages:
        ne = [ln for ln in lines if ln]
        for ln in set(ne[:2] + ne[-2:]):
            counts[norm(ln)] = counts.get(norm(ln), 0) + 1
    thr = max(3, int(0.3 * n))
    repeated = {k for k, v in counts.items() if v >= thr and n >= 3}

    texts: list[str] = []
    for lines in pages:
        ne_idx = [i for i, ln in enumerate(lines) if ln]
        edge = set(ne_idx[:2] + ne_idx[-2:])
        keep: list[str] = []
        for i, ln in enumerate(lines):
            if not ln:
                keep.append("")
                continue
            if _PAGE_NO.match(ln):
                continue
            if i in edge and norm(ln) in repeated:
                continue
            keep.append(ln)
        texts.append(_join_lines(keep))

    full, starts = "", []
    for t in texts:
        starts.append(len(full))
        full += t + " "
    return Extracted(n, full.strip(), starts)


def _join_lines(lines: list[str]) -> str:
    """Setirleri boşluk bilen goşýar; setir soňundaky ýumşak (U+00AD) ýa-da kiçi harp öňünden gelýän defisi birleşdirýär."""
    out = ""
    glue = False   # öňki setir ýumşak defis bilen gutardy
    for ln in lines:
        soft = ln.endswith("­")
        ln = ln.rstrip("­").replace("­", "-")   # setir ortasyndaky U+00AD hakyky defis
        if not ln:
            out = out.rstrip() + " "
            glue = False
            continue
        if glue or (out.endswith("-") and len(out) > 1 and out[-2].isalpha() and ln[:1].islower()):
            out = (out[:-1] if not glue else out) + ln
        else:
            out += ("" if not out or out.endswith(" ") else " ") + ln
        glue = soft
    return out.strip()


def extract_text_file(path: Path) -> Extracted:
    t = path.read_text(encoding="utf-8-sig", errors="replace")
    t = _join_lines([ln.strip() for ln in t.splitlines()])
    return Extracted(1, t, [0])


# ---------------------------------------------------------------- sözlem bölüji
_BOUNDARY = re.compile(r"([.!?…]+)([\"”»’)\]']*)(\s+|$)")


def _next_char(text: str, pos: int) -> str:
    """Boşluklardan, açylýan dyrnaklardan we dialog defisinden soňky ilkinji harp."""
    i = pos
    while i < len(text) and (text[i].isspace() or text[i] in OPEN_Q or text[i] in DASHES):
        i += 1
    return text[i] if i < len(text) else ""


def split_sentences(text: str, abbreviations: list[str] | None = None) -> list[tuple[str, int]]:
    """Sözlemler + her sözlemiň tekstdäki başlangyç ofseti."""
    text = nfc(re.sub(r"\s+", " ", text)).strip()
    abbr = set()
    for a in abbreviations or []:
        a = nfc(a.strip().lower())
        if a:
            abbr.add(a)
            abbr.add(a.split()[-1])   # «we ş.m.» -> «ş.m.»
    res: list[tuple[str, int]] = []
    start = 0
    for m in _BOUNDARY.finditer(text):
        term, end = m.group(1), m.end(2)
        before = text[start:m.start()]
        tok = (before.split(" ")[-1] if before else "").lower()
        nxt = _next_char(text, m.end())
        split = True
        if term == ".":
            tok_dot = tok + "."
            if tok_dot in abbr:
                split = False
            elif re.fullmatch(r"[a-zäçžňöşüý]", tok, re.I) and tok[:1].isupper() and nxt:
                split = False           # initial: «G. Gurbanow»
            elif re.fullmatch(r"\d+", tok) and nxt.islower():
                split = False           # «3. ýanwar» ýaly
            elif nxt and nxt.islower():
                split = False
        else:
            if nxt and nxt.islower():
                split = False
        # tekstiň içindäki açyk dyrnak: «... diýdi» gepleşik soňy üçin ýokardaky düzgün ýeterlik
        if split:
            seg = text[start:end].strip()
            if seg:
                res.append((seg, start + (len(text[start:end]) - len(text[start:end].lstrip()))))
            start = m.end()
    tail = text[start:].strip()
    if tail:
        res.append((tail, start))
    return [(_clean_sentence(s), o) for s, o in res if len(_clean_sentence(s)) >= 2]


_LEAD = re.compile(r"^\s*(?:[•·▪■●○\-–—*]+\s+|\(?\d{1,3}[.)]\s+)")


def _clean_sentence(s: str) -> str:
    s = _LEAD.sub("", s.strip())
    return s.strip()


# ---------------------------------------------------------------- häsiýetler
def analyze_sentence(s: str) -> dict:
    letters = [c for c in s if c.isalpha()]
    non_latin = any(not (("a" <= c.lower() <= "z") or c in TK_LETTERS) for c in letters)
    return {"words": len(s.split()), "has_digit": any(c.isdigit() for c in s), "non_latin": non_latin}


def build(ext: Extracted, abbreviations: list[str]) -> list[dict]:
    """Sözlem sanawy: text, page (1-based), idx + häsiýetler."""
    out = []
    for i, (s, off) in enumerate(split_sentences(ext.text, abbreviations)):
        page = bisect.bisect_right(ext.page_starts, off) or 1
        out.append({"text": s, "page": page, "idx": i, **analyze_sentence(s)})
    return out
