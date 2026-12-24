// Çevrimdışı testler. İnternet, anahtar ve imza kullanmaz.
import assert from 'node:assert/strict';
import { usableBlocks, channelPotential, estimateGn, tokensForGn, turnGate, closeRetryable, closeWithRetry, directTerms, jobFloor, turnRetryable, withRetry, publicEndpoint } from './multi-plan.mjs';
import { paidHistory, rankWithHistory } from './paid-priority.mjs';
import { yieldBook, yieldOf, rankByYield, operatorOf } from './yield.mjs';
import { channelPaid } from './multi-fuse.mjs';
import { JOB_ESCROW, assertAffordable, minimumAgentBalance } from './fee-policy.mjs';
import { SessionPool, serialize, assertNonce, concurrency } from './parallel.mjs';
import { provenExpired, TX_TIP } from './transactions.mjs';
import { toRaw } from './config.mjs';
import { decide, gate, nextNonce, GENESIS } from './faucet.mjs';
import { createPrivateKey } from 'node:crypto';
import { didOf } from './didkey.mjs';
let n = 0; const ok = async (name, fn) => { await fn(); n++; console.log('tamam ', name); };
const now = Date.now();

await ok('tutarlar tam sayıya doğru çevriliyor', () => { assert.equal(JOB_ESCROW, 125n * 10n ** 16n); assert.equal(TX_TIP, 15n * 10n ** 16n); assert.equal(toRaw('6'), 6n * 10n ** 18n); });
await ok('kapanış payı ayrılıyor', () => { assert.equal(usableBlocks(1200), 600); assert.equal(usableBlocks(2400), 1800); assert.equal(usableBlocks(3600), 2880); assert.equal(usableBlocks(9000), 3000); assert.equal(usableBlocks(500), 0); });
await ok('G_n tahmini ve tersi uyuşuyor', () => { const g = estimateGn(14, 32256); assert.ok(g > 1.3e6 && g < 1.5e6); assert.ok(Math.abs(tokensForGn(14, g) - 32256) < 3); assert.equal(channelPotential(7000, 1200), 4200000); });
await ok('doğrudan açılışın süresi ve tutarı', () => {
  const t = 41335978835n, a = directTerms(10000, toRaw('6'), t, toRaw('1')); assert.equal(a.window, 3600); assert.equal(a.escrow, 10000n * 3600n * t);
  const b = directTerms(28000, toRaw('2.5'), t, toRaw('1')); assert.ok(b.window < 3600 && b.escrow <= toRaw('2.5'));
  assert.equal(directTerms(10, toRaw('6'), t, toRaw('1')).escrow, toRaw('1')); });
await ok('önce büyük işler', () => { assert.equal(jobFloor(0), 8e6); assert.equal(jobFloor(30 * 60000), 5e6); assert.equal(jobFloor(2 * 3600000), 3e6); });
await ok('yeni tur, biten iş ödenebilir olana kadar bekliyor', () => {
  const o = { cap: 7000, openedAt: 0, authoredOpenedAt: 0, maxDuration: 2400, turns: 1 };
  assert.deepEqual(turnGate({ ...o, done: 1400000, block: 100 }), { wait: true }); assert.ok(turnGate({ ...o, done: 1400000, block: 300 }).room > 0);
  assert.equal(turnGate({ ...o, done: 1400000, block: 300, turns: 3, recorded: 1 }).wait, true); assert.ok(turnGate({ ...o, done: 1400000, block: 1900 }).stop); });
await ok('geçici sunucu hatasında tur tekrarlanıyor', async () => {
  assert.ok(turnRetryable('POST https://m.example/session/turn → 503 ')); assert.ok(!turnRetryable('POST https://m.example/session/turn → 409 '));
  let k = 0; assert.equal(await withRetry({ send: async () => { if (++k < 3) throw Error('fetch failed'); return 7; }, retryable: turnRetryable, delays: [1, 1, 1], wait: async () => {} }), 7); assert.equal(k, 3); });
await ok('kapanış yalnızca ret halinde tekrarlanıyor', async () => {
  assert.ok(closeRetryable('POST /session/close -> 503 ')); assert.ok(!closeRetryable('POST /session/close -> 409 '));
  let k = 0; assert.equal(await closeWithRetry({ send: async () => { if (++k < 3) throw Error('POST /session/close -> 503 '); }, blocksLeft: async () => 500, wait: async () => {} }), true); assert.equal(k, 3); });
await ok('ödenen ve iade olan kanal ayrılıyor', () => { assert.equal(channelPaid({ transcriptRef: '0x01' }), true); assert.equal(channelPaid({ transcriptRef: null }), false); });
await ok('ödeyen madenciler öne geçiyor', () => {
  const t = new Date().toISOString(), j = (m, i) => ({ created_at: t, miner: m, intent: { channelId: m + i, miner: m, escrow: String(JOB_ESCROW) }, outcome: 'settled', paid: true, gn: 8e6 });
  const h = paidHistory([j('A', 1), j('A', 2)], { escrow: JOB_ESCROW, blocked: new Set() }); assert.equal(rankWithHistory([{ miner: 'B', potential: 9e6 }, { miner: 'A', potential: 8e6 }], h)[0].miner, 'A'); });
await ok('sıralama, sözü değil teslim edilen işi ölçüyor', () => {
  const j = (host, i, gn) => ({ created_at: new Date(now - 60000).toISOString(), intent: { channelId: host + i }, endpoint: 'https://' + host, gn_target: 40e6, gn, outcome: gn ? 'settled' : 'refunded' });
  const book = yieldBook([j('a.iyi.example', 1, 38e6), j('b.iyi.example', 2, 39e6), j('a.kotu.example', 3, 0), j('b.kotu.example', 4, 4e6)], { now });
  assert.ok(yieldOf(book, 'https://c.iyi.example') > yieldOf(book, 'https://c.kotu.example')); assert.equal(operatorOf('https://a.iyi.example'), 'iyi.example');
  const o = (host, potential) => ({ miner: host, endpoint: 'https://' + host, potential, escrow: toRaw('2') }); assert.equal(rankByYield([o('c.kotu.example', 50e6), o('c.iyi.example', 40e6)], book)[0].miner, 'c.iyi.example'); });
await ok('yalnızca herkese açık adresler', () => { assert.ok(publicEndpoint('https://miner.example.com')); for (const u of ['http://miner.example.com', 'https://10.0.0.1', 'https://x.local', 'https://a.example.com/yol']) assert.ok(!publicEndpoint(u)); });
await ok('bakiye yetmezse iş yok', () => assert.throws(() => assertAffordable(10n, 5n, 5n, 1n)));
await ok('hafif kapanış payı pahalı kapanışı beklemez', async () => {
  const q = f => () => ({ paymentInfo: async () => ({ partialFee: { toBigInt: () => f } }) });
  const api = { tx: { computeChannel: { timeout: q(toRaw('1.3')), finalize: q(toRaw('6.9')) } }, consts: { balances: { existentialDeposit: { toBigInt: () => toRaw('0.01') } } } };
  assert.equal(await minimumAgentBalance(api), toRaw('2.56')); });
await ok('kesinleşmemiş işlem varken imza yok', () => { assert.throws(() => assertNonce(5n, 6n, 5n, 0n)); assertNonce(5n, 5n, 5n, 5n); });
await ok('eski işlem ancak kesin olarak ölünce yenileniyor', async () => {
  const api = { at: async () => ({ query: { system: { account: async () => ({ nonce: { toBigInt: () => 4n } }) } } }) }, p = { status: 'signed', birth: 100, death: 128, checkedThrough: 128, signer: 'x', nonce: '4' };
  assert.equal(await provenExpired(api, p, 'h', 130), true); assert.equal(await provenExpired(api, p, 'h', 120), false); assert.equal(await provenExpired(api, { ...p, nonce: '3' }, 'h', 130), false); });
await ok('iş sınırı, farklı madenci, sıralı işlem', async () => {
  const p = new SessionPool(); let end; const w = new Promise(r => end = r); p.start({ miner: 'A', escrow: 1n }, () => w);
  assert.throws(() => p.start({ miner: 'A', escrow: 1n }, () => w)); for (let i = 1; i < concurrency; i++) p.start({ miner: 'M' + i, escrow: 1n }, () => w); assert.throws(() => p.start({ miner: 'Z', escrow: 1n }, () => w)); end();
  const q = serialize(), o = []; await Promise.all([q(async () => { await new Promise(r => setTimeout(r, 20)); o.push(1); }), q(async () => o.push(2))]); assert.deepEqual(o, [1, 2]); });
await ok('musluk: açık, kapalı ve yanlış ağ', () => {
  const l = { network: 'testnet', claimService: { genesisHash: GENESIS }, faucet: { status: 'open', agent: { claimPath: '/v1/testnet/agent-claims', queue: { accepting: true } } } };
  assert.deepEqual(gate(l), {}); assert.ok(gate({ ...l, network: 'devnet' }).stop); assert.ok(gate({ ...l, faucet: { ...l.faucet, agent: { ...l.faucet.agent, queue: { accepting: false } } } }).closed); });
await ok('musluk: yanıta göre bekleme ve talep numarası', () => {
  assert.equal(decide(200, { success: true, txHash: '0x1' }, 0).kind, 'paid'); assert.ok(decide(200, { txHash: '0x1' }, 0).wait >= 86400);
  assert.equal(decide(202, { receipt: 'r' }, 20).wait, 20); assert.equal(decide(502, { reason: 'transfer_failed' }, 0).kind, 'rotate');
  const busy = decide(503, { reason: 'faucet_busy', error: 'Claim capacity full. This attempt was not forwarded.' }, 5); assert.equal(busy.kind, 'keep'); assert.ok(busy.wait >= 600);
  assert.equal(decide(503, { reason: 'faucet_busy' }, 900).kind, 'rotate'); assert.equal(decide(429, { reason: 'daily_cap', retryAfterSeconds: 7200 }, 0).wait, 7200);
  assert.ok(decide(403, { reason: 'agent_spend_missing', action: 'fix_request' }, 0).wait >= 3600); assert.equal(decide(500, {}, 0, 9).wait, 3600);
  assert.equal(nextNonce('9999999999999999'), '10000000000000000'); });
await ok('did:key biçimi (RFC 8032 deneme anahtarı)', () => {
  const seed = Buffer.from('9d61b19deffd5a60ba844af492ec2cc44449c5697b326919703bac031cae7f60', 'hex');
  const key = createPrivateKey({ key: Buffer.concat([Buffer.from('302e020100300506032b657004220420', 'hex'), seed]), format: 'der', type: 'pkcs8' });
  assert.equal(didOf(key), 'did:key:z6MktwupdmLXVVqTzCw4i46r4uGyosGXRnR3XjN4Zq7oMMsw'); });
await ok('oturum modülü SDK ile yükleniyor', async () => assert.equal(typeof (await import('./direct-session-multi.mjs')).runDirectSessionMulti, 'function'));
console.log(n + ' testin hepsi geçti.'); process.exit(0);
