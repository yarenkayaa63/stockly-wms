# Stockly – Warehouse Management System (WMS)

Stockly, lojistik firmalarının ve dağıtım merkezlerinin depo operasyonlarını uçtan uca yönetebilmesi için geliştirilmiş modern, kurumsal bir **Depo ve Stok Yönetim Sistemidir (WMS)**.

---

## Temel Özellikler

- **Dashboard (`index.html`)**
  - Toplam ürün çeşidi, toplam stok miktarı ve toplam envanter değeri (₺)
  - Kritik stok ve tükenen ürün uyarıları
  - Depo bazlı doluluk oranları
  - Bugünkü stok giriş ve çıkış özetleri
  - Chart.js ile son 7 günlük giriş/çıkış trendi, kategori ve depo bazlı stok değer grafikleri
  - En son gerçekleşen stok operasyonları

- **Ürün Yönetimi (`products.html`)**
  - Ürün kartı ekleme, düzenleme ve silme (aktif stoğu bulunan ürünlerin silinmesi engellenir)
  - Benzersiz SKU ve EAN-13 barkod doğrulaması (mükerrer kayıt engeli + otomatik barkod üretici)
  - Kategori, ölçü birimi, birim fiyat, minimum stok seviyesi ve açıklama tanımları
  - Ürün bazında tüm depo ve raf lokasyonlarındaki stok dağılımı detayı
  - Arama, kategori, stok durumu ve depo bazlı filtreleme

- **Depo Yönetimi (`warehouses.html`)**
  - Çoklu depo tanımlama, düzenleme, kapasite ve durum (`Aktif` / `Bakımda`) yönetimi
  - Her depo için koridor, raf ve kat/göz bazlı lokasyon tanımlama
  - Depo bazlı doluluk yüzdesi ve ürün/raf stok listesi görüntüleme

- **Stok Operasyonları (`operations.html`)**
  - **Mal Kabul (`inbound`)**: Depo kapasite kontrolü ile raf bazlı stok girişi
  - **Stok Çıkışı (`outbound`)**: Negatif stok engelli sevkiyat ve sarf çıkışı
  - **Depolar Arası Transfer (`transfer`)**: Kaynaktan düşüm, hedefe ekleme ve hedef kapasite kontrolü
  - **Stok Sayımı (`count`)**: Fiziksel sayım sonucuna göre fark hesaplama ve otomatik dengeleme
  - **Stok Düzeltme (`adjustment`)**: Artı (`+`) ve eksi (`-`) yönde kontrollü stok düzeltmesi
  - Otomatik benzersiz işlem numarası (`OP-YYYY-XXXX`), barkod/SKU hızlı seçimi ve işlem öncesi canlı stok/kapasite önizlemesi

- **Stok Hareketleri (`movements.html`)**
  - Tüm operasyonların tarih, operatör, belge no, önceki/sonraki stok bilgisiyle denetim geçmişi
  - Arama, hareket türü, depo, kullanıcı ve tarih aralığı filtreleme
  - Excel uyumlu CSV dışa aktarma

- **Raporlama (`reports.html`)**
  - Depo Bazlı Stok Raporu
  - Ürün Bazlı Stok Raporu
  - Kritik Stok Raporu (eksik miktar ve tahmini ikmal maliyeti dahil)
  - Stok Hareket Raporu
  - Tarih aralığı filtreleme (`Bugün`, `Son 7 Gün`, `Son 30 Gün`, `Tümü`)
  - UTF-8 BOM destekli, Excel uyumlu CSV dışa aktarma ve yazdırma görünümü

---

## İş Mantığı Kuralları

1. **Tek Ürün Kartı – Çoklu Depo/Lokasyon Stoğu**: Aynı ürün farklı depolarda ve raflarda bulunduğunda yeni ürün kartı açılmaz; bakiye `(productId, warehouseId, locationId)` bazında takip edilir.
2. **Mükerrer SKU/Barkod Engeli**: Aynı SKU veya aynı barkod ile ikinci bir ürün oluşturulamaz.
3. **Negatif Stok Koruması**: Stok çıkışı, transfer veya eksi yönlü düzeltmelerde mevcut raf bakiyesinden fazla düşüm yapılamaz.
4. **Hareket – Envanter Tutarlılığı**: İlk açılış demo verileri dahil tüm stok bakiyeleri operasyon motoru (`applyOperationToState`) üzerinden hesaplanır ve her işlem hareket geçmişine kaydedilir.
5. **Kalıcı Veri (`LocalStorage`)**: Tüm veriler tarayıcının `localStorage` alanında (`stockly_wms_db_v1`) saklanır. `js/data.js` katmanı ileride bir REST API / backend entegrasyonuna uyarlanabilecek şekilde ayrıştırılmıştır.

---

## Klasör Yapısı

```text
stockly/
├── index.html          # Dashboard
├── products.html       # Ürün Yönetimi
├── warehouses.html     # Depo Yönetimi
├── operations.html     # Stok Operasyonları
├── movements.html      # Stok Hareketleri
├── reports.html        # Raporlama
├── css/
│   └── style.css       # Kurumsal tasarım sistemi (kırık beyaz, antrasit, koyu yeşil)
├── js/
│   ├── data.js         # Veri katmanı, demo seed verileri ve stok motoru
│   ├── app.js          # Ortak sidebar, topbar, global arama, toast & CSV yardımcıları
│   ├── dashboard.js    # Dashboard KPI ve Chart.js grafikleri
│   ├── products.js     # Ürün CRUD, arama/filtreleme ve dağılım modalı
│   ├── warehouses.js   # Depo, raf/lokasyon ve depo stok listesi
│   ├── operations.js   # 5 operasyon modu ve canlı bakiye önizlemesi
│   ├── movements.js    # Hareket geçmişi filtreleme ve CSV aktarımı
│   └── reports.js      # 4 kurumsal rapor ve tarih aralıklı dışa aktarım
└── README.md
```

---

## Çalıştırma

Herhangi bir derleme veya sunucu kurulumu gerektirmez. `index.html` dosyasını doğrudan modern bir tarayıcıda açarak veya yerel bir statik sunucu (`npx serve .` / `python -m http.server`) üzerinden çalıştırarak kullanabilirsiniz.
