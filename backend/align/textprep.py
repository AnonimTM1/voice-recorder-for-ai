"""Metin hazırlama: paragraf → sözlem → söz; uroman bilen latynlaşdyrmak (MMS_FA sözlügine laýyk: a-z + ')."""
from __future__ import annotations

import re
import sys
import unicodedata
from dataclasses import dataclass, field
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import sentences as S  # noqa: E402

_ROMAN = None
# uroman Türkmen ç-ni «s» edýär; çykyşa ýakyn görnüşe ön-eşleme (ä ö ü ň ý ş uroman-yň özi bilen: ae oe ue n y sh)
_PRE = str.maketrans({"ç": "ch", "Ç": "Ch", "ž": "zh", "Ž": "Zh"})
_KEEP = re.compile(r"[^a-z']")


def _uroman():
    global _ROMAN
    if _ROMAN is None:
        import uroman
        _ROMAN = uroman.Uroman()
    return _ROMAN


def romanize(word: str, lang: str = "tuk") -> str:
    """Bir sözi MMS_FA harplaryna (a-z') öwürýär; boş bolsa sözde hiç hat ýok (san/bellik)."""
    w = unicodedata.normalize("NFC", word).translate(_PRE)
    try:
        r = _uroman().romanize_string(w, lcode=lang or None)
    except Exception:
        r = w
    r = str(r).lower().replace("’", "'").replace("`", "'")
    return _KEEP.sub("", r)


@dataclass
class Word:
    orig: str
    norm: str
    has_digit: bool = False


@dataclass
class Sent:
    text: str
    words: list[Word]
    para: int = 0
    warn: list[str] = field(default_factory=list)

    @property
    def aligned_words(self) -> list[Word]:
        return [w for w in self.words if w.norm]


def prepare(text: str, abbreviations: list[str] | None = None, lang: str = "tuk") -> list[Sent]:
    """Tekst → sözlemler (her paragraf aýratyn bölünýär, sözlem paragraf çäginden geçmeýär)."""
    out: list[Sent] = []
    paras = [p for p in re.split(r"\n\s*\n", text) if p.strip()] or [text]
    for pi, p in enumerate(paras):
        for sent, _off in S.split_sentences(p, abbreviations or []):
            ws = []
            for tok in sent.split():
                ws.append(Word(tok, romanize(tok, lang), has_digit=any(c.isdigit() for c in tok)))
            warn = []
            if any(w.has_digit for w in ws):
                warn.append("Rakam bar: okalyşy tekstden tapawutly bolup biler")
            if ws and not any(w.norm for w in ws):
                warn.append("Hizalanjak harp ýok")
            if any(w.norm == "" and not w.has_digit and any(c.isalpha() for c in w.orig) for w in ws):
                warn.append("Käbir harplar MMS sözlüginde ýok")
            if ws:
                out.append(Sent(sent, ws, pi, warn))
    return out
