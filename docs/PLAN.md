# Ses Ýazgy — iş planы ve durum

Bu dosya, başka bilgisayarda (ev) kaldığın yerden devam edebilmen için. Kurallar `CLAUDE.md` içinde; tasarım `design/` klasöründe (tek doğru kaynak).

## Evde kurulum
- Python 3.11+ ve Node.js LTS gerekir. (Bu bilgisayarda Node `.tools/` içinde taşınabilir kuruldu; o klasör repoya girmez. Evde normal Node kur.)
- `backend/.venv` repoya girmez: `python -m venv backend/.venv` + `backend/.venv/Scripts/pip install -r backend/requirements.txt`
- `frontend`: `npm install`
- Başlat: `./dev.ps1` (Windows) veya `./dev.sh`. Frontend http://localhost:5173, backend http://127.0.0.1:8000
- İlk açılışta taslama yoksa `~/Documents/ses-yazgy/turkmen-ses-v1` otomatik oluşur (`/api/project/ensure-default`).
- Geliştirme için dizayn durumlarını göstermek: `#/sozlem?durum=review&hil=erbet`, `#/panel?bos=1`, `#/denles?durum=isleyar`, `#/toplum?bos=1`, `#/sozlem?pdf=0`, `#/sozlem?mic=0`.

## Durum
- [x] Adım 1 — iskelet, tasarımın koda aktarılması, proje API'si (mock verili 7 ekran)
- [~] Adım 2 — mikrofon ve kayıt motoru: **kod yazıldı, gerçek mikrofonla DENENMEDİ** (aşağıya bak)
- [x] Adım 3 — veri katmanı, kalite analizi (`backend/quality.py`), klasör izleme, peaks, `/audio/{id}` (Range). Veri Seti ekranı gerçek API'ye bağlı. Doğrulama: `backend/tests/live_check.py` (sunucu açıkken çalıştır; 30 kontrol)
- [x] Adım 4 — Cümle Kaydı (PDF, cümle bölücü, filtreler, kayıt akışı). Testler: `backend/tests/test_sentences.py` (sunucu gerekmez), `live_record.py` (sunucu açık), `ui_record.py` (sunucu + Vite açık; Edge + sahte mikrofon + CDP). Gerçek Türkmence PDF ile 10 cümle kaydı + tutarlılık kontrolü evde yapılmalı
- [x] Adım 5 — Veri Seti detay (wavesurfer + kırpma), toplu normalize, dışa aktarma (Piper / STT / istatistik). Testler: `backend/tests/live_export.py` (sunucu açık), `ui_export.py` (sunucu + Vite açık)
- [x] Adım 6 — Uzun Okuma (PDF/TXT → bölümler, 5 sn'lik parça yükleme, işaretçiler). Testler: `backend/tests/test_long.py` (sunucusuz), `ui_long.py` (sunucu + Vite; sayfa ortasında yenileme)
- [x] Adım 7 — MMS_FA ile cümlelere bölme + Hizalama ekranı + CLI (`python -m align`). Testler: `test_align_pipeline.py` (model gerekir), `test_align_api.py` (modelsiz)
- [x] Adım 8 — Panel/Ayarlar gerçek veri, kısayollar, uçtan uca test (`ui_e2e.py`), README

### Adım 2: evde mutlaka dene (mikrofon takılıyken)
1. `#/mikrofon`: cihaz listesi dolu mu, "Echo / Şuw / AGC" satırları **öçük** mü.
2. Seviye ölçer 30 fps hareket ediyor mu; yüksek sesle −0,5 dBFS üstüne çıkınca CLIP/sayaç artıyor mu.
3. Örnekleme hızı / bit derinliği / kanal değiştir → motor yeniden açılıyor mu.
4. Giriş kazancı + "Awtomatik sazla" (4 sn konuş, RMS ≈ −15 dB hedefi).
5. Ümsümlik synagy (5 sn) → sonuç Panel'deki "Otag fon sesi" rozetinde görünüyor mu. Eşik: < −60 iyi, −60…−50 kabul edilebilir, > −50 kötü.
6. Test kaydı al, dinle. Üretilen WAV'ı Python ile doğrula (soundfile: samplerate, kanal, subtype; işlem yok).
7. Kayıt sırasında USB mikrofonu çıkar: üst barda "Mikrofon birikdirilmedik", o ana kadarki kayıt `trash/recovered_*.wav` olarak kurtarılmalı.
8. Kulaklık monitoring aç/kapa (kulaklık tak, hoparlörde geri besleme yapar).

Mikrofonsuz yapılan doğrulama (Chrome sahte cihazı): 44,1 kHz mono 16 bit, 48 kHz mono 16 bit, 48 kHz stereo 24 bit WAV'lar doğru başlık/süre ile çıktı, `echoCancellation/noiseSuppression/autoGainControl` = false. Sahte cihazın sesi tam ölçekli olduğundan clipping/RMS gerçek kayıtla yeniden doğrulanmalı. `#/__mictest` (yalnızca dev) bu testin sayfasıdır; Chrome'u `--use-fake-device-for-media-stream --use-fake-ui-for-media-stream --autoplay-policy=no-user-gesture-required` ile aç.

## Kalan adımların tam metni

### Adım 3: Veri katmanı, kalite analizi, klasör izleme
1. Kalite analizi modülü (`backend/quality.py`): her WAV için süre, peak dBFS, RMS dBFS, LUFS (pyloudnorm), clipping örnek sayısı, baştaki/sondaki sessizlik süresi. Kurallar Ayarlar'dan gelsin (min/max süre vb.). Sonuç: OK / Uyarı / Reddedildi + sebep listesi (tasarımdaki rozet metinleri).
2. Klip API'si: listele (filtre, arama, sıralama, sayfalama), getir, metin güncelle, durum güncelle, sil (trash/'e taşı), geri al, toplu işlemler.
3. Klasör izleme: watchdog ile `clips/` klasörünü izle. Dışarıdan eklenen/silinen/değiştirilen WAV'ları veritabanıyla senkronize et; aynı ada sahip .txt varsa metni oradan al, yoksa "Metinsiz" durumuna düşür. Değişiklikleri WebSocket ile frontend'e anında gönder.
4. Dalga formu için backend'de peaks (ör. 800 nokta) hesaplayıp önbelleğe al; tabloda mini dalga formu bundan çizilsin.
5. Ses servisi: `/audio/{clip_id}` (Range desteğiyle) — tarayıcıda oynatma ve wavesurfer için.
Doğrulama: `clips/` klasörüne elle birkaç WAV + TXT kopyala, sil ve değiştir; tabloda anında göründüğünü ve kalite rozetlerinin doğru hesaplandığını test et (bilerek clipping'li ve çok kısa test dosyaları üret).

### Adım 4: Cümle Kaydı (PDF'ten cümleler)
1. PDF yükleme: PyMuPDF ile metni çıkar. Sayfa başlığı/altbilgi/sayfa numarası gibi tekrarlanan satırları temizle, satır sonu tirelemelerini birleştir.
2. Türkmence cümle bölücü: `. ! ? …` ile böl; kısaltmaları (ýa-da, b.m. gibi yaygın olanlar listesini config'e koy), tırnak içi konuşmaları ve sayıları doğru ele al. Unicode normalize et (NFC).
3. Filtreler (tasarımdaki gibi): min/max kelime sayısı, rakam içeren cümleleri ele veya işaretle, Latin dışı karakter içerenleri ele. Kaç cümle çıkarıldığı/elendiği gösterilsin.
4. Rastgele / Sıralı mod; kaydedilmiş cümleler tekrar gelmesin. Cümle metni kayıttan önce düzenlenebilir.
5. Kayıt akışı: Space ile başlat/durdur; opsiyonel otomatik durdurma (Ayarlar'daki sessizlik eşiği ve süresi). Kayıt bitince dalga formu, kalite rozetleri ve Kabul et (Enter) / Tekrar kaydet (R) / Atla (→) / Dinle (P).
6. Kabul edilince: baş/son sessizliği ~150 ms pay bırakarak kırp, `clips/` altına ASCII slug adla WAV + aynı adla .txt yaz, veritabanına ekle.
7. Kayıt sırasında odak modu (tasarımdaki gibi diğer her şey solar). Seans sayacı ve bir sonraki cümle önizlemesi çalışsın.
Doğrulama: gerçek bir Türkmence PDF ile 10 cümle kaydet; dosyaların, metinlerin ve veritabanının tutarlı olduğunu kontrol et.

### Adım 5: Veri Seti ekranı ve dışa aktarma
1. Tasarımdaki tabloyu gerçek veriye bağla: oynat, mini dalga formu, satır içi metin düzenleme (kaydedince .txt de güncellenir), süre, ses seviyesi, durum rozeti, işlemler.
2. Arama, durum ve süre filtreleri, sıralama, toplu seçim ve toplu işlemler (sil, durum değiştir, yeniden normalize et).
3. Detay paneli: wavesurfer.js ile büyük dalga formu, başlangıç/bitiş kırpma tutamaçları (regions). Kırpma orijinali `.orig` olarak saklar, geri alınabilir. Kalite metrikleri burada da gösterilsin.
4. Satırdan "Tekrar kaydet": aynı metinle Cümle Kaydı ekranını açar, yeni kayıt eskisinin yerine geçer (eskisi `trash/`'e).
5. Dışa aktar:
   - Piper: `exports/piper_<tarih>/wavs/*.wav` (22050 Hz, mono, 16-bit; loudness normalize) + `metadata.csv` ("dosya_adi|metin"; Piper'ın beklediği formatı piper1-gpl dokümanından doğrula). Yalnızca OK klipler; Uyarı olanları dahil etme seçeneği olsun.
   - STT: 16000 Hz WAV + train/val bölünmüş CSV (path,text).
   - İstatistik raporu: toplam süre, klip sayısı, süre dağılımı, karakter kapsamı (her Türkmen harfinin kaç kez geçtiği).
6. Dışa aktarım ilerlemesi WebSocket ile gösterilsin.
Doğrulama: dışa aktarılan Piper klasörünü Python ile tara; her satırın bir WAV'a karşılık geldiğini, örnekleme hızlarını ve UTF-8'i kontrol et.

### Adım 6: Uzun Okuma ekranı
1. Kaynak: PDF veya düz metin yükle. Bölümleri PDF içindekiler tablosundan (varsa) otomatik çıkar, yoksa kullanıcı sayfa aralığı veya başlık kalıbıyla bölüm tanımlasın. Bölüm metni düzenlenebilir olsun (okunan metin = hizalanacak metin, birebir uyuşmalı).
2. Okuyucu görünümü: paragraf/cümle vurgusu tasarımdaki gibi; kullanıcı ↓ veya Space ile bir sonraki paragrafa geçer (otomatik takip yok). Okunanlar soluk, sıradakiler normal.
3. Bölüm kaydı: uzun kayıt için PCM'i her 5 saniyede bir backend'e parça parça gönder ve `long/<bolum>.wav` dosyasına ekle (tarayıcı çökerse kayıt kaybolmasın). Duraklat/devam, zaman çizelgesinde canlı dalga formu, işaretçi ekleme (M) ve "son cümleyi tekrar okudum" işareti (T); işaretçiler zaman damgasıyla saklansın.
4. Bölüm durumları: kaydedilmedi / kaydedildi / hizalandı. Bir bölüm yeniden kaydedilebilir (eskisi `trash/`'e).
5. "Cümleler arasında ~1 sn durun" ipucu ve kayıt sırasında canlı seviye uyarıları.
6. Kayıt bitince "Hizalamaya gönder" butonu (Adım 7'deki işi başlatır).
Doğrulama: 3–4 dakikalık bir bölüm kaydet, kayıt ortasında sayfayı yenile ve o ana kadarki sesin diskte olduğunu doğrula.

### Adım 7: Cümlelere bölme (MMS_FA ile forced alignment) ve Hizalama ekranı
`backend/align/` modülü: uzun bir bölüm kaydını ve metnini cümle cümle WAV kliplere böler.
1. Ortam: torch + torchaudio kur. Kurulu sürümde `torchaudio.pipelines.MMS_FA` ve `torchaudio.functional.forced_align` var mı kontrol et (import + küçük bir test). Yoksa torch/torchaudio'yu bunların bulunduğu bir sürüme sabitle; o da olmazsa aynı MMS modelini kullanan `ctc-forced-aligner` paketini yedek olarak kullan. Hangi yolu seçtiğini kullanıcıya söyle.
2. Metin hazırlama: bölüm metnini Adım 4'teki cümle bölücüyle cümlelere ayır. Her cümleyi kelimelere böl. MMS_FA sözlüğüne uygun hale getirmek için uroman ile romanize et, küçük harfe çevir, sözlükte olmayan karakterleri temizle. Romanize kelime ile orijinal kelime eşlemesini sakla (kliplere orijinal Türkmence metin yazılacak). Rakam içeren kelimeleri uyarı olarak işaretle.
3. Hizalama: sesi 16 kHz mono'ya çevir. Uzun ses için emission'ları ~30 sn'lik örtüşen pencerelerle hesapla ve birleştir (bellek taşmasın), GPU varsa kullan. Model `with_star=True` ile yüklensin ve kelimeler arasına `<star>` konsun; böylece tekrar okunan veya metinde olmayan konuşmalar yutulabilsin. Çıktı: her kelimenin başlangıç/bitiş zamanı ve güven skoru.
4. Segmentler: cümle başlangıcı = ilk kelimenin başı, bitişi = son kelimenin sonu. Sınırları en yakın sessizlik noktasına kaydır ve 100–150 ms pay ekle. Cümle güven skoru = kelime skorlarının ortalaması. Düşük skorlu (eşik Ayarlar'da) ve kullanıcının "tekrar okudum" işaretçisine yakın segmentleri sarı işaretle.
5. İş kuyruğu: hizalama arka planda job olarak çalışsın, ilerleme yüzdesi WebSocket ile Hizalama ve Uzun Okuma ekranlarına gitsin.
6. Hizalama ekranı (tasarımdaki gibi): tüm bölüm geniş dalga formu, segment sınırları wavesurfer regions ile sürüklenebilir; her segmentin altında cümle metni ve skoru; segment dinle, birleştir, böl, sil, metni düzelt. "Onayla ve veri setine ekle": segmentleri `clips/` altına WAV + TXT olarak kesip veritabanına ekler, kalite analizinden geçirir, bölüm durumunu "hizalandı" yapar.
7. CLI de olsun: `python -m align <ses.wav> <metin.txt> <cikti_klasoru>`, uygulama dışında da kullanılabilsin.
Doğrulama: Adım 6'daki kayıtla çalıştır; rastgele 10 segmenti dinleyip cümle başı/sonunun kesilmediğini kontrol et. Ayrıca bilerek bir cümleyi iki kez okuduğun bir test kaydında sistemin bunu yakalayıp yakalamadığını raporla.

### Adım 8: Panel, Ayarlar, son cilalama
1. Panel: toplam süre / hedef süre ilerlemesi, klip sayıları (OK/Uyarı/Reddedildi), ortalama süre, bugünkü seans, süre histogramı (1–15 sn ideal aralık vurgulu), son 7 gün aktivite, gürültü tabanı sonucu, "Kayda devam et" butonu (son kullanılan moda gider). Hepsi gerçek veriden, WebSocket ile canlı.
2. Ayarlar: proje klasörü, hedef süre, kayıt örnekleme hızı, klip süre sınırları, dil kodu (tk), dosya adlandırma şablonu, hizalama güven eşiği, kısaltma listesi. Değişiklikler anında uygulansın.
3. Tasarımdaki tüm boş durumlar, hata durumları ve toast'lar gerçek olaylara bağlansın.
4. Tasarımdaki tüm klavye kısayolları her ekranda çalışsın; "?" ile kısayol listesi açılsın.
5. Uçtan uca test: yeni proje → mikrofon testi → 5 cümle kaydı → kısa bir uzun okuma → hizalama → onay → Piper dışa aktarımı. Bulduğun hataları düzelt.
6. README.md: kurulum (Python ve Node gereksinimleri, torch CPU/GPU kurulumu), başlatma, her ekranın kullanımı, dışa aktarılan formatlar ve dışa aktarılan Piper klasörünün eğitim pipeline'ına nasıl verileceği.
7. Son olarak tasarımla tüm ekranları bir kez daha karşılaştır ve kalan görsel farkları düzelt.

## Adım 3 notları
- Klip durumu: `status_override` (elle) > Tekstsiz (txt yok) > otomatik kalite. Kalite sebepleri `reasons` (JSON) içinde; rozet metinleri tasarımdan.
- Eşikler: klipping ≥ −0,5 dBFS; RMS < −24 uyarı, < −40 ret; baş/son ümsümlik < 0,1 sn uyarı; fon sesi > −45 dB uyarı; süre < 0,3 sn ret, < min veya > max uyarı.
- Silinen klipler `trash/clips/<ad>__<zaman>.wav|txt`; `POST /api/clips/{id}/restore` ile geri gelir. Dışarıdan silinen dosya DB'den kalkar (geri alınamaz, dosya zaten yok).
- DB'ye yeni sütun eklenince `db.migrate()` mevcut projeleri otomatik ALTER TABLE ile günceller.
- "Täzeden normalizasiýa et" şimdilik yalnızca yeniden kalite analizi yapar; gerçek loudness normalize Adım 5'te (orijinal `.orig` korunarak).
- Veri Seti detay panelindeki kırpma tutamaçları şimdilik baş/son sessizliği gösterir; sürüklenebilir wavesurfer regions Adım 5'te.

## Adım 4 notları
- Akış: PDF/.txt yükle (`POST /api/sources`) → cümleler DB'ye; `GET /api/sentences/pick` sıradaki 2 cümleyi verir (random/seq, kaydedilenler ve geçilenler gelmez); kayıt bitince `POST /api/record/analyze` (kırpma + kalite önizlemesi), `Enter` ile `POST /api/record/accept` (kırpılmış WAV + `.txt` `clips/`'e, kırpılmamış orijinal `clips/.orig/<ad>.wav`).
- Kırpma: eşik −50 dBFS (oda gürültülüyse fon+10 dB, en fazla −35); baş/son ~150 ms pay bırakılır. Fon sesi kalite ölçümü kırpılmamış orijinalden alınır (`noise_ref`).
- «Täzeden ýaz» (Veri Seti satırı → `#/sozlem?tekrar=<id>`): yeni kayıt aynı dosya adını alır, eskisi `trash/clips/`'e gider (satırı DB'de yeniden adlandırılır).
- Otomatik durdurma: konuşma görüldükten sonra `silence_hold_s` kadar `silence_threshold_db` altı sessizlik. Sahte mikrofonla test edildi; gerçek konuşmada eşiği Mikrofon ekranından ayarla.
- Seans sayacı localStorage'da, 45 dk hareketsizlikte sıfırlanır. Üst bardaki «Jemi ýazgy» ve «Seans» artık gerçek.
- Süzgüçler Ayarlar tablosunda (`filter_*`, `sentence_mode`). Sözlem ekranının mock durum çubuğu kaldırıldı (artık gerçek durumlar var).
- PDF çıkarma notu: PyMuPDF satır sonu tireleri U+00AD olarak verebilir ve NBSP kullanır; ikisi de `sentences.py` içinde ele alınır.

## Adım 5 notları
- Piper formatı piper1-gpl `docs/TRAINING.md`'den doğrulandı: `ad.wav|metin`, başlıksız, `|` ayırıcı; `--data.audio_dir` = `wavs/`, `--data.csv_path` = `metadata.csv`, `--model.sample_rate 22050`. Metindeki `|` işareti `,` yapılır. Dışa aktarılan klasörle eğitim: `python3 -m piper.train fit --data.voice_name <ad> --data.csv_path <klasör>/metadata.csv --data.audio_dir <klasör>/wavs --model.sample_rate 22050 --data.espeak_voice <espeak dili> --data.cache_dir ... --data.config_path ...` (espeak-ng'de Türkmence sesi yoksa `--data.phoneme_type text` seçeneğini incele; bu README'ye Adım 8'de yazılacak).
- Dışa aktarma: yalnızca tekstli OK klipler (isteğe bağlı Uyarı); mono → soxr VHQ resample → −20 LUFS hedefli normalize (peak ≤ −1 dBFS) → 16-bit PCM. STT: `train.csv` / `val.csv` (`path,text`, path `wavs/...`), val bölünmesi dosya adı hash'i ile deterministik. İstatistik: `stats.json`, `clips.csv`, `char_coverage.csv`. Klasör adı aynı saniyede çakışırsa `-2`, `-3` eklenir.
- Kırpma: sürüklenebilir wavesurfer regions; her kırpma/normalize öncesi kopya `clips/.orig/<ad>__pre-trim_*.wav` / `pre-norm_*`; `.orig/<ad>.wav` en eski/ham kayıt, «Asyl nusga» onu geri getirir (bir önceki hâl de `pre-revert` olarak yedeklenir).
- Port notu: bu bilgisayarda 8000'i başka bir uygulama (TmBiz) 0.0.0.0'da tutuyordu; benim sunucum 127.0.0.1:8000'e bağlanınca çalıştı. Evde çakışma olursa `dev.ps1` ve `vite.config.ts` içindeki portu değiştir.
- «Täzeden normalizasiýa et» artık gerçek normalizasyon yapar (−20 LUFS); eski «yeniden analiz» bulk action'ı `reanalyze` olarak API'de duruyor.

## Adım 6 notları
- Çeşme `Source.role = "long"`; Sözlem ýazgysynyň aktiw çeşmesi yalnız `role = "sentences"` olanlardan alınır. PDF içindekiler (TOC) varsa baplar otomatik; yoksa «Baplary kesgitle»: sahypa aralygy (`1-12 Giriş; 13-30 I bap`), başlık kalıbı (regex) veya tutuş dosya. Yazılmış baplar yeniden tanımlamada korunur.
- Ses diske her 5 sn'de `POST /api/long/{id}/chunk?offset=<kadr>` ile eklenir; WAV başlığı her parçadan sonra güncellenir (dosya her an okunur). `offset` ile tekrar gönderim güvenlidir. Sayfa yenilense «Ýarym galan ýazgy» olarak kalır, «Dowam et» ile devam edilir; «Täzeden ýaz» eski dosyayı `trash/long/` içine taşır.
- Tasarım ile plan çakışması: plan «↓ veya Space bir sonraki paragrafa» diyor, tasarım `Space = dowam / sakla`. Tasarım esas alındı: **Space** duraklat/devam, **↓/↑** cümle (paragraf sonunda sonraki paragraf).
- Kayıt denetleyicisi `frontend/src/lib/longRec.ts` ekrandan bağımsızdır (başka ekrana geçince kayıt kesilmez); mikrofon kesilirse kayıt duraklar, disktekiler korunur.
- Bu bilgisayarda Starlette 0.38 `FileResponse` için Range desteklemiyordu: `clips.wav_response` kendi Range (206) yanıtını verir; `/audio/{id}` ve `/audio/long/{id}` bunu kullanır.

## Adım 7 notları
- Yol: `torchaudio.pipelines.MMS_FA` + `torchaudio.functional.forced_align` (torchaudio 2.5.1'de var; yedek `ctc-forced-aligner` gerekmedi). `get_model(with_star=True)`; model `~/.cache/torch/hub/checkpoints/model.pt` (1,26 GB; dl.fbaipublicfiles.com yavaşsa Range ile paralel indirilebilir).
- Uzun bölüm: emission 30 sn pencerelerle (1 sn bağlam); hizalama 45 sn pencerelerle ilerler, pencere sonunda 6 sn içinde biten cümleler sonraki pencereye bırakılır. Sözler arasına `<star>`.
- «Eşidilen (ASR)» = MMS_FA'nın serbest CTC çözümü, **latinleştirilmiş** (a-z'). Gerçek ASR modeli eklenmedi. «Eşidileni kabul et» uyuşmayan kelimeleri bu latin biçimiyle metne yazar, diakritikleri elle düzeltmek gerekir (uyarı gösterilir).
- Segment sınır sürükleme **özel pointer-event tutamaçlarıyla** yapıldı (tasarımdaki hücre düzenini birebir korumak için); wavesurfer regions yalnızca Veri Seti kırpma ekranında kullanılıyor.
- uroman Türkmen `ç`'yi `s` yapıyordu; ön eşleme `ç→ch`, `ž→zh` (`align/textprep.py`).
- Doğrulama: SAPI ile üretilen İngilizce 8 cümlelik ses (arası 1,1 sn sessizlik): 8/8 segment, ynam ≈ 0,97, GPU'da 8,6 sn; bir cümlenin iki kez okunduğu ses: yine 8 segment (tekrar star ile yutuldu). **Gerçek Türkmence kayıtla 10 segment dinleme ve kesilme kontrolü evde yapılmalı.**
- Backend sunucusu yeniden başlarsa «çalışıyor» görünen işler `error` olur (`aligning.reset_stale`).

## Adım 8 notları
- Panel `/api/stats/panel` ile gerçek veri (WebSocket olaylarıyla yenilenir). `last_mode` ayarı «Ýazga dowam et» düğmesini son kullanılan moda gönderir.
- Ayarlar: proje klasörü değiştirme (aç/oluştur), dil kodu, hizalama güven eşiği, kısaltma listesi eklendi (tasarımdaki satır stilinde).
- Önceki adımlardan kalan hatalar düzeltildi: `records._next_filename` ikinci kayıttan itibaren çöküyordu (`for (fn,) in ...`); `ClipService.sync_wav` watchdog ile API arasında yarışıyordu (UNIQUE hatası) → kilit eklendi; `App.tsx` kısayol listesi bozuk (mojibake) idi.
- Uçtan uca test `backend/tests/ui_e2e.py <ses.wav> <metin.txt>`: Edge `--use-file-for-fake-audio-capture` ile gerçek (SAPI) ses verilir.

## Bilinen notlar / kararlar
- Tasarımdaki "mikrofon kesildi" uyarısı "ýarym galan ýazgy ýatyryldy" diyordu; kuralın (kayıt kaybolmasın) gereği kesilen kayıt `trash/recovered_*.wav` olarak saklanıyor ve uyarı metni buna göre değişti.
- Ümsümlik synagy eşikleri tasarımda −55/−45 idi; istek metnine uyularak −60/−50 yapıldı, çubuk oranları ve etiketler güncellendi.
- Tüm ekranlar gerçek veriye bağlı (mock veri kalmadı; `frontend/src/mock/data.ts` artık kullanılmıyor).
- Görsel karşılaştırma: `design/` sayfalarını Edge headless ile çekip uygulamayla piksel farkı alıyorduk (`.tools/shots.py` repoda değil; ihtiyaç olursa yeniden yazılır). Fark %0,3–3.
- Menünün alt kartı tasarımda 960 px'te duruyordu, uygulamada pencere dibine yapışık (bilerek).


## Gürültü azaltmak (Temizle) — sonradan eklendi
- Kayıt anında işlem YOK (ham PCM kuralı). Veri Seti detay panelinde: güç (Hafif/Orta), 75 Hz yüksek geçiren süzgeç, 50/60 Hz uğultu çentiği; «Barla (A/B)» orijinal ve arıtılmış sesi dinletir ve fon sesi öncesi/sonrası dB gösterir; «Ulan» klibi arıtır (önceki hâl `clips/.orig/<ad>__pre-denoise_*.wav`; «Asyl nusga» en eski orijinale döner). Toplu seçimde «Gürültüni azalt» (Hafif, 75 Hz). Dışa aktarma diyaloğunda «Gürültüni azalt» (Ýok/Hafif/Orta; yalnızca çıktı kopyası, `clips/` değişmez).
- Algoritma: `backend/audioops.py` `denoise()` — scipy Butterworth high-pass + notch, `noisereduce` (stationary spectral gating, gürültü profili klibin en sessiz %20'sinden), konuşma RMS'i korunur, peak ≤ 0,99. Kalite analizi fon sesini `min(dosya, .orig)` ile ölçer.
- Testler: `backend/tests/test_denoise.py` (sunucusuz; sentetik sinyalde SNR +9…10 dB, konuşma seviyesi ±0,3 dB), `live_denoise.py` (sunucu), `ui_denoise.py` (sunucu + Vite). ÖNEMLİ: bunlar sentetik gürültüyle; gerçek DJI Mic Mini kaydında A/B dinleyip «Hafif» ile başla. Klipping temizlenemez (kaynakta gain'i düşür).
- Bağımlılıklar: `noisereduce`, `scipy` (requirements.txt'e eklendi; evde `pip install -r backend/requirements.txt`).
