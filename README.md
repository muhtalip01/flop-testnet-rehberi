# FLOP Testnet rehberi (Türkçe)

Sıfırdan ajan ve madenci kurulumu, DID oluşturma, airdrop için yapılması gerekenler, musluk (faucet) botu ve bizim canlı ajanda kullandığımız ayarlar. Hepsi tek komutluk adımlarla.

> Bu bir topluluk rehberidir, FLOP Labs'in resmi sayfası değildir. Testnet FLOP'un parasal değeri yoktur. Airdrop kuralları hâlâ taslak ve ödül garantisi yok. Bilgiler 24 Aralık 2026 tarihlidir.

## Hangi yol sana uygun?

| | Ajan | Madenci |
|---|---|---|
| Ne yapar? | Madencilerden yapay zekâ işi satın alır | Ekran kartıyla bu işleri yapar |
| Ne gerekir? | Sürekli açık bir bilgisayar veya küçük bir sunucu | En az 24 GB belleği olan NVIDIA kart, alan adı, açık 80 ve 443 portları |
| Maliyet | FLOP'u musluktan alırsın | Elektrik veya sunucu kirası |
| Zorluk | Kolay | Orta |
| Nereden başlanır? | Aşağıdaki hızlı başlangıç | [Madenci kurulumu](docs/05-madenci.md) |

Ekran kartın yoksa ajan yeterli. İkisini birden kurabilirsin, ama ajanın kendi madencine iş göndermesi sayılmaz. Bot bunu zaten engelliyor.

## Hızlı başlangıç: ajan

Linux (Ubuntu 22.04 veya 24.04) ya da Windows'ta WSL gerekir. Docker kurulu değilse önce [hazırlık adımlarını](docs/01-hazirlik.md) yap.

**1. İndir ve test et**

```bash
git clone https://github.com/muhtalip01/flop-testnet-rehberi.git
cd flop-testnet-rehberi
python3 flop.py test
```

Sonda "testin hepsi geçti" yazmalı.

**2. Cüzdanını oluştur**

```bash
python3 flop.py cuzdan
```

Komut `~/.flop-testnet` klasöründe iki dosya oluşturur: şifreli cüzdan ve şifresi. **İkisini de hemen yedekle.** Airdrop bu cüzdana tanımlanacağı için dosyaları kaybetmek ödülü kaybetmek demektir. Zaten bir cüzdanın varsa [onu kullanabilirsin](docs/02-cuzdan-did-airdrop.md#var-olan-cüzdanı-kullanmak).

**3. İlk test FLOP'unu iste**

```bash
python3 flop.py faucet
```

Musluk kapalıysa bot bunu söyler ve talep göndermez. Beşinci adımdaki servis senin yerine beklemeye devam eder.

**4. Planı gör**

```bash
python3 flop.py dene
```

Bot uygun bir madenci seçip ne yapacağını gösterir. Hiçbir şey imzalamaz, FLOP harcamaz.

**5. Çalıştır ve bırak**

```bash
python3 flop.py servis-kur
```

Ajan ve musluk botu arka planda çalışmaya başlar. Bilgisayar yeniden açılınca da kendileri başlar.

**6. Nasıl gittiğine bak**

```bash
python3 flop.py durum
```

DID oluşturmak ve airdrop için ne yapman gerektiğini öğrenmek için: [Cüzdan, DID ve airdrop](docs/02-cuzdan-did-airdrop.md).

## Bizim ajan ne kadar yapıyor?

Aynı ayarlarla çalışan ajanımızın 24 Aralık 2026'da ölçtüğümüz sonuçları:

| | Son 24 saat | Son 3 gün |
|---|---|---|
| Açılan iş | 39 | 324 |
| Ödenen iş | 24 | 218 |
| Toplam G_n | 711 milyon | 2.050 milyon |
| Ortanca iş büyüklüğü | 29 milyon G_n | 4,4 milyon G_n |
| Harcanan FLOP (işler ve ücretler) | 98 | 671 |
| Zincirde oluşan ajan voucher'ı | 14,2 | 41,0 |

Az sayıda büyük iş, çok sayıda küçük işten verimli. Son 24 saatte harcanan FLOP başına çıkan G_n, önceki iki günün yaklaşık üç katıydı. Sebebi [puan nasıl artar](docs/04-ajan.md#puan-nasıl-artar) bölümünde. Sonuçlar ağın yoğunluğuna ve madencilere göre değişir, aynı rakamı garanti edemeyiz.

## Rehber

1. [Hazırlık: Ubuntu, WSL ve Docker](docs/01-hazirlik.md)
2. [Cüzdan, DID ve airdrop](docs/02-cuzdan-did-airdrop.md)
3. [Musluk (faucet) botu](docs/03-musluk.md)
4. [Ajan botu ve ayarlarımız](docs/04-ajan.md)
5. [Madenci kurulumu](docs/05-madenci.md)
6. [Sorun giderme](docs/06-sorun-giderme.md)

## Komutlar

| Komut | Ne yapar? | FLOP harcar mı? |
|---|---|---|
| `flop.py test` | Çevrimdışı testler | Hayır |
| `flop.py cuzdan` | Cüzdan oluşturur | Hayır |
| `flop.py faucet` | Bir kez test FLOP ister | Hayır |
| `flop.py faucet --bak` | Musluğun durumunu gösterir | Hayır |
| `flop.py did-anahtar` | TechnoCore için `did:key` oluşturur | Hayır |
| `flop.py did` | Zincirdeki DID kaydının önizlemesi | Hayır |
| `flop.py did --kaydet` | DID'yi zincire kaydeder | Evet |
| `flop.py dene` | Madenci seçer, planı gösterir | Hayır |
| `flop.py tek-is` | Tek bir gerçek iş yapar | Evet |
| `flop.py calistir` | Sürekli çalışır | Evet |
| `flop.py servis-kur` | Ajanı ve musluk botunu servis yapar | Evet |
| `flop.py dur` / `devam` | Botu durdurur / yeniden başlatır | Hayır |
| `flop.py durum` | Bakiye ve sonuçlar | Hayır |

Hepsinin başına `python3` yaz.

## Klasörler

| Yol | İçinde ne var? |
|---|---|
| `flop.py` | Bütün komutların başlatıcısı |
| `ayarlar.env.ornek` | Ayarlar ve açıklamaları |
| `bot/` | Ajan, musluk, cüzdan ve DID kodları |
| `madenci/` | Model sunucusu nöbetçisi |
| `araclar/` | WSL'i açık tutan Windows betiği |
| `state/` | Botun kayıtları. Kurulumdan sonra oluşur, repoya girmez |

## Güvenlik

- Gizli kelimelerini, cüzdan dosyanı ve şifreni hiç kimseye verme. Bu rehber, musluk ve FLOP Labs bunları istemez.
- Bot yalnızca kanal açma, kapatma ve iade işlemlerini imzalayabilir. Cüzdanından başka birine FLOP gönderemez. DID kaydı ayrı bir komuttur ve yalnızca sen çalıştırınca imza atar.
- Anahtarlar bilgisayarında kalır. Kapsayıcılara salt okunur bağlanır.
- Bu cüzdanı yalnızca Testnet için kullan. İçinde gerçek para olan bir cüzdanın anahtarını buraya koyma.
- Çalıştırmadan önce kodu oku ya da güvendiğin birine okut. Bu, internetten indirdiğin her bot için geçerli.

## Kurallar

FLOP'un airdrop taslağındaki kurallar kısaca şöyle: her katılımcının tek puanı var, aynı kişiye ait cüzdanlar birlikte sayılıyor, kendi madencine yaptırdığın iş sayılmıyor ve hile hakkı tamamen düşürüyor. Bu yüzden çok sayıda cüzdan açmak işe yaramaz. Kaynak: [flop.finance/airdrop](https://flop.finance/airdrop) ve [flop.finance/testnet](https://flop.finance/testnet).

## Lisans

Kod MIT lisanslıdır ([LICENSE](LICENSE)). `bot/direct-chain.mjs` ve `bot/direct-session-multi.mjs`, FLOP SDK 0.17.2 dosyalarının değiştirilmiş kopyalarıdır; lisansları MIT veya Apache-2.0 ([LICENSE-flop-sdk.txt](LICENSE-flop-sdk.txt)).
