// Prefer independent miners who actually settled high-compute sessions for this agent.
// Never treats a planned amount, an open job or an unconfirmed receipt as a payment.
export const LARGE_GN = 5_000_000;
export function paidHistory(jobs, {now=Date.now(),escrow,blocked}) {
  const cutoff=now-7*86400000, byMiner=new Map(), seen=new Set();
  for(const j of jobs){
    const t=Date.parse(j.created_at), id=j.intent?.channelId;
    if(!Number.isFinite(t)||t<cutoff||t>now||!id||seen.has(id)||!j.miner||blocked.has(j.miner)||
       j.intent.miner!==j.miner||BigInt(j.intent.escrow)>BigInt(escrow))continue; // jobs at or below the current escrow count
    const paid=(j.outcome==='settled'&&j.paid!==false)||(j.outcome==='closed'&&j.paid===true);
    if(!paid&&j.outcome!=='refunded'&&!(j.outcome==='closed'&&j.paid===false))continue;
    seen.add(id);
    const gn=Number(j.gn);
    const a=byMiner.get(j.miner)??[];
    a.push({t,paid,gn:paid&&Number.isSafeInteger(gn)&&gn>0?gn:0});
    byMiner.set(j.miner,a);
  }
  const scores=new Map();
  for(const [miner,a] of byMiner){
    a.sort((x,y)=>y.t-x.t);
    const peak=Math.max(...a.map(v=>v.gn)), paid=a.filter(x=>x.paid).length;
    if(peak<LARGE_GN||paid*2<a.length||a.slice(0,2).every(v=>!v.paid))continue;
    const mean=a.reduce((s,v)=>s+v.gn,0)/paid;
    const bonus=Math.round((peak+mean)*0.5*paid/a.length);
    scores.set(miner,{peak,paid,refunds:a.length-paid,bonus});
  }
  return new Map([...scores].sort((a,b)=>b[1].bonus-a[1].bonus||a[0].localeCompare(b[0])));
}
export function shortlist(eligible,history,turn){
  const unique=new Map();
  for(const v of eligible)if(!unique.has(v.miner))unique.set(v.miner,v);
  const preferred=[...history.keys()].map(k=>unique.get(k)).filter(Boolean).slice(0,3);
  for(const v of preferred)unique.delete(v.miner);
  const rest=[...unique.values()];
  if(!rest.length)return preferred;
  const start=turn%rest.length;
  return [...preferred,...rest.slice(start),...rest.slice(0,start)].slice(0,Math.max(3,preferred.length+1));
}
// A prior win cannot make a very small offer outrank one with materially more usable work.
export function rankWithHistory(ordered,history){
  // 2026-12-23: direct opens pay by rate x duration, so weigh the miner's settle rate and take 4M G_n off per escrowed FLOP.
  const score=o=>o.potential*Number(o.settle?.rate??1)+(o.potential>=LARGE_GN?Math.min(o.potential*.65,history.get(o.miner)?.bonus??0):0)-Number(o.escrow??0n)/1e18*4e6;
  return [...ordered].sort((a,b)=>score(b)-score(a));
}
