// Multi-turn planning.
// The chain pays at most channelRate x blocks since the open, so one channel is worth rate x usable blocks of G_n.
// channelRate = computeChannel.minerCapacityReservationRate(miner) at the open (2.6k-15.7k seen), not the miner's full cap.
// Share of the channel's life kept for the miner's cooperative close. 2026-12-18: a 10-turn, 7.55M G_n job on a 1200-block channel
// was refunded because its settle was not on chain 210 blocks after the close; a 5-turn one took ~1090 blocks and was paid only
// because its channel lasted 3600. Force-settle is no way out: it needs the miner's TOPLOC evidence on chain, absent in every unpaid job.
// 2026-12-23: 0.35 -> 0.20. Over 110 paid multi-turn jobs since 12-21, last turn -> paid was mostly 100-340 blocks and at most 627 on 14B.
export const CLOSE_MARGIN_SHARE = 0.20;
// Later on 2026-12-18: last turn -> paid took 172, 637 and 1413 blocks on multi-turn jobs; 285 and 505 blocks were not enough.
export const CLOSE_MARGIN_BLOCKS = 600;
// The miner writes one record per turn on chain, one after another; the settle comes only after all of them. With this many
// turns still unrecorded, the next turn waits (one job had 3 of 4 turns unrecorded for 200 blocks, ended 340 blocks late).
export const MAX_UNRECORDED_TURNS = 2;
export const MAX_CHANNEL_BLOCKS = 3000;  // hard cap in addition to the close reserve
export const MIN_TURN_GN = 250_000;

// Direct opens. computeChannel.openChannel needs no
// miner offer: the agent picks the duration, and the chain asks for escrow >= channel rate x duration x unconsentedReservationTariff.
export const DIRECT_MAX_BLOCKS = 3600;
export function directWindow(rate, escrow, tariff) {
  const r = BigInt(rate), t = BigInt(tariff);
  if (r <= 0n || t <= 0n) return 0;
  const w = BigInt(escrow) / (r * t);
  return Number(w > BigInt(DIRECT_MAX_BLOCKS) ? BigInt(DIRECT_MAX_BLOCKS) : w);
}
// Escrow and window for a direct open: as long as `budget` allows, at the chain's own price (never under `least`).
export function directTerms(rate, budget, tariff, least) {
  const window = directWindow(rate, budget, tariff);
  const floor = BigInt(rate) * BigInt(window) * BigInt(tariff);
  return { window, escrow: floor > least ? floor : least };
}
// One session is served turn by turn. ~1.35M G_n turns take 70-90 s on fast 14B miners, faster ones ~50 s, so about 28k G_n per block.
export const SERVED_RATE_MAX = 28_000;
// Public HTTPS host names only: no IP literals, local names or paths.
export function publicEndpoint(e) {
  let u; try { u = new URL(e); } catch { return false; }
  return u.protocol === 'https:' && !u.username && !u.password && u.pathname === '/' && !u.search && !u.hash &&
    /^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/i.test(u.hostname) && !/\.(?:local|localhost|internal|lan|home|test|invalid)$/i.test(u.hostname);
}

// 2026-12-23: the balance is the limit and the fees are the same for every job, so FLOP goes to large jobs first.
// Measured since 12-20: targets under 6M G_n gave 0.4-1.1M per FLOP, larger ones 2.6-6M. The floor drops while nothing
// opens, so some work is done every day.
export const jobFloor = idleMs => !(idleMs >= 20*60000) ? 8_000_000 : idleMs < 60*60000 ? 5_000_000 : 3_000_000;
// Newest job that really opened a channel. Refused opens do not count.
export const lastOpenedAt = jobs => jobs.reduce((m,j)=>j.intent?.channelId&&j.outcome!=='not_submitted'&&Date.parse(j.created_at)>m?Date.parse(j.created_at):m,0);

export const usableBlocks = maxDuration => Math.max(0, Math.min(MAX_CHANNEL_BLOCKS, Number(maxDuration) - Math.max(CLOSE_MARGIN_BLOCKS, Math.ceil(Number(maxDuration) * CLOSE_MARGIN_SHARE))));
export const channelPotential = (rate, maxDuration) => Number(rate) * usableBlocks(maxDuration);

// Fit on 2026-12-17/18 receipts (14B, 10k-32k tokens, within ~3%): G_n per token = 30 + 0.41 per 1k tokens; scales with parameters.
export const estimateGn = (paramsB, tokens) => paramsB / 14 * (30 + 0.41 * tokens / 1000) * tokens;
export const tokensForGn = (paramsB, gn) => {
  const a = 0.41 / 1000, c = -gn * 14 / paramsB;
  return Math.floor((-30 + Math.sqrt(900 - 4 * a * c)) / (2 * a));
};

// What to do before the next turn. Waits until the turns already done are payable, so a miner that drops out later
// leaves a prefix that can settle at once. Returns { stop }, { wait: true } or { room } (G_n the channel can still take).
export function turnGate({ done, cap, block, openedAt, authoredOpenedAt, maxDuration, turns = 0, recorded = null, lastTurnMs = 0 }) {
  const D = Number(done), C = Number(cap), age = Number(block) - Number(openedAt), elapsed = Math.max(1, Number(block) - Number(authoredOpenedAt));
  if (!(C > 0)) return { stop: 'no settle rate' };
  const usable = usableBlocks(maxDuration), room = C * usable - D;
  if (room < MIN_TURN_GN) return { stop: 'channel full' };
  if (age >= usable) return { stop: 'channel time used' };
  // Allow slow verified turns on long channels. Keep a closing window even if
  // the next response takes as long at the fastest Testnet block cadence.
  if (lastTurnMs > 130000 && age + Math.ceil(lastTurnMs/1000) >= usable)
    return { stop: 'slow turn near close reserve' };
  if (C * elapsed < D) return { wait: true };
  if (recorded !== null && turns - recorded >= MAX_UNRECORDED_TURNS) return { wait: true, backlog: turns - recorded };
  return { room };
}

// Rank by usable compute per contract, then settlement history.
export function orderByPotential(list) {
  return [...list].sort((a,b) => b.potential-a.potential ||
    Number(b.settle?.rate??0)-Number(a.settle?.rate??0) ||
    b.max_duration_blocks-a.max_duration_blocks || a.miner.localeCompare(b.miner));
}

// Close retries. A miner that answers the close with 401 or 5xx did not take the claim; two jobs that day ended so
// with 25+ minutes of channel left. The same signed claim is sent again every minute while the channel is open. A timeout or a 409
// means the miner is already working on it, so those end the loop and the SDK close waits for the settlement as before.
export const CLOSE_RETRY_MS = 60_000;
export const CLOSE_RETRY_MAX = 25;
export const CLOSE_RETRY_MIN_BLOCKS = 60; // too late to settle below this
export const closeRetryable = message => /\/session\/close \S+ (?:401|429|5\d\d)(?:\s|$)|^fetch failed|^no session challenge/.test(String(message));
export async function closeWithRetry({ send, blocksLeft, wait, onTry }) {
  for (let attempt = 1; ; attempt++) {
    let error = null;
    try { const settled = await send(); onTry?.({ attempt, ok: true, settled }); return true; }
    catch (e) { error = String(e?.message ?? e).slice(0, 160); onTry?.({ attempt, ok: false, error }); }
    if (!closeRetryable(error) || attempt >= CLOSE_RETRY_MAX) return false;
    await wait(CLOSE_RETRY_MS);
    let left = 0;
    try { left = await blocksLeft(); } catch { return false; }
    if (!(left >= CLOSE_RETRY_MIN_BLOCKS)) return false;
  }
}

// A pre-service refusal is safe to retry. Unknown outcomes never qualify.
export function busyBeforeServing(error) {
  return error?.name === 'MinerTurnRejectedError' && error.status === 400 &&
    error.reason === 'miner_busy';
}
export function inferenceLimit(sdkLimit,requested) {
  return Math.min(sdkLimit ?? 255000,requested ?? 255000,255000);
}
export function responseDeadline(start, normalMs, inFlightUntil) {
  // Never shorten the configured timer. Extend only during a live HTTP turn.
  return Math.max(start+normalMs, Math.min(start+720000, inFlightUntil || 0));
}

// Turn retries. Since 12-21 one passing server error (524, 502, 500 "fetch
// failed", 429 gpu_busy, 401) ended most large jobs at about a quarter of their target. The miner moves its turn counter only when
// a turn completes, and a dropped request aborts the turn there, so the same prompt can be sent again on the same channel. If the
// miner did finish a turn whose answer was lost, it refuses the next one with 409, which is not retried: the verified prefix settles.
export const TURN_RETRY_DELAYS = [15_000, 30_000, 45_000, 60_000, 90_000, 120_000, 120_000];
export const ACK_RETRY_DELAYS = [5_000, 15_000, 30_000, 45_000, 60_000, 60_000];
const PASSING = '(?:401|429|500|502|503|504|52\\d)';
export function turnRetryable(error) {
  const m = String(error?.message ?? error);
  if (/context length|maximum context|too long|exceeds? .*(?:limit|window)|Inference \(openai\) error 400/i.test(m)) return false;
  if (error?.name === 'MinerTurnError') return true;
  return new RegExp('/session/turn\\b\\S* (?:→|->) ' + PASSING + '\\b').test(m) || /^turn \d+ timed out/.test(m) ||
    /^(?:fetch failed|terminated|other side closed|socket hang up)\b/i.test(m);
}
export const ackRetryable = error => new RegExp('/session/(?:ack|checkpoint)\\b\\S* (?:→|->) ' + PASSING + '\\b').test(String(error?.message ?? error)) ||
  /^(?:fetch failed|terminated|other side closed)\b/i.test(String(error?.message ?? error));
// Runs `send`, repeating it after a passing error while `allowed(delay)` holds. The last error is thrown unchanged.
export async function withRetry({ send, retryable, delays, allowed = async () => true, wait = ms => new Promise(r => setTimeout(r, ms)), onRetry }) {
  for (let n = 0; ; n++) {
    try { return await send(); }
    catch (error) {
      if (n >= delays.length || !retryable(error)) throw error;
      let ok = false; try { ok = await allowed(delays[n]); } catch {}
      if (!ok) throw error;
      onRetry?.({ attempt: n + 1, wait_s: delays[n] / 1000, error: String(error?.message ?? error).slice(0, 120) });
      await wait(delays[n]);
      try { ok = await allowed(0); } catch { ok = false; }
      if (!ok) throw error;
    }
  }
}
