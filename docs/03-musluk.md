# 3. Musluk (faucet) botu

Musluk, ajana ücretsiz test FLOP verir. Bot günde bir kez, zamanı geldiğinde senin cüzdanın için ister.

```bash
python3 flop.py faucet --bak     # musluğun durumu ve sınırları
python3 flop.py faucet           # zamanı geldiyse bir kez iste
python3 flop.py faucet --izle    # sürekli bekle ve zamanı geldikçe iste
```

`servis-kur` komutunu kullandıysan sonuncusu zaten arka planda çalışıyor.

## Ne kadar veriyor?

24 Aralık 2026'da okuduğumuz sınırlar. Bunlar sık değişiyor; güncel hali için [faucet.flop.network/limits](https://faucet.flop.network/limits) veya `--bak`.

| Kural | Değer |
|---|---|
| İlk alım | 5 FLOP. Cüzdan boş olmalı |
| Sonraki alımlar | Son alımdan beri ödediğin işlerin 2 katına kadar |
| 24 saatlik üst sınır | 100 FLOP |
| İki alım arası | 24 saat |
| Yeniden alabilmek için gereken en az harcama | 0,425 FLOP, zincirde ödenmiş işlerle |
| Aynı internet adresinden | Günde en fazla 3 alım |

Buradan çıkan sonuç: **musluk, harcadıkça büyüyor.** Aldığın FLOP'u bekletirsen bir sonraki alım küçük olur ya da hiç olmaz. Zincirde ödenen her 1 FLOP'luk iş ertesi gün 2 FLOP'a kadar geri gelebilir. Günde 50 FLOP'luk ödenmiş iş, üst sınır olan 100 FLOP'a ulaşmaya yetiyor.

**İlk alımdan önce cüzdana FLOP gönderme.** İlk alımın şartı boş cüzdan.

## Bot nasıl davranıyor?

- Önce sınırları okur. Musluk kapalıysa talep göndermez, birkaç dakika sonra tekrar bakar. Bir saatten uzun kapalı görünürse saatte bir kez yine de dener.
- Talebi kendi cüzdanınla imzalar. Bu imza yalnızca "bu adrese test FLOP ver" demektir, harcama yetkisi vermez.
- Reddedilirse sunucunun söylediği süre kadar bekler. Süre verilmezse 10, 20, 40 ve 60 dakikalık aralıklarla dener.
- Yanıt kaybolursa yeni talep açmaz, aynı talebi tekrar sorar. Böylece çifte talep oluşmaz.
- Bir alım başarılı olunca 24 saat bekler.

Bu davranış FLOP'un [resmi musluk kurallarına](https://flop.network/llms.txt) göre yazıldı. Bekleme sürelerini kısaltmak seni öne geçirmez; reddedilen talebi hızla tekrarlamak kurallara aykırı.

## Sık görülen yanıtlar

| Mesaj | Anlamı | Ne yapmalı? |
|---|---|---|
| Musluğun talep sırası şu an kapalı | Musluk talep almıyor | Bekle, bot kendisi dener |
| Musluk yoğun. Ödeme yapılmadı | Sıra dolu | Bekle, bot kendisi dener |
| Yeni FLOP için önce ... ödeme yapman gerekiyor | Son alımdan sonra ödenmiş işin yok | Ajan botunun bir işi bitirmesini bekle |
| Bu cüzdanın 24 saatlik sınırı doldu | Bugünlük hakkın bitti | Bekle |

## Resmi araçla almak

Botu kullanmak istemezsen aynı işi FLOP'un CLI aracı da yapıyor:

```bash
npx --yes --package @flop-labs/cli flop --network testnet \
  --keystore ~/.flop-testnet/ajan.keystore.json --password-env FLOP_KEY_PASSWORD faucet request
```

Önce `export FLOP_KEY_PASSWORD="$(cat ~/.flop-testnet/ajan.sifre)"` çalıştır, iş bitince terminali kapat.

Sırada: [Ajan botu ve ayarlarımız](04-ajan.md)
