// Derive a conservative upper bound while the signed payload is still current.
// Calculating it for the first time on a later restart can add a full era.
export function openExpiry(era,head) {
  if(!era?.isMortalEra || !Number.isSafeInteger(head)||head<=0)return null;
  const end=Number(era.asMortalEra.death(head));
  return Number.isSafeInteger(end)&&end>head?end:null;
}
// Only the last signed and abandoned open can release the in-memory nonce guard.
// A reorg, a pending nonce, a live channel or an unfinished session must keep it.
export async function expiredAbsentOpen(guard,nonce,next,floor,running,view) {
  if(!guard || nonce!==next || guard.nonce!==nonce || floor!==nonce+1n ||
     !guard.channel || !Number.isSafeInteger(guard.end) || guard.end<=0 ||
     running.has(guard.job))return false;
  const height=(await view.query.system.number()).toNumber();
  if(!Number.isSafeInteger(height)||height<guard.end)return false;
  return (await view.query.computeChannel.channels(guard.channel)).isNone===true;
}
