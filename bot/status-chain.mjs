// Salt okunur: ajanın bakiyesi, sıradaki işlem numarası ve yeni bir iş için gereken bakiye.
import { ApiPromise, WsProvider } from '@polkadot/api';
import { minimumAgentBalance } from './fee-policy.mjs';
import { AGENT_ADDRESS, RPC } from './config.mjs';
const timer = setTimeout(() => { console.error('RPC yanıt vermedi: ' + RPC); process.exit(2); }, 45000);
const api = await ApiPromise.create({ provider: new WsProvider(RPC), noInitWarn: true });
if (api.genesisHash.toHex() !== '0x918abd58fb16306b30ef3886514cfaebffecb4de43e82b6f8ec4795c43cfd800') throw Error('RPC, FLOP Testnet ağına bağlı değil');
const at = await api.at(await api.rpc.chain.getFinalizedHead()), a = await at.query.system.account(AGENT_ADDRESS);
console.log(JSON.stringify({
  block: (await at.query.system.number()).toString(), runtime: api.runtimeVersion.specVersion.toNumber(),
  free: a.data.free.toString(), nonce: a.nonce.toString(), pendingNonce: (await api.rpc.system.accountNextIndex(AGENT_ADDRESS)).toString(),
  minimumAgentBalanceRaw: (await minimumAgentBalance(api)).toString(),
}));
clearTimeout(timer); await api.disconnect(); process.exit(0);
