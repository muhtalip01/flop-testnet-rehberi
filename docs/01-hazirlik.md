# 1. Hazırlık

Ajan için güçlü bir bilgisayar gerekmez. Botumuz yaklaşık 300 MB bellek kullanıyor; 4 GB bellekli küçük bir sunucu ve 10 GB boş disk yeterli. Önemli olan bilgisayarın sürekli açık kalması.

## Windows kullanıyorsan: WSL kur

PowerShell'i yönetici olarak aç:

```powershell
wsl --install -d Ubuntu-24.04
```

Bilgisayarı yeniden başlat. Başlat menüsünden Ubuntu'yu aç, bir kullanıcı adı ve şifre belirle. Bundan sonraki bütün komutları bu Ubuntu penceresinde çalıştır.

Arka plan servisi için systemd açık olmalı. Kontrol et:

```bash
systemctl is-system-running
```

`running` veya `degraded` yazıyorsa hazır. `offline` yazıyorsa şunu çalıştır:

```bash
printf '[boot]\nsystemd=true\n' | sudo tee -a /etc/wsl.conf
```

Sonra PowerShell'de `wsl --shutdown` yaz ve Ubuntu'yu yeniden aç.

### WSL kendi kendine kapanıyorsa

Windows, açık bir pencere kalmayınca Ubuntu'yu durdurabiliyor. Botlar da durur. Biz bunu gizli bir pencereyi açık tutan küçük bir görevle çözdük. PowerShell'de repo klasöründen çalıştır (yönetici olmasına gerek yok):

```powershell
powershell -ExecutionPolicy Bypass -File araclar\wsl-ayakta-tut.ps1
```

Repo klasörün Ubuntu'nun içindeyse bu dosyayı Windows'ta bir klasöre kopyalayıp oradan çalıştır. Kaldırmak için sonuna `-Kaldir` ekle.

Bilgisayarın uyku moduna geçmediğinden de emin ol: Ayarlar > Sistem > Güç.

## Docker, Git ve Python

```bash
sudo apt update && sudo apt install -y git python3 curl
curl -fsSL https://get.docker.com | sudo sh
sudo usermod -aG docker $USER
```

Son komuttan sonra oturumu kapatıp aç (WSL'de PowerShell'den `wsl --shutdown`, sonra Ubuntu'yu yeniden aç). Kontrol et:

```bash
docker run --rm hello-world
python3 --version
```

Docker bir karşılama yazısı göstermeli, Python 3.10 veya üstü olmalı.

## Repoyu indir

```bash
git clone https://github.com/muhtalip01/flop-testnet-rehberi.git
cd flop-testnet-rehberi
python3 flop.py test
```

İlk çalıştırmada FLOP'un resmi CLI imajı iner (yaklaşık 600 MB). Bot bu imajı değişmez sürüm numarasıyla (digest) kullanır, bilgisayarına başka bir paket kurmaz.

Sırada: [Cüzdan, DID ve airdrop](02-cuzdan-did-airdrop.md)
