// What an operator really delivers. The balance is the limit, so miners are ranked by expected paid G_n per FLOP, not by the
// largest target: measured on our own jobs, some operators paid 85% of the planned G_n and others 15%.
export const HALF_LIFE_MS = 36 * 3600000, WINDOW_MS = 5 * 86400000;
export const PRIOR_TARGET = 50e6;   // an unknown operator counts as this much planned work at the average yield
export const FEES_FLOP = 1.2;       // open fee and tip; the escrow is paid out in full
const SHARED = /(?:^|\.)(?:sslip\.io|nip\.io|ts\.net|duckdns\.org|trycloudflare\.com|ngrok\.io|ngrok-free\.app|ngrok\.app|runpod\.net|vast\.ai|workers\.dev|akash\.pub|ddns\.net|mooo\.com|co\.uk|com\.tr)$/i;
export function operatorOf(endpoint) {
  let h; try { h = new URL(endpoint).hostname.toLowerCase(); } catch { return String(endpoint); }
  return SHARED.test(h) ? h : h.split('.').slice(-2).join('.');
}
export function yieldBook(jobs, { now = Date.now() } = {}) {
  const ops = new Map(), seen = new Set(); let target = 0, gn = 0;
  for (const j of jobs) {
    const t = Date.parse(j.created_at), id = j.intent?.channelId, want = Number(j.gn_target);
    if (!(t <= now && now - t < WINDOW_MS) || !id || seen.has(id) || !j.endpoint || !(want > 0)) continue;
    const paid = j.outcome === 'settled' && j.paid !== false || j.outcome === 'closed' && j.paid === true;
    if (!paid && j.outcome !== 'refunded' && !(j.outcome === 'closed' && j.paid === false)) continue; // still open or never submitted
    seen.add(id);
    const w = 2 ** (-(now - t) / HALF_LIFE_MS), got = paid && Number(j.gn) > 0 ? Math.min(Number(j.gn), want) : 0, op = operatorOf(j.endpoint);
    const a = ops.get(op) ?? { target: 0, gn: 0, jobs: 0, paid: 0 };
    a.target += w * want; a.gn += w * got; a.jobs++; a.paid += paid ? 1 : 0; ops.set(op, a);
    target += w * want; gn += w * got;
  }
  const mean = target >= 2 * PRIOR_TARGET ? Math.min(0.8, Math.max(0.2, gn / target)) : 0.35;
  return { mean, ops };
}
export function yieldOf(book, endpoint) {
  const a = book?.ops.get(operatorOf(endpoint)), mean = book?.mean ?? 0.35;
  return a ? (a.gn + mean * PRIOR_TARGET) / (a.target + PRIOR_TARGET) : mean;
}
// Expected paid G_n per FLOP spent. The directory's settle rate tells apart miners of one operator and unknown ones.
export const perFlop = (book, o) => o.potential * yieldOf(book, o.endpoint) * (0.5 + 0.5 * Math.min(1, Math.max(0, Number(o.settle?.rate ?? 1)))) /
  (Number(o.escrow ?? 0n) / 1e18 + FEES_FLOP);
export const rankByYield = (list, book) => [...list].sort((a, b) => perFlop(book, b) - perFlop(book, a) || b.potential - a.potential || a.miner.localeCompare(b.miner));
