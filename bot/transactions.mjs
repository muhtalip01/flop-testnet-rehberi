import fs from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {TIP_FLOP,toRaw} from './config.mjs';
const GENESIS='0x918abd58fb16306b30ef3886514cfaebffecb4de43e82b6f8ec4795c43cfd800';
// Blocks are often full and are filled by tip, so an untipped transaction can miss its era. December 2026: a timeout needed
// about 0.07 FLOP, an open 0.06 and a forceSettle of many turns 0.12 to be first in line. BAHSIS_FLOP sets this.
export const TX_TIP=toRaw(TIP_FLOP);
export async function canonicalSign(api,pair,tx,nonce,head,height){
  const runtime=await api.rpc.state.getRuntimeVersion(head);
  if(runtime.specVersion.toString()!==api.runtimeVersion.specVersion.toString())throw Error('Runtime changed at signing anchor');
  const era=api.registry.createType('ExtrinsicEra',{current:height,period:128});
  const data={address:pair.address,blockHash:head.toHex(),blockNumber:height,era:era.toHex(),genesisHash:GENESIS,
    method:tx.method.toHex(),nonce:nonce.toString(),specVersion:runtime.specVersion.toString(),transactionVersion:runtime.transactionVersion.toString(),
    tip:TX_TIP,assetId:null,mode:0,metadataHash:null,signedExtensions:api.registry.signedExtensions,version:tx.version&127};
  const payload=api.registry.createType('ExtrinsicPayload',data,{version:data.version});
  const signed=payload.sign(pair),bytes=payload.toU8a({method:true});
  if(!pair.verify(bytes.length>256?api.registry.hash(bytes):bytes,signed.signature,pair.publicKey))throw Error('Canonical payload signature verification failed');
  tx.addSignature(pair.address,signed.signature,data);
  return{birth:height,death:Number(era.asMortalEra.death(height))};
}
// 2026-12-23: a refund that missed its 128-block era blocked every new job for good. It is proven dead only when finality is past
// its era, every finalized block of the era was read without finding it, and its nonce is still unused at that finalized head.
export async function provenExpired(api,previous,head,height){
  if(previous.status!=='signed'||!Number.isInteger(previous.death)||!Number.isInteger(previous.birth))return false;
  if(previous.death>previous.birth+128||height<previous.death||!(previous.checkedThrough>=previous.death))return false;
  const nonce=(await(await api.at(head)).query.system.account(previous.signer)).nonce.toBigInt();
  return nonce===BigInt(previous.nonce);
}
export async function durableSubmit(api,pair,tx,o){
  if(api.genesisHash.toHex()!==GENESIS)throw Error('Wrong Testnet');
  await fs.mkdir(o.dir,{recursive:true,mode:0o700});
  const file=o.dir+'/'+(o.intentId??createHash('sha256').update(tx.method.toHex()).digest('hex'))+'.json';
  const save=async r=>{await fs.writeFile(file+'.tmp',JSON.stringify(r),{mode:0o600});await fs.rename(file+'.tmp',file);};
  let previous;try{previous=JSON.parse(await fs.readFile(file,'utf8'));}catch(e){if(e.code!=='ENOENT')throw e;}
  if(previous){
    if(previous.call!==tx.method.toHex()||previous.signer!==pair.address)throw Error('Journal identity mismatch');
    if(previous.status==='finalized')return previous.block;
    // Reconcile exact signed hash at finalized state. Never sign a replacement for an unknown result.
    const h=await api.rpc.chain.getFinalizedHead(),height=(await api.rpc.chain.getHeader(h)).number.toNumber();
    for(let n=(previous.checkedThrough??previous.birth-1)+1;n<=Math.min(height,previous.birth+128);n++){
      const hash=await api.rpc.chain.getBlockHash(n),b=await api.rpc.chain.getBlock(hash);
      const index=b.block.extrinsics.findIndex(e=>e.hash.toHex()===previous.hash);
      previous.checkedThrough=n;
      if(index>=0){const at=await api.at(hash);const events=(await at.query.system.events()).filter(e=>e.phase.isApplyExtrinsic&&e.phase.asApplyExtrinsic.toNumber()===index).map(e=>e.event);previous.status=events.some(e=>e.section==='system'&&e.method==='ExtrinsicSuccess')?'finalized':'failed';previous.block=hash.toHex();await save(previous);if(previous.status==='failed')throw Error('Previous transaction finalized with failure; not repeated');return previous.block;}
    }
    await save(previous);
    if(!await provenExpired(api,previous,h,height))throw Error('Previous signed transaction unresolved; not re-signed: '+previous.hash);
    // The old bytes can never be included again. Keep the record, then sign afresh below.
    await fs.mkdir(o.dir+'/expired',{recursive:true,mode:0o700});
    await fs.rename(file,o.dir+'/expired/'+previous.hash.slice(2,18)+'.json');
    console.log(JSON.stringify({at:new Date().toISOString(),event:'expired_transaction_archived',hash:previous.hash,nonce:previous.nonce,death:previous.death}));
  }
  const h=await api.rpc.chain.getFinalizedHead(),at=await api.at(h),height=(await api.rpc.chain.getHeader(h)).number.toNumber();
  const acc=await at.query.system.account(pair.address),nonce=acc.nonce.toBigInt();
  if(nonce!==(await api.rpc.system.accountNextIndex(pair.address)).toBigInt())throw Error('Signer has pending transactions');
  const fee=(await tx.paymentInfo(pair.address)).partialFee.toBigInt();
  if(o.feeCap!==null&&typeof o.feeCap!=='bigint')throw Error('Explicit fee policy required');
  if(o.feeCap!==null&&fee>o.feeCap)throw Error('Transaction fee exceeds cap');
  const anchor=await (o.prepareSignature??canonicalSign)(api,pair,tx,nonce,h,height);
  const record={status:'signed',hash:tx.hash.toHex(),txHex:tx.toHex(),call:tx.method.toHex(),signer:pair.address,nonce:String(nonce),birth:height,death:anchor?.death,at:new Date().toISOString(),estimatedFeeRaw:String(fee)};
  await fs.writeFile(file,JSON.stringify(record),{flag:'wx',mode:0o600});
  let unsub,timer;
  try{
    const result=await new Promise((resolve,reject)=>{
      timer=setTimeout(()=>reject(Error('Transaction outcome unknown; signed journal retained')),120000);
      tx.send(r=>{if(r.status.isFinalized)resolve(r);else if(r.status.isInvalid||r.status.isDropped||r.status.isUsurped)reject(Error('Transaction not confirmed: '+r.status.type));}).then(x=>unsub=x,reject);
    });
    const events=result.events.map(e=>e.event);record.status=events.some(e=>e.section==='system'&&e.method==='ExtrinsicSuccess')?'finalized':'failed';record.block=result.status.asFinalized.toHex();
    record.feeRaw=events.find(e=>e.section==='transactionPayment'&&e.method==='TransactionFeePaid')?.data[1].toString();await save(record);
    if(record.status!=='finalized')throw Error('Finalized transaction failed; not repeated');
    return record.block;
  }finally{clearTimeout(timer);unsub?.();}
}
