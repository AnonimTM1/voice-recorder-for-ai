"""Uzyn okamak: PDF / tekstden bölümler (baplar) we paragraflar.

- PDF: PyMuPDF blok-blok okalýar (her blok = paragraf); gaýtalanýan baş/aşaky setirler we sahypa belgileri aýrylýar.
- Bölümler: PDF mazmuny (TOC) bar bolsa awtomatik; ýogsa sahypa aralygy ýa-da sözbaşy nusgasy bilen.
- Paragraflar boş setir bilen bölünýär (bölüm teksti = okaljak tekst = hizalanjak tekst).
"""
from __future__ import annotations

import re
from dataclasses import dataclass, field
from pathlib import Path

from sentences import _PAGE_NO, nfc


@dataclass
class Para:
    page: int
    text: str


@dataclass
class Chapter:
    title: str
    page_from: int
    page_to: int
    paras: list[Para] = field(default_factory=list)


@dataclass
class Parsed:
    pages: int
    paras: list[Para]
    toc: list[tuple[int, str, int]]   # (derejesi, ady, sahypa)


def _clean(s: str) -> str:
    s = s.replace(" ", " ")
    s = s.replace("­\n", "").replace("­", "")   # ýumşak defis
    s = re.sub(r"(?<=\w)-\n(?=[a-zäçžňöşüý])", "", s)  # setir soňundaky defis
    s = re.sub(r"\s*\n\s*", " ", s)
    return nfc(re.sub(r"[ \t]+", " ", s)).strip()


def parse_pdf(path: Path) -> Parsed:
    import fitz

    doc = fitz.open(str(path))
    n = len(doc)
    per_page: list[list[str]] = []
    for page in doc:
        blocks = [b for b in page.get_text("blocks", sort=True) if len(b) >= 7 and b[6] == 0]  # tekst bloklary
        per_page.append([b[4] for b in blocks])

    def norm(s: str) -> str:
        return re.sub(r"\d+", "#", s.lower()).strip()

    counts: dict[str, int] = {}
    for blocks in per_page:
        edge = blocks[:1] + blocks[-1:]
        for b in {norm(_clean(x)) for x in edge if _clean(x)}:
            counts[b] = counts.get(b, 0) + 1
    thr = max(3, int(0.3 * n))
    repeated = {k for k, v in counts.items() if v >= thr and n >= 3}

    paras: list[Para] = []
    for pi, blocks in enumerate(per_page, start=1):
        for bi, raw in enumerate(blocks):
            t = _clean(raw)
            if not t or _PAGE_NO.match(t):
                continue
            if bi in (0, len(blocks) - 1) and norm(t) in repeated:
                continue
            # sahypa soňundan ýarym galan paragraf indiki sahypanyň başyna dowam edýär
            if paras and bi == 0 and paras[-1].page == pi - 1 and not re.search(r"[.!?…»\"”)]$", paras[-1].text) and t[:1].islower():
                paras[-1].text += " " + t
                continue
            paras.append(Para(pi, t))
    toc = [(lv, nfc(title.strip()), pg) for lv, title, pg in doc.get_toc() if title.strip() and pg >= 1]
    return Parsed(n, paras, toc)


def parse_text(path: Path) -> Parsed:
    raw = path.read_text(encoding="utf-8-sig", errors="replace")
    paras = [Para(1, _clean(p)) for p in re.split(r"\n\s*\n", raw) if _clean(p)]
    return Parsed(1, paras, [])


def parse(path: Path) -> Parsed:
    return parse_pdf(path) if path.suffix.lower() == ".pdf" else parse_text(path)


# ---------------------------------------------------------------- bölümlere bölmek
def _by_pages(p: Parsed, ranges: list[tuple[int, int, str]]) -> list[Chapter]:
    out = []
    for a, b, title in ranges:
        a, b = max(1, a), min(p.pages, b)
        if b < a:
            continue
        out.append(Chapter(title or f"Sahypa {a}–{b}", a, b, [x for x in p.paras if a <= x.page <= b]))
    return out


def from_toc(p: Parsed) -> list[Chapter]:
    """Iň ýokary derejeli (iň kiçi) mazmun girişleri bap hasaplanýar."""
    if not p.toc:
        return []
    lv = min(t[0] for t in p.toc)
    tops = [(title, pg) for l, title, pg in p.toc if l == lv]
    ranges = []
    for i, (title, pg) in enumerate(tops):
        end = (tops[i + 1][1] - (0 if tops[i + 1][1] == pg else 1)) if i + 1 < len(tops) else p.pages
        ranges.append((pg, max(pg, end), title))
    return _by_pages(p, ranges)


_RANGE = re.compile(r"^\s*(\d+)\s*(?:[-–—]\s*(\d+))?\s*(?::|=|\s)?\s*(.*)$")


def parse_ranges(spec: str) -> list[tuple[int, int, str]]:
    """«1-5 Giriş; 6-12; 13» ýa-da setir-setir. Ady hökman däl."""
    out = []
    for part in re.split(r"[;\n]+", spec):
        part = part.strip()
        if not part:
            continue
        m = _RANGE.match(part)
        if not m:
            raise ValueError(f"Sahypa aralygy düşünilmedi: «{part}»")
        a = int(m.group(1))
        b = int(m.group(2) or a)
        if b < a:
            raise ValueError(f"Aralyk ters: «{part}»")
        out.append((a, b, m.group(3).strip()))
    if not out:
        raise ValueError("Sahypa aralygy boş")
    return out


def by_ranges(p: Parsed, spec: str) -> list[Chapter]:
    return _by_pages(p, parse_ranges(spec))


def by_pattern(p: Parsed, pattern: str) -> list[Chapter]:
    """Paragrafy nusga bilen (regex, kiçi/uly harp aýratynlygy ýok) başlaýan paragraf täze baby başlaýar; ady = şol paragraf."""
    try:
        rx = re.compile(pattern, re.I)
    except re.error as e:
        raise ValueError(f"Nusga ýalňyş: {e}")
    chapters: list[Chapter] = []
    for para in p.paras:
        if rx.match(para.text) and len(para.text) <= 120:
            chapters.append(Chapter(para.text, para.page, para.page, []))
        elif chapters:
            chapters[-1].paras.append(para)
            chapters[-1].page_to = para.page
    if not chapters:
        raise ValueError("Bu nusga bilen sözbaşy tapylmady")
    return chapters


def whole(p: Parsed, title: str) -> list[Chapter]:
    return [Chapter(title, 1, p.pages, list(p.paras))]


def chapter_text(ch: Chapter) -> tuple[str, list[int]]:
    """Bölüm teksti (paragraflar boş setir bilen) + her paragrafyň sahypasy."""
    return "\n\n".join(x.text for x in ch.paras), [x.page for x in ch.paras]
