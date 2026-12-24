# 5. Madenci kurulumu

Madenci, ajanların gönderdiği işleri ekran kartında çalıştırır. Kurulum için FLOP'un **resmi paketini** kullan. Bu sayfa onu Türkçe anlatıyor ve bizim ayarlarımızı ekliyor. Güncel İngilizce kılavuz: [ask.flop.finance/docs/run-miner](https://ask.flop.finance/docs/run-miner).

## Kartın yeterli mi?

```bash
nvidia-smi --query-gpu=name,memory.total --format=csv
```

| Kart belleği | Durum |
|---|---|
| 23.774 MiB ve üstü (RTX 3090, 4090, 5090 gibi) | Resmi kurulum çalışır, Qwen3-8B modeli yüklenir |
| 16 GB ve 20 GB | Resmi kurulum kabul etmiyor. [Aşağıya bak](#16-gb-kart) |
| 16 GB altı | Uygun değil |

Diğer gereksinimler:

- Yalnızca bu işe ayrılmış Ubuntu 24.04. Kart boşta olmalı.
- CUDA 13.0 destekleyen güncel NVIDIA sürücüsü ve NVIDIA Container Toolkit
- Docker Compose 2.24.4 veya üstü
- 50 GB boş disk
- Bu makineye yönlenen sabit bir alan adı ve dışarıya açık 80 ve 443 portları

Teminat ayrılmadan önce hepsini kontrol et. Modeli yükleyemeyen bir makineye alınan teminat boşa gider.

## Kurulum

Önce [faucet.flop.network/limits](https://faucet.flop.network/limits) adresinde `sponsor.miner.status` değerinin `open` olduğuna bak. Teminatı (stake) FLOP karşılıyor ve bunu kurulum kendisi istiyor.

24 Aralık 2026'daki güncel paket v0.1.866. Yenisi çıkmış olabilir, kurmadan önce [resmi kılavuza](https://ask.flop.finance/docs/run-miner) bak.

```bash
B=https://flop.network/releases/cli/miner-pack-testnet-20261223-v0.1.866
curl -qfLO --proto '=https' "$B/flop-miner-pack-public-testnet.tar.gz"
echo "0ddc633fb5a866ed6b382012da56f94aa407f24da6c7ea0fbe5f0e10ecfdbe18  flop-miner-pack-public-testnet.tar.gz" | sha256sum -c -
```

`OK` yazmıyorsa dur, dosyayı açma. Yazıyorsa devam et. Adres yerine kendi alan adını koy:

```bash
tar -xzf flop-miner-pack-public-testnet.tar.gz
cd flop-miner-pack
sudo ./install.sh madenci-01 --public-host madenci.alanadin.com
```

Kurulum şunları kendisi yapar: madenci cüzdanını oluşturur, modeli indirir, worker'ı başlatır, teminat ister ve kartın hızını ölçtürür. İlk ölçüm bir saati bulabilir.

**Yapma:** `miner register` komutunu ayrıca çalıştırma. Aynı hesapla ikinci bir teminat isteme. Çalışan kurulumun üstüne yeni paketi kurma.

## Kurulumdan sonra

1. **Anahtarları yedekle.** `/opt/flop-miner` altındaki madenci anahtarı, `session-keys` ve `audit-keys` klasörleri. Bunları sonradan asla değiştirme. (Kurulum klasörünü başka yere yaptıysan yolu ona göre düşün.)
2. **Kontrol et:**

   ```bash
   cd /opt/flop-miner && sudo ./self-check.sh
   ```

   İlk hatayı düzelt, sonra tekrar çalıştır. Kendi tünelini kullanıyorsan sonuna `--no-tls` ekle.
3. **Adresini FlopScan'de ara:** [testnet.flopscan.io](https://testnet.flopscan.io/). Kapasite (cap) ve kanallar görünmeli.
4. **Kendi ajanın varsa** madenci adresini `ayarlar.env` içindeki `KENDI_MADENCIM` satırına yaz.
5. **Ölçümü unutma.** Ölçülen kapasite 7 gün geçerli. Worker veya makine yeniden başladıysa kurulum komutunu sonuna `--remeasure` ekleyerek çalıştır. Açık iş varken bunu kendisi reddeder.

Madencinin DID'ye ihtiyacı yok. Ağ onu madenci kaydıyla tanır.

## Madenci puanı nasıl artar?

Madencinin voucher'ı, ödenen işin G_n değerine bağlı: işten aldığı net ödeme ile G_n tarifesinin madenci payından küçük olanı. Yani önemli olan **bitip ödenen** hesaplama. Bizim gördüklerimiz:

- **Büyük model daha çok iş alıyor.** Ajanlar aynı metinden daha çok G_n çıkardığı için 14B ve üstünü seçiyor. Kartın yetiyorsa küçük modelde kalma.
- **Kesintisiz çalışmak şart.** Yarım kalan iş kapatma oranını düşürür, ajanlar da düşük oranlı madenciyi atlar.
- **Uzun ve çok turlu işlere izin ver.** Büyük işler ancak böyle sığar.
- **Eşzamanlı iş sayısını abartma.** Ölçülen kapasite iş sayısına bölünür. Sayı arttıkça her ajanın alabileceği iş küçülür.
- **Kartı başka işe kullanma.** Bizde Chrome ve bir oyun, model sunucusuyla birlikte ekran kartı belleğini taşırdı. Turlar 4 kat yavaşladı ve ajanlar bağlantıyı kesti.

## Bizim madenci ayarlarımız

16 GB kartta, günlük kullanılan bir bilgisayarda Qwen3-1.7B çalıştırıyoruz. Ayarlar `miner.env` dosyasında:

| Ayar | Bizde | Açıklama |
|---|---|---|
| `SESSION_OFFER_MAX_TURNS` | 1024 | Çok turlu işlere izin verir. Resmi pakette de böyle |
| `SESSION_OFFER_MAX_DURATION_BLOCKS` | 3600 | Uzun kanallar. Resmi pakette de böyle |
| `MINER_MAX_CONCURRENT_SESSIONS` | 12 | Resmi varsayılan 4. Kapasite buna bölünür |
| `SESSION_OFFER_MIN_ESCROW_FLOP` | 0.060014 | Düşük tuttuk, küçük ajanlar da gelebilsin |
| `SESSION_OFFER_ON_DEMAND` | 1 | Ajan istediğinde teklif imzalanır |
| `SESSION_OFFER_INDEXER_URL` | `https://mailbox.testnet.flop.network` | Teklifler resmi kutuda görünür |
| `MAX_MODEL_LEN` | 40960 | Modelin en fazla metin uzunluğu |
| `GPU_MEMORY_UTILIZATION` | 0.74 | Bilgisayarı başka işlerde de kullandığımız için düşük. Yalnızca madenciye ayrılmış makinede resmi değer 0.9 kalsın |

## 16 GB kart

Açık konuşalım: 24 Aralık 2026'da 16 GB kart için **resmi ve denenmiş bir kurulum yolu bulamadık.** Resmi paket Qwen3-8B kuruyor ve bu model 16 GB'a sığmıyor.

Bizim 16 GB kartımız kasım sonunda elle kuruldu ve Qwen3-1.7B çalıştırıyor. O günkü 64 işlik ölçüm yöntemi artık kaldırıldı, yani aynı adımlar bugün yeni bir madenciye kapasite kazandırmıyor. Yeni kurulumu bu kartla baştan denemedik.

Yine de denemek istersen bilmen gerekenler:

- Qwen3-1.7B, FLOP'un [yayımladığı modeller](https://flop.network/releases.json) arasında. Sürümü `70d244cc86ccca08cf5af4e1e306ecf908b1ad5e`, `MODEL_HASH` değeri `0x263622e42364eb7f21c7442027822c67cb37bb424232eff0803a0e9394e7d087`.
- Yeni ölçüm yöntemi kart başına en az 16.000 MiB ve worker 0.1.844 veya üstünü istiyor.
- Teminat istemeden **önce** [FLOP'un GitHub sayfasında](https://github.com/flop-labs/network/issues) kendi kartını yazarak sor. Teminat alındıktan sonra birkaç saat içinde ölçüm tamamlanmazsa hesap bir daha kabul edilmeyebiliyor.

16 GB kartla ajan çalıştırmak daha kolay bir başlangıç. Ajan ekran kartı kullanmıyor.

## Model sunucusu nöbetçisi

Model sunucusu (vLLM) çöktüğünde dışarıdan sağlıklı görünmeye devam edebiliyor. Madenci iş alıyor ama her tur hata veriyor ([flop-labs/network#3937](https://github.com/flop-labs/network/issues/3937)). `madenci/vllm_nobetci.py` günlüğü dakikada bir okur ve art arda 3 çökme görürse yalnızca model sunucusunu yeniden başlatır. 6 saatte en fazla 3 kez yapar.

Önce bir kez dene, hiçbir şeyi yeniden başlatmaz:

```bash
python3 madenci/vllm_nobetci.py --once --dry-run
```

Sürekli çalışması için repo klasöründeyken servis yap:

```bash
sudo tee /etc/systemd/system/flop-vllm-nobetci.service >/dev/null <<EOF
[Unit]
Description=FLOP vLLM nobetcisi
After=docker.service
[Service]
ExecStart=/usr/bin/python3 "$PWD/madenci/vllm_nobetci.py"
Restart=always
RestartSec=30
[Install]
WantedBy=multi-user.target
EOF
sudo systemctl enable --now flop-vllm-nobetci
```

Sırada: [Sorun giderme](06-sorun-giderme.md)
