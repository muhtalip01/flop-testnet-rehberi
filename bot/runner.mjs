import {paidHistory,shortlist,rankWithHistory} from './paid-priority.mjs';
import {yieldBook,yieldOf,perFlop,rankByYield,operatorOf} from './yield.mjs';
let priorityBook=new Map(),yields=yieldBook([]);
import {SessionPool,current,serialize,concurrency,assertNonce,recordFee,localCost,publish} from './parallel.mjs';
const pool=new SessionPool(), wallet=serialize();
const running=()=>pool.running.values(),activeMiner=miner=>pool.busy(miner),activeCount=()=>pool.size;
import {openExpiry,expiredAbsentOpen} from './open-window.mjs';
let nonceFloor=0n,openGuard=null;
const walletSubmit=fn=>wallet(async()=>{
  const slot=current();
  if(!slot||slot.finished||!pool.running.has(slot.id))throw Error('Missing active wallet context');
  const result=await fn(); // SDK waits for finality, including the nonce selection in this lock.
  recordFee(slot.auths,result);
  return result;
});
import {durableSubmit,TX_TIP} from './transactions.mjs';
import {fuseState,channelPaid} from './multi-fuse.mjs';
import {directTerms,SERVED_RATE_MAX,publicEndpoint,responseDeadline,channelPotential,estimateGn,tokensForGn,orderByPotential,jobFloor,lastOpenedAt,usableBlocks,MAX_CHANNEL_BLOCKS,MIN_TURN_GN} from './multi-plan.mjs';
import {JOB_ESCROW,JOB_ESCROW_FLOOR,TRANSACTION_FEE_CAP,SDK_FEE_MULTIPLIER_CAP,minimumAgentBalance,assertAffordable,existentialDeposit} from './fee-policy.mjs';
// Independent testnet miners only. Select the highest usable G_n target from
// signed standing offers, up to three distinct miners in parallel, while the agent has funds. Signing is restricted to
// computeChannel calls that open a channel with the selected miner's offer at exactly the job's escrow, plus that
// channel's settlement and refund calls.
// Stop: create /state/stop; the supervisor does not start another job.
import {listDirectSessionOffers} from '/app/node_modules/.pnpm/@flop-labs+sdk@file+..+repo+sdk+typescript/node_modules/@flop-labs/sdk/dist/compute-channel/direct-offers.js';
import { randomInt, randomUUID } from 'node:crypto';
import { readFile, writeFile, mkdir, access } from 'node:fs/promises';
import { ApiPromise, WsProvider } from '@polkadot/api';
import { Keyring } from '@polkadot/keyring';
import { cryptoWaitReady, decodeAddress } from '@polkadot/util-crypto';
import { runDirectSession, getDirectSessionDiagnostics } from '@flop-labs/sdk';
import {computeChannel} from '@flop-labs/sdk';
const {channelIdV1}=computeChannel;

const GENESIS = '0x918abd58fb16306b30ef3886514cfaebffecb4de43e82b6f8ec4795c43cfd800';
import {AGENT_ADDRESS as ADDRESS,OWN_MINER,RPC,DAILY_CAP_FLOP,DIRECT_MIN_FLOP,DIRECT_MAX_FLOP,RESERVE,SETTLE_RATE} from './config.mjs';
// --dry-run: choose a miner and show the plan; no key is read and nothing is signed. --single: start one job, then stop.
const DRY=process.argv.includes('--dry-run'),SINGLE=process.argv.includes('--single');
const FRCR = 'https://19de86g6ehfgldkkda4064igi4.ingress.cpu.dal.aes.akash.pub';
const MAILBOX = 'https://mailbox.testnet.flop.network';
// The bot stops when the chain changes. Before adding a number here, check that the computeChannel calls are unchanged.
const SUPPORTED_RUNTIMES = new Set([1014058]);
const UNIT = 10n ** 18n;
const toRaw = s => { const [i, f = ''] = String(s).split('.'); return BigInt(i) * UNIT + BigInt((f + '0'.repeat(18)).slice(0, 18)); };
const ESCROW = JOB_ESCROW;
const MAX_ESCROW = ESCROW;
// Direct opens: long channels at the price the chain asks for the miner rate and the duration.
const DIRECT_MIN_ESCROW = toRaw(DIRECT_MIN_FLOP), DIRECT_MAX_ESCROW = toRaw(DIRECT_MAX_FLOP), DIRECT_FEE_ROOM = toRaw('1.2');
const BUDGET = toRaw('1000000000'); // no lifetime limit; GUNLUK_SINIR_FLOP bounds a day
const FEE_MAX_PER_TX = TRANSACTION_FEE_CAP; // null: no fee limit; the balance is checked before every signature
const MIN_SETTLE_RATE = SETTLE_RATE;
import {finalizedPayment,loadLedger,payments,pending,remember,syncStatus} from './chain-income.mjs';
const MAX_TOKENS = 256;
const INFERENCE_MS=255000; // SDK direct-inference ceiling, still limited by remaining channel life
const JOB_TIMEOUT_MS = Number(process.env.JOB_TIMEOUT_MIN ?? '8') * 60000;
const TOKENS_PER_ROW = 32;
const MODEL_PARAMS_B = { 'qwen/qwen3-32b-fp8': 32, 'qwen/qwen3-14b': 14, 'qwen/qwen3-8b': 8 };
const MAX_TURNS = 64, PRICE_PER_GN_FLOP = 2e-8;
// Largest prompt per turn. 32k tokens is proven on 14B (1.39M G_n in ~50 s, 2026-12-17/18); 32B is kept lower because its turn time is unknown.
const TURN_PROMPT_TOKENS = { 'qwen/qwen3-32b-fp8': 24000, 'qwen/qwen3-14b': 32000, 'qwen/qwen3-8b': 32000 };
const TURNS_DEADLINE_MS = MAX_CHANNEL_BLOCKS * 1800 + 10 * 60000, SETTLE_DEADLINE_MS = TURNS_DEADLINE_MS + 30 * 60000; // ~82 and ~112 min
// Estimate the largest session that fits the price, reserved rate, context and signed turn limits.
function turnPlan(model, gnBudget) {
  const p = MODEL_PARAMS_B[model];
  if (!p || !(gnBudget>0)) throw Error('Invalid turn budget');
  const tokens = Math.min(TURN_PROMPT_TOKENS[model] + MAX_TOKENS, tokensForGn(p, gnBudget));
  const rows = Math.floor((tokens - MAX_TOKENS - 400) / TOKENS_PER_ROW);
  if (rows < 1) throw Error('No room for inference');
  return {rows, gn:Math.round(estimateGn(p, tokens))};
}
function multiPlan(model, rate, duration, maxTurns, escrow = ESCROW) {
  const turnLimit=Math.min(MAX_TURNS,Number(maxTurns));
  const maxGn=estimateGn(MODEL_PARAMS_B[model],TURN_PROMPT_TOKENS[model]+MAX_TOKENS);
  const target=Math.floor(Math.min(channelPotential(rate,duration)*0.98,
    Number(escrow)/1e18/PRICE_PER_GN_FLOP*0.95, maxGn*turnLimit));
  if(!Number.isSafeInteger(target)||target<MIN_TURN_GN||!Number.isInteger(turnLimit)||turnLimit<1)return null;
  // Large verified prefixes have value even if a later request fails.
  // Limit each prompt to the tested context. Keep an extra turn available
  // for models whose actual input tokenization is below our estimate.
  const baseline=Math.min(turnLimit,Math.ceil(target/maxGn));
  const ramp=baseline>=3 && baseline<turnLimit;
  const turns=ramp ? Math.min(turnLimit,Math.ceil(target/(maxGn*0.94))+1) : baseline;
  const first=turnPlan(model,ramp?Math.min(maxGn*0.85,target/baseline):target/turns);
  return {target,turns,rows:first.rows,maxGn,ramp};
}
// Rolling 24 h limit on job costs (escrow + fees) from GUNLUK_SINIR_FLOP; 0 means that only the balance limits spending.
const DAILY_CAP = toRaw(Number(DAILY_CAP_FLOP)===0?'1000000000':DAILY_CAP_FLOP), CAP_SINCE = 0;
let lastOpened = 0;
async function spentLast24h() {
  const from = Math.max(CAP_SINCE, Date.now() - 86400000); let sum = 0n;
  for (const l of (await readFile('/state/jobs.log', 'utf8').catch(() => '')).split('\n')) {
    if (!l.includes('"cost_flop"') || !(l.includes('"job_settled"') || l.includes('"job_failed"') || l.includes('"job_payment_pending"'))) continue;
    try { const j = JSON.parse(l); if (Date.parse(j.at) >= from) sum += toRaw(j.cost_flop); } catch {}
  }
  return sum;
}
const MAX_OPEN_CHANNELS = 6; // 2026-12-17: escrow is now ~0.4 FLOP, so failed jobs waiting for their timeout refund lock little; 3 kept the bot idle
const ONCE = process.argv.includes('--once');
const STATUS = '/state/status.json';
const BUDGET_FILE = '/state/accounting.json';
const STOP = '/state/stop';
const JOURNALS = '/state/jobs';
if (JOB_ESCROW_FLOOR !== ESCROW || !(BUDGET > 0n) || !(MAX_TOKENS >= 128 && MAX_TOKENS <= 4096)) throw Error('Bad configuration');

const sleep = ms => new Promise(r => setTimeout(r, ms));
const flop = raw => (Number(BigInt(raw) / 10n ** 12n) / 1e6).toFixed(6);
const stringify = v => JSON.stringify(v, (_, x) => typeof x === 'bigint' ? x.toString() : x instanceof Uint8Array ? '0x' + Buffer.from(x).toString('hex') : x, 2);
const exists = p => access(p).then(() => true, () => false);
const log = (event, extra = {}) => console.log(JSON.stringify({ at: new Date().toISOString(), event, ...(current()?{job:current().id}:{}), ...extra }));
// Large jobs run over several turns of one channel. Falls back to the stock single-turn session when the
// module cannot load or /state/single-turn exists.
let runDirectSessionMulti = null, multiDiagnostics = null;
try { ({ runDirectSessionMulti, multiDiagnostics } = await import('./direct-session-multi.mjs')); } catch (e) { log('multi_turn_unavailable', { error: String(e?.message ?? e).slice(0, 300) }); }

const status = { max_tokens:MAX_TOKENS,output_test:'fixed',started_at: new Date().toISOString(), state: 'starting', escrow_floor_flop: flop(ESCROW), max_escrow_flop: flop(DIRECT_MAX_ESCROW), budget_flop: null,
  fee_limits: {per_transaction_flop:null,per_job_fee_flop:null,sdk_multiplier_limit_disabled:true},
  spent_flop: null, jobs_started: 0, jobs_settled: 0, jobs_failed: 0, total_gn: 0, est_vouchers: 0, last_job: null, balance_flop: null, per_miner: {} };
const saveStatus = () => {syncStatus(status,pool.size);return publish(STATUS, stringify({ ...status, concurrency,active_jobs:pool.status(),active_count:pool.size, updated_at: new Date().toISOString() }) + '\n').catch(e=>log('status_error',{error:e.message}));};
try { const old=JSON.parse(await readFile(STATUS,'utf8')); for(const k of ['jobs_started','jobs_settled','jobs_failed','total_gn','est_vouchers','per_miner','last_job','spent_24h_flop','recent_failures']) if(old[k]!==undefined)status[k]=old[k]; } catch {}
// Spend = baseline - current free balance, so escrow that comes back (refund or settlement change) is counted back.
// The baseline is fixed the first time this accounting runs: current free balance + what was spent before it.
let baseline = null;
async function loadSpent() {
  let b = {}; try { b = JSON.parse(await readFile(BUDGET_FILE, 'utf8')); } catch {}
  if (b.baseline_raw) baseline = BigInt(b.baseline_raw);
  else { baseline = (await finalizedFree()) + BigInt(b.spent_raw ?? '0'); }
  return refreshSpent();
}
async function refreshSpent() { const free=await finalizedFree(); return baseline>free?baseline-free:0n; }
async function saveSpent(spent) { await writeFile(BUDGET_FILE, stringify({ baseline_raw: baseline.toString(), spent_raw: spent.toString(), spent_flop: flop(spent), budget_flop: null, updated_at: new Date().toISOString() }) + '\n'); }

// ---------- synthetic analysis prompts ----------
const pick = a => a[randomInt(a.length)];
const regions = ['North', 'South', 'East', 'West', 'Central'], products = ['Alpha', 'Beta', 'Gamma', 'Delta', 'Epsilon', 'Zeta'];
function contextBlock(count) {
  const rows = ['id,month,region,product,units,unit_price,discount_pct,latency_ms'];
  for (let i = 1; i <= count; i++) rows.push(`${5000 + i},2026-${String(1 + randomInt(12)).padStart(2, '0')},${pick(regions)},${pick(products)},${1 + randomInt(90)},${(5 + randomInt(9500) / 100).toFixed(2)},${randomInt(31)},${20 + randomInt(900)}`);
  return '\n\nReference dataset (use it for examples, test data and any numbers you need):\n' + rows.join('\n');
}
// Synthetic batches only. Each question needs the supplied data and fits a short response.
function buildPrompt(rows) {
  const field=pick(['latency_ms','discount_pct','units','unit_price']);
  const group=pick(['region','product','month']);
  const task=pick([
    'Find the top three rows by '+field+' and include their IDs and values. Break ties by ascending ID.',
    'Find the largest range of '+field+' by '+group+'. Include the group and the two extreme rows.',
    'Find the highest '+field+' in each '+group+' and flag ties.',
    'Compare the mean '+field+' by '+group+' and report the two largest groups by mean.'
  ]);
  return 'Audit the synthetic sales table. '+task+' Include a SQL query to verify the result on sales. Show the supporting row IDs, calculations, and any relevant ties. /no_think'+contextBlock(rows);
}

// Log every HTTP call to a miner endpoint (host, path, status, time) so a stalled session shows where it waits.

const realFetch = globalThis.fetch;
// Signed standing offers from public independent miners. Only ask listed hosts.
// Keep the signed bytes in RAM, so SDK discovery and the subsequent open can
// independently check the same nonce/signature without publishing someone else's ad.
import { randomBytes } from 'node:crypto';
import {verifyMinerEndpointAd, fetchSessionInfoProof,verifySessionInfoProof} from '/app/node_modules/.pnpm/@flop-labs+sdk@file+..+repo+sdk+typescript/node_modules/@flop-labs/sdk/dist/miner-admission.js';
const CACHE_INDEX='https://signed-offer-cache.invalid', signedRows=new Map();
const mirrors=['https://flop-fast-index.xyz','https://flopmesh.com'];
async function getSmall(url,post=false){
 const r=await realFetch(url,{redirect:'error',signal:AbortSignal.timeout(8500),...(post?{method:'POST',headers:{'content-type':'application/json'},body:'{}'}:{})});
 if(!r.ok){await r.body?.cancel();throw Error('HTTP '+r.status)}
 const chunks=[];let n=0;for await(const chunk of r.body){n+=chunk.length;if(n>(post?16384:1800000))throw Error('response too large');chunks.push(chunk)}
 return JSON.parse(Buffer.concat(chunks).toString());
}
async function freshProof(o,enclave){
 const genesisHash=Buffer.from(GENESIS.slice(2),'hex'),account=decodeAddress(o.miner);
 const {ad}=await getSmall(FRCR+'/v1/directory/miners/'+o.miner+'/ad');
 const verified=verifyMinerEndpointAd(ad,genesisHash);
 if(!verified || verified.endpoint!==o.endpoint || !Buffer.from(verified.account).equals(account) ||
 (enclave && !Buffer.from(verified.enclaveKey).equals(enclave)) || verified.issuedAtMs>Date.now()+60000)throw Error('directory signature mismatch');
 const challenge=randomBytes(32);
 const proof=await fetchSessionInfoProof(o.endpoint,challenge,realFetch,2);
 if(!verifySessionInfoProof(proof,{...verified,challenge})||proof.model_identity.requested_slug!==o.model||
 (enclave&&('0x'+proof.model_identity.model_hash!==o.model_hash||proof.model_identity.precision!==o.precision)))throw Error('endpoint proof or model mismatch');
 return {enclave:'0x'+Buffer.from(verified.enclaveKey).toString('hex'),model_hash:'0x'+proof.model_identity.model_hash,precision:proof.model_identity.precision};
}
// Miners we can open with directly, without their offer. Escrow = the chain's price for rate x duration, within `budget`.
async function directCandidates(pool,minRate,budget){
 if(budget<DIRECT_MIN_ESCROW)return;
 const rows=(await getSmall(FRCR+'/v1/directory/miners?limit=500')).miners;
 const eligible=rows.filter(v=>v.ok===true&&!v.stale_ad&&!v.busy&&v.miner!==OWN_MINER&&v.miner!==ADDRESS&&
  /^5[1-9A-HJ-NP-Za-km-z]{47}$/.test(v.miner)&&publicEndpoint(v.endpoint)&&Object.hasOwn(MODEL_PARAMS_B,v.model)&&
  !activeMiner(v.miner)&&(cooldown.get(v.miner)??0)<=Date.now()&&v.sessions_24h?.settle_rate>=minRate&&v.sessions_24h.settle_rate<=1&&v.sessions_24h.settled>=5&&
  Math.abs(Date.now()-Date.parse(v.last_ok))<3600000);
 if(!eligible.length)return;
 const chain=await connect(),tariff=chain.consts.computeChannel.unconsentedReservationTariff?.toString();
 if(!tariff)throw Error('chain has no direct open tariff');
 const rates=await chain.query.computeChannel.minerCapacityReservationRate.multi(eligible.map(v=>v.miner));
 const planned=eligible.map((v,i)=>{
  const rate=Number(rates[i].toString()),{window,escrow}=rate>0?directTerms(rate,budget,tariff,DIRECT_MIN_ESCROW):{window:0,escrow:0n};
  const plan=window>=1200?multiPlan(v.model,Math.min(rate,SERVED_RATE_MAX),window,1024,escrow):null;
  return plan&&{v,rate,window,plan,escrow,score:perFlop(yields,{potential:plan.target,endpoint:v.endpoint,settle:{rate:v.sessions_24h.settle_rate},escrow})};
 }).filter(Boolean).sort((a,b)=>b.score-a.score);
 const best=planned.slice(0,8);
 log('direct_candidates',{eligible:eligible.length,planned:planned.length,budget_flop:flop(budget),checking:best.map(o=>o.v.miner.slice(0,8)+':'+o.rate+':'+flop(o.escrow).slice(0,4))});
 await Promise.all(best.map(async({v,rate,window,plan,escrow})=>{
  try{
   if(!(await hasRoom(v.miner,rate)))return;
   const p=await freshProof({miner:v.miner,model:v.model,endpoint:v.endpoint},null);
   pool.push({miner:v.miner,model:v.model,endpoint:v.endpoint,model_hash:p.model_hash,precision:p.precision,settle:{rate:v.sessions_24h.settle_rate},indexerUrl:MAILBOX,
    rate,plan,potential:plan.target,escrow,max_turns:1024,max_duration_blocks:window,direct:{enclave:p.enclave,maxTurns:Math.min(1024,plan.turns+2)}});
  }catch(e){log('direct_skip',{miner:v.miner.slice(0,8),error:e.message.slice(0,120)})}
 }));
}
async function secondary(pool,multi,minRate){
 const rows=(await getSmall(FRCR+'/v1/directory/miners?limit=500')).miners;
 const eligible=rows.filter(v=>v.ok===true&&!v.stale_ad&&!v.busy&&v.miner!==OWN_MINER&&v.miner!==ADDRESS&&
 /^5[1-9A-HJ-NP-Za-km-z]{47}$/.test(v.miner)&&publicEndpoint(v.endpoint)&&Object.hasOwn(MODEL_PARAMS_B,v.model)&&
 !activeMiner(v.miner)&&(cooldown.get(v.miner)??0)<=Date.now()&&v.sessions_24h?.settle_rate>=minRate&&v.sessions_24h.settle_rate<=1&&v.sessions_24h.settled>=5&&
 Math.abs(Date.now()-Date.parse(v.last_ok))<3600000);
 const chain=await connect();
 const selected=eligible.sort((a,b)=>b.sessions_24h.settle_rate-a.sessions_24h.settle_rate);
 const choices=shortlist(selected,priorityBook,Math.floor(Date.now()/55000));
 log('secondary_candidates',{eligible:eligible.length,checking:choices.map(o=>o.miner.slice(0,8))});
 const probe=async v=>{
  try {
   const signed=await getSmall(v.endpoint+'/session/offer',true), s=signed.offer;
   if(!s||s.miner!==v.miner||s.forward||!/^0x[0-9a-f]{64}$/.test(s.modelHash)||!Number.isInteger(s.precision)||BigInt(s.minEscrow)<=0n||BigInt(s.minEscrow)>ESCROW) return;
   signedRows.set(v.miner,{offer:s,minerSignature:signed.minerSignature});
   const live=await listDirectSessionOffers({api:chain,indexerUrl:CACHE_INDEX,miner:v.miner,modelHash:Buffer.from(s.modelHash.slice(2),'hex'),precision:s.precision,maxFlop:ESCROW});
   const offer=live.offers[0]?.offer;if(!offer||offer.expiry<=live.finalizedBlock+32n)return;
   const rate=Number((await chain.query.computeChannel.minerCapacityReservationRate(v.miner)).toString());
   const duration=Number(offer.maxDuration), plan=multiPlan(v.model,rate,duration,multi?offer.maxTurns:1);
   if(!plan||!(await hasRoom(v.miner,rate)))return;
   const o={miner:v.miner,model:v.model,endpoint:v.endpoint,model_hash:s.modelHash,precision:s.precision,settle:{rate:v.sessions_24h.settle_rate},indexerUrl:CACHE_INDEX,rate,plan,potential:plan.target,escrow:ESCROW,max_turns:offer.maxTurns,max_duration_blocks:duration};
   await freshProof(o,offer.enclaveKey);
   pool.push(o);
  }catch(e){log('secondary_skip',{miner:v.miner.slice(0,8),error:e.message.slice(0,120)})}
 };
 await Promise.all(choices.map(probe));
 if(new Set(pool.map(o=>o.miner)).size<concurrency-activeCount()){
   const seen=new Set(choices.map(o=>o.miner));
   const rest=shortlist(selected.filter(v=>!seen.has(v.miner)),new Map(),Math.floor(Date.now()/55000));
   log('secondary_more',{checking:rest.map(o=>o.miner.slice(0,8))});
   await Promise.all(rest.map(probe));
 }
}


globalThis.fetch = async (input, init) => {
  const url = new URL(typeof input === 'string' ? input : input.url ?? String(input));
  if(url.origin===CACHE_INDEX){
    const row=signedRows.get(url.searchParams.get('miner'));
    if(url.pathname!=='/api/session-offers'||(init?.method??'GET')!=='GET'||!row||row.offer.modelHash!==url.searchParams.get('model'))throw Error('No matching signed offer');
    return Response.json({data:[row]});
  }
  const t = Date.now();
  if (url.host.includes('akash.pub') || url.host.includes('mailbox')) return realFetch(input, init);
  log('http_start', { host: url.host, path: url.pathname, method: init?.method ?? 'GET' });
  try { const r = await realFetch(input, init); log('http_done', { host: url.host, path: url.pathname, status: r.status, ms: Date.now() - t }); if(r.status>=500&&url.pathname==='/session/turn')current()?.fail?.(new Error('Remote miner returned HTTP '+r.status+' during inference'));return r; }
  catch (e) { log('http_error', { host: url.host, path: url.pathname, error: e.message, ms: Date.now() - t }); throw e; }
};

// ---------- live offer selection ----------
const cooldown = new Map(); // miner -> until (ms)
let MODELS = ['qwen/qwen3-32b-fp8', 'qwen/qwen3-14b', 'qwen/qwen3-8b', 'qwen/qwen3-4b', 'qwen/qwen3-1.7b'];
async function refreshModels() {
  try { const r = await fetch(`${FRCR}/v1/market/board`, { signal: AbortSignal.timeout(30000) });
    if (r.ok) { const m = ((await r.json()).models ?? []).map(x => x.model).filter(Boolean); if (m.length) MODELS = m; } } catch {}
}
async function pickMiner(directBudget) {
  const now = Date.now();
  await refreshModels();
  const minRate=Math.max(0.5,MIN_SETTLE_RATE), listings=new Map();
  let sourceErrors=0;
  const models=[...new Set([...MODELS,...Object.keys(MODEL_PARAMS_B)])].filter(m=>Object.hasOwn(MODEL_PARAMS_B,m));
  await Promise.all(models.map(async model=>{
    try {
      const r=await fetch(FRCR+'/v1/offers?model='+encodeURIComponent(model)+'&min_settle_rate='+minRate+'&limit=500',{signal:AbortSignal.timeout(30000)});
      if(!r.ok)throw Error('listing '+r.status);
      for(const o of (await r.json()).offers??[]){
        const checks=o.checks??{}, score=Number(o.settle?.rate);
        if(activeMiner(o.miner)||o.model!==model||o.miner===OWN_MINER||o.miner===ADDRESS||o.forward||!Number.isFinite(score)||score<minRate||score>1||
          !/^0x[0-9a-f]{64}$/i.test(o.model_hash)||!(Number(o.min_escrow_flop)>0&&Number(o.min_escrow_flop)<=Number(ESCROW)/1e18)||
          (cooldown.get(o.miner)??0)>now||!o.endpoint?.startsWith('https://')||
          !checks.signature||!checks.listed||!checks.enclave_matches_endpoint||!checks.endpoint_ok)continue;
        // A stale nonce or expiry in the directory may have a replacement in the signed index.
        if(o.buyable!==true && (!o.why_not?.length||!o.why_not.every(x=>/^(nonce |expired$)/i.test(x))))continue;
        const key=[o.miner,o.model_hash,o.precision].join('/');
        if(!listings.has(key)||o.buyable)listings.set(key,o);
      }
    }catch(e){sourceErrors++;log('directory_error',{model,error:e.message});}
  }));
  const items=[...listings.values()],pool=[];
  const multi=!!runDirectSessionMulti && !(await exists('/state/single-turn'));
  if(items.length){
    const chain=await connect();
    const rates=await chain.query.computeChannel.minerCapacityReservationRate.multi(items.map(o=>o.miner));
    for(let i=0;i<items.length;i+=3)await Promise.all(items.slice(i,i+3).map(async (o,j)=>{
      const rate=Number(rates[i+j].toString());
      if(!(rate>0))return;
      try{
        let live,indexerUrl,problem;
        for(const site of [MAILBOX,...mirrors]){
          try{
            const r=await listDirectSessionOffers({api:chain,indexerUrl:site,miner:o.miner,modelHash:Buffer.from(o.model_hash.slice(2),'hex'),precision:Number(o.precision),maxFlop:ESCROW});
            if(r.offers.some(x=>x.offer.expiry>r.finalizedBlock+30n)){live=r;indexerUrl=site;break}
          }catch(e){problem=e}
        }
        if(!live){if(problem)throw problem;return}
        for(const {offer:v} of live.offers){
          if(v.expiry<=live.finalizedBlock+30n||v.minEscrow>ESCROW||v.forward)continue;
          const duration=Number(v.maxDuration);
          const plan=multiPlan(o.model,rate,duration,multi?v.maxTurns:1);
          if(plan){if(indexerUrl!==MAILBOX)await freshProof(o,v.enclaveKey);pool.push({...o,indexerUrl,rate,plan,potential:plan.target,escrow:ESCROW,max_turns:v.maxTurns,max_duration_blocks:duration});}
        }
      }catch(e){log('offer_check_failed',{miner:o.miner.slice(0,8),error:e.message.slice(0,160)});}
    }));
  }
  // A directory offer may be full. Also ask a few miners directly. Not in a dry run: a signed offer holds a place at the miner.
  try{if(!DRY)await secondary(pool,multi,minRate)}catch(e){log('secondary_unavailable',{error:e.message.slice(0,120)})}
  if(multi)try{await directCandidates(pool,minRate,directBudget)}catch(e){log('direct_unavailable',{error:e.message.slice(0,120)})}
  const ranked=rankByYield(pool,yields);
  log('candidate_pool',{listings:items.length,offers:ranked.length,sourceErrors,minRate,models:models.length,best_potential_gn:Math.max(0,...ranked.map(o=>o.potential)),preferred:ranked[0]?priorityBook.has(ranked[0].miner):false});
  const seen=new Set(), floor=jobFloor(Date.now()-lastOpened), small=ranked.filter(o=>o.potential<floor).length;
  if(small)log('small_jobs_skipped',{floor,skipped:small,left:ranked.length-small});
  // One job per operator first: jobs at one operator tend to fail together.
  const inUse=new Set([...running()].map(s=>operatorOf(s.target.endpoint))), big=ranked.filter(o=>o.potential>=floor);
  const order=[...big.filter(o=>!inUse.has(operatorOf(o.endpoint))),...big.filter(o=>inUse.has(operatorOf(o.endpoint)))];
  log('yield_rank',{mean:+yields.mean.toFixed(2),in_use:[...inUse],top:order.slice(0,6).map(o=>[o.miner.slice(0,8),operatorOf(o.endpoint),+(o.potential/1e6).toFixed(0),+yieldOf(yields,o.endpoint).toFixed(2),+(perFlop(yields,o)/1e6).toFixed(2)].join(' '))});
  for(const o of order){
    if(activeMiner(o.miner)||seen.has(o.miner))continue;
    seen.add(o.miner);
    if(await hasRoom(o.miner,o.rate))return {...o,score:Number(o.settle.rate),pool:ranked.length,cap:capOf.get(o.miner)};
  }
  return null;
}
const capOf = new Map();
async function hasRoom(miner,expectedRate) {
  try {
    const a = await connect();
    const block = (await a.rpc.chain.getHeader()).number.toNumber();
    const caps = (await a.query.hwCalibration.benchmarkBurstCaps(miner)).toJSON();
    if (!caps) return false;
    const rate = Number((await a.query.computeChannel.minerCapacityReservationRate(miner)).toString());
    const live = (await a.query.computeChannel.minerCapacityReservations(miner)).toJSON() ?? [];
    const used = live.filter(r => Number(r.lapsesAt) > block).reduce((s, r) => s + Number(r.rateGnPerSec), 0);
    capOf.set(miner, Number(caps.capGflopsPerSec)); const room=rate===expectedRate&&used+rate<=Number(caps.capGflopsPerSec);log('capacity_probe',{miner,room,used,rate,cap:Number(caps.capGflopsPerSec)});return room;
  } catch(e) { log('capacity_probe_error',{miner,error:e.message});return false; }
}

// ---------- chain ----------
let api;
async function connect() {
  if (api?.isConnected) return api;
  if(api&&pool.size)throw Error('Waiting for RPC reconnection without disconnecting active sessions');
  try { await api?.disconnect(); } catch {}
  api = await Promise.race([ApiPromise.create({ provider: new WsProvider(RPC, 2000), noInitWarn: true }), sleep(45000).then(() => { throw Error('RPC connect timeout'); })]);
  if (api.genesisHash.toHex() !== GENESIS) throw Error('Wrong Testnet genesis');
  return api;
}
async function snapshot() {
  const a = await connect();
  const runtime = a.runtimeVersion.specVersion.toNumber();
  if (!SUPPORTED_RUNTIMES.has(runtime) || (runtime === 1014058 && a.runtimeVersion.transactionVersion.toNumber() !== 2)) throw Error('Runtime changed to ' + runtime + '; recheck SDK compatibility');
  const at = await a.at(await a.rpc.chain.getFinalizedHead());
  const free = BigInt((await at.query.system.account(ADDRESS)).data.free.toString());
  const {readdir}=await import('node:fs/promises');let active=0,unknownOpen=false;for(const f of await readdir(JOURNALS).catch(()=>[])){if(!f.endsWith('.json'))continue;const j=JSON.parse(await readFile(JOURNALS+'/'+f,'utf8'));if(!pool.running.has(j.id)&&!FINAL.has(j.outcome)&&!j.waits_for_cheaper_close&&j.intent?.channelId)active++;if(j.outcome==='waiting_signed_open'||j.outcome==='unknown_immortal_open')unknownOpen=true;}
  const bestNonce = (await a.query.system.account(ADDRESS)).nonce.toNumber();
  const nextIndex = (await a.rpc.system.accountNextIndex(ADDRESS)).toNumber();
  return { runtime, free, active:active+pool.size, minimumBalance:await minimumAgentBalance(a), pending: nextIndex > bestNonce || unknownOpen };
}
async function finalizedFree() {
  const a = await connect();
  return BigInt((await (await a.at(await a.rpc.chain.getFinalizedHead())).query.system.account(ADDRESS)).data.free.toString());
}

// ---------- one job ----------
async function runJob(pair, runtime, balanceBefore, target) {
  const slot=current(),id=slot.id;
  const journalPath = `${JOURNALS}/${id}.json`;
  const journal = { version: 1, id, created_at: new Date().toISOString(), outcome: 'prepared', miner: target.miner, endpoint: target.endpoint, authorizations: slot.auths };
  const save = () => publish(journalPath, stringify(journal));
  await writeFile(journalPath, stringify(journal), { mode: 0o600, flag: 'wx' });
  let abandoned = false;let transportReject;const transportFailure=new Promise((_,reject)=>{transportReject=reject});transportFailure.catch(()=>{});slot.fail=e=>{if(journal.multi){/* the turn itself is repeated (TURN_RETRY_DELAYS); the job timer bounds a first turn that never comes */log('turn_http_error',{job:id,error:e.message});return;}abandoned=true;transportReject(e)}; // verified turns: the session settles them
  const signer = { address: ADDRESS, signer: { async signPayload(payload) {
    if (abandoned) throw Error('Job abandoned after its time limit; the channel is left to time out and refund');
    if (payload.genesisHash !== GENESIS || payload.address !== ADDRESS || Number(BigInt(payload.specVersion)) !== runtime) throw Error('Signing identity/runtime changed');
    const call = api.registry.createType('Call', payload.method);
    const tx = api.tx[call.section][call.method](...call.args);
    if (tx.method.toHex() !== payload.method) throw Error('Signing call reconstruction changed the payload');
    const method = tx.method.method.replace(/_/g, '').toLowerCase();
    const allowed = new Set(['openchannel', 'openchannelwithprofiledoffer', 'openchannelwithoffer', 'settle', 'forcesettle', 'finalize', 'timeout']);
    if (tx.method.section !== 'computeChannel' || !allowed.has(method)) throw Error('Unexpected spending call ' + tx.method.section + '.' + method);
    const isOpen = method.startsWith('openchannel');
    const args = Object.fromEntries(tx.method.meta.args.map((a, i) => [a.name.toString().replace(/_/g, '').toLowerCase(), tx.method.args[i]]));
    if (isOpen) {
      if (journal.authorizations.some(a => a.method.startsWith('openchannel'))) throw Error('Only one channel per job');
      const direct = method === 'openchannel';
      if (direct !== !!target.direct) throw Error('Unexpected kind of open');
      if (direct && (Number(args.sla.maxDuration) !== target.max_duration_blocks || Number(args.sla.maxTurns) !== target.direct.maxTurns ||
        args.enclavekey.toHex() !== target.direct.enclave || args.modelhash.toHex() !== target.model_hash)) throw Error('Direct open differs from the plan');
      const offer = direct ? { nonce: args.nonce.toString() } : args.offer.toJSON();
      const miner = api.registry.createType('AccountId', direct ? args.miner : args.offer.miner).toString();
      if (miner !== target.miner || miner === OWN_MINER) throw Error('Unexpected recipient ' + miner);
      if (BigInt(args.escrow.toString()) !== target.escrow || (direct ? target.escrow < DIRECT_MIN_ESCROW || target.escrow > DIRECT_MAX_ESCROW : target.escrow !== MAX_ESCROW)) throw Error('Unexpected escrow');
      journal.intent = { channelId: channelIdV1(api.genesisHash.toU8a(), decodeAddress(ADDRESS), decodeAddress(miner), BigInt(offer.nonce)), miner, escrow: target.escrow, offerNonce: String(offer.nonce) };
      slot.channel = journal.intent.channelId = '0x' + Buffer.from(journal.intent.channelId).toString('hex');
    } else if (args.channelid?.toHex() !== journal.intent?.channelId) {
      throw Error('Refund call for a channel this job did not open');
    }
    if (!isOpen) {
      const finalView=await api.at(await api.rpc.chain.getFinalizedHead());
      const c=(await finalView.query.computeChannel.channels(journal.intent.channelId)).toJSON();
      const state=c?.state&&Object.keys(c.state)[0].toLowerCase();const height=(await finalView.query.system.number()).toNumber();
      if(method==='timeout'&&(state!=='open'||height<=Number(c.lastAttestedAt)+Number(c.sla.maxDuration)+1))throw Error('Refund deadline not reached; do not pay for a premature timeout');
      if(method==='finalize'&&(state!=='settling'||height<=Number(c.state.settling.challengeEnd)))throw Error('Settlement challenge window not finished');
      if(['settle','forcesettle'].includes(method)&&state!=='open')throw Error('Channel already terminal; do not resubmit settlement');
    }
    const fee = await tx.paymentInfo(ADDRESS, { nonce: payload.nonce, tip: payload.tip, era: payload.era, blockHash: payload.blockHash });
    const feeRaw = BigInt(fee.partialFee.toString()) + BigInt(payload.tip ?? 0); // the quote leaves the tip out
    const view=await api.at(await api.rpc.chain.getFinalizedHead());
    const account=await view.query.system.account(ADDRESS);
    assertNonce(account.nonce.toBigInt(),(await api.rpc.system.accountNextIndex(ADDRESS)).toBigInt(),BigInt(payload.nonce),nonceFloor);
    const free=account.data.free.toBigInt(),deposit=existentialDeposit(api);
    const closing=isOpen?(await minimumAgentBalance(api))-deposit-ESCROW:0n;
    assertAffordable(free,feeRaw,isOpen?target.escrow+closing*BigInt(pool.size):0n,deposit);
    if(isOpen&&((await exists(STOP))||(await spentLast24h())+pool.reserve()+feeRaw>DAILY_CAP))
      throw Error('Stop requested or daily allowance insufficient');
    let authHead;
    if(isOpen) {
      const [used,h,room]=await Promise.all([target.direct?{isNone:true}:api.query.computeChannel.usedOfferNonces(target.miner,args.offer.nonce),api.rpc.chain.getHeader(),hasRoom(target.miner,target.rate)]);
      authHead=h.number.toNumber();
      if(!used.isNone||(!target.direct&&BigInt(args.offer.expiry.toString())<=BigInt(h.number.toString())+12n)||!room)throw Error('Offer used, expiring or capacity changed before signing');
    }
    if(abandoned||slot.finished)throw Error('Session no longer active');
    const signed = api.registry.createType('ExtrinsicPayload', payload, { version: payload.version }).sign(pair);
    tx.addSignature(ADDRESS, signed.signature, payload);
    nonceFloor=BigInt(payload.nonce)+1n;
    journal.authorizations.push({ method, tx_hash: tx.hash.toHex(), tx_hex:tx.toHex(), nonce: BigInt(payload.nonce).toString(), fee_quote_raw: feeRaw.toString(), signed_at: new Date().toISOString() });
    openGuard=null;
    if (isOpen) {
      journal.outcome='open_signed';
      const end=openExpiry(tx.era,authHead);
      if(end){
        journal.open_death_upper=end;
        openGuard={nonce:BigInt(payload.nonce),end,job:id,channel:journal.intent.channelId};
      }
    }
    await save();
    log('tx_signed', { job: id, method, miner: target.miner.slice(0, 8), fee_flop: flop(feeRaw) });
    return { id: journal.authorizations.length, signature: signed.signature };
  } } };
  const multi = !!runDirectSessionMulti && !(await exists('/state/single-turn'));
  const plan = target.plan;
  if (!multi && plan.turns>1) throw Error('Multi-turn unavailable before opening');
  const prompt = buildPrompt(plan.rows), later = [];
  journal.max_tokens=MAX_TOKENS; journal.gn_target = plan.target; journal.context_rows = plan.rows; journal.turns_planned = plan.turns; journal.multi = multi; journal.more_prompt_chars = later;
  log('gn_plan', { job: id, max_tokens:MAX_TOKENS, model: target.model, multi, gn_target: plan.target, turns: plan.turns, rows: plan.rows, rate: target.rate ?? null, duration: target.max_duration_blocks ?? null, usable_blocks: usableBlocks(target.max_duration_blocks ?? 1200), cap: target.cap ?? null, offer_turns: target.max_turns ?? null });
  const nextTurn = (t, room, done) => {
    const left=Math.min(room,plan.target-done);
    if(left<MIN_TURN_GN)return null;
    const ceiling=plan.maxGn;
    const needed=Math.min(plan.turns-t,Math.max(1,Math.ceil(left/ceiling)));
    const n=turnPlan(target.model,Math.min(ceiling,left/needed));
    const text=buildPrompt(n.rows);later.push(text.length);return {prompt:text,gn:n.gn};
  };
  journal.prompt_chars = prompt.length; journal.prompt = prompt; await save();
  let liveTurnUntil=0, firstError=null;
  const t0 = Date.now();
  try {
    if(!runDirectSessionMulti)throw Error('Shared wallet adapter unavailable');
    const session = runDirectSessionMulti({ api, signer, walletSubmit, miner: target.miner, model: target.model, endpoint: target.endpoint, prompt,
      nextTurn, maxTurns: plan.turns, minDurationBlocks: target.max_duration_blocks, turnsDeadlineMs: t0 + TURNS_DEADLINE_MS, turnTimeoutMs: 150000, inferenceTimeoutMs: INFERENCE_MS,
      onTurnWait: until=>{liveTurnUntil=until}, jobActive:()=>!abandoned&&!slot.finished,
      closeTimeoutMs: 300000, onPreClose: r => log('pre_close', { job: id, ...r }), onRetry: r => log('rpc_retry', { job: id, ...r }),
      // Turn records the miner has put on chain so far; null (unknown) never holds a turn back.
      recordedTurns: async () => { try { const v = await Promise.race([api.query.computeChannel.sessionEvidenceRegistrations(journal.intent.channelId), sleep(15000).then(() => null)]); return v ? (v.toJSON()?.[0]?.length ?? 0) : null; } catch { return null; } },
      activeSignedOpen: channel => !abandoned && !slot.finished && journal.intent?.channelId==='0x'+Buffer.from(channel).toString('hex')
        && journal.authorizations.some(a=>a.method.startsWith('openchannel')&&a.tx_hash),
      onBacklog: (t, unrecorded) => log('turn_waits_for_records', { job: id, turn: t, unrecorded }),
      onTurnSkip: (t, why) => log('turn_skipped', { job: id, turn: t, why }),
      onTurnError: (t,e) => {
        const reason=String(e?.message??e).split('\n')[0].slice(0,180);
        if(t===0)firstError=reason;
        log('turn_failed',{job:id,turn:t,error:reason});
      },
      maxTokens: MAX_TOKENS, maxFlop: target.escrow, maxFeeMultiplierRaw: SDK_FEE_MULTIPLIER_CAP, via: target.direct?'force':'offer', indexerUrl: target.indexerUrl??MAILBOX,
      direct: target.direct?{enclaveKey:Buffer.from(target.direct.enclave.slice(2),'hex'),modelHash:Buffer.from(target.model_hash.slice(2),'hex'),precision:target.precision,maxTurns:target.direct.maxTurns,maxDuration:target.max_duration_blocks}:undefined,
      async onVerified(receipt, claim, turn = 0) { if(abandoned||slot.finished)throw Error('Expired job');slot.verified=turn+1;slot.gn+=Number(receipt.gN??0);journal.verified = { receipt, claim }; journal.turns_verified = turn + 1; journal.outcome = 'verified_output'; await save(); log('turn_verified', { job: id, turn, input_tokens:Number(receipt.promptTokens), output_tokens:Number(receipt.completionTokens), latency_ms:Number(receipt.latencyMs), finish:receipt.finishReason, gn: Number(receipt.gN ?? 0) }); } });
    session.catch(() => {});
    // Give up on a miner that never delivers output; once output is verified use the separate settlement deadline.
    // A job given up after verification is force-settled later by reconcile() from the journal's claim.
    let timer;
    const result = await Promise.race([session,transportFailure, new Promise((_, rej) => {
      const tick = () => {
        const age = Date.now() - t0;
        if ((!journal.verified && Date.now()>responseDeadline(t0,JOB_TIMEOUT_MS,liveTurnUntil)) || age > SETTLE_DEADLINE_MS) {
          abandoned = true;
          rej(Error(journal.verified ? 'settlement did not finish within its time limit; left to reconcile' : (firstError ? 'first turn failed: '+firstError : 'no verified response after '+Math.round(age/1000)+' s; reconcile channel')));
        } else timer = setTimeout(tick, 15000);
      };
      timer = setTimeout(tick, 15000);
    })]).finally(() => clearTimeout(timer));
    slot.fail=null;
    const channel='0x'+Buffer.from(result.channelId).toString('hex');
    const localGn=result.receipts.reduce((s,r)=>s+Number(r.gN??0),0);
    journal.outcome='settled';journal.settle_tx=result.settleTx;journal.reply=result.reply;
    journal.receipts=result.receipts;journal.receipt_gn=localGn;journal.paid=true;
    journal.settlement_block=result.settlement?.settlementHeight;
    const payment=await bookPayment(journal);
    if(payment)Object.assign(journal,payment);
    await save();
    const turns=payment&&payment.gn===slot.gn?slot.verified:result.receipts.length;
    return {ok:true,id,miner:target.miner,model:target.model,escrow_flop:flop(target.escrow),channel,
      ...payment,payment_pending:!payment,receipt_gn:localGn,multi,turns,gn_target:plan.target,seconds:Math.round((Date.now()-t0)/1000)};
  } catch (error) {
    if (!journal.intent && error.channelId) journal.intent = { channelId: '0x' + Buffer.from(error.channelId).toString('hex'), miner: target.miner, escrow: target.escrow };
    abandoned=true;slot.fail=null;
    journal.outcome = journal.authorizations.length ? 'needs_reconciliation' : 'not_submitted';
    journal.error = { message: error.message, cause: error.cause?.message, inner: String(error.cause?.cause?.message ?? error.cause?.cause ?? '').slice(0,400) || undefined, diagnostics: getDirectSessionDiagnostics(error) ?? multiDiagnostics?.(error) };
    await save();
    return { ok: false, id, miner: target.miner, model: target.model, channel: journal.intent?.channelId ?? null, submitted: journal.authorizations.length > 0, multi, turns_verified: journal.turns_verified ?? 0, error: error.message, seconds: Math.round((Date.now() - t0) / 1000) };
  }
}

// ---------- refunds of our own channels left open past their deadline ----------
async function submit(pair,tx){return durableSubmit(api,pair,tx,{dir:'/state/transactions',feeCap:FEE_MAX_PER_TX});}
const FINAL = new Set(['settled', 'not_submitted', 'closed', 'refunded']); // 'settling' is not final: finalize follows
const recoveryOnly=process.argv.includes('--reconcile-only');
// Reporting failures never trigger a second channel or a duplicate closing transaction.
async function bookPayment(j){
  const id=j.intent?.channelId;
  if(!id)return null;
  if(payments.has(id))return payments.get(id);
  try{
    const p=await finalizedPayment(await connect(),id,j.miner,j.settlement_block,j.settle_tx);
    return await remember(j,p);
  }catch(e){
    if(e.code==='NO_SETTLEMENT'&&!j.paid&&j.outcome!=='settled'){pending.delete(id);return null;}
    pending.set(id,j);
    log('payment_lookup_pending',{job:j.id,channel:id,error:e.message.slice(0,150)});
    return null;
  }
}
async function recoverReportedJob(j){
  const payment=await bookPayment(j);
  if(!payment)return;
  Object.assign(j,payment);cooldown.delete(j.miner);
  log('job_payment_verified',{id:j.id,...payment});
}
// A closing call that the balance cannot carry, or (KAPANIS_PAYI=hafif) that costs more than the channel holds, waits for lower fees.
async function canClose(a,tx,escrow){
  const view=await a.at(await a.rpc.chain.getFinalizedHead());
  const free=(await view.query.system.account(ADDRESS)).data.free.toBigInt();
  const fee=(await tx.paymentInfo(ADDRESS)).partialFee.toBigInt()+TX_TIP;
  const ok=free>=fee+existentialDeposit(a)&&(RESERVE!=='hafif'||fee<escrow);
  if(!ok)log('close_waits',{method:tx.method.method,fee_flop:flop(fee),free_flop:flop(free),escrow_flop:flop(escrow)});
  return ok;
}
async function reconcile(pair) {
  const { readdir } = await import('node:fs/promises');
  for (const name of await readdir(JOURNALS)) {
    if (!name.endsWith('.json')) continue;
    const path = `${JOURNALS}/${name}`;
    const j = JSON.parse(await readFile(path, 'utf8'));
    const id = j.intent?.channelId;
    if (pool.running.has(j.id)||FINAL.has(j.outcome) || !id) continue;
    const a = await connect();
    const at = await a.at(await a.rpc.chain.getFinalizedHead());
    const block = (await at.query.system.number()).toNumber();
    const c = (await at.query.computeChannel.channels(id)).toJSON();
    const state = c?.state ? Object.keys(c.state)[0].toLowerCase() : 'gone';
    if (c && (c.agent !== ADDRESS || c.miner !== j.intent.miner)) { j.outcome = 'closed'; j.recovery_note = 'not our channel'; }
    else if(state==='gone'){
      const open=j.authorizations.find(x=>x.method.startsWith('openchannel'));
      if(!open?.tx_hex){j.outcome='unknown_immortal_open';await writeFile(path,stringify(j),{mode:0o600});continue;}
      const signed=a.registry.createType('Extrinsic',open.tx_hex),nonce=BigInt(open.nonce),account=await at.query.system.account(ADDRESS);
      if(account.nonce.toBigInt()>nonce){j.outcome='closed';j.recovery_note='original nonce finalized consumed; channel absent';}
      else if(signed.era.isMortalEra){
        j.open_death_upper??=Number(signed.era.asMortalEra.death((await a.rpc.chain.getHeader()).number.toNumber()));
        if(block<j.open_death_upper){j.outcome='waiting_signed_open';await writeFile(path,stringify(j),{mode:0o600});continue;}
        j.outcome='not_submitted';j.recovery_note='original mortal transaction expired at finalized state without inclusion';
      }else{j.outcome='unknown_immortal_open';await writeFile(path,stringify(j),{mode:0o600});continue;}
    }
    else if (state === 'closed') {
      j.paid=channelPaid(c);
      if(j.paid||j.turns_verified>0||j.authorizations?.length)await recoverReportedJob(j);
      if(payments.has(id))j.paid=true;
      j.outcome='closed';
    }
    else if (!recoveryOnly && state === 'settling' && block > Number(c.state.settling.challengeEnd) + 1) {
      const tx=a.tx.computeChannel.finalize(id);
      if(!(await canClose(a,tx,BigInt(c.escrow)))){j.waits_for_cheaper_close=true;await writeFile(path,stringify(j),{mode:0o600});continue;}
      delete j.waits_for_cheaper_close;
      log('finalize', { channel: id }); j.finalize_block = await submit(pair, tx); j.outcome = 'settled'; j.paid = true; await recoverReportedJob(j);
    }
    else if (state === 'open' && block > Number(c.lastAttestedAt) + Number(c.sla.maxDuration) + 1) {
      const tx=a.tx.computeChannel.timeout(id);
      let cap=FEE_MAX_PER_TX;
      if(recoveryOnly) {
        const fee=(await tx.paymentInfo(ADDRESS)).partialFee.toBigInt()+TX_TIP;
        const free=(await at.query.system.account(ADDRESS)).data.free.toBigInt();
        const margin=free-a.consts.balances.existentialDeposit.toBigInt();
        const escrow=BigInt(c.escrow);
        if(escrow!==BigInt(j.intent.escrow)||fee>=escrow||fee>=margin)continue;
        cap=(margin<escrow?margin:escrow)-1n;
        if(FEE_MAX_PER_TX!==null&&FEE_MAX_PER_TX<cap)cap=FEE_MAX_PER_TX;
      }else if(!(await canClose(a,tx,BigInt(c.escrow)))){j.waits_for_cheaper_close=true;await writeFile(path,stringify(j),{mode:0o600});continue;}
      delete j.waits_for_cheaper_close;
      log('refund_timeout', { channel: id }); j.refund_block = await durableSubmit(a,pair,tx,{dir:'/state/transactions',feeCap:cap}); j.outcome = 'refunded'; j.paid = false;
    } else continue;
    await writeFile(path, stringify(j), { mode: 0o600 });
    log('journal_reconciled', { channel: id, outcome: j.outcome, paid: j.paid ?? null });
  }
}

// Multi-turn health, for information only. Only a hand-made /state/single-turn turns multi-turn off.
async function checkFuse() {
  const { readdir } = await import('node:fs/promises');
  let since = ''; try { since = JSON.parse(await readFile('/state/multi-turn-health.json', 'utf8')).since ?? ''; } catch {}
  const js = [];
  for (const f of await readdir(JOURNALS)) if (f.endsWith('.json')) try { js.push(JSON.parse(await readFile(`${JOURNALS}/${f}`, 'utf8'))); } catch {}
  // Restore payments after a restart, including jobs from the previous in-flight batch.
  const byMiner={};
  for(const j of js){
    if(pool.running.has(j.id))continue;
    const id=j.intent?.channelId;
    if(id&&!payments.has(id)&&(j.paid||j.outcome==='settled'||(j.outcome==='closed'&&j.turns_verified>0))){
      if(!pending.has(id))pending.set(id,j);
    }
  }
  for(const [id,j] of [...pending].slice(0,3)){
    pending.delete(id);
    const payment=await bookPayment(j);
    if(payment)log('job_payment_verified',{id:j.id,...payment});
  }
  for(const j of js){
    if(pool.running.has(j.id)||!j.miner)continue;
    const id=j.intent?.channelId,p=payments.get(id);
    if(p&&p.job===j.id){
      Object.assign(j,p,{paid:true,outcome:'settled'});
    }else if(!pending.has(id)){
      const m=byMiner[j.miner.slice(0,8)]??={ok:0,failed:0,gn:0};m.failed++;
      if(j.outcome==='settled'||j.paid)j.outcome='not_submitted';
    }
  }
  status.per_miner=byMiner;
  lastOpened=lastOpenedAt(js);
  priorityBook=paidHistory(js.filter(j=>!pending.has(j.intent?.channelId)&&(!payments.has(j.intent?.channelId)||payments.get(j.intent.channelId).job===j.id)),{escrow:DIRECT_MAX_ESCROW,blocked:new Set([OWN_MINER,ADDRESS])});
  yields=yieldBook(js);
  log('paid_priority',{list:[...priorityBook].map(([m,p])=>({miner:m.slice(0,8),...p}))});
  const st = { since, ...fuseState(js, since), updated_at: new Date().toISOString() };
  await writeFile('/state/multi-turn-health.json', JSON.stringify(st) + '\n');
  if (st.tripped) log('multi_turn_warning', st);
}

// ---------- main loop ----------
await mkdir(JOURNALS, { recursive: true, mode: 0o700 });
await loadLedger();
await cryptoWaitReady();
let pair=null;
if(!DRY){
pair = new Keyring({ type: 'sr25519', ss58Format: 42 }).addFromJson(JSON.parse(await readFile('/secrets/agent.keystore.json', 'utf8')));
if (pair.address !== ADDRESS) throw Error('Unexpected signing account');
pair.decodePkcs8(await readFile('/secrets/agent.password', 'utf8').then(p=>p.replace(/\r?\n$/,'')));
}
let spent = await loadSpent();
{ // miners with an unfinished job from an earlier run get the same 2 h cooldown as an abandoned job
  const { readdir } = await import('node:fs/promises');
  for (const name of await readdir(JOURNALS)) {
    if (!name.endsWith('.json')) continue;
    try { const j = JSON.parse(await readFile(`${JOURNALS}/${name}`, 'utf8'));
      if (!FINAL.has(j.outcome) && j.miner && Date.now() - Date.parse(j.created_at) < 2 * 3600 * 1000) cooldown.set(j.miner, Date.parse(j.created_at) + 2 * 3600 * 1000);
    } catch {}
  }
}
log('bot_started', { concurrency,inference_ms:INFERENCE_MS,channel_work_cap:MAX_CHANNEL_BLOCKS,max_tokens:MAX_TOKENS,output_test:'fixed',models: MODELS, escrow_floor_flop: flop(ESCROW), max_escrow_flop: flop(DIRECT_MAX_ESCROW), budget_flop: null, spent_flop: flop(spent), once: ONCE });
const recent=status.recent_failures??={};
if(status.last_job?.ok===false)recent[status.last_job.id]=status.last_job;
for(const [id,r] of Object.entries(recent)){
  if(!r.at||Date.now()-Date.parse(r.at)>86400000){delete recent[id];continue;}
  const until=Date.parse(r.at)+(/CapacityFullyReserved/.test(r.error)?10:/abandoned/.test(r.error)?120:60)*60000;
  if(r.miner&&until>Date.now())cooldown.set(r.miner,Math.max(until,cooldown.get(r.miner)??0));
}
let nextMaintenance=0,stopping=false,nextSearch=0;
const waiting=async reason=>{
  status.wait_reason=reason;
  status.state=pool.size?'running_job':reason;
  await saveStatus();
};
async function complete(s){
  const r=s.result??{id:s.id,miner:s.target.miner,model:s.target.model,ok:false,error:String(s.error?.message??'Unknown error')};
  const cost=localCost(s.auths,s.target.escrow);
  r.cost_flop=flop(cost.total);
  r.fee_flop=flop(cost.fees);
  r.cost_basis=cost.quoted?'fee_quote_plus_reserved_escrow':'tx_fee_plus_reserved_escrow';
  r.escrow_reserved_flop=flop(cost.held);
  status.last_job={...r,at:new Date().toISOString()};
  if(r.ok){
    log(r.payment_pending?'job_payment_pending':'job_settled',r);
  }else{
    recent[r.id]=status.last_job;
    cooldown.set(r.miner,Date.now()+(/CapacityFullyReserved/.test(r.error)?10:/abandoned/.test(r.error)?120:60)*60000);
    log('job_failed',r);
  }
  nextSearch=0;
  pool.running.delete(s.id);
  nextMaintenance=0;
  await saveStatus();
}
async function maintain(){
  // Reconciliation shares the same transaction lane and never touches a live journal.
  await wallet(async()=>{
    const a=await connect(),view=await a.at(await a.rpc.chain.getFinalizedHead());
    const nonce=(await view.query.system.account(ADDRESS)).nonce.toBigInt();
    const pending=(await a.rpc.system.accountNextIndex(ADDRESS)).toBigInt();
    if(nonce<nonceFloor && await expiredAbsentOpen(openGuard,nonce,pending,nonceFloor,pool.running,view)){
      log('expired_open_cleared',{job:openGuard.job,end:openGuard.end});
      nonceFloor=nonce;openGuard=null;
    }
    assertNonce(nonce,pending,nonce,nonceFloor);
    await reconcile(pair);
  });
  await checkFuse();
  spent=await refreshSpent();await saveSpent(spent);
  status.spent_flop=flop(spent);
  nextMaintenance=Date.now()+180000;
}
async function launch(){
  const snap=await snapshot(),day=await spentLast24h();
  status.balance_flop=flop(snap.free);
  status.minimum_balance_flop=flop(snap.minimumBalance);
  status.spent_24h_flop=flop(day);
  if(!DRY){
  if(snap.pending)return 'waiting: agent transaction still pending';
  if(snap.active>=MAX_OPEN_CHANNELS)return 'waiting: too many of our channels still open (refunds pending)';
  if(snap.free<snap.minimumBalance)return 'waiting_for_funds';
  if(day+pool.reserve()+ESCROW>DAILY_CAP)return 'waiting: daily '+flop(DAILY_CAP)+' FLOP cap reached';
  }
  if(!runDirectSessionMulti)throw Error('Shared transaction adapter unavailable');
  // What a direct open may escrow now: the balance less fees and the closing reserve of every running job, and what the daily cap leaves.
  const deposit=existentialDeposit(await connect()),closing=snap.minimumBalance-deposit-ESCROW;
  const budget=DRY?DIRECT_MAX_ESCROW:[DIRECT_MAX_ESCROW,snap.free-DIRECT_FEE_ROOM-deposit-closing*BigInt(pool.size+1),DAILY_CAP-day-pool.reserve()-DIRECT_FEE_ROOM].reduce((a,b)=>b<a?b:a);
  const target=await pickMiner(budget);
  if(!target)return 'waiting: no independent miner with free capacity';
  // An offer job the balance cannot carry would only be refused at signing.
  if(!target.direct&&target.escrow>budget)return 'waiting: the balance only covers the running jobs';
  if(await exists(STOP))return 'stopped';
  log('job_target',{prior_best_gn:priorityBook.get(target.miner)?.peak??0,source:target.direct?'direct-open':target.indexerUrl===CACHE_INDEX?'signed-direct':target.indexerUrl,
    potential_gn:target.potential,miner:target.miner.slice(0,8),model:target.model,escrow_flop:flop(target.escrow),settle:target.settle?.rate,score:Number(target.score.toFixed(4))});
  if(DRY){
    const {rows,...plan}=target.plan;
    log('dry_run_plan',{model:target.model,miner:target.miner,kind:target.direct?'direct':'offer',escrow_flop:flop(target.escrow),rate:target.rate,duration_blocks:target.max_duration_blocks,
      usable_blocks:usableBlocks(target.max_duration_blocks),...plan,first_prompt_rows:rows,balance_flop:flop(snap.free),needed_flop:flop(snap.minimumBalance)});
    stopping=true;return 'dry run finished; nothing was signed';
  }
  const slot=pool.start(target,()=>runJob(pair,snap.runtime,snap.free,target));
  lastOpened=Date.now();
  log('slot_started',{job:slot.id,miner:target.miner.slice(0,8),active:pool.size,limit:concurrency});
  if(SINGLE)stopping=true;
  status.jobs_started++;status.state='running_job';delete status.wait_reason;await saveStatus();
  return null;
}
for(;;){
  try{
    for(const slot of pool.running.values())if(slot.finished)await complete(slot);
    stopping=stopping||await exists(STOP);
    if(stopping){if(!pool.size)break;await pool.wait(15000);continue;}
    if(!DRY&&Date.now()>=nextMaintenance)await maintain();
    if(recoveryOnly){
      status.balance_flop=flop(await finalizedFree());status.minimum_balance_flop=flop(await minimumAgentBalance(await connect()));
      status.spent_24h_flop=flop(await spentLast24h());await waiting('waiting_for_funds');break;
    }
    if(pool.size<concurrency&&Date.now()>=nextSearch){
      const reason=await launch();
      if(!reason){nextSearch=Date.now()+5000;continue;}
      await waiting(reason);
      if(!pool.size&&DRY){log('dry_run_end',{reason});break;}
      if(!pool.size&&ONCE){await sleep(reason.includes('daily')?300000:30000);break;}
      nextSearch=Date.now()+45000;
    }else if(pool.size)await saveStatus();
    const available=pool.size<concurrency;
    await pool.wait(available?Math.min(15000,Math.max(50,nextSearch-Date.now())):15000);
  }catch(e){
    if(DRY){log('dry_run_error',{error:String(e.message).slice(0,250)});break;}
    log('scheduler_wait',{error:String(e.message).slice(0,250)});
    await waiting('waiting: '+e.message).catch(()=>{});
    if(!pool.size){await sleep(30000);break;}
    await pool.wait(30000);
  }
}
try{spent=await refreshSpent();await saveSpent(spent);status.spent_flop=flop(spent);status.balance_flop=flop(await finalizedFree());}catch{}
if(stopping)status.state='stopped';
else if(status.state==='running_job')status.state='idle';
await saveStatus();
pair?.lock();
try { await api?.disconnect(); } catch {}
process.exit(0);
