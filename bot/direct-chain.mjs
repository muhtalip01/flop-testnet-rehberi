// Modified copy of the @flop-labs/sdk 0.17.2 chain runtime; original source SHA-256 9789c51556a5435dc5a64fd6d9e6285e867df12002e0c50c83c1c2569e13ab09
/** Live chain and HTTP ports for the named-miner flow. */
import { hexToU8a, u8aToHex } from "/app/node_modules/.pnpm/@polkadot+util@14.0.3/node_modules/@polkadot/util/index.js";
import { ComputeChannelChainClient } from "/app/node_modules/.pnpm/@flop-labs+sdk@file+..+repo+sdk+typescript/node_modules/@flop-labs/sdk/dist/compute-channel/chain.js";
import { hasPendingCalibrationRecovery } from "/app/node_modules/.pnpm/@flop-labs+sdk@file+..+repo+sdk+typescript/node_modules/@flop-labs/sdk/dist/compute-channel/capacity-reservation.js";
import { readNextFeeMultiplier } from "/app/node_modules/.pnpm/@flop-labs+sdk@file+..+repo+sdk+typescript/node_modules/@flop-labs/sdk/dist/compute-channel/fee-guard.js";
import { quoteOpening } from "/app/node_modules/.pnpm/@flop-labs+sdk@file+..+repo+sdk+typescript/node_modules/@flop-labs/sdk/dist/compute-channel/direct-session-quote.js";
import { resolveChannelPricePerGn, runtimePinsChannelPrice } from "/app/node_modules/.pnpm/@flop-labs+sdk@file+..+repo+sdk+typescript/node_modules/@flop-labs/sdk/dist/compute-channel/channel-price.js";
import { TX_TIP } from "./transactions.mjs";
import { FlopChainSubmitter } from "/app/node_modules/.pnpm/@flop-labs+sdk@file+..+repo+sdk+typescript/node_modules/@flop-labs/sdk/dist/compute-channel/flop-submitter.js";
import { modelPrecisionCode, u8aEq } from "/app/node_modules/.pnpm/@flop-labs+sdk@file+..+repo+sdk+typescript/node_modules/@flop-labs/sdk/dist/compute-channel/protocol.js";
import { verifiedDirectOffers } from "/app/node_modules/.pnpm/@flop-labs+sdk@file+..+repo+sdk+typescript/node_modules/@flop-labs/sdk/dist/compute-channel/direct-offers.js";
import { directInferenceTimeoutMs } from "/app/node_modules/.pnpm/@flop-labs+sdk@file+..+repo+sdk+typescript/node_modules/@flop-labs/sdk/dist/compute-channel/inference-deadlines.js";
import { HttpSessionTransport, fetchMinerSessionInfo, notifyMinerOpen, notifyMinerClose } from "/app/node_modules/.pnpm/@flop-labs+sdk@file+..+repo+sdk+typescript/node_modules/@flop-labs/sdk/dist/compute-channel/transport-http.js";
import { signSessionRequest } from "/app/node_modules/.pnpm/@flop-labs+sdk@file+..+repo+sdk+typescript/node_modules/@flop-labs/sdk/dist/compute-channel/session-auth.js";
import { chainText } from "/app/node_modules/.pnpm/@flop-labs+sdk@file+..+repo+sdk+typescript/node_modules/@flop-labs/sdk/dist/compute-channel/../chain-text.js";
const PRECISIONS = ["FP32", "FP16", "BF16", "INT8", "INT4", "Mixed"];
/** Channel window when the caller names none: the built-in standing offer's 3600 blocks. */
const DEFAULT_DIRECT_DURATION_BLOCKS = 3600n;
const bytes = (v) => typeof v === "string" ? hexToU8a(v) : v.toU8a(true);
const text = chainText;
async function beforeDeadline(operation, deadline) {
    let timer;
    try {
        const result = await Promise.race([operation, new Promise((_, reject) => {
                if (Date.now() >= deadline) {
                    reject(new Error("cooperative settlement deadline exceeded"));
                    return;
                }
                timer = setTimeout(() => reject(new Error("cooperative settlement deadline exceeded")), Math.max(1, deadline - Date.now()));
            })]);
        if (Date.now() >= deadline)
            throw new Error("cooperative settlement deadline exceeded");
        return result;
    }
    finally {
        clearTimeout(timer);
    }
}
// 2026-12-23: the SDK signs opens and settles without a tip. Blocks are full and filled by tip, so those
// transactions sat in the pool until their era ended and the job was lost. Same call, same nonce rules, only the tip is added.
// 2026-12-24: with equal (maximal) priority the pool takes the transaction that expires first. The default era was 512 blocks: measured over
// 142 blocks, those waited 50 blocks (median; p90 118) against 8 (p90 16) for 64-block ones, and opens were given up after 250 s.
// A 64-block open that misses its era is dead for certain after ~95 s, so the wallet is free again sooner as well.
// Later that day: most opens on the network moved to 32 blocks and went first. Measured over 22 blocks at 11:44 UTC, opens with 64 blocks
// waited 39 blocks (n=148), those with 32 waited 8 (n=343).
export const TX_ERA=32;
export function submitTipped(sender,tx,tip=TX_TIP,era=TX_ERA){
    const sign=tx.signAsync.bind(tx),send=tx.signAndSend.bind(tx);
    tx.signAsync=(account,options)=>sign(account,{...options,tip,era});
    tx.signAndSend=(account,options,callback)=>typeof options==='function'?send(account,{tip,era},options):send(account,{...options,tip,era},callback);
    return FlopChainSubmitter.prototype.submitTransaction.call(sender,tx);
}
export async function createDirectSessionRuntime(o) {
    const api = o.api;
    const endpoint = (o.endpoint ?? "http://127.0.0.1:8645").replace(/\/$/, "");
    const url = new URL(endpoint);
    if (url.protocol !== "https:" && !(url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname))) {
        throw new Error("direct endpoint must use HTTPS or loopback HTTP");
    }
    const genesisHash = api.genesisHash.toU8a();
    const sender=new FlopChainSubmitter(api,o.signer,true);
    if(o.walletSubmit){
        const send=tx=>submitTipped(sender,tx);
        sender.submitTransaction=tx=>o.walletSubmit(()=>send(tx));
        sender.prepare=async()=>{throw Error('Separate signing not supported by the shared wallet')};
    }
    const chain = new ComputeChannelChainClient(sender);
    const view = async () => {
        const hash = await api.rpc.chain.getFinalizedHead();
        const [at, header] = await Promise.all([api.at(hash), api.rpc.chain.getHeader(hash)]);
        return { at, block: BigInt(header.number.toString()) };
    };
    const initial = await view();
    const constants = initial.at.consts;
    const blockMs = BigInt(constants.babe.expectedBlockTime.toString());
    if (blockMs <= 0n)
        throw new Error("invalid chain block time");
    // Settle must land within max_duration blocks of the ack (ensure_attestation_fresh), and a
    // worker's close (DA publication, evidence, settle) took about 4.5 minutes on Testnet. The default
    // is 3600 blocks, the built-in standing offer's window, whatever the configured block time.
    const seconds = o.maxDurationSeconds;
    if (seconds !== undefined && (!Number.isSafeInteger(seconds) || seconds <= 0))
        throw new Error("maxDurationSeconds must be a positive safe integer");
    const maxDuration = seconds === undefined ? DEFAULT_DIRECT_DURATION_BLOCKS : (BigInt(seconds) * 1000n + blockMs - 1n) / blockMs;
    try {
        if (BigInt(api.registry.createType("BlockNumber", maxDuration.toString()).toString()) !== maxDuration)
            throw new Error();
    }
    catch {
        throw new Error("maxDurationSeconds exceeds the chain block-number range");
    }
    let challenge;
    let routeHeaders = o.headers;
    const signedHeaders = (id, key) => (method, path, body) => {
        if (!challenge)
            throw new Error("miner did not advertise a session authentication challenge");
        return signSessionRequest(key, id, method, path, body, challenge);
    };
    let discoveryInfo;
    // Legacy workers can use the supplied broker bearer through slices 1/2.
    const bearer = Object.keys(o.headers ?? {}).some(k => k.toLowerCase() === "authorization");
    if (bearer)
        discoveryInfo = await fetchMinerSessionInfo(endpoint, o.headers, AbortSignal.timeout(60_000));
    return {
        chain, genesisHash, agentAddress: o.signer.address, maxDuration,
        basePerTurn: BigInt(constants.computeChannel.basePerTurn.toString()),
        async resolveIdentity() {
            const { at } = await view();
            const registry = at.query.modelRegistry;
            const entries = await registry.models.entries();
            const candidates = [];
            for (const [storageKey, raw] of entries) {
                if (!raw.isSome)
                    continue;
                const entry = raw.unwrap();
                const modelHash = bytes(storageKey.args[0]);
                const name = text(entry.get?.("modelName") ?? entry.modelName);
                const slugMatch = u8aToHex(modelHash).toLowerCase() === o.model.toLowerCase() || name.toLowerCase() === o.model.toLowerCase()
                    || name.split("/").pop().toLowerCase() === o.model.split("/").pop().toLowerCase();
                if (discoveryInfo ? !u8aEq(modelHash, discoveryInfo.modelHash) : !slugMatch)
                    continue;
                if (entry.status.toString() !== "Verified")
                    continue;
                const policies = await registry.allowedDecodePolicies(modelHash);
                if (!policies.isSome)
                    continue;
                const allowed = Array.from(policies.unwrap(), bytes);
                const policy = discoveryInfo?.decodePolicyHash ?? (allowed.length === 1 ? allowed[0] : undefined);
                if (!policy || !allowed.some(p => u8aEq(p, policy)))
                    continue;
                for (const precision of entry.supportedPrecisions) {
                    const code = modelPrecisionCode(precision.toString());
                    if (discoveryInfo && code !== discoveryInfo.precision)
                        continue;
                    const root = await registry.measuredRoots(modelHash, PRECISIONS[code]);
                    if (!root.isSome)
                        continue;
                    const measuredRoot = bytes(root.unwrap());
                    if (discoveryInfo && !u8aEq(measuredRoot, discoveryInfo.measuredRoot))
                        continue;
                    candidates.push({
                        requestedSlug: o.model, registryModel: name, registryVersion: text(entry.get?.("version") ?? entry.version),
                        modelHash, measuredRoot, decodePolicyHash: policy, precision: code,
                    });
                }
            }
            if (candidates.length !== 1)
                throw new Error("model must resolve to one verified registry identity, measured root and decode policy; supply bearer headers to disambiguate");
            return candidates[0];
        },
        async structuredChatOnly(identity) {
            const { at } = await view();
            const archHashes = at.query.modelRegistry.modelArchHashes;
            const profiles = at.query.meteringVerifier?.hybridProfiles;
            if (!archHashes || !profiles)
                return false; // runtime without hybrid metering
            const arch = await archHashes(identity.modelHash);
            return arch.isSome && (await profiles(arch.unwrap())).isSome;
        },
        async minerCalibrated() {
            const { at, block } = await view();
            const calibration = at.query.hwCalibration;
            const [accepted, recoveryPending] = await Promise.all([
                calibration.benchmarkBurstCaps(o.miner), hasPendingCalibrationRecovery(calibration, o.miner),
            ]);
            if (recoveryPending || !accepted.isSome)
                return false;
            const lease = BigInt(at.consts.hwCalibration.calibrationLeaseBlocks.toString());
            return block < BigInt(accepted.unwrap().acceptedAt.toString()) + lease;
        },
        async offers(identity) {
            const listing = await verifiedDirectOffers({
                api, miner: o.miner, modelHash: identity.modelHash, precision: identity.precision, maxFlop: o.maxFlop,
                indexerUrl: o.indexerUrl ?? "http://127.0.0.1:4000",
            }, (o.via ?? "auto") === "auto");
            return listing.offers;
        },
        nextFeeMultiplier: () => readNextFeeMultiplier(api),
        openingQuote: call => quoteOpening(o, call),
        specVersion: () => api.runtimeVersion.specVersion.toNumber(),
        async snapshot(id) {
            const { at, block } = await view();
            const raw = await at.query.computeChannel.channels(id);
            if (!raw.isSome)
                return { block, channel: null };
            const c = raw.unwrap();
            const queries = at.query.computeChannel;
            const [policy, authored, snapshot, accepted, forward, pinned] = await Promise.all([
                queries.channelDecodePolicies(id), queries.channelAuthoredOpenedAt(id),
                queries.channelCalibrationSnapshots(id), at.query.hwCalibration.benchmarkBurstCaps(c.miner),
                queries.forwardPositions?.(id), runtimePinsChannelPrice(at) ? queries.channelPricePerGn(id) : undefined,
            ]);
            const current = accepted.isSome ? accepted.unwrap() : null;
            const lease = BigInt(at.consts.hwCalibration.calibrationLeaseBlocks.toString());
            const currentCap = current && block < BigInt(current.acceptedAt.toString()) + lease
                ? BigInt(current.capGflopsPerSec.toString()) : null;
            return { block, channel: {
                    state: c.state.type, miner: c.miner.toString(), agentKey: bytes(c.agentKey), enclaveKey: bytes(c.enclaveKey),
                    modelHash: bytes(c.modelHash), measuredRoot: bytes(c.measuredRoot),
                    // Closed channels drop policy; callers inspect state before identity.
                    decodePolicyHash: policy.isSome ? bytes(policy.unwrap()) : new Uint8Array(),
                    precision: modelPrecisionCode(c.precision.toString()), escrow: BigInt(c.escrow.toString()),
                    openedAt: BigInt(c.openedAt.toString()), maxDuration: BigInt(c.sla.maxDuration.toString()),
                    // The runtime uses openedAt only for legacy channels without the authored anchor.
                    authoredOpenedAt: BigInt((authored.isSome ? authored.unwrap() : c.openedAt).toString()),
                    snapshotCap: snapshot.isSome ? BigInt(snapshot.unwrap().capGflopsPerSec.toString()) : null,
                    currentCap,
                    pricePerGn: resolveChannelPricePerGn({
                        forward: !!forward?.isSome, pinned: pinned?.isSome ? BigInt(pinned.unwrap().toString()) : null,
                    }),
                } };
        },
        pause: () => new Promise(resolve => setTimeout(resolve, 1_000)),
        async info(id, key, enclaveKey) {
            const headers = new Headers(o.headers);
            headers.set("x-flop-session-key", u8aToHex(enclaveKey));
            routeHeaders = Object.fromEntries(headers.entries());
            if (bearer)
                return fetchMinerSessionInfo(endpoint, routeHeaders, AbortSignal.timeout(60_000));
            // One existing channel, fresh signed GET on a changed challenge or temporary server failure.
            // Never replay open, turn, ack or a transaction here.
            for(let attempt=0;;attempt++){
                try {
                    const probe=await fetch(endpoint+"/session/info",{headers:{"x-flop-session-key":u8aToHex(enclaveKey)},redirect:"error",signal:AbortSignal.timeout(10000)});
                    challenge=probe.headers.get("x-flop-session-challenge")??undefined;
                    await probe.body?.cancel();
                    if(!challenge)throw Error("miner /session/info → "+probe.status);
                    return await fetchMinerSessionInfo(endpoint,{...routeHeaders,...signedHeaders(id,key)("GET","/session/info","")},AbortSignal.timeout(60000));
                } catch(err) {
                    if(attempt>=2||!(/miner \/session\/info → (401|502|503|504)$/.test(err.message)||err.name==="TimeoutError"||err.message==="fetch failed"))throw err;
                    o.onRetry?.({stage:"session_info",attempt:attempt+1});
                    await new Promise(resolve=>setTimeout(resolve,2000*(attempt+1)));
                }
            }
        },
        transport(id, key, remainingBlocks) {
            const transport = new HttpSessionTransport(endpoint, 60_000, {
                inferenceTimeoutMs: remainingBlocks !== undefined ? directInferenceTimeoutMs(remainingBlocks * blockMs) : undefined,
                headers: routeHeaders, ...(bearer ? {} : { requestHeaders: signedHeaders(id, key) }),
            });
            transport.bind(id);
            return transport;
        },
        open: (id, key) => notifyMinerOpen(endpoint, id, key.publicKey, routeHeaders, AbortSignal.timeout(60_000), bearer ? undefined : signedHeaders(id, key)),
        async close(claim, key, fromBlock, delivered) {
            const enteredAt = BigInt(Date.now());
            let snapshot;
            let remaining;
            try {
                snapshot = await beforeDeadline(view(), Number(enteredAt) + 60_000);
                const raw = await beforeDeadline(snapshot.at.query.computeChannel.channels(claim.channelId), Number(enteredAt) + 60_000);
                if (!raw.isSome)
                    throw new Error("channel unavailable at finalized head");
                const channel = raw.unwrap();
                const end = BigInt(channel.openedAt.toString()) + BigInt(channel.sla.maxDuration.toString());
                remaining = end > snapshot.block ? end - snapshot.block : 0n;
            }
            catch (error) {
                throw Object.assign(new Error("cooperative settlement lifetime lookup failed", { cause: error }), { code: "RECONCILIATION_UNKNOWN" });
            }
            // One fixed budget covers delivery and finalized-event discovery. The actual channel
            // lifetime also covers offer-opened channels; the finality grace permits late inclusion.
            const deadline = enteredAt + remaining * blockMs + 60000n;
            const boundedDeadline = () => {
                const now = Date.now(), left = deadline - BigInt(now);
                return now + Number(left <= 0n ? 0n : left < 60000n ? left : 60000n);
            };
            let nextBlock = fromBlock ?? snapshot.block;
            let result;
            let deliveryError;
            try {
                if (BigInt(Date.now()) >= deadline)
                    throw new Error("cooperative settlement deadline exceeded");
                const deliveryDeadline = boundedDeadline();
                // Reuse the response of the exact signed close already sent. Verify it below.
                result = delivered ?? await beforeDeadline(notifyMinerClose(endpoint, claim, routeHeaders, AbortSignal.timeout(Math.max(1, deliveryDeadline - Date.now())), bearer ? undefined : signedHeaders(claim.channelId, key)), deliveryDeadline);
            }
            catch (error) {
                deliveryError = error;
            }
            if (result === null)
                return null;
            // Inclusion is not finality. Read the finalized event and its extrinsic
            // hash rather than accepting a miner's HTTP payout/transaction assertion.
            try {
                while (BigInt(Date.now()) < deadline) {
                    const { block } = await beforeDeadline(view(), boundedDeadline());
                    while (nextBlock <= block) {
                        const heights = [];
                        while (heights.length < 8 && nextBlock <= block)
                            heights.push(nextBlock++);
                        const pages = await beforeDeadline(Promise.all(heights.map(async (height) => {
                            const hash = await api.rpc.chain.getBlockHash(height);
                            const at = await api.at(hash);
                            return { hash, height, events: await at.query.system.events() };
                        })), boundedDeadline());
                        for (const page of pages)
                            for (const { event, phase } of page.events) {
                                if (event.section !== "computeChannel" || !["Settled", "TimedOutRefunded", "ForceOpenExpired", "AuditDataForfeited"].includes(event.method)
                                    || !u8aEq(bytes(event.data[0]), claim.channelId))
                                    continue;
                                const signedBlock = await beforeDeadline(api.rpc.chain.getBlock(page.hash), boundedDeadline());
                                const extrinsic = signedBlock.block.extrinsics[phase.asApplyExtrinsic.toNumber()];
                                const txHash = extrinsic.hash.toHex();
                                if (event.method !== "Settled") {
                                    throw Object.assign(new Error(`channel terminal outcome: ${event.method} (transaction ${txHash})`, { cause: deliveryError }), { code: "TERMINAL_OUTCOME" });
                                }
                                const aggregateGn = BigInt(event.data[3].toString());
                                // Worker can publish evidence and settle together in one extrinsic.
                                // Accept only this two-call shape for the same channel, with a unique
                                // matching Settled event. Preserve all SDK checks on the inner call.
                                let call = extrinsic.method;
                                if (call.section === "utility" && ["batch","batchAll","forceBatch"].includes(call.method)) {
                                    const calls = Array.from(call.args[0]);
                                    if (calls.length !== 2 || calls[0].section !== "computeChannel" ||
                                        calls[0].method !== "submitToplocEvidence" || !u8aEq(bytes(calls[0].args[0]),claim.channelId) ||
                                        calls[1].section !== "computeChannel" || calls[1].method !== "settle" ||
                                        page.events.filter(e => e.phase.isApplyExtrinsic && e.phase.asApplyExtrinsic.eq(phase.asApplyExtrinsic)
                                          && e.event.section === "computeChannel" && e.event.method === "Settled"
                                          && u8aEq(bytes(e.event.data[0]),claim.channelId)).length !== 1)
                                        throw new Error("unrecognized evidence and settlement batch");
                                    call=calls[1];
                                }
                                const ref = call.args[5];
                                const publishedRef = ref.isSome ? ref.unwrap() : null;
                                if (call.section !== "computeChannel" || call.method !== "settle"
                                    || !u8aEq(bytes(call.args[0]), claim.channelId)
                                    || !u8aEq(bytes(call.args[1]), claim.finalRoot)
                                    || BigInt(call.args[2].toString()) !== claim.aggregateGn
                                    || !u8aEq(bytes(call.args[3]), claim.claimedMeasuredRoot)
                                    || !u8aEq(bytes(call.args[4]), claim.agentReceiptSig)
                                    || (claim.transcriptRef !== null && (!publishedRef
                                        || !u8aEq(bytes(publishedRef.commitment), claim.transcriptRef.commitment)
                                        || Number(publishedRef.providerId.toString()) !== claim.transcriptRef.providerId
                                        || publishedRef.retention.toString() !== claim.transcriptRef.retention))
                                    || aggregateGn !== claim.aggregateGn || !event.data[4].isTrue || (result && txHash !== result.txHash)) {
                                    throw new Error("finalized settlement does not match the verified claim");
                                }
                                return {
                                    channelId: claim.channelId, minerPaid: BigInt(event.data[1].toString()),
                                    burned: BigInt(event.data[2].toString()), aggregateGn, cooperative: true, txHash, settlementHeight:Number(page.height),
                                };
                            }
                    }
                    await new Promise(resolve => setTimeout(resolve, Math.min(1_000, Math.max(1, boundedDeadline() - Date.now()))));
                }
            }
            catch (scanError) {
                if (scanError && typeof scanError === "object" && "code" in scanError && scanError.code === "TERMINAL_OUTCOME")
                    throw scanError;
                throw Object.assign(new AggregateError(deliveryError ? [deliveryError, scanError] : [scanError], "cooperative close and reconciliation failed"), { code: "RECONCILIATION_UNKNOWN" });
            }
            throw Object.assign(new Error("cooperative settlement was not finalized within the channel lifetime and finality grace", { cause: deliveryError }), { code: "RECONCILIATION_UNKNOWN" });
        },
    };
}
//# sourceMappingURL=direct-session-chain.js.map
