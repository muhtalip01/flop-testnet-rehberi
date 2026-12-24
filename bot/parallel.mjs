import {AsyncLocalStorage} from 'node:async_hooks';
import {writeFile,rename} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';

import {CONCURRENCY} from './config.mjs';
export const concurrency=CONCURRENCY;
export const context=new AsyncLocalStorage();
export const current=()=>context.getStore();
export function serialize(){
  let tail=Promise.resolve();
  return fn=>{
    const result=tail.then(fn);
    tail=result.catch(()=>{});
    return result;
  };
}
export async function publish(path,data){
  const tmp=path+'.'+randomUUID()+'.tmp';
  await writeFile(tmp,data,{mode:0o600});
  await rename(tmp,path);
}
export function localCost(auths,escrow){
  // Reserve the entire escrow even if a partial refund is still pending.
  let fees=0n,held=0n,quoted=false;
  for(const a of auths){
    if(a.method.startsWith('openchannel'))held=escrow;
    if(a.fee_paid_raw==null)quoted=true;
    fees+=BigInt(a.fee_paid_raw??a.fee_quote_raw);
  }
  return {fees,held,quoted,total:fees+held};
}
export function recordFee(auths,r){
  const auth=auths.find(x=>x.tx_hash===r.txHash);
  const event=r.events?.find(e=>e.section==='transactionPayment'&&e.method==='TransactionFeePaid');
  const raw=event?.data?.actualFee??event?.data?.[1];
  if(auth&&raw!=null&&(typeof raw!=='number'||Number.isSafeInteger(raw))){
    try{auth.fee_paid_raw=String(BigInt(raw));}catch{}
  }
}
export function assertNonce(finalized,pool,requested,minimum){
  if(finalized!==pool||pool!==requested||requested<minimum)
    throw Error('Agent nonce not finalized or changed; no new signature');
}
export class SessionPool {
  running=new Map();
  get size(){return this.running.size}
  busy(miner){return [...this.running.values()].some(s=>s.target.miner===miner)}
  reserve(){
    let total=0n;
    for(const s of this.running.values()){
      const c=localCost(s.auths,s.target.escrow);
      total+=s.target.escrow+c.fees;
    }
    return total;
  }
  start(target,task,id=randomUUID()){
    if(this.size>=concurrency||this.busy(target.miner))throw Error('No free slot or duplicate miner');
    if(this.running.has(id))throw Error("Duplicate job ID");
    const s={id,target,at:new Date().toISOString(),auths:[],verified:0,gn:0};
    this.running.set(s.id,s);
    s.done=context.run(s,async()=>{
      try{s.result=await task(s)}catch(e){s.error=e}
      s.finished=true;
      return s;
    });
    return s;
  }
  async wait(ms){
    let timer;
    try{return await Promise.race([...this.running.values()].map(s=>s.done).concat(new Promise(r=>{timer=setTimeout(r,ms)})))}
    finally{clearTimeout(timer)}
  }
  status(){
    return [...this.running.values()].map(s=>({id:s.id,miner:s.target.miner,model:s.target.model,
      started_at:s.at,phase:s.settlementOnly?'settlement_watch':'session',channel:s.channel,turns_verified:s.verified,verified_gn:s.gn,escrow_flop:(Number(s.target.escrow)/1e18).toFixed(6)}));
  }
}
