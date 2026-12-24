// Escrow of a job opened with a miner offer. Network fees are separate.
export const TRANSACTION_FEE_CAP = null;
export const SDK_FEE_MULTIPLIER_CAP = 0n;
export const JOB_ESCROW = toRaw(OFFER_ESCROW_FLOP); // TEKLIF_ESCROW_FLOP
export const JOB_ESCROW_FLOOR = JOB_ESCROW;
import {AGENT_ADDRESS as AGENT,OFFER_ESCROW_FLOP,RESERVE,toRaw} from './config.mjs';
const ZERO_CHANNEL='0x'+'00'.repeat(32);
export const existentialDeposit = api => api.consts.balances.existentialDeposit.toBigInt();
export function assertAffordable(free,fee,escrow,deposit) {
  if(free < fee+escrow+deposit)throw Error('Insufficient free balance for this transaction and the chain minimum balance');
}
export async function minimumAgentBalance(api) {
  // Before starting a job, allow for one close at the higher current fee.
  const quotes=await Promise.all([
    api.tx.computeChannel.timeout(ZERO_CHANNEL).paymentInfo(AGENT),
    api.tx.computeChannel.finalize(ZERO_CHANNEL).paymentInfo(AGENT),
  ]);
  // KAPANIS_PAYI=tam keeps enough for the dearest closing call (finalize). hafif keeps the refund call only, so that a
  // 5 FLOP starter wallet can work; a dearer close then waits until it is affordable (canClose in runner.mjs).
  const largest=(RESERVE==='hafif'?quotes.slice(0,1):quotes).reduce((m,q)=>q.partialFee.toBigInt()>m?q.partialFee.toBigInt():m,0n);
  return JOB_ESCROW+largest+existentialDeposit(api);
}
