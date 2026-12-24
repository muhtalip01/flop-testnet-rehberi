// Watch a signed offer whose submission reply was lost. No retry of the transaction.
// On success the ordinary finalized channel/key/escrow checks still run before use.
export async function observeOpen(id,active,snapshot,sleep=ms=>new Promise(r=>setTimeout(r,ms))) {
  const end=Date.now()+120000;
  for(let n=0;n<21&&Date.now()<end;n++){
    if(!active?.(id))return false;
    let state;
    try{state=(await snapshot(id))?.channel?.state;}catch{}
    if(state && state!=='PendingAck')return state==='Open'&&Date.now()<end&&active(id);
    if(n<20)await sleep(6000);
  }
  return false;
}
