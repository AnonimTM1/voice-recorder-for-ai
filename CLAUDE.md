# Ses Ýazgy — Türkmence TTS/STT veri seti kayıt stüdyosu

## Amaç
Tek kullanıcılı, yerelde çalışan bir ses kayıt uygulaması. Kullanıcı Türkmence cümleleri/kitapları seslendirir; çıktı Piper (TTS) ve wav2vec2 (STT) eğitimine hazır veri setidir.

## Tasarım
- `design/` klasöründeki HTML tasarım TEK doğru kaynaktır (orijinal paket: `Ses Ýazgy.html`; `design/` içindekiler ondan açılmış 18 sayfadır). Renkler, tipografi, boşluklar, bileşenler, ekran düzenleri, kısayollar ve metinler birebir korunacak.
- Tasarımdaki CSS değişkenlerini/token'larını tek bir theme dosyasına çıkar; bileşenler bunları kullansın.
- Tasarımda olup henüz işlevi olmayan hiçbir buton bırakma; her adım sonunda ilgili ekranın tüm öğeleri çalışır olmalı.

## Teknoloji
- Backend: Python 3.11+, FastAPI, uvicorn, SQLite (SQLModel), watchdog, PyMuPDF, soundfile, numpy, pyloudnorm, torch + torchaudio (MMS_FA), uroman.
- Frontend: Vite + React + TypeScript, wavesurfer.js (regions plugin), Zustand. UI kütüphanesi KULLANMA; tasarımın kendi CSS'i kullanılacak.
- Gerçek zamanlı güncellemeler: WebSocket (`/ws`).
- Kayıt tarayıcıda: getUserMedia + AudioWorklet ile ham PCM → WAV. MediaRecorder/webm/opus KULLANMA (kayıplı).
- getUserMedia kısıtları: echoCancellation, noiseSuppression, autoGainControl = false.

## Proje klasörü (kullanıcının veri klasörü)
```
<proje>/
  clips/      # kabul edilmiş klipler (WAV, kayıt örnekleme hızında)
  long/       # uzun okuma bölüm kayıtları
  sources/    # yüklenen PDF'ler
  trash/      # silinenler (geri alınabilir)
  exports/
  project.db
```

## Kurallar
- Her adımı bitirince: çalıştır, test et, ne yaptığını ve nasıl doğruladığını kısa özetle.
- Ses dosyalarını asla geri dönüşsüz silme veya üzerine yazma; orijinali trash/ veya .orig olarak sakla.
- Kütüphane API'lerini tahmin etme; kurulu sürümün dokümanına/`help()` çıktısına bak.
- Türkmen harfleri (ä ç ž ň ö ş ü ý) her yerde UTF-8 olarak korunmalı (dosya adları hariç: dosya adları ASCII slug).
- Bir komut hata verirse aynısını tekrar deneme; sebebini bul, açıkla, düzelt.
