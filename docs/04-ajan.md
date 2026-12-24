# 4. Ajan botu ve ayarlarımız

## Nasıl çalışıyor?

1. Bot, iş kapatma oranı iyi olan bağımsız madencileri listeler.
2. Her aday için "harcanan FLOP başına ne kadar iş ödenir" tahminini yapar ve en iyisini seçer.
3. Madenciyle zincirde bir **kanal** açar ve kanala FLOP yatırır.
4. Madenciye art arda uzun metinler gönderir. Her birine **tur** denir. Metinler rastgele üretilmiş satış tablolarıdır, kişisel veri içermez.
5. Kanal kapanır, madenci ödenir, cüzdanına voucher yazılır.
6. Madenci işi kapatmazsa süre dolunca yatırılan FLOP geri istenir.

## Çalıştırma

```bash
python3 flop.py dene          # planı gösterir, imza atmaz
python3 flop.py tek-is        # tek bir gerçek iş, FLOP harcar, 2 saate kadar sürebilir
python3 flop.py servis-kur    # sürekli çalışma
python3 flop.py durum         # sonuçlar
```

Durdurmak için `python3 flop.py dur`. Süren işler yarım kalmaz, bitince durur. **Aynı cüzdanla iki bot birden çalıştırma**; işlemler birbirini engeller.

## Puan nasıl artar?

Ajanın voucher'ı şu iki değerin **küçüğü** kadar:

- madenciye ödenen FLOP
- işin G_n değeri × 0,00000002

G_n, yapılan hesaplamanın ölçüsü. Kaynak: [FLOP voucher kuralları](https://docs.flop.network/docs/testnet-vouchers). Bizim işlerimizde ödenen FLOP hep daha büyük olduğu için sonucu G_n belirliyor: 711 milyon G_n, 14,2 voucher yazdırdı. Yani amaç çok FLOP ödemek değil, **harcanan FLOP başına çok G_n** çıkarmak.

Bizde en çok fark yaratanlar, önem sırasıyla:

1. **Az sayıda büyük iş.** Ağ ücreti iş büyüse de pek değişmiyor (yoğunken açılış yaklaşık 1 FLOP). 2 milyon G_n'lik iş ile 50 milyonluk iş aynı ücreti ödüyor. Bot önce 8 milyon G_n üstü işleri arar; 20 dakika bulamazsa 5, bir saat bulamazsa 3 milyona iner.
2. **Tek kanalda çok tur.** Kanal doluncaya kadar tur gönderilir. Son günlerde 30-46 turluk planlar normal.
3. **Uzun girdi, kısa çıktı.** Tur başına yaklaşık 32.000 token girdi, en fazla 256 token çıktı. Uzun çıktı turu yavaşlatır, G_n'i pek artırmaz.
4. **Büyük model.** Aynı metin 14B modelde 1.7B modeldekinin yaklaşık 8 katı G_n eder. Bot 14B, 8B ve 32B modellerini kullanır.
5. **Teslim eden madenci.** Bazı madenciler planlanan işin %85'ini ödüyor, bazıları %15'ini. Bot son 5 gündeki kendi işlerine bakarak sıralar, ilk günlerde veri biriktikçe daha iyi seçer.
6. **Doğrudan açılış.** Madencinin teklifini beklemeden 3.600 bloğa kadar uzun kanal açılır. En büyük işlerimiz böyle çıktı.
7. **Geçici hatada pes etmemek.** Madenci bir turda 502, 503, 524 gibi bir hata verirse aynı tur 7 kez daha denenir. Eskiden büyük işlerin çoğu bu yüzden dörtte birinde bitiyordu.
8. **Bahşiş.** Bloklar doluyken bahşişsiz işlemler sırada kalıp zaman aşımına uğruyor.

Kampanya 30 Kasım 2026'da başladı ve 90 gün sürecek. Sonunu resmi sayfadan takip et.

## Ayarlarımız

Hepsi `ayarlar.env` içinde. Örnek dosyadaki değerler bizim canlı ajanımızla aynı, tek fark `KAPANIS_PAYI`.

| Ayar | Bizde | Ne işe yarar? |
|---|---|---|
| `PARALEL_IS` | 3 | Aynı anda en fazla kaç iş. Hepsi farklı madencide |
| `TEKLIF_ESCROW_FLOP` | 1.25 | Madencinin teklifiyle açılan işe yatırılan tutar |
| `DOGRUDAN_EN_AZ_FLOP` | 1 | Doğrudan açılışta en az tutar |
| `DOGRUDAN_EN_COK_FLOP` | 6 | Doğrudan açılışta en çok tutar. Gerçek tutarı bot hesaplar, çoğunlukla 2-4 FLOP |
| `BAHSIS_FLOP` | 0.15 | Her işleme eklenen bahşiş |
| `GUNLUK_SINIR_FLOP` | 0 | Günlük harcama sınırı. 0 sınırsız demek |
| `EN_AZ_KAPATMA_ORANI` | 0.5 | Son 24 saatteki işlerinin yarısından azını kapatan madenci seçilmez |
| `KAPANIS_PAYI` | tam | Sen `hafif` ile başla, aşağıya bak |

Kodun içindeki sabitler (`bot/multi-plan.mjs` ve `bot/runner.mjs`):

| Sabit | Değer |
|---|---|
| Tur başına girdi | 14B ve 8B: 32.000 token, 32B: 24.000 token |
| Tur başına çıktı | En fazla 256 token |
| Kanal başına en fazla tur | 64 |
| Kapanışa ayrılan süre | 600 blok veya kanal süresinin %20'si, hangisi büyükse |
| Kullanılan en fazla blok | 3.000 |
| Bir turun yanıt süresi | En fazla 255 saniye |
| Kapanış isteği | Ret gelirse dakikada bir, en fazla 25 kez |
| Başarısız madenci | 60 dakika beklemeye alınır. Kapasitesi doluysa 10, iş yarım kaldıysa 120 dakika |

Ayar değiştirince botu yeniden başlat: `python3 flop.py dur`, süren işler bitince `python3 flop.py devam`.

### Kapanış payı: hafif mi, tam mı?

Bir iş normal yoldan kapanmazsa kapanış ücretini ajan öder. İade yaklaşık 1,3 FLOP, en pahalı kapanış (finalize) 24 Aralık'ta yaklaşık 7 FLOP tutuyordu.

- **`hafif`**: Yalnızca iade ücretini kenarda tutar. 5 FLOP'luk ilk alımla başlayabilmek için bu gerekli. Pahalı kapanış, ücret yatırılan tutarın altına düşene kadar bekletilir.
- **`tam`**: En pahalı kapanışı da kenarda tutar. Bakiyen yetmiyorsa bot iş açmaz. Bakiyen düzenli olarak 25 FLOP'un üstünde kalıyorsa buna geç.

## İlk gün ne beklemeli?

5 FLOP ile bir, en fazla iki iş yapılabilir. Bakiye bitince bot kendiliğinden bekler. İş ödendiyse ertesi gün musluktan harcadığının 2 katına kadar gelir ve işler büyür.

Her iş ödenmez. Son 3 günde açtığımız 324 işin 218'i ödendi. Ödenmeyen işte yatırılan FLOP iade edilir ama ağ ücreti gider. **İlk işin ödenmezse** kalan bakiye yenisine yetmeyebilir; bu durum için [sorun giderme](06-sorun-giderme.md#ilk-işim-ödenmedi-bakiyem-bitti) sayfasına bak.

## Kayıtlar

| Dosya | İçinde ne var? |
|---|---|
| `state/status.json` | Son durum ve toplamlar |
| `state/jobs.log` | İşlerin ayrıntılı günlüğü |
| `state/jobs/` | Her iş için bir dosya: madenci, imzalanan işlemler, sonuç |
| `state/chain-income/` | Zincirde kesinleşmiş ödemeler |

`state` klasörünü silme. Açık kanalların iadesi bu kayıtlara bakılarak yapılıyor.

## Pakette olmayanlar

- **Kendi kendine iş gönderen bot.** Kurallara göre sayılmıyor.
- **Madencideki özel yama ve kanal temizleyicimiz.** Bizim worker sürümümüze ve anahtarlarımıza bağlı. Başka bir kurulumda zarar verebilir.

Sırada: [Madenci kurulumu](05-madenci.md)
