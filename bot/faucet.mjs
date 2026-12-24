// FLOP Testnet musluğu (faucet) botu. Resmi kural: https://flop.network/llms.txt, "Get Testnet FLOP".
//   node faucet.mjs --bak     sınırları ve son durumu gösterir; imza yok, talep yok
//   node faucet.mjs           zamanı geldiyse bir talep gönderir
//   node faucet.mjs --izle    sürekli çalışır ve zamanı geldikçe talep eder
// Kendi cüzdanın için, günde bir kez. Reddedilen talebi döngüde tekrarlamaz; sunucunun söylediği süreyi bekler.
import { readFile, writeFile, rename } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

export const GENESIS = '0x918abd58fb16306b30ef3886514cfaebffecb4de43e82b6f8ec4795c43cfd800';
const BASE = 'https://faucet.flop.network', CLAIMS = '/v1/testnet/agent-claims', STATE = '/state/faucet.json';
const DAY = 86400, HOUR = 3600;

// Yeni talep numarası her zaman öncekinden büyük olmalı.
export const nextNonce = (previous, now = Date.now()) => { const p = BigInt(previous ?? 0), c = BigInt(now); return String(c > p ? c : p + 1n); };

// Musluk şu an talep alıyor mu? { stop } ağ yanlış, { closed } şimdi kapalı, {} açık.
export function gate(limits) {
  const agent = limits?.faucet?.agent;
  if (limits?.network !== 'testnet' || limits.claimService?.genesisHash !== GENESIS) return { stop: 'Musluk beklenen Testnet ağını göstermiyor. Talep gönderilmedi.' };
  if (agent?.claimPath !== CLAIMS) return { stop: 'Musluğun talep adresi değişmiş. Botun güncellenmesi gerekiyor.' };
  if (limits.faucet.status !== 'open') return { closed: 'Musluk kapalı: ' + limits.faucet.status };
  if (agent.queue?.accepting === false) return { closed: 'Musluğun talep sırası şu an kapalı.' };
  return {};
}

const until = (v, now) => {
  if (v == null || v === '') return 0;
  const n = Number(v), ms = Number.isFinite(n) ? n * (n < 1e12 ? 1000 : 1) : Date.parse(v);
  return Number.isFinite(ms) ? Math.max(0, Math.ceil((ms - now) / 1000)) : 0;
};
const TURKCE = {
  agent_spend_missing: 'Yeni FLOP için önce son aldığın FLOP ile bir madenciye ödeme yapman gerekiyor (iş zincirde ödenmiş olmalı).',
  faucet_busy: 'Musluk yoğun. Ödeme yapılmadı.', transfer_failed: 'Gönderim başarısız oldu. Ödeme yapılmadı.',
  daily_cap: 'Musluğun ortak günlük sınırı doldu.', agent_daily_cap: 'Bu cüzdanın 24 saatlik sınırı doldu.',
};
// Sunucunun yanıtına göre ne yapılacağı. keep: aynı numarayla sonra tekrar; rotate: yeni numara gerekir.
export function decide(status, body, retryAfter, failures = 0, now = Date.now()) {
  const reason = String(body?.reason ?? body?.code ?? ''), text = String(body?.error ?? body?.reason ?? '').slice(0, 300), d = body?.details ?? {};
  const server = Math.max(0, Number(retryAfter) || 0, Number(body?.retryAfterSeconds) || 0,
    until(body?.nextEligibleAt, now), until(d.nextEligibleAt, now), until(body?.nextFreeAt, now), until(d.nextFreeAt, now));
  const wait = Math.max(server, Math.min(HOUR, 600 * 2 ** Math.min(failures, 3))); // sunucu süre vermezse 10, 20, 40, 60 dakika
  const detail = TURKCE[reason] ?? (text || 'Beklenmeyen yanıt: HTTP ' + status);
  if (status === 202) return { kind: 'pending', wait: Math.max(server, 15), receipt: body?.receipt, detail: 'Talep sıraya alındı, sonuç bekleniyor.' };
  if (status >= 200 && status < 300 && body?.txHash && body.success !== false) return { kind: 'paid', wait: Math.max(server, DAY), tx: body.txHash, detail: 'Musluk ödemeyi gönderdi.' };
  if (body?.action === 'report_to_operator') return { kind: 'keep', wait: Math.max(server, DAY), detail: 'Musluk bu talebi kalıcı olarak reddetti: ' + text };
  const notForwarded = /not forwarded|did not reach the faucet/i.test(text);
  if (reason === 'transfer_failed' || status === 409 && /nonce already used/i.test(text) || reason === 'faucet_busy' && body?.queue !== 'busy' && !notForwarded)
    return { kind: 'rotate', wait, detail };
  return { kind: 'keep', wait: reason === 'agent_spend_missing' ? Math.max(server, HOUR) : wait, detail };
}

const WATCH = process.argv.includes('--izle'); // servis günlüğü JSON, elle çalıştırınca düz yazı
const say = (message, extra = {}) => console.log(WATCH ? JSON.stringify({ zaman: new Date().toISOString(), mesaj: message, ...extra })
  : message + (extra.islem ? ' İşlem: ' + extra.islem : '') + (extra.bekleme_dakika ? ` Sıradaki deneme en erken ${extra.bekleme_dakika} dakika sonra.` : ''));
const load = () => readFile(STATE, 'utf8').then(JSON.parse, e => { if (e.code === 'ENOENT') return {}; throw e; });
async function save(s) { await writeFile(STATE + '.tmp', JSON.stringify(s, null, 1) + '\n', { mode: 0o600 }); await rename(STATE + '.tmp', STATE); }
const http = async (path, init) => {
  const r = await fetch(BASE + path, { redirect: 'error', signal: AbortSignal.timeout(30000), ...init });
  const h = r.headers.get('retry-after'), retry = !h ? 0 : /^\d+$/.test(h) ? Number(h) : until(h, Date.now());
  return { status: r.status, retry, body: await r.json().catch(() => ({})) };
};

async function sign(address, nonce) {
  const { Keyring } = await import('@polkadot/keyring'), { cryptoWaitReady } = await import('@polkadot/util-crypto');
  await cryptoWaitReady();
  const pair = new Keyring({ type: 'sr25519', ss58Format: 42 }).addFromJson(JSON.parse(await readFile('/secrets/agent.keystore.json', 'utf8')));
  if (pair.address !== address) throw Error('Keystore başka bir cüzdana ait. ayarlar.env içindeki AJAN_ADRESI ile aynı olmalı.');
  pair.decodePkcs8((await readFile('/secrets/agent.password', 'utf8')).replace(/\r?\n$/, ''));
  try { return '0x' + Buffer.from(pair.sign(new TextEncoder().encode(`flop-faucet-agent/v1|${GENESIS}|${address}|${nonce}`))).toString('hex'); }
  finally { pair.lock(); }
}

// Bir adım: gerekiyorsa sınırları okur, bekleyen talebi sorar veya yeni talep gönderir. Beklenecek süreyi kaydeder.
async function step(address) {
  const s = await load();
  if (s.address && s.address !== address) throw Error('state/faucet.json başka bir cüzdana ait');
  s.address = address;
  const left = Math.ceil(((s.nextAt ?? 0) - Date.now()) / 1000);
  if (left > 0) return left;
  const finish = async (kind, wait, detail, extra = {}) => {
    const repeated = kind === 'kapali' && s.last?.detail === detail; // aynı bekleme durumu günlüğe bir kez yazılır
    Object.assign(s, { nextAt: Date.now() + wait * 1000, last: { at: new Date().toISOString(), kind, detail, ...extra } });
    await save(s); if (!repeated || !WATCH) say(detail, { sonuc: kind, bekleme_dakika: Math.ceil(wait / 60), ...extra }); return wait;
  };
  let answer;
  try {
    if (s.receipt) answer = await http(CLAIMS + '/status', { headers: { authorization: 'Bearer ' + s.receipt } });
    else {
      const limits = await http('/limits');
      if (limits.status !== 200) return finish('bekle', Math.max(limits.retry, 300), 'Musluk sınırları okunamadı (HTTP ' + limits.status + '). Talep gönderilmedi.');
      const g = gate(limits.body);
      if (g.stop) return finish('dur', HOUR, g.stop);
      // Sıra kapalıyken yalnızca sınırlar okunur. Gösterge yanlış kalmış olabilir diye, bir saat kapalı kalınca saatte bir talep denenir.
      if (!g.closed) delete s.closedAt; else s.closedAt ??= Date.now();
      if (g.closed && Date.now() - Math.max(s.postedAt ?? 0, s.closedAt) < HOUR * 1000) return finish('kapali', 150, g.closed + ' Talep gönderilmedi.');
      if (!s.nonce) { s.nonce = nextNonce(s.usedNonce); s.signature = await sign(address, s.nonce); await save(s); }
      s.postedAt = Date.now(); await save(s);
      answer = await http(CLAIMS, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ address, nonce: s.nonce, signature: s.signature, async: true }) });
    }
  } catch (e) {
    if (/Keystore|ENOENT|EACCES|decode/i.test(String(e.message))) throw e;
    return finish('bekle', 300, 'Musluğa ulaşılamadı. Aynı talep sonra tekrar sorulacak.', { hata: String(e.message).slice(0, 120) });
  }
  const r = decide(answer.status, answer.body, answer.retry, s.failures ?? 0);
  if (r.kind === 'pending') { s.receipt = r.receipt ?? s.receipt; return finish('sirada', r.wait, r.detail); }
  delete s.receipt;
  if (r.kind === 'paid') { s.failures = 0; s.usedNonce = s.nonce; delete s.nonce; delete s.signature; return finish('odendi', r.wait, r.detail, { islem: r.tx }); }
  s.failures = (s.failures ?? 0) + 1;
  if (r.kind === 'rotate') { s.usedNonce = s.nonce; delete s.nonce; delete s.signature; }
  return finish('reddedildi', r.wait, r.detail, { http: answer.status });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { AGENT_ADDRESS } = await import('./config.mjs');
  if (process.argv.includes('--bak')) {
    const { body } = await http('/limits'), a = body.faucet?.agent ?? {}, s = await load(), g = gate(body);
    console.log(['Musluk: ' + (g.stop ?? g.closed ?? 'açık'),
      `İlk alım: ${a.grantFlop} FLOP. Sonraki alımlar: ${a.refillFlop} FLOP, son alımdan beri ödediğin işlerin ${a.refillSpendMultiplier} katına kadar.`,
      `24 saatlik üst sınır: ${a.rolling24HourCapFlop} FLOP. Yeni alım için gereken en az harcama: ${a.minimumRefillSpendFlop} FLOP.`,
      'Son sonuç: ' + (s.last ? `${s.last.detail} (${s.last.at})` : 'henüz talep yok'),
      'Sıradaki kontrol: ' + (s.nextAt > Date.now() ? new Date(s.nextAt).toISOString() : 'şimdi')].join('\n'));
  } else if (WATCH) {
    say('Musluk botu başladı.', { cuzdan: AGENT_ADDRESS });
    for (;;) {
      let wait = 300;
      try { wait = await step(AGENT_ADDRESS); } catch (e) { say('Durdu: ' + e.message); process.exit(1); }
      await new Promise(r => setTimeout(r, Math.min(wait, 300) * 1000 + Math.random() * 20000));
    }
  } else {
    const started = Date.now(), wait = await step(AGENT_ADDRESS), s = await load();
    if (s.last && Date.parse(s.last.at) < started) console.log(`Bekleme süresi dolmadı: ${Math.ceil(wait / 60)} dakika kaldı. Son sonuç: ${s.last.detail}`);
  }
  process.exit(0);
}
