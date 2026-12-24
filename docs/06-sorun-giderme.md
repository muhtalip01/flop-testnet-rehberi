# 6. Sorun giderme

Önce her zaman buna bak:

```bash
python3 flop.py durum
tail -n 20 state/flop-ajan.log
tail -n 20 state/flop-musluk.log
```

## Kurulum

| Belirti | Çözüm |
|---|---|
| `permission denied ... docker.sock` | `sudo usermod -aG docker $USER` çalıştır, oturumu kapatıp aç |
| `ayarlar.env içinde AJAN_ADRESI boş` | `python3 flop.py cuzdan` çalıştır |
| Servis kurulurken systemd hatası | WSL'de systemd kapalı. [Hazırlık](01-hazirlik.md) sayfasındaki `wsl.conf` adımını yap |
| Pencereyi kapatınca bot duruyor (WSL) | [WSL'i ayakta tutan görevi](01-hazirlik.md#wsl-kendi-kendine-kapanıyorsa) kur |

## Ajan

| Durum mesajı | Anlamı ve çözümü |
|---|---|
| yeni iş için bakiye yetmiyor | Musluktan yeni FLOP gelmesi gerekiyor. Bot iadeleri takip etmeye devam eder |
| bakiye yalnızca süren işlere yetiyor | Normal. Süren iş bitince devam eder |
| şu an uygun boş madenci yok | Normal. Bot yaklaşık dakikada bir yeniden arar |
| önceki işlemin kesinleşmesi bekleniyor | Birkaç dakika sürebilir. Aynı cüzdanla başka bir bot veya program çalışıyorsa kapat |
| ağ güncellenmiş, botun güncellenmesi gerekiyor | FLOP yeni sürüme geçmiş. Bot güvenlik için durur. `git pull` ile yeni sürüm var mı bak. Desteklenen sürüm numarasını elle eklemeden önce `computeChannel` çağrılarının değişmediğinden emin ol |
| RPC yanıt vermedi | `ayarlar.env` içinde `RPC=wss://testnet.flop.network` yap ve botu yeniden başlat |

### "Teklif kullanılmış", "kapasite dolu", 500, 503 hataları görüyorum

Bunlar madenci kaynaklı ve normal. Bot o madenciyi bir süre bekletip başkasına geçer. Bunlara bakarak ayarları sürekli değiştirme.

### İlk işim ödenmedi, bakiyem bitti

Bu, 5 FLOP ile başlayan cüzdanlarda ağ yoğunken sık görülüyor:

- Kanal hâlâ açıksa süresi dolunca bot iadeyi takip eder. `KAPANIS_PAYI=hafif` iken, iade ücreti geri gelecek tutardan pahalıysa ücretin düşmesini bekler. Botu açık bırak.
- Musluk, son alımdan beri en az 0,425 FLOP'luk **ödenmiş** iş ister. Ödenmiş işin yoksa yeni FLOP vermez.
- İkisi de olmuyorsa FLOP'un GitHub sayfasında [erişim talebi](https://github.com/flop-labs/network/issues/new?template=access.yml) açabilirsin. Yalnızca cüzdanının açık adresini ve durumu yaz; dosya, şifre veya gizli kelime ekleme.

Bunu çözmek için ikinci bir cüzdan açma. Aynı kişiye ait cüzdanlar tek puan sayılıyor.

### Voucher'ım nerede?

Cüzdanındaki FLOP bakiyesinde görünmez, ayrı bir kayıttır. `python3 flop.py durum` komutundaki "ajan voucher'ı" satırı, zincirde kesinleşmiş ödemelerden okunur. [FlopScan](https://testnet.flopscan.io/) üzerinde adresini aratarak da bakabilirsin.

## Musluk

[Musluk sayfasındaki tabloya](03-musluk.md#sık-görülen-yanıtlar) bak. Musluk bazen saatlerce kapalı kalıyor. Botu açık bırakmak yeterli.

## Güncelleme

```bash
python3 flop.py dur        # süren işlerin bitmesini bekle
git pull
python3 flop.py test
python3 flop.py devam
```

`ayarlar.env`, `state` ve cüzdan dosyaların güncellemeden etkilenmez.

## Kaldırma

Önce açık kanalların kapanmasını bekle (`python3 flop.py durum` içinde süren iş kalmamalı). Sonra servisleri kapat:

```bash
systemctl --user disable --now flop-ajan flop-musluk
```

Root kullanıcısıyla kurduysan `--user` yazma. `~/.flop-testnet` klasörünü **silme**; airdrop bu cüzdana tanımlanacak.
