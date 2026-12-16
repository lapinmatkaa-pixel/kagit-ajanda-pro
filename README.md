# Kağıt Ajanda Pro

Offline-first, sıfır sunucu bağımlılıklı, gerçek kağıt defter estetiğine sahip modüler PWA ajanda ve planlayıcı.

## Özellikler
- **3 Defter Teması:** Klasik Fildişi Defter, Noktalı Dot-Grid ve Gece Mürekkebi.
- **Çok Katmanlı Planlama:** Saatlik bloklar ve Top 3 hedefli Günlük Sayfa; 3/5/7/14 günlük Haftalık Bakış; Metin/Çubuk modlu, tek dokunuşta hızlı önizleme popover’lı Aylık Takvim; 12 ayı tek bakışta gösteren 4 kademeli ısı haritalı Yıllık Takvim. Günler, haftalar, aylar ve yıllar arasında dokunmatik kaydırma.
- **Katmanlar & Doğum Günleri (v2.0.0):** Kişisel, İş, Aile, Doğum Günleri ve Tatiller (FI/TR) katmanları için tek dokunuşla açılıp kapanan renkli favori çubuğu; yıllık tekrarlayan, yaş hesaplayan pasta ikonlu doğum günü modülü.
- **Esnek Yineleme (v2.0.0):** Günlük, haftalık (seçili günler), aylık ve yıllık tekrarlayan etkinlik/görev kuralları; seri istisnaları ve sanal tekrar kopyaları.
- **Akıllı Hatırlatıcılar & Paylaşım (v2.0.0):** Günlük sayfada canlı geri sayım, Web Notification API ile hatırlatıcılar ve 10 dk / 1 saat erteleme; telefon + PIN için `tel:` araması, toplantı bağlantısı ve kopyalama rozetleri; Google Takvim / Exchange / Apple Takvim uyumlu `.ics` dışa/içe aktarma ve Web Share API ile paylaşım.
- **Almanak & Hava (v1.2.0):** Tamamen çevrimdışı Finlandiya ve Türkiye almanak motoru (resmî tatiller, bayrak günleri, kültürel/dinî günler ve 2025–2035 Hicri bayram eşlemesi) ile Open-Meteo tabanlı 14 günlük/saatlik hava durumu; günlük, haftalık, aylık görünümlere ve A4/A5 baskıya gömülü, varsayılan konum Lahti. Şehir arama/GPS ve çevrimdışı önbellek desteği.
- **Bullet Journal & Akıllı Görevler:** Durum sembolleri, öncelik etiketleri, ertesi güne tek dokunuşla görev devretme ve anlık arama.
- **Yerel Veri & Baskı:** IndexedDB + localStorage aynası, tam JSON yedekleme/geri yükleme ve A4/A5 `@media print` PDF çıktısı.
- **PWA:** Service Worker v7 (`cache-first` + `network-first` API fallback) ile %100 çevrimdışı çalışma.
