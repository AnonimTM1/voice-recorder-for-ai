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
- [ ] Adım 3 — veri katmanı, kalite analizi (`backend/quality.py`), klasör izleme, peaks, `/audio/{id}`
- [ ] Adım 4 — Cümle Kaydı (PDF, cümle bölücü, filtreler, kayıt akışı)
- [ ] Adım 5 — Veri Seti ekranı ve dışa aktarma (Piper / STT / istatistik)
- [ ] Adım 6 — Uzun Okuma (5 sn'lik parça yükleme, işaretçiler)
- [ ] Adım 7 — MMS_FA ile cümlelere bölme + Hizalama ekranı + CLI (`python -m align`)
- [ ] Adım 8 — Panel/Ayarlar gerçek veri, kısayollar, uçtan uca test, README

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

## Bilinen notlar / kararlar
- Tasarımdaki "mikrofon kesildi" uyarısı "ýarym galan ýazgy ýatyryldy" diyordu; kuralın (kayıt kaybolmasın) gereği kesilen kayıt `trash/recovered_*.wav` olarak saklanıyor ve uyarı metni buna göre değişti.
- Ümsümlik synagy eşikleri tasarımda −55/−45 idi; istek metnine uyularak −60/−50 yapıldı, çubuk oranları ve etiketler güncellendi.
- Sözlem yazgysy, Uzyn okamak, Maglumat toplumy, Deňleşdirme ekranları hâlâ mock veriyle (Adım 3–7'de gerçek veriye bağlanacak). Mikrofon ve Sazlamalar ekranları backend Settings tablosuna bağlı.
- Görsel karşılaştırma: `design/` sayfalarını Edge headless ile çekip uygulamayla piksel farkı alıyorduk (`.tools/shots.py` repoda değil; ihtiyaç olursa yeniden yazılır). Fark %0,3–3.
- Menünün alt kartı tasarımda 960 px'te duruyordu, uygulamada pencere dibine yapışık (bilerek).
