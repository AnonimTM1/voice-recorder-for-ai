# Ses Ýazgy — Türkmen TTS/STT maglumat toplumy ýazgy studiýasy

![Ses Ýazgy — Panel](docs/img/panel.png)

Ses Ýazgy — bir ulanyjy üçin, diňe öz kompýuteriňizde işleýän ses ýazgy programmasy. Türkmen sözlemlerini we kitaplaryny sesli okaýarsyňyz; netijede **Piper (TTS)** we **wav2vec2 (STT)** okatmaga taýýar maglumat toplumy emele gelýär.

- Backend: Python 3.11+, FastAPI, SQLite (SQLModel), watchdog, PyMuPDF, soundfile, pyloudnorm, torch + torchaudio (MMS_FA), uroman
- Frontend: Vite + React + TypeScript, wavesurfer.js, Zustand (UI kitaphanasy ýok; dizaýnyň öz CSS-i ulanylýar)
- Ýazga brauzerde alynýar: `getUserMedia` + AudioWorklet arkaly **çig PCM → WAV** (MediaRecorder/opus ulanylmaýar; echoCancellation / noiseSuppression / autoGainControl öçük)

## Gurmak

Talaplar: **Python 3.11+**, **Node.js LTS**, mikrofon, Chrome/Edge.

```bash
python -m venv backend/.venv
backend/.venv/Scripts/pip install -r backend/requirements.txt        # Windows
# backend/.venv/bin/pip install -r backend/requirements.txt          # Linux/macOS
cd frontend && npm install
```

### torch / torchaudio (diňe deňleşdirme üçin)

Deňleşdirme (Uzyn okamak → Deňleşdirme) `torchaudio.pipelines.MMS_FA` we `torchaudio.functional.forced_align` ulanýar (torchaudio ≥ 2.1).

```bash
# CPU
pip install torch==2.8.0 torchaudio==2.8.0 --index-url https://download.pytorch.org/whl/cpu
pip install uroman
# NVIDIA GPU (CUDA 12.6; Python 3.13 üçin cu121 paketi ýok)
pip install torch==2.8.0 torchaudio==2.8.0 --index-url https://download.pytorch.org/whl/cu126
pip install uroman
```

Ilkinji deňleşdirmede MMS_FA modeli (≈1,2 GB) `~/.cache/torch/hub/checkpoints/model.pt` ýoluna ýüklenýär. Tor haýal bolsa faýly elde ýükläp, şu ýola goýup bilersiňiz
(`https://dl.fbaipublicfiles.com/mms/torchaudio/ctc_alignment_mling_uroman/model.pt`). GPU bar bolsa awtomatiki ulanylýar; CPU-da uzyn bölümler has köp wagt alýar.

> NumPy bellik: torch/scipy bilen sazlaşmak üçin `numpy<2` gerek bolup biler (`pip install "numpy<2"`).

## Başlatmak

```powershell
./dev.ps1        # Windows
./dev.sh         # Linux/macOS
```

Frontend: http://localhost:5173, backend: http://127.0.0.1:8000 (API resminamasy `/docs`). Ilkinji açylyşda taslama ýok bolsa `~/Documents/ses-yazgy/turkmen-ses-v1` döredilýär.
8000 porty eýelenen bolsa `dev.ps1` / `dev.sh` we `frontend/vite.config.ts` faýlyndaky porty üýtgediň.

### Ýerli tor arkaly görmek (diňe görmek)

```powershell
./dev.ps1 -Lan   # Linux/macOS: ./dev.sh --lan
```

Başga enjamdan (telefon, beýleki kompýuter) `http://<IP>:5173` bilen açyp bolýar. Mikrofon diňe `localhost` ýa-da HTTPS üstünde işleýär, şonuň üçin başga enjamdan diňe görmek mümkin. Programmada giriş (parol) ýok — diňe ynamdar öý/ofis toruňda ulanyň.

## Taslama bukjasy

```
<taslama>/
  clips/      kabul edilen klipler (WAV, ýazga ýygylygynda) + şol atly .txt; .orig/ içinde çig/öňki wersiýalar
  long/       uzyn okaýyş bölümleriniň ýazgylary (bap-01.wav …)
  sources/    ýüklenen PDF / .txt
  trash/      pozulanlar (yzyna getirip bolýar); trash/long/ köne bölüm ýazgylary
  exports/    eksportlar
  project.db
```

Ses faýllary hiç wagt yzyna getirip bolmaýan görnüşde pozulmaýar ýa-da üstüne ýazylmaýar: gyrkmazdan / normalizasiýadan / täzeden ýazmazdan öň nusga `.orig/` ýa-da `trash/` içine goýulýar.

## Ekranlar

| Ekran | Näme edýär |
|---|---|
| **Panel** | Jemi wagt/maksat, klip sanlary (OK/Duýdurys/Ret), ortaça wagt, şu günki seans, wagt gistogrammasy, soňky 7 gün, otag sesi; «Ýazga dowam et» iň soňky ulanylan režime gidýär. WebSocket bilen janly. |
| **Sözlem ýazgysy** | PDF/.txt ýükle → sözlemler. Süzgüçler (iň az/iň köp söz, sanlar), tötänleýin/yzygiderli režim. `Space` başla/duruz, `Enter` kabul et, `R` gaýtala, `→` geç, `P` diňle, `E` tekst redaktirle. Kabul edilende başy/soňy sessizlik ~150 ms goýlup gyrkylýar. |
| **Uzyn okamak** | PDF/.txt → bölümler (PDF mazmunyndan, ýok bolsa sahypa aralygy ýa-da sözbaşy nusgasy bilen). `Space` duruz/dowam et, `↓/↑` indiki/öňki sözlem, `M` bellik, `R` «soňky sözlemi gaýtalap okadym», `P` soňky 8 sek diňle, `E` bölüm tekstini redaktirle, `Enter` bölümi tamamla. Ses her **5 sekuntdan** `long/bap-NN.wav` faýlyna goşulýar; sahypa täzelense ýa-da brauzer çökse hem ses diskde galýar we «Dowam et» bilen dowam edilýär. |
| **Sesli kitap** | Taýýar sesli kitaby (mp3/wav/flac/ogg/m4a…) we tekstini import edýär (**aýry menýu**). 4 ädim: ① sesiň başyny/soňuny kes ② tekst redaktory ③ deňleşdirmä ugrat (MMS_FA) ④ STT eksport. |
| **Deňleşdirme** | Bölümi MMS_FA bilen sözlemlere bölýär. Segment araçäklerini süýräň; `J` birleşdir, `S` bölmek, `Del` poz, `P` diňle, `←/→` segment. «Tassykla we maglumat toplumyna goş» segmentleri `clips/` içine WAV+TXT edip keser. |
| **Maglumat toplumy** | Klip tablisasy, gözleg/süzgüç, setir içinde tekst redaktirlemek, wavesurfer gyrkmak, köpçülikleýin normalizasiýa, **gürültüni azaltmak**, eksport. |
| **Mikrofon** | Enjam, ýygylyk, güýçlendirme, dereje ölçeýji, otagyň sessizlik synagy (< −60 dB gowy, −60…−50 kabul ederlikli, > −50 erbet). |
| **Sazlamalar** | Taslama bukjasy, maksat wagty, ýazga formaty, klip wagt çäkleri, dil kody, faýl ady nusgasy, deňleşdirme ynam çägi, gysgaltmalar. |

`?` düwmesi islendik ekranda gysga ýol (kısayol) sanawyny açýar.

## Deňleşdirme (MMS_FA) nähili işleýär

1. Ses 16 kHz mono-ä öwrülýär (diňe model girişi; ýazga üýtgemeýär).
2. Tekst sözlemlere bölünýär (gysgaltma sanawy Sazlamalardan), sözler **uroman** bilen latynlaşdyrylýar (`ç→ch`, `ž→zh` ozalky kartalaşdyrma), `a-z'` däl nyşanlar zyňylýar. Sanly sözlemlere duýduryş berilýär.
3. Emission-lar ~30 sek-lyk (1 sek konteksti bilen) penjireler bilen hasaplanýar; `with_star=True` modeli bilen sözleriň arasyna `<star>` goýulýar, gaýtalanyp okalan/tekstde ýok sözler şol jokerlere gidýär.
4. Sözlem araçäkleri iň ýakyn sessizlige süýşürilýär we 120 ms goşulýar (başy diňe öňe, soňy diňe yza süýşýär: kesilme bolmaýar). Ynam = söz utgalarynyň ortaçasy.
5. Ynam < çäk, «gaýtalap okadym» bellige ýakyn, sanly ýa-da eşidilen (erkin CTC) tekstden köp tapawutlanýan sözlemler **sary** bellenýär. «Eşidilen (ASR)» setiri latynlaşdyrylan görünýär (ä ç ž ň ö ş ü ý ýok); «Eşidileni kabul et» bu sözleri tekste ýazýar, diakritikleri elde düzetmeli bolýarsyňyz.

### CLI

Programmadan daşary hem ulanyp bolýar (`backend/` içinden):

```bash
python -m align bap-01.wav bap-01.txt cikti_klasoru [--conf 0.7] [--lang tuk] [--markers markers.json]
```

Çykyş: `<ad>_0001.wav/.txt …`, `segments.csv` (`idx|file|start|end|confidence|flag|text`), `segments.json` (söz wagtlary bilen).

## Gürültüni azaltmak

«Maglumat toplumy» ekranynda klip saýlanda «Gürültüni azalt» bilen A/B deňeşdirip diňläp bolýar. Süzgüç yzygiderliligi: 75 Hz ýokary geçiriji + 50/60 Hz notch + `noisereduce` (ýeňil/orta). Özgün ses `.orig/` içinde saklanýar. Eksport diýalogynda hem şu opsiýa bar.

## Sesli kitap → STT maglumat toplumy

`Sesli kitap` menýusy programmada ýazylmadyk taýýar sesli kitaplary okatmak klipleri edip öwürýär:

1. **Import**: ses (mp3, wav, flac, ogg, opus, m4a, aac…) + tekst (.txt / .pdf ýa-da çaýyr). Ses mono 16 bit WAV edilip `long/bap-NN.wav` bolýar; özgün faýl `sources/audio/` içinde galýar.
2. **Sesi kes**: başdaky tanyşdyryşy / soňdaky mahabaty aýyrýar. Gyrkmazdan öň `long/.orig/<bap>__pre-trim_*.wav` nusgasy alynýar. Klipleri maglumat toplumyna goşulan bölüm gyrkylyp bilinmeýär.
3. **Tekst**: seslendirilmeýän sözbaşyny / sahypa belgisini pozmak üçin.
4. **Deňleşdirme**: adaty MMS_FA akymy. Ynamy pes segmentler sary bellenýär; Deňleşdirme ekranynda gözden geçirilip klip edilýär.
5. **STT eksport**: `exports/stt_<senesi>/` içine 16 kHz WAV-lar, `train.csv`/`val.csv` we **`final_part.csv`** (`audio,text,duration,source`) ýazýar.

## Eksport formatlary

«Maglumat toplumy → Eksport»:

- **Piper**: `exports/piper_<senesi>/wavs/*.wav` (22050 Hz, mono, 16-bit, −20 LUFS, peak ≤ −1 dBFS) + `metadata.csv` (`faýl_ady.wav|tekst`, sözbaşysyz). Diňe OK klipler (isleseňiz Duýdurys hem).
- **STT (wav2vec2)**: `exports/stt_<senesi>/wavs/*.wav` (16 kHz) + `train.csv` / `val.csv` (`path,text`; val bölünişi faýl adynyň hash-y bilen kesgitli).
- **Statistika**: `exports/stats_<senesi>/` içinde `stats.json`, `clips.csv`, `char_coverage.csv` (her Türkmen harpynyň sany).

### Piper okatmaga bermek

```bash
python3 -m piper.train fit \
  --data.voice_name tk-ses \
  --data.csv_path exports/piper_<senesi>/metadata.csv \
  --data.audio_dir exports/piper_<senesi>/wavs \
  --model.sample_rate 22050 \
  --data.espeak_voice <espeak dili> \
  --data.cache_dir cache --data.config_path tk-ses.json
```

espeak-ng-de Türkmen dili ýok bolsa ýakyn dil (meselem `tr`) synap görüň ýa-da piper1-gpl-iň `--data.phoneme_type text` opsiýasyna serediň (harp esasly, fonemasyz).

## Synaglar

Serwersiz: `python backend/tests/test_sentences.py`, `test_long.py`, `test_align_api.py`, `test_bookimport.py`, `test_filelock.py`; MMS_FA modeli bilen: `test_align_pipeline.py <ses.wav> <tekst.txt>`.
Serwer açykka (`./dev.ps1`): `backend/tests/live_*.py`; Edge + galp mikrofon bilen UI synaglary: `ui_record.py`, `ui_export.py`, `ui_long.py`, `ui_e2e.py` (ekran suratlary `shots/` içine ýazylýar).

> Bellik: `live_*` we `ui_*` synaglary 8000 portdaky serwere garşy işleýär we taslama döredip/çalşyp biler; öz hakyky maglumatlaryňyza garşy seresaplylyk bilen ulanyň.

## Dizaýn ýagdaýlary (ösdürmek üçin)

`#/panel?bos=1`, `#/sozlem?durum=review&hil=erbet`, `#/denles?id=<bap>`, `#/toplum?bos=1`, `#/sozlem?pdf=0`, `#/sozlem?mic=0`.
