// Multi-turn fuse. Counts only jobs whose end is known on chain (journal.paid, set by runner.reconcile()).
// Until 2026-12-18 it counted the SDK's "outcome unknown" as a failure, although most of those channels were paid.
export const FUSE_LIMIT = 3;
// Closed by settlement: the channel keeps a transcript reference. Closed by timeout (refund): it has none.
export const channelPaid = c => c?.transcriptRef != null;
export function fuseState(journals, since = '') {
  const done = journals
    .filter(j => j.multi && (j.turns_verified ?? 0) >= 2 && j.created_at > since)
    .map(j => ({ id: j.id, at: j.created_at, paid: j.outcome === 'settled' ? true : j.paid }))
    .sort((a, b) => a.at < b.at ? -1 : 1);
  const known = done.filter(j => typeof j.paid === 'boolean');
  let bad = 0;
  for (let i = known.length - 1; i >= 0 && !known[i].paid; i--) bad++;
  return { bad, paid: known.filter(j => j.paid).length, refunded: known.filter(j => !j.paid).length, undecided: done.length - known.length, tripped: bad >= FUSE_LIMIT };
}
