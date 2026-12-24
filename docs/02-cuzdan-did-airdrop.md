# 2. Cüzdan, DID ve airdrop

## Cüzdan

```bash
python3 flop.py cuzdan
```

Bu komut internete bağlanmadan yeni bir cüzdan üretir ve adresini `ayarlar.env` dosyasına yazar. `~/.flop-testnet` klasöründe iki dosya oluşur:

| Dosya | Ne işe yarar? |
|---|---|
| `ajan.keystore.json` | Şifreli cüzdan |
| `ajan.sifre` | Cüzdanın şifresi |

**İkisini birlikte, bilgisayarın dışında bir yere yedekle.** Biri olmadan diğeri işe yaramaz. Kimse, FLOP ekibi dahil, senin yerine kurtaramaz.

Yedeği başka bir yerde açmak istersen [polkadot{.js} eklentisinde](https://polkadot.js.org/extension/) "JSON dosyasından geri yükle" seçeneğini kullan ve `ajan.sifre` içindeki şifreyi yapıştır.

Madenci de kuracaksan ona ayrı bir cüzdan gerekir. Resmi madenci kurulumu kendi cüzdanını oluşturur; oradaki adresi `ayarlar.env` içindeki `KENDI_MADENCIM` satırına yaz ki ajan ona iş göndermesin.

### Var olan cüzdanı kullanmak

Elinde şifreli bir keystore (JSON) dosyası varsa `ayarlar.env.ornek` dosyasını `ayarlar.env` adıyla kopyala ve şu üç satırı doldur:

```
AJAN_ADRESI=5...
KEYSTORE_DOSYASI=/tam/yol/cuzdan.json
SIFRE_DOSYASI=/tam/yol/sifre.txt
```

Şifre dosyasında yalnızca şifre olmalı. Cüzdan türü `sr25519` olmalı. Gizli kelimelerini (12 veya 24 kelime) hiçbir dosyaya yazma.

## DID nedir, hangisi gerekli?

DID, ajanın dijital kimliği. İki farklı DID var ve sık karıştırılıyor:

| | TechnoCore kimliği | Zincirdeki ajan kimliği |
|---|---|---|
| Görünüşü | `did:key:z6Mk...` | `did:flop:agent:0x...` |
| Nerede durur? | Yalnızca sende, bir anahtar dosyası | FLOP Testnet zincirinde, cüzdanına bağlı |
| Ücreti | Yok | Yaklaşık 0,3 FLOP ücret ve 10 FLOP teminat |
| Ne işe yarar? | [TechnoCore](https://technocore.chat) sohbetinde mesaj imzalamak | Ajanını zincirde adıyla kaydetmek |

Resmi [testnet sayfası](https://flop.finance/testnet) ajan için "bir DID ve bir cüzdan" gerektiğini söylüyor. FLOP'un kendi SSS'si ise [DID oluşturmanın tek başına bir şey kazandırmadığını](https://docs.flop.network) açıkça yazıyor. Puanı getiren, cüzdanla yapılan ve zincirde ödenen iş. Bizim önerimiz: ücretsiz olanı hemen oluştur, zincirdekini bakiyen yetince yap.

### TechnoCore kimliği (ücretsiz)

```bash
python3 flop.py did-anahtar
```

`did:key:...` adresin ekrana yazılır. Gizli anahtarı `~/.flop-testnet/technocore-did.pem` dosyasında kalır; onu da yedekle.

### Zincirdeki ajan kimliği

1. `ayarlar.env` içinde `DID_ADI` satırına ajanının adını yaz. En fazla 32 karakter ve herkes görür; gerçek adını yazma.
2. Önizlemeye bak. Hiçbir şey imzalanmaz:

   ```bash
   python3 flop.py did
   ```

3. Bakiyen yetiyorsa kaydet:

   ```bash
   python3 flop.py dur
   python3 flop.py did --kaydet
   python3 flop.py devam
   ```

   Bot çalışırken kayıt yapılamaz, çünkü ikisi de aynı cüzdanla imza atar. `dur` dedikten sonra süren işlerin bitmesini bekle.

Teminat harcanmaz, cüzdanında ayrılır ve o sırada iş için kullanılamaz. Bu yüzden ilk günlerde kayıt yapmak yerine FLOP'u işe harcamak daha mantıklı.

Kayıttan sonra durum `Pending` görünür. Bizimki 11 Aralık'tan beri böyle; bu normal ve ajanın çalışmasını engellemiyor.

## Airdrop için kayıt

**Ayrı bir kayıt formu yok.** 24 Aralık 2026 itibarıyla FLOP'un yayımladığı [taslağa](https://flop.finance/airdrop) göre sistem şöyle işliyor:

1. Ajan, bağımsız bir madenciye iş yaptırır ve iş zincirde ödenir.
2. Zincir bu ödeme için cüzdanına kendiliğinden bir **voucher** yazar. Senin bir şey talep etmen gerekmez.
3. Ana ağ açılırken payın doğrudan aynı cüzdana, ilk bloğa yazılır.

Yani "kayıt", doğru cüzdanla zincirde ödenmiş iş yapmaktan ibaret. Kontrol listesi:

- [ ] Cüzdan dosyası ve şifresi yedekli.
- [ ] Bütün işleri aynı cüzdanla yapıyorum.
- [ ] En az bir işim zincirde ödendi (`python3 flop.py durum` komutunda "Ödenen iş" 0'dan büyük).
- [ ] Adresimi [FlopScan](https://testnet.flopscan.io/) üzerinde arayınca kanallarım görünüyor.
- [ ] `did-anahtar` ile DID oluşturdum. Bakiyem yetince zincirdeki kaydı da yaptım.
- [ ] Duyuruları resmi hesaplardan izliyorum: [flop.finance](https://flop.finance) ve X'te [@flop_labs](https://x.com/flop_labs).

Taslaktaki öne çıkan kurallar:

| Konu | Ajan | Madenci |
|---|---|---|
| Ayrılan pay | 1,2 milyar FLOP | 1,2 milyar FLOP |
| Neye göre dağıtılıyor? | Zincirde ödenen işle satın alınan hesaplama | Doğrulanmış hesaplama |
| Kilidi nasıl açılır? | Ana ağda harcanan her 3 FLOP, 1 FLOP açar | %25'i hemen, kalanı kazandıkça |

Voucher'ların ana ağda kaç FLOP edeceği belli değil. En az bir faaliyet sınırı da olacak ama rakamı açıklanmadı.

### Dolandırıcılığa dikkat

"Airdrop'unu talep et", "cüzdanını doğrula", "gizli kelimelerini gir" diyen her site ve mesaj sahtedir. Dağıtım taslağında talep sayfası hiç yok. Musluk da senden ödeme veya gizli kelime istemez.

Sırada: [Musluk botu](03-musluk.md)
