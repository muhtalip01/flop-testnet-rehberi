// Yeni cüzdan oluşturur: şifreli keystore + rastgele şifre dosyası. İnternetsiz çalışır (flop.py --network none ile başlatır).
// Var olan bir dosyanın üzerine asla yazmaz ve ekrana gizli bilgi basmaz.
import { randomBytes } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { Keyring } from '@polkadot/keyring';
import { cryptoWaitReady } from '@polkadot/util-crypto';

const role = process.argv[2];
if (!['ajan', 'madenci'].includes(role)) throw Error('Rol ajan veya madenci olmalı');
const keyPath = `/gizli/${role}.keystore.json`, passwordPath = `/gizli/${role}.sifre`;
await cryptoWaitReady();
const keyring = new Keyring({ type: 'sr25519', ss58Format: 42 });
const existing = await readFile(keyPath, 'utf8').catch(e => { if (e.code === 'ENOENT') return null; throw e; });
if (existing) {
  const pair = keyring.addFromJson(JSON.parse(existing));
  pair.decodePkcs8((await readFile(passwordPath, 'utf8')).replace(/\r?\n$/, '')); // şifre gerçekten açıyor mu
  pair.lock();
  console.log(JSON.stringify({ address: pair.address, created: false }));
} else {
  const password = randomBytes(48).toString('base64url'), entropy = randomBytes(32);
  await writeFile(passwordPath, password, { flag: 'wx', mode: 0o600 });
  const pair = keyring.addFromSeed(entropy, { name: `flop-testnet-${role}` });
  entropy.fill(0);
  await writeFile(keyPath, JSON.stringify(pair.toJson(password), null, 2) + '\n', { flag: 'wx', mode: 0o600 });
  pair.lock();
  console.log(JSON.stringify({ address: pair.address, created: true }));
}
