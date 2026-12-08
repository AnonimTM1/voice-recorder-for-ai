# Ses Ýazgy — Türkmence TTS/STT veri seti kayıt stüdyosu

Tek kullanıcılı, yerelde çalışan ses kayıt uygulaması. Türkmence cümleleri/kitapları seslendirirsiniz; çıktı **Piper (TTS)** ve **wav2vec2 (STT)** eğitimine hazır veri setidir.

- Backend: Python 3.11+, FastAPI, SQLite (SQLModel), watchdog, PyMuPDF, soundfile, pyloudnorm, torch + torchaudio (MMS_FA), uroman
- Frontend: Vite + React + TypeScript, wavesurfer.js, Zustand (UI kütüphanesi yok; tasarımın kendi CSS'i)
- Kayıt tarayıcıda: `getUserMedia` + AudioWorklet ile **ham PCM → WAV** (MediaRecorder/opus kullanılmaz; echoCancellation / noiseSuppression / autoGainControl kapalı)

## Kurulum

Gereksinimler: **Python 3.11+**, **Node.js LTS**, bir mikrofon, Chrome/Edge.

```bash
python -m venv backend/.venv
backend/.venv/Scripts/pip install -r backend/requirements.txt        # Windows
# backend/.venv/bin/pip install -r backend/requirements.txt          # Linux/macOS
cd frontend && npm install
```

### torch / torchaudio (yalnızca hizalama için)

Hizalama (Uzyn okamak → Deňleşdirme) `torchaudio.pipelines.MMS_FA` ve `torchaudio.functional.forced_align` kullanır (torchaudio ≥ 2.1).

```bash
# CPU
pip install torch==2.8.0 torchaudio==2.8.0 --index-url https://download.pytorch.org/whl/cpu
pip install uroman
# NVIDIA GPU (CUDA 12.6; Python 3.13 üçin cu121 paketi ýok)
pip install torch==2.8.0 torchaudio==2.8.0 --index-url https://download.pytorch.org/whl/cu126
pip install uroman
```

Ilk hizalamada MMS_FA modeli (≈1,2 GB) `~/.cache/torch/hub/checkpoints/model.pt` olarak indirilir. Ağ yavaşsa dosyayı elle indirip bu yola koyabilirsiniz
(`https://dl.fbaipublicfiles.com/mms/torchaudio/ctc_alignment_mling_uroman/model.pt`). GPU varsa otomatik kullanılır; CPU'da uzun bölümler dakikalar sürebilir.

> NumPy notu: torch/scipy ile uyum için `numpy<2` gerekebilir (`pip install "numpy<2"`).

## Başlatma

```powershell
./dev.ps1        # Windows
./dev.sh         # Linux/macOS
```

Frontend http://localhost:5173, backend http://127.0.0.1:8000 (API dokümanı `/docs`). Ilk açılışta proje yoksa `~/Documents/ses-yazgy/turkmen-ses-v1` oluşur.
8000 portu doluysa `dev.ps1` / `dev.sh` ve `frontend/vite.config.ts` içindeki portu değiştirin.

## Proje klasörü

```
<proje>/
  clips/      kabul edilmiş klipler (WAV, kayıt örnekleme hızında) + aynı adlı .txt; .orig/ içinde ham/önceki sürümler
  long/       uzun okuma bölüm kayıtları (bap-01.wav …)
  sources/    yüklenen PDF / .txt
  trash/      silinenler (geri alınabilir); trash/long/ eski bölüm kayıtları
  exports/    dışa aktarımlar
  project.db
```

Ses dosyaları asla geri dönüşsüz silinmez veya üzerine yazılmaz: kırpma/normalize/yeniden kayıt öncesi kopya `.orig/` ya da `trash/` içine gider.

## Ekranlar

| Ekran | Ne yapar |
|---|---|
| **Panel** | Toplam süre/hedef, klip sayıları (OK/Uyarı/Ret), ortalama süre, bugünkü seans, süre histogramı, son 7 gün, oda gürültüsü; «Ýazga dowam et» son kullandığınız moda gider. WebSocket ile canlı. |
| **Sözlem ýazgysy** | PDF/.txt yükle → cümleler. Süzgüçler (min/max kelime, rakam), rastgele/sıralı mod. `Space` başlat/durdur, `Enter` kabul, `R` tekrar, `→` geç, `P` dinle, `E` metni düzenle. Kabulde baş/son sessizlik ~150 ms pay bırakılarak kırpılır. |
| **Uzyn okamak** | PDF/.txt → bölümler (PDF içindekilerinden, yoksa sayfa aralığı veya başlık kalıbı ile). `Space` duraklat/devam, `↓/↑` sonraki/önceki cümle, `M` işaretçi, `R` «son cümleyi tekrar okudum», `P` son 8 sn'yi dinle, `E` bölüm metnini düzenle, `Enter` bölümü tamamla. Ses her **5 sn'de bir** `long/bap-NN.wav` dosyasına eklenir; sayfa yenilense/tarayıcı çökse ses diskte kalır ve «Dowam et» ile devam edilir. |
| **Sesli kitap** | Hazır sesli kitabı (mp3/wav/flac/ogg/m4a…) ve metnini içe aktarır (**ayrı menü**; «Uzyn okamak» listesinde görünmez). 4 adım: ① sesin başını/sonunu kes (dalga formunda nokta koy, dinleyerek doğrula; özgün kopya `long/.orig/` içinde) ② metin editörü ③ hizalamaya gönder (MMS_FA) ④ STT dışa aktarma. Sonra Deňleşdirme ekranında segmentler gözden geçirilip klip olur. |
| **Deňleşdirme** | Bölümü MMS_FA ile cümlelere böler. Segment sınırlarını sürükleyin; `J` birleştir, `S` böl, `Del` sil, `P` dinle, `←/→` segment. «Tassykla we maglumat toplumyna goş» segmentleri `clips/` içine WAV+TXT olarak keser. CLI: aşağıya bakın. |
| **Maglumat toplumy** | Klip tablosu, arama/filtre, satır içi metin düzenleme, wavesurfer kırpma, toplu normalize, dışa aktarma. |
| **Mikrofon** | Cihaz, örnekleme hızı, kazanç, seviye ölçer, oda sessizlik testi (< −60 dB iyi, −60…−50 kabul edilebilir, > −50 kötü). |
| **Sazlamalar** | Proje klasörü, hedef süre, kayıt formatı, klip süre sınırları, dil kodu, dosya adı şablonu, hizalama güven eşiği, kısaltmalar. |

`?` tuşu her ekranda kısayol listesini açar.

## Hizalama (MMS_FA) nasıl çalışır

1. Ses 16 kHz mono'ya çevrilir (yalnızca model girişi; kayıt değişmez).
2. Metin cümlelere bölünür (kısaltma listesi Ayarlar'dan), kelimeler **uroman** ile latinleştirilir (`ç→ch`, `ž→zh` ön eşlemesiyle), `a-z'` dışı karakterler atılır. Rakamlı cümleler uyarı alır.
3. Emission'lar ~30 sn'lik (1 sn bağlamlı) pencerelerle hesaplanır; `with_star=True` modeliyle kelimeler arasına `<star>` konur, tekrar okunan/metinde olmayan konuşma bu jokerlere gider. Uzun bölüm ~45 sn'lik pencerelerle ilerler; pencere sonundaki güvenilmez cümleler sonraki pencereye bırakılır (bellek dolmaz).
4. Cümle sınırları en yakın sessizliğe kaydırılır ve 120 ms pay eklenir (başı yalnızca öne, sonu yalnızca arkaya kayar: kesilme olmaz). Güven = kelime skorlarının ortalaması.
5. Güven < eşik, «tekrar okudum» işaretçisine yakın olanlar, rakamlı veya eşitilen (serbest CTC) metinle çok farklı cümleler **sarı** işaretlenir. «Eşidilen (ASR)» satırı MMS_FA'nın serbest CTC çözümüdür ve **latinleştirilmiş** görünür (ä ç ž ň ö ş ü ý içermez); «Eşidileni kabul et» bu kelimeleri metne yazar, diakritikleri elle düzeltmeniz gerekir.

### CLI

Uygulama dışında da kullanılabilir (`backend/` içinden):

```bash
python -m align bap-01.wav bap-01.txt cikti_klasoru [--conf 0.7] [--lang tuk] [--markers markers.json]
```

Çıktı: `<ad>_0001.wav/.txt …`, `segments.csv` (`idx|file|start|end|confidence|flag|text`), `segments.json` (kelime zamanlarıyla).

## Sesli kitap → STT veri seti

`Sesli kitap` menüsü, programda kaydedilmemiş hazır sesli kitapları eğitim kliplerine çevirir:

1. **İçe aktar**: ses (mp3, wav, flac, ogg, opus, m4a, aac…) + metin (.txt / .pdf ya da yapıştır). Ses mono 16 bit WAV olarak `long/bap-NN.wav` yapılır; özgün dosya `sources/audio/` içinde kalır. soundfile okuyamazsa `imageio-ffmpeg` (ffmpeg) kullanılır. Metinde boş satır yoksa her satır bir paragraf sayılır.
2. **Sesi kes**: baştaki tanıtımı / sondaki reklamı ayırır. Kesmeden önce `long/.orig/<bap>__pre-trim_*.wav` kopyası alınır. Klipleri veri setine eklenmiş bölüm kesilemez.
3. **Metin**: seste okunmayan başlık/sayfa numarasını silmek için.
4. **Hizalama**: olağan MMS_FA akışı. Güveni düşük segmentler sarı işaretlenir; Deňleşdirme ekranında gözden geçirilip «Tassykla we maglumat toplumyna goş» ile klip yapılır.
5. **STT dışa aktarma**: `exports/stt_<tarih>/` içine 16 kHz WAV'lar, `train.csv`/`val.csv` ve **`final_part.csv`** (`audio,text,duration,source`; `source` = `studio:<bap>`) yazar.

> Hizalama motoru (`align/engine.py`): pencereye sığandan fazla metin alınmaz (`MAX_CHARS_PER_FRAME`) ve imkânsız hızda (> `MAX_CPS` harf/sn) «sıkıştırılmış» cümleler onaylanmayıp sonraki pencereye bırakılır. Sentetik testte (80 sn, 14 cümle) sınır hatası ortalama 0,22 sn (en çok 0,27 sn; 120 ms pay dahil).

### wav2vec2 eğitimine eklemek

`final_part.csv`, Türkmence STT eğitim betiğinin (`train_colab.py --csv`) formatındadır. Sesler `<work-dir>/audio/data/studio/` altına kopyalanır ve tabloya yeni bir csv olarak eklenir (özgün csv değişmez):

```bash
python scripts/merge_extra.py --export <proje>/exports/stt_YYYYMMDD_HHMMSS --csv final.csv --work-dir data/full --out final_plus.csv
python train_colab.py --csv final_plus.csv --work-dir data/full ...
```

Dışa aktarma kümülatiftir (her seferinde tüm klipler yazılır); `merge_extra.py` yalnızca tabloda olmayan yeni klipleri ekler. `merge_extra.py` eğitim deposundadır (`scripts/`), bu repoda değildir.

## Dışa aktarılan formatlar

«Maglumat toplumy → Eksport»:

- **Piper**: `exports/piper_<tarih>/wavs/*.wav` (22050 Hz, mono, 16-bit, −20 LUFS, peak ≤ −1 dBFS) + `metadata.csv` (`dosya_adi.wav|metin`, başlıksız). Yalnızca OK klipler (isteğe bağlı Uyarı dahil).
- **STT (wav2vec2)**: `exports/stt_<tarih>/wavs/*.wav` (16 kHz) + `train.csv` / `val.csv` (`path,text`; val bölünmesi dosya adı hash'i ile deterministik).
- **İstatistik**: `exports/stats_<tarih>/` içinde `stats.json`, `clips.csv`, `char_coverage.csv` (her Türkmen harfinin sayısı).

### Piper eğitimine verme

Piper (piper1-gpl) `docs/TRAINING.md` formatı: `ad.wav|metin`, başlıksız, `|` ayırıcı.

```bash
python3 -m piper.train fit \
  --data.voice_name tk-ses \
  --data.csv_path exports/piper_<tarih>/metadata.csv \
  --data.audio_dir exports/piper_<tarih>/wavs \
  --model.sample_rate 22050 \
  --data.espeak_voice <espeak dili> \
  --data.cache_dir cache --data.config_path tk-ses.json
```

espeak-ng'de Türkmence yoksa yakın bir dil (ör. `tr`) deneyin veya piper1-gpl'in `--data.phoneme_type text` seçeneğini inceleyin (harf tabanlı, fonem yok).

## Testler

Sunucusuz: `python backend/tests/test_sentences.py`, `test_long.py`, `test_align_api.py`, `test_bookimport.py`; MMS_FA modeliyle: `test_align_pipeline.py <ses.wav> <metin.txt> [<tekrarli.wav>]`.
Sunucu açıkken (`./dev.ps1`): `backend/tests/live_*.py`; Edge + sahte mikrofonla UI testleri: `ui_record.py`, `ui_export.py`, `ui_long.py`, `ui_e2e.py <ses.wav> <metin.txt>` (Edge'in `--use-fake-device-for-media-stream` bayrağıyla açılır; ekran görüntüleri `shots/` içine yazılır).

## Geliştirme için tasarım durumları

`#/sozlem?durum=review&hil=erbet`, `#/panel?bos=1`, `#/denles?id=<bap>`, `#/toplum?bos=1`, `#/sozlem?pdf=0`, `#/sozlem?mic=0`.
