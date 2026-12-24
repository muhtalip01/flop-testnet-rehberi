// Ajan için zincir üstü kimlik (DID): agentIdentity.registerAgent.
//   node did.mjs            önizleme; imza yok
//   node did.mjs --kaydet   kaydı imzalar ve gönderir. Teminat cüzdanda ayrılır, ağ ücreti harcanır.
import { readFile, writeFile } from 'node:fs/promises';
import { ApiPromise, WsProvider } from '@polkadot/api';
import { Keyring } from '@polkadot/keyring';
import { cryptoWaitReady } from '@polkadot/util-crypto';
import { AGENT_ADDRESS as ADDRESS, RPC, toRaw } from './config.mjs';
import { durableSubmit, TX_TIP } from './transactions.mjs';

const GENESIS = '0x918abd58fb16306b30ef3886514cfaebffecb4de43e82b6f8ec4795c43cfd800', SAVE = process.argv.includes('--kaydet');
const NAME = (process.env.DID_ADI ?? '').trim(), STAKE = toRaw((process.env.DID_TEMINAT_FLOP ?? '').trim() || '10');
if (!NAME || Buffer.byteLength(NAME) > 32) throw Error('ayarlar.env içinde DID_ADI dolu olmalı ve en fazla 32 bayt olmalı');
const flop = raw => (Number(raw / 10n ** 14n) / 1e4).toFixed(4);
const text = v => typeof v === 'string' && v.startsWith('0x') ? Buffer.from(v.slice(2), 'hex').toString('utf8') : v;

const timer = setTimeout(() => { console.error('Zaman aşımı. Tekrar çalıştırınca önce zincirdeki sonuç okunur, ikinci kez kayıt yapılmaz.'); process.exit(2); }, 200000);
const api = await ApiPromise.create({ provider: new WsProvider(RPC), noInitWarn: true });
if (api.genesisHash.toHex() !== GENESIS) throw Error('RPC, FLOP Testnet ağına bağlı değil');
async function records() {
  const at = await api.at(await api.rpc.chain.getFinalizedHead()), out = [];
  for (const id of (await at.query.agentIdentity.agentsByOwner(ADDRESS)).toJSON() ?? []) {
    const c = (await at.query.agentIdentity.agents(id)).toJSON();
    if (c?.owner === ADDRESS) out.push({ ad: text(c.name), did: text(c.did?.didString), durum: c.status, teminat_flop: flop(BigInt(c.stakedAmount)) });
  }
  return out;
}
const show = r => console.log(`Kayıtlı DID: ${r.did}\nAd: ${r.ad}\nDurum: ${r.durum}\nTeminat: ${r.teminat_flop} FLOP`);
let pair;
try {
  const old = await records();
  if (old.length) { console.log('Bu cüzdanın zaten bir kimliği var. Yeniden kayıt gerekmiyor.'); old.forEach(show); process.exit(0); }
  const tx = api.tx.agentIdentity.registerAgent(NAME, 'SemiAutonomous', ['ToolUse'], [], '0x', STAKE);
  const fee = (await tx.paymentInfo(ADDRESS)).partialFee.toBigInt() + TX_TIP;
  const free = (await (await api.at(await api.rpc.chain.getFinalizedHead())).query.system.account(ADDRESS)).data.free.toBigInt();
  console.log(`Cüzdan: ${ADDRESS}\nAd: ${NAME}\nTeminat (cüzdanda ayrılır): ${flop(STAKE)} FLOP\nÜcret ve bahşiş: ${flop(fee)} FLOP\nBakiye: ${flop(free)} FLOP`);
  const short = STAKE + fee + toRaw('0.05') - free;
  if (short > 0n) console.log(`Bakiye yetmiyor: ${flop(short)} FLOP daha gerekiyor.`);
  if (!SAVE) { console.log('Bu bir önizlemeydi, hiçbir şey imzalanmadı. Kaydetmek için: python3 flop.py did --kaydet'); process.exit(0); }
  if (short > 0n) process.exit(1);
  await cryptoWaitReady();
  pair = new Keyring({ type: 'sr25519', ss58Format: 42 }).addFromJson(JSON.parse(await readFile('/secrets/agent.keystore.json', 'utf8')));
  if (pair.address !== ADDRESS) throw Error('Keystore başka bir cüzdana ait');
  pair.decodePkcs8((await readFile('/secrets/agent.password', 'utf8')).replace(/\r?\n$/, ''));
  await durableSubmit(api, pair, tx, { dir: '/state/did', intentId: 'did-kaydi', feeCap: toRaw('2') });
  const now = await records();
  if (!now.length) throw Error('İşlem kesinleşti ama kayıt bulunamadı. Tekrar göndermeden önce flopscan üzerinden kontrol et.');
  await writeFile('/state/did.json', JSON.stringify(now, null, 1) + '\n', { mode: 0o600 });
  now.forEach(show);
} finally { clearTimeout(timer); pair?.lock(); await api.disconnect(); }
process.exit(0);
