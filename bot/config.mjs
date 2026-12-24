// Bütün kişisel ayarlar ayarlar.env dosyasından gelir. Açıklamaları ayarlar.env.ornek içinde.
const address = /^5[1-9A-HJ-NP-Za-km-z]{47}$/;
const env = (name, fallback) => (process.env[name] ?? '').trim() || fallback;
const amount = (name, fallback, min, max) => {
  const v = env(name, fallback);
  if (!/^\d{1,9}(\.\d{1,18})?$/.test(v) || Number(v) < min || Number(v) > max) throw Error(`${name} ${min} ile ${max} arasında bir sayı olmalı`);
  return v;
};
export const UNIT = 10n ** 18n;
export const toRaw = s => { const [i, f = ''] = String(s).split('.'); return BigInt(i) * UNIT + BigInt(f.padEnd(18, '0')); };

export const AGENT_ADDRESS = env('AJAN_ADRESI', '');
if (!address.test(AGENT_ADDRESS)) throw Error('ayarlar.env içinde AJAN_ADRESI boş veya hatalı. Kendi ajan cüzdanının 5 ile başlayan adresini yaz.');
// Kendi madencin. Bot oraya hiçbir zaman iş göndermez.
export const OWN_MINER = env('KENDI_MADENCIM', 'none');
if (OWN_MINER !== 'none' && !address.test(OWN_MINER)) throw Error('KENDI_MADENCIM geçerli bir adres değil');

export const RPC = env('RPC', 'wss://flop-testnet-rpc.publicnode.com');
if (!/^wss?:\/\/\S+$/.test(RPC)) throw Error('RPC wss:// ile başlamalı');

export const DAILY_CAP_FLOP = amount('GUNLUK_SINIR_FLOP', '0', 0, 1_000_000);
export const CONCURRENCY = Number(amount('PARALEL_IS', '3', 1, 3));
if (!Number.isInteger(CONCURRENCY)) throw Error('PARALEL_IS 1, 2 veya 3 olmalı');

export const OFFER_ESCROW_FLOP = amount('TEKLIF_ESCROW_FLOP', '1.25', 0.1, 10);
export const DIRECT_MIN_FLOP = amount('DOGRUDAN_EN_AZ_FLOP', '1', 0.5, 50);
export const DIRECT_MAX_FLOP = amount('DOGRUDAN_EN_COK_FLOP', '6', 0.5, 50);
if (Number(DIRECT_MAX_FLOP) < Number(DIRECT_MIN_FLOP)) throw Error('DOGRUDAN_EN_COK_FLOP, DOGRUDAN_EN_AZ_FLOP değerinden küçük olamaz');
export const TIP_FLOP = amount('BAHSIS_FLOP', '0.15', 0, 2);
export const SETTLE_RATE = Number(amount('EN_AZ_KAPATMA_ORANI', '0.5', 0.5, 1));

export const RESERVE = env('KAPANIS_PAYI', 'hafif');
if (!['hafif', 'tam'].includes(RESERVE)) throw Error('KAPANIS_PAYI hafif veya tam olmalı');
