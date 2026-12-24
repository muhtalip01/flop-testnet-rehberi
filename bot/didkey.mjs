// TechnoCore için did:key kimliği (Ed25519) oluşturur. İnternetsiz çalışır, zincire bir şey yazmaz.
// Biçim: did:key:z + base58btc(0xed01 + açık anahtar). Kaynak: https://technocore.chat/llms.txt
import { createPublicKey, createPrivateKey, generateKeyPairSync } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { base58Encode } from '@polkadot/util-crypto';

const PATH = '/gizli/technocore-did.pem';
export const didOf = privateKey => {
  const raw = Buffer.from(createPublicKey(privateKey).export({ format: 'jwk' }).x, 'base64url');
  return 'did:key:z' + base58Encode(Buffer.concat([Buffer.from([0xed, 0x01]), raw]));
};
if (process.argv.includes('--olustur')) {
  let pem = await readFile(PATH, 'utf8').catch(e => { if (e.code === 'ENOENT') return null; throw e; });
  const created = !pem;
  if (!pem) {
    pem = generateKeyPairSync('ed25519').privateKey.export({ type: 'pkcs8', format: 'pem' });
    await writeFile(PATH, pem, { flag: 'wx', mode: 0o600 });
  }
  console.log(JSON.stringify({ did: didOf(createPrivateKey(pem)), created }));
}
