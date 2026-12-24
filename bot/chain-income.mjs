// Finalized computeChannel.Settled and Agent asset issuance, once per channel.
export const AGENT_ASSET='0x9eeb574d95c5fec6786b691f65a4b78ca519c5241883113a15418f44f7f076ee';
import {AGENT_ADDRESS} from './config.mjs';
export const owner=AGENT_ADDRESS;
export const network='0x918abd58fb16306b30ef3886514cfaebffecb4de43e82b6f8ec4795c43cfd800';
const addr=v=>v.toString();
export function parsePayment(events,id,block,miner){
  const found=events.filter(({event:e})=>e.section==='computeChannel'&&e.method==='Settled'&&e.data[0].toHex()===id);
  if(!found.length&&events.some(({event:t})=>t.section==='computeChannel'&&['TimedOutRefunded','ForceOpenExpired','AuditDataForfeited'].includes(t.method)&&t.data[0].toHex()===id))
    throw Object.assign(Error('Finalized channel without payment'),{code:'NO_SETTLEMENT'});
  if(found.length!==1||!found[0].phase.isApplyExtrinsic)throw Error('Missing or ambiguous Settled event');
  const {event:e,phase}=found[0], index=phase.asApplyExtrinsic.toNumber();
  const tx=events.filter(r=>r.phase.isApplyExtrinsic&&r.phase.asApplyExtrinsic.toNumber()===index).map(r=>r.event);
  // Split utility batches at item boundaries before assigning the agent issuance.
  const pos=tx.indexOf(e);
  const marker=t=>t.section==='utility'&&['ItemCompleted','ItemFailed'].includes(t.method);
  const begin=tx.slice(0,pos).findLastIndex(marker)+1;
  const end=tx.findIndex((t,i)=>i>pos&&marker(t));
  const item=tx.slice(begin,end<0?undefined:end);
  if(item.filter(t=>t.section==='computeChannel'&&t.method==='Settled').length!==1||
      !tx.some(t=>t.section==='system'&&t.method==='ExtrinsicSuccess'))throw Error('Unconfirmed or ambiguous transaction');
  const gn=Number(e.data[3].toString()),paid=BigInt(e.data[1].toString());
  if(!Number.isSafeInteger(gn)||gn<0||paid<=0n)throw Error('Invalid finalized amount');
  // assets.Issued and ledger.Issued mirror each other. Do not count both.
  const issued=section=>item.filter(t=>t.section===section&&t.method==='Issued'&&addr(t.data[1])===owner);
  const hits=issued('assets'),fallback=hits.length?hits:issued('ledger');
  if(fallback.some(x=>x.data[0].toHex()!==AGENT_ASSET))throw Error('Agent instrument changed');
  const raw=fallback.reduce((a,t)=>a+BigInt(t.data[2].toString()),0n);
  return {channel:id,miner,gn,settlement_block:block,extrinsic_index:index,paid_raw:String(paid),
    voucher_raw:String(raw),est_voucher:Number(raw)/1e18,source:'finalized_events',cooperative:e.data[4]?.isTrue};
}
export async function atHeight(api,id,miner,block,finalHeight,expectedTx){
  if(api.genesisHash.toHex()!==network||!Number.isSafeInteger(block)||block<=0||block>finalHeight)throw Error('Wrong chain or non-finalized payment');
  const hash=await api.rpc.chain.getBlockHash(block);
  const at=await api.at(hash);
  const [ch,ev]=await Promise.all([at.query.computeChannel.channels(id),at.query.system.events()]);
  const channel=ch.toJSON();
  if(channel?.agent!==owner||channel?.miner!==miner||!Object.hasOwn(channel.state,'closed'))throw Error('Payment account or channel mismatch');
  const p=parsePayment(ev,id,block,miner);
  if(expectedTx){
    const signed=await api.rpc.chain.getBlock(hash);
    const tx=signed.block.extrinsics[p.extrinsic_index]?.hash.toHex();
    if(tx!==expectedTx)throw Error('Settlement hash mismatch');
    p.settle_tx=tx;
  }
  return p;
}
export async function finalizedPayment(api,id,miner,hint,expectedTx){
  const head=await api.rpc.chain.getFinalizedHead(),height=(await api.rpc.chain.getHeader(head)).number.toNumber();
  if(hint)return atHeight(api,id,miner,Number(hint),height,expectedTx);
  const c=(await api.query.computeChannel.channels.at(head,id)).toJSON();
  if(c?.agent!==owner||c?.miner!==miner||!Object.hasOwn(c.state,'closed'))throw Error('Closed channel not yet finalized');
  let lo=Number(c.openedAt),hi=height;
  if(!Number.isSafeInteger(lo)||lo<=0||lo>hi)throw Error('Invalid channel height');
  while(lo<hi){
    const mid=Math.floor((lo+hi)/2),hash=await api.rpc.chain.getBlockHash(mid);
    const sc=(await api.query.computeChannel.channels.at(hash,id)).toJSON();
    if(sc?.agent!==owner||sc?.miner!==miner)throw Error('Channel history unavailable');
    if(Object.hasOwn(sc.state,'closed'))hi=mid;else lo=mid+1;
  }
  return atHeight(api,id,miner,hi,height,expectedTx);
}

import {readdir,readFile,mkdir} from 'node:fs/promises';
import {publish} from './parallel.mjs';
export const payments=new Map();
export const pending=new Map();
const dir='/state/chain-income';
export async function loadLedger(){
  await mkdir(dir,{recursive:true,mode:0o700});
  for(const name of await readdir(dir)){
    if(!/^0x[0-9a-f]{64}\.json$/.test(name))continue;
    const row=JSON.parse(await readFile(dir+'/'+name,'utf8'));
    if(row.channel+'.json'!==name||row.source!=='finalized_events'||!Number.isSafeInteger(row.gn)||!/^\d+$/.test(row.voucher_raw))throw Error('Invalid finalized payment cache');
    payments.set(row.channel,row);
  }
}
export async function remember(j,data){
  if(data.channel!==j.intent?.channelId||data.miner!==j.miner||data.source!=='finalized_events'||!/^0x[0-9a-f]{64}$/.test(data.channel))throw Error('Job payment mismatch');
  const old=payments.get(data.channel);
  if(old){
    if(old.gn!==data.gn||old.voucher_raw!==data.voucher_raw||old.miner!==data.miner)throw Error('Conflicting finalized payment');
    pending.delete(data.channel);return old;
  }
  const row={...data,job:j.id};
  await publish(dir+'/'+row.channel+'.json',JSON.stringify(row)+'\n');
  payments.set(row.channel,row);pending.delete(row.channel);
  return row;
}
export function totals(rows){
  let raw=0n,gn=0,count=0;
  for(const row of rows){raw+=BigInt(row.voucher_raw);gn+=row.gn;count++}
  return {jobs_settled:count,total_gn:gn,voucher_raw:String(raw),vouchers:Number(raw)/1e18};
}
export function syncStatus(s,slots){
  const all=totals(payments.values());
  Object.assign(s,all,{est_vouchers:all.vouchers,earnings_source:'finalized_events',earnings_pending:pending.size});
  s.jobs_failed=Math.max(0,s.jobs_started-slots-s.jobs_settled-pending.size);
  for(const m of Object.values(s.per_miner)){m.ok=0;m.gn=0;}
  for(const p of payments.values()){
    const m=s.per_miner[p.miner.slice(0,8)]??={ok:0,failed:0,gn:0};
    m.ok++;m.gn+=p.gn;
    if(s.recent_failures)delete s.recent_failures[p.job];
  }
  const last=payments.get(s.last_job?.channel);
  if(last&&s.last_job.id===last.job){
    Object.assign(s.last_job,last,{ok:true,payment_pending:false});delete s.last_job.error;
  }
}
