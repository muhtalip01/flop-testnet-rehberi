#!/usr/bin/env python3
"""FLOP Testnet ajan paketi. Linux veya WSL, Python 3.10+ ve Docker gerekir.

Kurulum
  python3 flop.py cuzdan          ajan cüzdanı oluşturur, adresini ayarlar.env dosyasına yazar
  python3 flop.py cuzdan madenci  madenci için ayrı bir cüzdan oluşturur
  python3 flop.py test            çevrimdışı testler (anahtar ve internet kullanmaz)
  python3 flop.py durum           bakiye, gereken bakiye ve yapılan işler

Musluk (faucet) ve kimlik (DID)
  python3 flop.py faucet          zamanı geldiyse bir kez test FLOP ister
  python3 flop.py faucet --bak    musluğun sınırlarını gösterir, talep göndermez
  python3 flop.py faucet --izle   sürekli çalışır, zamanı geldikçe ister
  python3 flop.py did-anahtar     TechnoCore için did:key oluşturur (ücretsiz, internetsiz)
  python3 flop.py did             zincirdeki DID kaydının önizlemesi, imza atmaz
  python3 flop.py did --kaydet    zincirde DID kaydı yapar (teminat ayrılır, ücret harcanır)

Ajan botu
  python3 flop.py dene            madenci seçip planı gösterir, imza atmaz
  python3 flop.py tek-is          tek bir gerçek iş yapar (FLOP harcar)
  python3 flop.py calistir        sürekli çalışır
  python3 flop.py servis-kur      ajanı ve musluk botunu arka plan servisi yapar
  python3 flop.py dur             yeni iş açmayı bırakır, süren işler bitince durur
  python3 flop.py devam           durdurulan botu yeniden başlatır
"""
import datetime, fcntl, json, os, pathlib, re, signal, subprocess, sys, time

ROOT = pathlib.Path(__file__).resolve().parent
STATE = ROOT / 'state'
SETTINGS = ROOT / 'ayarlar.env'
SECRETS = pathlib.Path.home() / '.flop-testnet'
IMAGE = 'ghcr.io/flop-labs/flop-core/cli:v0.1.825@sha256:00c992e7448a339014a51ce3c9c0be72fef39abb4f17406247802679a4563aa5'
JOB, FAUCET = 'flop-ajan-is', 'flop-ajan-musluk'
# Kapsayıcıya yalnızca bu ayarlar geçer. Anahtar dosyaları ortam değişkeni olarak hiç verilmez.
PASSED = ('AJAN_ADRESI', 'KENDI_MADENCIM', 'RPC', 'GUNLUK_SINIR_FLOP', 'PARALEL_IS', 'TEKLIF_ESCROW_FLOP', 'DOGRUDAN_EN_AZ_FLOP',
          'DOGRUDAN_EN_COK_FLOP', 'BAHSIS_FLOP', 'KAPANIS_PAYI', 'EN_AZ_KAPATMA_ORANI', 'DID_ADI', 'DID_TEMINAT_FLOP')
ADDRESS = re.compile(r'5[1-9A-HJ-NP-Za-km-z]{47}')
UNITS = {'flop-ajan': 'calistir', 'flop-musluk': 'faucet --izle'}


def log(event, **kw):
    print(json.dumps(dict(zaman=datetime.datetime.now(datetime.timezone.utc).isoformat(timespec='seconds'), olay=event, **kw), ensure_ascii=False), flush=True)


def settings(needed=True):
    if not SETTINGS.exists():
        if needed:
            sys.exit('Önce ayarlar.env dosyası gerekiyor. "python3 flop.py cuzdan" komutu onu hazırlar.')
        return {}
    out = {}
    for line in SETTINGS.read_text(encoding='utf-8-sig').splitlines():
        line = line.strip()
        if line and not line.startswith('#') and '=' in line:
            key, value = line.split('=', 1)
            out[key.strip()] = value.split(' #')[0].strip()
    if needed and not ADDRESS.fullmatch(out.get('AJAN_ADRESI', '')):
        sys.exit('ayarlar.env içinde AJAN_ADRESI boş veya hatalı. "python3 flop.py cuzdan" komutunu çalıştır ya da kendi adresini yaz.')
    return out


def base(cfg, name=None, extra=()):
    args = ['docker', 'run', '--rm', *(['--name', name] if name else []), '--user', f'{os.getuid()}:{os.getgid()}', '--env', 'HOME=/tmp',
            '--cap-drop', 'ALL', '--security-opt', 'no-new-privileges',
            '--mount', f'type=bind,source={ROOT / "bot"},target=/app/bot,readonly',
            '--mount', f'type=bind,source={STATE},target=/state', *extra, '--entrypoint', 'node']
    for key in PASSED:
        if cfg.get(key):
            args += ['--env', f'{key}={cfg[key]}']
    return args


def key_mounts(cfg):
    out = []
    for key, default, target in (('KEYSTORE_DOSYASI', SECRETS / 'ajan.keystore.json', 'agent.keystore.json'),
                                 ('SIFRE_DOSYASI', SECRETS / 'ajan.sifre', 'agent.password')):
        path = pathlib.Path(cfg.get(key) or default).expanduser()
        if not path.is_absolute() or not path.is_file():
            sys.exit(f'{path} bulunamadı. Cüzdan oluştur ya da ayarlar.env içinde {key} için tam dosya yolunu yaz.')
        out += ['--mount', f'type=bind,source={path},target=/secrets/{target},readonly']
    return out


def write_setting(key, value):
    if not SETTINGS.exists():
        SETTINGS.write_text((ROOT / 'ayarlar.env.ornek').read_text(encoding='utf-8'), encoding='utf-8')
        SETTINGS.chmod(0o600)
    text = SETTINGS.read_text(encoding='utf-8')
    new, n = re.subn(rf'(?m)^{key}=.*$', f'{key}={value}', text, count=1)
    SETTINGS.write_text(new if n else text.rstrip('\n') + f'\n{key}={value}\n', encoding='utf-8')


def offline_key(*args):
    """Anahtar üreten araçlar internetsiz çalışır ve yalnızca gizli klasöre yazar."""
    SECRETS.mkdir(mode=0o700, exist_ok=True)
    p = subprocess.run([*base({}, extra=('--network', 'none', '--mount', f'type=bind,source={SECRETS},target=/gizli')), IMAGE, *args],
                       capture_output=True, text=True)
    if p.returncode:
        sys.exit('HATA: ' + reason_of(p.stderr or p.stdout))
    return json.loads(p.stdout.strip().splitlines()[-1])


def did_key():
    r = offline_key('/app/bot/didkey.mjs', '--olustur')
    print(('Yeni kimlik oluşturuldu: ' if r['created'] else 'Bu kimlik zaten vardı: ') + r['did'])
    print(f'Gizli anahtarı: {SECRETS}/technocore-did.pem. Yedekle, kimseye gönderme. Yukarıdaki did:key adresini paylaşabilirsin.')
    return 0


def wallet(role):
    r = offline_key('/app/bot/cuzdan.mjs', role)
    print(('Yeni cüzdan oluşturuldu: ' if r['created'] else 'Bu cüzdan zaten vardı, değiştirilmedi: ') + r['address'])
    print(f'Dosyalar: {SECRETS}/{role}.keystore.json ve {SECRETS}/{role}.sifre')
    print('Bu İKİ dosyayı hemen yedekle (USB bellek gibi). Kaybedersen cüzdana bir daha ulaşamazsın. Kimseye gönderme.')
    key = 'AJAN_ADRESI' if role == 'ajan' else 'KENDI_MADENCIM'
    current = settings(False).get(key, '')
    if current and current != r['address']:
        print(f'ayarlar.env içindeki {key} farklı ({current}). Değiştirmedim; doğru olanı sen seç.')
    elif not current:
        write_setting(key, r['address'])
        print(f'Adres ayarlar.env dosyasına yazıldı ({key}).')
    return 0


def reason_of(text):
    """Node hata dökümünden yalnızca asıl mesajı alır."""
    m = re.findall(r'(?m)^\s*(?:Uncaught )?\[?\w*Error: ([^\n\]]+)', text)
    return m[0] if m else text.strip()[-500:]


def tool(args):
    p = subprocess.run(args, stderr=subprocess.PIPE, text=True)
    if p.returncode and p.stderr.strip():
        print('HATA:', reason_of(p.stderr))
    return p.returncode


def snapshot(cfg):
    p = subprocess.run([*base(cfg), IMAGE, '/app/bot/status-chain.mjs'], capture_output=True, text=True, timeout=120)
    if p.returncode:
        raise RuntimeError(reason_of(p.stderr or p.stdout))
    return json.loads(p.stdout.strip().splitlines()[-1])


def dry_run(cfg):
    print('Madenciler aranıyor. Yaklaşık bir dakika sürer, hiçbir şey imzalanmaz.')
    p = subprocess.run([*base(cfg), IMAGE, '/app/bot/runner.mjs', '--once', '--dry-run'], capture_output=True, text=True, timeout=600)
    (STATE / 'dene.log').write_text(p.stdout + p.stderr)
    rows = [json.loads(line) for line in p.stdout.splitlines() if line.startswith('{')]
    plan = next((r for r in rows if r.get('event') == 'dry_run_plan'), None)
    if not plan:
        end = next((r.get('reason') or r.get('error') for r in rows if r.get('event') in ('dry_run_end', 'dry_run_error')), None) or reason_of(p.stderr or 'bilinmiyor')
        print('Plan çıkmadı:', next((t for k, t in REASONS if end.startswith(k)), end), '\nAyrıntı: state/dene.log')
        return 1
    print(f"Seçilen madenci: {plan['miner']}\nModel: {plan['model']}\nYatırılacak tutar: {float(plan['escrow_flop']):.2f} FLOP "
          f"({'doğrudan açılış' if plan['kind'] == 'direct' else 'madencinin teklifi'})\nHedef: {plan['target'] / 1e6:.1f} milyon G_n, en fazla {plan['turns']} tur\n"
          f"Bakiye: {float(plan['balance_flop']):.2f} FLOP, bir iş için gereken en az: {float(plan['needed_flop']):.2f} FLOP ve açılış ücreti\n"
          'Hiçbir şey imzalanmadı. Ayrıntı: state/dene.log')
    return 0


REASONS = (('waiting_for_funds', 'yeni iş için bakiye yetmiyor'), ('waiting: the balance only', 'bakiye yalnızca süren işlere yetiyor'),
           ('waiting: no independent miner', 'şu an uygun boş madenci yok, bot aramaya devam ediyor'), ('waiting: too many', 'sonuç bekleyen kanallar var'),
           ('waiting: daily', 'günlük harcama sınırı doldu'), ('waiting: agent transaction', 'önceki işlemin kesinleşmesi bekleniyor'),
           ('waiting: Runtime changed', 'ağ güncellenmiş, botun güncellenmesi gerekiyor'), ('running_job', 'iş yapıyor'), ('stopped', 'durduruldu'))


def report(cfg):
    s = snapshot(cfg)
    free, need = int(s['free']) / 1e18, int(s['minimumAgentBalanceRaw']) / 1e18
    print(f"Bakiye: {free:.3f} FLOP. Yeni bir iş için en az {need:.3f} FLOP ve açılış ücreti (yoğunken yaklaşık 1 FLOP) gerekiyor.")
    try:
        st = json.loads((STATE / 'status.json').read_text())
    except FileNotFoundError:
        print('Bot henüz iş yapmadı.')
        return 0
    state = st.get('wait_reason') or st.get('state') or ''
    print('Botun son durumu:', next((t for k, t in REASONS if state.startswith(k)), state), f"({st.get('updated_at', '')[:16]} UTC)")
    print(f"Ödenen iş: {st.get('jobs_settled', 0)}, toplam {st.get('total_gn', 0) / 1e6:.1f} milyon G_n, zincirde oluşan ajan voucher'ı: {float(st.get('est_vouchers') or 0):.3f}")
    print(f"Son 24 saatte harcanan: {float(st.get('spent_24h_flop') or 0):.2f} FLOP. Sonucu ödeme olmayan iş: {st.get('jobs_failed', 0)}")
    for j in st.get('active_jobs') or []:
        print(f"  süren iş: {j['model']}, {j['turns_verified']} tur bitti, {j['verified_gn'] / 1e6:.1f} milyon G_n, yatırılan {float(j['escrow_flop']):.2f} FLOP")
    return 0


def container_running(name):
    p = subprocess.run(['docker', 'inspect', '-f', '{{.State.Running}}', name], capture_output=True, text=True)
    return p.returncode == 0 and p.stdout.strip() == 'true'


def run_job(cfg, *flags):
    if container_running(JOB):
        log('suren_is_bekleniyor')
        subprocess.run(['docker', 'wait', JOB], capture_output=True)
        return
    subprocess.run(['docker', 'rm', JOB], capture_output=True)
    with (STATE / 'jobs.log').open('a') as out:
        p = subprocess.run([*base(cfg, JOB, key_mounts(cfg)), IMAGE, '/app/bot/runner.mjs', '--once', *flags], stdout=out, stderr=subprocess.STDOUT)
    extra = {}
    if p.returncode:
        with (STATE / 'jobs.log').open('rb') as f:
            f.seek(max(0, f.seek(0, 2) - 4000))
            extra['hata'] = reason_of(f.read().decode('utf-8', 'replace'))[:300]
    log('is_sureci_bitti', kod=p.returncode, **extra)


def lock():
    f = (STATE / 'bot.lock').open('w')
    try:
        fcntl.flock(f, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except BlockingIOError:
        sys.exit('Bot zaten çalışıyor. Aynı cüzdanla ikinci bir bot başlatma.')
    return f


def work(cfg):
    key_mounts(cfg)
    for sig in (signal.SIGTERM, signal.SIGINT):
        signal.signal(sig, lambda *_: sys.exit(0))
    next_recovery, last = 0, None
    log('bot_basladi')
    while not (STATE / 'stop').exists():
        try:
            snap = snapshot(cfg)
            low = int(snap['free']) < int(snap['minimumAgentBalanceRaw'])
            what = 'onceki_islem_bekleniyor' if snap['pendingNonce'] != snap['nonce'] else 'bakiye_bekleniyor' if low else 'is_araniyor'
            if what != last:
                log(what, bakiye=round(int(snap['free']) / 1e18, 3), gereken=round(int(snap['minimumAgentBalanceRaw']) / 1e18, 3))
                last = what
            if what == 'onceki_islem_bekleniyor':
                time.sleep(30)
            elif low:
                if time.monotonic() >= next_recovery:
                    next_recovery = time.monotonic() + 600
                    run_job(cfg, '--reconcile-only')
                time.sleep(120)
            else:
                run_job(cfg)
                time.sleep(10)
        except Exception as e:
            log('hata_sonrasi_bekleme', hata=str(e)[:600])
            last = None
            time.sleep(60)
    log('bot_durdu')
    return 0


def systemctl(*args):
    return ['systemctl', *([] if os.getuid() == 0 else ['--user']), *args]


def unit_dir():
    return pathlib.Path('/etc/systemd/system') if os.getuid() == 0 else pathlib.Path.home() / '.config/systemd/user'


def unit_text(name, command):
    return (f'[Unit]\nDescription=FLOP Testnet {name}\n\n[Service]\nType=simple\nWorkingDirectory={ROOT}\n'
            f'ExecStart={sys.executable} "{ROOT / "flop.py"}" {command}\nRestart=on-failure\nRestartSec=60\n'
            # Ajan servisi dursa bile açık iş kapsayıcıda tamamlanır; yarım bırakılan iş para kaybettirir.
            f'KillMode={"process" if name == "flop-ajan" else "control-group"}\n'
            f'StandardOutput=append:{STATE / (name + ".log")}\nStandardError=append:{STATE / (name + ".log")}\n\n'
            f'[Install]\nWantedBy={"multi-user.target" if os.getuid() == 0 else "default.target"}\n')


def install_services(cfg):
    key_mounts(cfg)
    where = unit_dir()
    where.mkdir(parents=True, exist_ok=True)
    for name, command in UNITS.items():
        (where / f'{name}.service').write_text(unit_text(name, command))
    steps = [systemctl('daemon-reload'), systemctl('enable', '--now', *[f'{n}.service' for n in UNITS])]
    if os.getuid() != 0:
        steps.insert(0, ['loginctl', 'enable-linger'])  # oturum kapalıyken de çalışsın
    for step in steps:
        p = subprocess.run(step, capture_output=True, text=True)
        if p.returncode:
            sys.exit(f"Bu komut başarısız oldu: {' '.join(step)}\n{p.stderr.strip()}\nWSL kullanıyorsan systemd açık olmalı (docs/01-hazirlik.md).")
    print('Servisler kuruldu ve başladı. Kayıtlar: state/flop-ajan.log, state/flop-musluk.log ve state/jobs.log')
    return 0


def main():
    args = sys.argv[1:]
    mode, rest = (args[0], args[1:]) if args else ('', [])
    allowed = {'cuzdan': ([], ['ajan'], ['madenci']), 'faucet': ([], ['--bak'], ['--izle']), 'did': ([], ['--kaydet'])}
    if mode not in ('cuzdan', 'test', 'durum', 'faucet', 'did', 'did-anahtar', 'dene', 'tek-is', 'calistir', 'servis-kur', 'dur', 'devam') or rest not in allowed.get(mode, ([],)):
        print(__doc__)
        return 2 if args else 0
    STATE.mkdir(mode=0o700, exist_ok=True)
    if mode == 'cuzdan':
        return wallet(rest[0] if rest else 'ajan')
    if mode == 'did-anahtar':
        return did_key()
    if mode == 'test':
        # Testler gerçek ayarlara bakmaz; adres, herkesin bildiği //Alice deneme hesabıdır.
        cfg = {'AJAN_ADRESI': '5GrwvaEF5zXb26Fz9rcQpDWS57CtERHpNehXCPcNoHGKutQY'}
        return subprocess.run([*base(cfg, extra=('--network', 'none')), IMAGE, '/app/bot/test.mjs']).returncode
    cfg = settings()
    if mode == 'durum':
        try:
            return report(cfg)
        except (RuntimeError, subprocess.TimeoutExpired) as e:
            sys.exit('HATA: ' + str(e))
    if mode == 'faucet':
        if container_running(FAUCET) and rest != ['--bak']:
            sys.exit('Musluk botu zaten arka planda çalışıyor. Son sonuç için: python3 flop.py faucet --bak')
        subprocess.run(['docker', 'rm', FAUCET], capture_output=True)
        name, keys = (None, ()) if rest == ['--bak'] else (FAUCET, key_mounts(cfg))
        return tool([*base(cfg, name, ('--init', *keys)), IMAGE, '/app/bot/faucet.mjs', *rest])
    if mode == 'dur':
        (STATE / 'stop').touch()
        print('Bot yeni iş açmayacak. Süren işler bitince duracak. Musluk botu çalışmaya devam eder.')
        return 0
    if mode == 'devam':
        (STATE / 'stop').unlink(missing_ok=True)
        if (unit_dir() / 'flop-ajan.service').exists():
            return subprocess.run(systemctl('start', 'flop-ajan.service')).returncode
        print('Durdurma kaldırıldı. Başlatmak için: python3 flop.py calistir')
        return 0
    if mode == 'servis-kur':
        return install_services(cfg)
    held = lock()  # tek cüzdan, tek süreç; did de aynı cüzdanla imza atar
    if mode == 'did':
        keys = key_mounts(cfg) if rest else ()
        return tool([*base(cfg, extra=keys), IMAGE, '/app/bot/did.mjs', *rest])
    if mode == 'dene':
        return dry_run(cfg)
    if (STATE / 'stop').exists():
        sys.exit('Bot durdurulmuş. Önce: python3 flop.py devam')
    if mode == 'tek-is':
        print('Gerçek bir iş başlıyor. Bir iki saat sürebilir. Ayrıntılar: state/jobs.log')
        run_job(cfg, '--single')
        return report(cfg)
    result = work(cfg)
    held.close()
    return result


if __name__ == '__main__':
    sys.exit(main())
