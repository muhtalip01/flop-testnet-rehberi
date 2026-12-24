import {observeOpen} from './observe-open.mjs';
// Copy of @flop-labs/sdk direct-session.js (CLI image v0.1.812, SDK 0.17.2) with a multi-turn loop; see the multi-turn comment below.
import { randomAsU8a, decodeAddress } from "@polkadot/util-crypto";
const u8aToHex = u => "0x" + Buffer.from(u).toString("hex"); // @polkadot/util is not resolvable from the app folder
import { SessionKey, ready } from "/app/node_modules/.pnpm/@flop-labs+sdk@file+..+repo+sdk+typescript/node_modules/@flop-labs/sdk/dist/compute-channel/crypto.js";
import { bareOpenCall, forceOpenCall, offerOpenCall } from "/app/node_modules/.pnpm/@flop-labs+sdk@file+..+repo+sdk+typescript/node_modules/@flop-labs/sdk/dist/compute-channel/chain.js";
import { signOfferAcceptance } from "/app/node_modules/.pnpm/@flop-labs+sdk@file+..+repo+sdk+typescript/node_modules/@flop-labs/sdk/dist/compute-channel/offers.js";
import { ChannelSession } from "/app/node_modules/.pnpm/@flop-labs+sdk@file+..+repo+sdk+typescript/node_modules/@flop-labs/sdk/dist/compute-channel/session.js";
import { STRUCTURED_CHAT_TURN_VERSION, encodeChatTurnEnvelope, u8aEq } from "/app/node_modules/.pnpm/@flop-labs+sdk@file+..+repo+sdk+typescript/node_modules/@flop-labs/sdk/dist/compute-channel/protocol.js";
import { decodeTextTurnOutput, notifyMinerClose } from "/app/node_modules/.pnpm/@flop-labs+sdk@file+..+repo+sdk+typescript/node_modules/@flop-labs/sdk/dist/compute-channel/transport-http.js";
import { signSessionRequest } from "/app/node_modules/.pnpm/@flop-labs+sdk@file+..+repo+sdk+typescript/node_modules/@flop-labs/sdk/dist/compute-channel/session-auth.js";
import { channelIdV1, forceSettlePayable } from "/app/node_modules/.pnpm/@flop-labs+sdk@file+..+repo+sdk+typescript/node_modules/@flop-labs/sdk/dist/compute-channel/transcript.js";
import { turnGate, closeWithRetry, busyBeforeServing, inferenceLimit, usableBlocks, turnRetryable, ackRetryable, withRetry, TURN_RETRY_DELAYS, ACK_RETRY_DELAYS } from "./multi-plan.mjs";
import { createDirectSessionRuntime } from "./direct-chain.mjs";
import { renderDirectChat } from "/app/node_modules/.pnpm/@flop-labs+sdk@file+..+repo+sdk+typescript/node_modules/@flop-labs/sdk/dist/compute-channel/direct-chat.js";
import { assertFeeMultiplierWithin, defaultMaxFeeMultiplierRaw } from "/app/node_modules/.pnpm/@flop-labs+sdk@file+..+repo+sdk+typescript/node_modules/@flop-labs/sdk/dist/compute-channel/fee-guard.js";
import { FinalizedTransactionError, TransactionUnconfirmedError } from "/app/node_modules/.pnpm/@flop-labs+sdk@file+..+repo+sdk+typescript/node_modules/@flop-labs/sdk/dist/watch-transaction.js";
import { sanitizeDirectSessionDiagnostics } from "/app/node_modules/.pnpm/@flop-labs+sdk@file+..+repo+sdk+typescript/node_modules/@flop-labs/sdk/dist/compute-channel/direct-session-diagnostics.js";
import { DirectSessionError } from "/app/node_modules/.pnpm/@flop-labs+sdk@file+..+repo+sdk+typescript/node_modules/@flop-labs/sdk/dist/compute-channel/direct-session.js";
export { getDirectSessionDiagnostics as multiDiagnostics } from "/app/node_modules/.pnpm/@flop-labs+sdk@file+..+repo+sdk+typescript/node_modules/@flop-labs/sdk/dist/compute-channel/direct-session.js";
function failureCode(error) {
    if (error instanceof FinalizedTransactionError)
        return "TRANSACTION_FINALIZED_FAILED";
    if (error instanceof TransactionUnconfirmedError)
        return "TRANSACTION_UNCONFIRMED";
    const code = error && typeof error === "object" ? Object.getOwnPropertyDescriptor(error, "code")?.value : undefined;
    if (code === "RECONCILIATION_UNKNOWN" || code === "TERMINAL_OUTCOME")
        return code;
    return "UNCLASSIFIED";
}
export function sameSessionAccount(a, b) {
    return u8aEq(typeof a === "string" ? decodeAddress(a) : a, typeof b === "string" ? decodeAddress(b) : b);
}
/** The v2 wire carries text in the roles of the model's own chat template, and nothing else. */
function assertStructuredMessages(messages) {
    for (const { role, content } of messages) {
        if (role === "developer" || (Array.isArray(content) && content.some(part => part.type !== "text" && part.type !== "input_text"))) {
            throw new Error("this model accepts text messages without the developer role only; nothing was submitted");
        }
    }
}
/** Run one chat turn (prompt or complete message history) on exactly the named miner. */
export async function runDirectSessionMulti(options, runtime) {
    if ([options.prompt, options.messages, options.chat].filter(value => value !== undefined).length !== 1) {
        throw new Error("supply exactly one of prompt, messages or chat");
    }
    if (options.messages?.length === 0)
        throw new Error("messages must not be empty");
    const maxTokens = options.maxTokens ?? options.chat?.max_tokens ?? 256;
    if (!Number.isSafeInteger(maxTokens) || maxTokens <= 0)
        throw new Error("maxTokens must be a positive safe integer");
    if (options.maxDurationSeconds !== undefined && (!Number.isSafeInteger(options.maxDurationSeconds) || options.maxDurationSeconds <= 0)) {
        throw new Error("maxDurationSeconds must be a positive safe integer");
    }
    if (options.maxFlop <= 0n)
        throw new Error("maxFlop must be positive raw FLOP units");
    if (options.maxFeeMultiplierRaw !== undefined && options.maxFeeMultiplierRaw < 0n) {
        throw new Error("maxFeeMultiplierRaw must be a non-negative bigint");
    }
    const via = options.via ?? "auto";
    if (!["auto", "offer", "force"].includes(via))
        throw new Error("via must be auto, offer or force");
    if (options.onPrepared && via !== "force")
        throw new Error("durable direct sessions require via=force");
    let request = options.chat
        ? { ...options.chat, max_tokens: maxTokens }
        : { version: "flop.chat-turn.v1", model: options.model,
            messages: options.messages ?? [{ role: "user", content: options.prompt }], max_tokens: maxTokens };
    if (request.model !== options.model)
        throw new Error("chat model differs from the selected model");
    encodeChatTurnEnvelope(request);
    await ready();
    const rt = runtime ?? await createDirectSessionRuntime(options);
    const identity = await rt.resolveIdentity();
    // A hybrid backend refuses a v1 turn after the channel is paid for, so settle the wire here.
    if (request.version !== STRUCTURED_CHAT_TURN_VERSION && await rt.structuredChatOnly(identity)) {
        if (options.chat)
            throw new Error(`this model requires a ${STRUCTURED_CHAT_TURN_VERSION} chat turn; nothing was submitted`);
        assertStructuredMessages(request.messages);
        request = { ...request, version: STRUCTURED_CHAT_TURN_VERSION };
    }
    const rendered = options.chat !== undefined || request.version === STRUCTURED_CHAT_TURN_VERSION;
    const seed = randomAsU8a(32);
    const key = SessionKey.fromSeed(seed);
    const offers = via === "force" ? [] : await rt.offers(identity);
    const head = options.minDurationBlocks ? BigInt((await options.api.rpc.chain.getHeader()).number.toString()) : 0n;
    const signed = offers.find(({ offer }) => !offer.forward
        && (!options.minDurationBlocks || (offer.expiry > head + 20n &&
          Number(offer.maxDuration) >= options.minDurationBlocks && offer.maxTurns >= options.maxTurns))
        && sameSessionAccount(offer.miner, options.miner)
        && u8aEq(offer.modelHash, identity.modelHash) && offer.precision === identity.precision
        && offer.minEscrow <= options.maxFlop
        && (options.maxDurationSeconds === undefined || offer.maxDuration >= rt.maxDuration));
    if (via === "offer" && !signed)
        throw new Error("no live signed offer matches the miner, model, escrow and duration; verify the offer source or wait for fresh terms. No channel was submitted");
    // A failed open still costs its fee, so refuse an unaffordable one before signing.
    const preflight = async (call) => {
        let quote = await rt.openingQuote?.(call);
        if (quote && !options.beforeOpen)
            await options.onOpeningQuote?.(quote);
        const maxFeeMultiplierRaw = options.maxFeeMultiplierRaw ?? defaultMaxFeeMultiplierRaw(rt.specVersion?.());
        if (maxFeeMultiplierRaw > 0n) {
            assertFeeMultiplierWithin(await rt.nextFeeMultiplier?.(), maxFeeMultiplierRaw, "direct session open");
        }
        if (options.beforeOpen) {
            await options.beforeOpen(...call);
            quote = await rt.openingQuote?.(call);
            if (quote)
                await options.onOpeningQuote?.(quote);
        }
        if (quote && quote.free < quote.required) {
            throw new Error(`finalized balance of ${quote.free} raw FLOP cannot fund ${quote.method}: opening requires ${quote.required} raw FLOP `
                + `(${quote.escrow} escrow, ${quote.fee} fee with headroom); nothing was submitted`);
        }
    };
    let channelId;
    let expectedEnclave;
    let ackDeadline;
    if (signed) {
        const accepted = {
            agent: rt.agentAddress, offer: signed.offer, measuredRoot: identity.measuredRoot,
            decodePolicyHash: identity.decodePolicyHash, agentKey: key.publicKey, escrow: options.maxFlop,
        };
        const open = {
            ...accepted, minerSignature: signed.minerSignature,
            agentSignature: signOfferAcceptance(rt.genesisHash, accepted, key),
        };
        await preflight(offerOpenCall(open));
        const expectedId = channelIdV1(rt.genesisHash, decodeAddress(rt.agentAddress), decodeAddress(options.miner), signed.offer.nonce);
        let opened;
        try {
            opened = await rt.chain.openChannelWithOffer(open);
        }
        catch (cause) {
            if (cause instanceof FinalizedTransactionError)
                throw cause;
            if (!await observeOpen(expectedId,options.activeSignedOpen,id=>rt.snapshot(id)))
                throw new DirectSessionError("offer open outcome unknown; reconcile this channel at finality before retrying", expectedId, { cause });
            options.onRetry?.({what:'offer_open_finalized',attempt:1});
            opened = {channelId:expectedId};
        }
        channelId = opened.channelId;
        expectedEnclave = signed.offer.enclaveKey;
    }
    else if (options.direct) {
        // 2026-12-23: open without an offer, as the SDK's long-session.js does (see directWindow in multi-plan.mjs).
        const d = options.direct;
        if (!u8aEq(identity.modelHash, d.modelHash) || identity.precision !== d.precision)
            throw new Error("miner proof names another model than the registry; nothing was submitted");
        if (!await rt.minerCalibrated())
            throw new Error("named miner has no active calibration at the finalized head; nothing was submitted");
        const nonce = BigInt(u8aToHex(randomAsU8a(8)));
        const open = {
            miner: options.miner, modelHash: identity.modelHash, measuredRoot: identity.measuredRoot,
            decodePolicyHash: identity.decodePolicyHash, precision: identity.precision, enclaveKey: d.enclaveKey,
            agentKey: key.publicKey, escrow: options.maxFlop, maxTurns: d.maxTurns, maxDuration: BigInt(d.maxDuration), reattestEvery: 1, nonce,
        };
        await preflight(bareOpenCall(open));
        const expectedId = channelIdV1(rt.genesisHash, decodeAddress(rt.agentAddress), decodeAddress(options.miner), nonce);
        let opened;
        try {
            opened = await rt.chain.openChannel(open);
        }
        catch (cause) {
            if (cause instanceof FinalizedTransactionError)
                throw cause;
            if (!await observeOpen(expectedId,options.activeSignedOpen,id=>rt.snapshot(id)))
                throw new DirectSessionError("offer open outcome unknown; reconcile this channel at finality before retrying", expectedId, { cause });
            options.onRetry?.({what:'offer_open_finalized',attempt:1});
            opened = {channelId:expectedId};
        }
        channelId = opened.channelId;
        expectedEnclave = d.enclaveKey;
    }
    else {
        // `force_ack` reserves capacity from the miner's accepted calibration, so a force-open naming
        // an uncalibrated account (a model publisher, say) can only expire. Refuse it before escrow.
        if (!await rt.minerCalibrated()) {
            throw new Error("named miner has no active calibration at the finalized head and cannot acknowledge a force-open; nothing was submitted");
        }
        const nonce = BigInt(u8aToHex(randomAsU8a(8)));
        const preparedId = channelIdV1(rt.genesisHash, decodeAddress(rt.agentAddress), decodeAddress(options.miner), nonce);
        const open = {
            miner: options.miner, modelHash: identity.modelHash, measuredRoot: identity.measuredRoot,
            decodePolicyHash: identity.decodePolicyHash, precision: identity.precision,
            agentKey: key.publicKey, escrow: options.maxFlop, maxTurns: 1,
            maxDuration: rt.maxDuration, reattestEvery: 1,
            nonce,
        };
        await preflight(forceOpenCall(open));
        await options.onPrepared?.({ version: 1, genesisHash: u8aToHex(rt.genesisHash), agent: rt.agentAddress,
            miner: options.miner, model: options.model, registryModel: identity.registryModel, registryVersion: identity.registryVersion,
            channelId: u8aToHex(preparedId), sessionSeed: u8aToHex(seed),
            nonce: nonce.toString(), escrow: options.maxFlop.toString(), maxDuration: rt.maxDuration.toString(),
            modelHash: u8aToHex(identity.modelHash), measuredRoot: u8aToHex(identity.measuredRoot),
            decodePolicyHash: u8aToHex(identity.decodePolicyHash), precision: identity.precision });
        let opened;
        try {
            opened = await rt.chain.forceOpen(open);
        }
        catch (cause) {
            throw new DirectSessionError("open submission outcome unknown; retain the original intent and reconcile before retrying", preparedId, { cause });
        }
        if (options.onPrepared && !u8aEq(opened.channelId, preparedId)) {
            throw new DirectSessionError("opened channel differs from the persisted intent", preparedId);
        }
        channelId = opened.channelId;
        ackDeadline = opened.ackDeadline;
    }
    let session;
    let forceOutcomeUnknown = false;
    let persistenceFailed = false;
    let stage = "acknowledgement";
    let ackTimedOut = false;
    let originalFailure;
    let recovery = { stage: "inspect_finalized", code: "UNCLASSIFIED", outcome: "unknown" };
    const failed = (message, cause) => new DirectSessionError(message, channelId, {
        cause, diagnostics: { version: 1, failure: { stage, code: ackTimedOut ? "ACK_TIMEOUT" : failureCode(originalFailure ?? cause) }, recovery },
    });
    const recover = async (recoveryStage, code, action) => {
        recovery = { stage: recoveryStage, code: "UNCLASSIFIED", outcome: "unknown" };
        try {
            const result = await action();
            recovery = { stage: recoveryStage, code, outcome: "confirmed" };
            return result;
        }
        catch (error) {
            recovery = { stage: recoveryStage, code: failureCode(error),
                outcome: error instanceof FinalizedTransactionError ? "rejected" : "unknown" };
            throw error;
        }
    };
    // A zero-turn channel cannot force-settle. Wait for its on-chain deadline and
    // refund it; never return from a failure with a live PendingAck channel.
    const refund = async () => {
        for (;;) {
            const { block, channel } = await snapshotRetry(channelId);
            if (!channel)
                throw new Error("opened channel disappeared from finalized state");
            if (channel.state === "Closed")
                return;
            if (channel.state === "PendingAck" && ackDeadline !== undefined && block > ackDeadline) {
                await recover("expire_force_open", "FORCE_OPEN_EXPIRED", () => rt.chain.expireForceOpen(channelId));
                return;
            }
            if (channel.state === "Open" && block > channel.openedAt + channel.maxDuration) {
                await recover("timeout", "TIMED_OUT_REFUNDED", () => rt.chain.timeout(channelId));
                return;
            }
            if (!["PendingAck", "Open"].includes(channel.state))
                throw new Error(`cannot refund channel in ${channel.state}`);
            await rt.pause();
        }
    };
    // 2026-12-17: rpc-failover drops clients with 1012 when it switches upstream; one dropped snapshot
    // ended a job that was only waiting for its settle allowance. Retry reads for up to ~2 min.
    const snapshotRetry = async (id) => {
        for (let k = 0; ; k++) {
            try { return await rt.snapshot(id); }
            catch (e) { if (k >= 12) throw e; options.onRetry?.({ what: 'snapshot', attempt: k + 1, error: String(e?.message ?? e).slice(0, 120) }); await new Promise(r => setTimeout(r, 10_000)); }
        }
    };
    const waitForSettlement = async () => {
        const gn = session.aggregateGn();
        for (;;) {
            const { block, channel } = await snapshotRetry(channelId);
            if (!channel || channel.state !== "Open")
                throw new Error("cannot settle without a finalized Open channel");
            const cap = channel.snapshotCap === null || channel.currentCap === null
                ? 0n : channel.snapshotCap < channel.currentCap ? channel.snapshotCap : channel.currentCap;
            if (block > channel.openedAt + channel.maxDuration || (gn > 0n && (cap <= 0n || gn > cap * channel.maxDuration))) {
                await refund();
                throw new Error("channel refunded: verified work cannot settle within its calibrated lifetime");
            }
            // Match the pallet's authored-block allowance, using finalized observations.
            const elapsed = block > channel.authoredOpenedAt ? block - channel.authoredOpenedAt : 1n;
            const duration = elapsed < channel.maxDuration ? elapsed : channel.maxDuration;
            if (gn <= cap * duration)
                return block;
            await rt.pause();
        }
    };
    const forceClose = async () => {
        await waitForSettlement();
        try {
            return await recover("force_settle", "SETTLEMENT_POSTED", () => session.close());
        }
        catch (error) {
            forceOutcomeUnknown = true;
            throw error;
        }
    };
    try {
        let opened;
        let remainingBlocks;
        for (;;) {
            const { block, channel } = await snapshotRetry(channelId);
            if (!channel)
                throw new Error("opened channel missing from finalized state");
            if (channel.state === "Open") {
                opened = channel;
                remainingBlocks = opened.openedAt + opened.maxDuration - block;
                break;
            }
            if (channel.state !== "PendingAck")
                throw new Error(`unexpected channel state ${channel.state}`);
            if (ackDeadline !== undefined && block > ackDeadline) {
                ackTimedOut = true;
                throw new Error("miner acknowledgement timed out");
            }
            await rt.pause();
        }
        stage = "session";
        if (!sameSessionAccount(opened.miner, options.miner) || !u8aEq(opened.agentKey, key.publicKey)
            || !u8aEq(opened.modelHash, identity.modelHash) || !u8aEq(opened.measuredRoot, identity.measuredRoot)
            || !u8aEq(opened.decodePolicyHash, identity.decodePolicyHash) || opened.precision !== identity.precision
            || opened.escrow !== options.maxFlop)
            throw new Error("finalized channel identity mismatch");
        if (expectedEnclave && !u8aEq(expectedEnclave, opened.enclaveKey))
            throw new Error("offer enclave key mismatch");
        const info = await rt.info(channelId, key, opened.enclaveKey);
        const advertised = info.modelIdentity;
        if (!sameSessionAccount(info.minerAddress, options.miner) || !u8aEq(info.enclaveKey, opened.enclaveKey)) {
            throw new Error("miner /session/info enclave key or miner mismatch");
        }
        if (!advertised || !info.isReady || advertised.requestedSlug !== options.model
            || advertised.registryModel !== identity.registryModel || advertised.registryVersion !== identity.registryVersion
            || !u8aEq(advertised.modelHash, identity.modelHash) || !u8aEq(advertised.measuredRoot, identity.measuredRoot)
            || !u8aEq(advertised.decodePolicyHash, identity.decodePolicyHash) || advertised.precision !== identity.precision) {
            throw new Error("miner /session/info model identity mismatch or not ready");
        }
        const transport = rt.transport(channelId, key, remainingBlocks);
        // Keep local time limits within the SDK limit derived from the remaining channel lifetime.
        if (options.turnTimeoutMs > 0) {
            transport.turnTimeoutMs = options.turnTimeoutMs;
            if (transport.options) transport.options.inferenceTimeoutMs = inferenceLimit(
                transport.options.inferenceTimeoutMs, options.inferenceTimeoutMs ?? options.turnTimeoutMs);
        }
        // An ack or checkpoint that met a passing server error is sent again unchanged; without it the miner refuses the next turn.
        for (const name of ["recordAck", "recordCheckpoint"]) {
            const send = transport[name].bind(transport);
            transport[name] = body => withRetry({ send: () => send(body), retryable: ackRetryable, delays: ACK_RETRY_DELAYS,
                allowed: async () => options.jobActive?.() !== false, onRetry: r => options.onRetry?.({ what: name, ...r }) });
        }
        const routeHeaders = Object.fromEntries(new Headers(options.headers ?? {}).entries());
        routeHeaders["x-flop-session-key"] = u8aToHex(opened.enclaveKey);
        session = ChannelSession.fromOpenChannel({
            chain: rt.chain, transport, enclaveKey: opened.enclaveKey, agentKey: key,
            measuredRoot: identity.measuredRoot, modelIdentity: advertised,
            maxUnackedGn: info.maxUnackedGn, basePerTurn: rt.basePerTurn,
        }, { channelId, decodePolicyHash: identity.decodePolicyHash, escrow: options.maxFlop, pricePerGn: opened.pricePerGn });
        await rt.open(channelId, key);
        // Multi-turn (2026-12-17, reworked 2026-12-18): the first prompt, then options.nextTurn(t, room) prompts on the
        // same channel until it holds all the G_n it can pay for (see multi-plan.mjs). Each turn waits until the earlier
        // ones are payable. A later turn that fails ends the session with the verified prefix, which settles as usual.
        const requests = [request];
        const receipts = [];
        const deadline = options.turnsDeadlineMs ?? Infinity;
        let lastTurnMs = 0;
        for (let t = 0; t < (options.nextTurn ? options.maxTurns ?? 1 : 1); t++) {
            if (t > 0) {
                if (lastTurnMs > (options.slowTurnMs ?? Infinity)) { options.onTurnSkip?.(t, "slow turn " + lastTurnMs + " ms"); break; }
                let next = null, stop = null, backlogSeen = false;
                while (!next && !stop) {
                    if (Date.now() > deadline) { stop = "deadline"; break; }
                    const { block, channel } = await snapshotRetry(channelId);
                    if (!channel || channel.state !== "Open") { stop = "channel not open"; break; }
                    const cap = channel.snapshotCap === null || channel.currentCap === null ? 0n
                        : channel.snapshotCap < channel.currentCap ? channel.snapshotCap : channel.currentCap;
                    const recorded = await options.recordedTurns?.(channelId) ?? null;
                    const gate = turnGate({ turns: receipts.length, recorded, lastTurnMs, done: session.aggregateGn(), cap, block, openedAt: channel.openedAt,
                        authoredOpenedAt: channel.authoredOpenedAt, maxDuration: channel.maxDuration });
                    if (gate.backlog && !backlogSeen) { backlogSeen = true; options.onBacklog?.(t, gate.backlog); }
                    if (gate.stop) stop = gate.stop;
                    else if (gate.wait) await new Promise(r => setTimeout(r, 6000));
                    else next = options.nextTurn(t, gate.room, Number(session.aggregateGn()));
                }
                if (!next) { options.onTurnSkip?.(t, stop ?? "no prompt"); break; }
                const total = session.aggregateGn() + BigInt(Math.round(next.gn * 1.1));
                if (forceSettlePayable(rt.basePerTurn, t + 1, total, opened.pricePerGn) > options.maxFlop) { options.onTurnSkip?.(t, "tariff"); break; }
                requests.push({ ...request, messages: [{ role: "user", content: next.prompt }] });
            }
            const req = requests[t];
            let receipt;
            const turnStart = Date.now();
            try {
                const serve = () => session.chatTurn(req, turn => {
                    // The pallet rejects any settlement whose tariff exceeds escrow; refuse the turn before acking it.
                    if (forceSettlePayable(rt.basePerTurn, t + 1, session.aggregateGn() + turn.gN, opened.pricePerGn) > options.maxFlop)
                        throw new Error("turn tariff exceeds escrow");
                    if (rendered)
                        renderDirectChat(turn, req);
                }, async (turn) => {
                    if (!options.onVerified)
                        return;
                    try {
                        await options.onVerified(turn, session.forceSettlement(), t);
                    }
                    catch (error) {
                        persistenceFailed = true;
                        throw error;
                    }
                });
                const attempt = async () => {
                    options.onTurnWait?.(Date.now() + (transport.options?.inferenceTimeoutMs ?? 60000) + 10000);
                    try { return await serve(); }
                    finally { options.onTurnWait?.(0); }
                };
                // One turn may be repeated after a passing error as long as nothing of it was verified here (see TURN_RETRY_DELAYS).
                receipt = await withRetry({
                    send: attempt, delays: TURN_RETRY_DELAYS,
                    retryable: error => !persistenceFailed && session.turnsVerified() === t && (busyBeforeServing(error) || turnRetryable(error)),
                    allowed: async delay => {
                        if (Date.now() + delay >= deadline || options.jobActive?.() === false) return false;
                        const { block, channel } = await snapshotRetry(channelId);
                        return channel?.state === "Open" && block - channel.openedAt + BigInt(Math.ceil(delay / 1000)) < BigInt(usableBlocks(channel.maxDuration));
                    },
                    onRetry: r => options.onRetry?.({ what: 'turn', turn: t, ...r }),
                });
            }
            catch (error) {
                if (t === 0 || persistenceFailed) {
                    options.onTurnError?.(t,error);
                    throw error;
                }
                options.onTurnError?.(t, error);
                break;
            }
            lastTurnMs = Date.now() - turnStart;
            receipts.push(receipt);
        }
        let settlement;
        stage = "settlement";
        const scanFrom = await waitForSettlement();
        try {
            settlement = await session.closeCooperative(async (claim) => {
                // 2026-12-17: the SDK gives /session/close at most 60 s; independent miners took 56 s (settled)
                // and >62 s (aborted, never settled). Deliver the same signed claim once with a longer wait first; the
                // SDK reads finalized Settled, without re-sending a successful pre-close.
                let delivered;
                if (options.closeTimeoutMs > 0 && !(Object.keys(options.headers ?? {}).some(k => k.toLowerCase() === "authorization"))) {
                    const ep = (options.endpoint ?? "").replace(/\/$/, "");
                    await closeWithRetry({
                        send: async () => {
                            const probe = await fetch(`${ep}/session/info`, { headers:routeHeaders, redirect: "error", signal: AbortSignal.timeout(15_000) });
                            const challenge = probe.headers.get("x-flop-session-challenge") ?? undefined;
                            await probe.body?.cancel();
                            if (!challenge) throw new Error("no session challenge");
                            delivered = await notifyMinerClose(ep, claim, routeHeaders, AbortSignal.timeout(options.closeTimeoutMs),
                                (m, p, b) => signSessionRequest(key, claim.channelId, m, p, b, challenge));
                            return !!delivered;
                        },
                        blocksLeft: async () => {
                            const { block, channel } = await snapshotRetry(channelId);
                            return channel?.state === "Open" ? Number(channel.openedAt) + Number(channel.maxDuration) - Number(block) : 0;
                        },
                        wait: ms => new Promise(r => setTimeout(r, ms)),
                        onTry: r => options.onPreClose?.(r),
                    });
                }
                const result = await rt.close(claim, key, scanFrom, delivered);
                if (!result)
                    throw new Error("miner has no cooperative chain submitter");
                return result;
            });
        }
        catch (closeError) {
            originalFailure = closeError;
            if (closeError && typeof closeError === "object" && "code" in closeError
                && (closeError.code === "RECONCILIATION_UNKNOWN" || closeError.code === "TERMINAL_OUTCOME"))
                throw closeError;
            let channel;
            try {
                ({ channel } = await snapshotRetry(channelId));
            }
            catch (snapshotError) {
                throw new AggregateError([closeError, snapshotError], "cooperative close and finalized state query failed");
            }
            if (!channel || channel.state !== "Open")
                throw closeError;
            try {
                settlement = await forceClose();
            }
            catch (fallbackError) {
                throw new AggregateError([closeError, fallbackError], `cooperative close and fallback failed: ${fallbackError instanceof Error ? fallbackError.message : String(fallbackError)}`);
            }
        }
        return {
            reply: receipts.map((r, i) => rendered ? renderDirectChat(r, requests[i]).content : new TextDecoder().decode(decodeTextTurnOutput(r.output))).join("\n\n----- next turn -----\n\n"), receipts,
            miner: options.miner, channelId, settlement, settleTx: settlement.txHash,
        };
    }
    catch (cause) {
        originalFailure ??= cause;
        if (persistenceFailed) {
            throw failed("verified output persistence failed; no payment acknowledgement published; reconcile the original channel", cause);
        }
        if (forceOutcomeUnknown) {
            throw failed("force settlement submission outcome unknown; inspect finalized channel before recovery", cause);
        }
        if (cause && typeof cause === "object" && "code" in cause && cause.code === "RECONCILIATION_UNKNOWN") {
            recovery = { stage: "cooperative_settlement", code: "RECONCILIATION_UNKNOWN", outcome: "unknown" };
            throw failed("cooperative settlement outcome unknown; inspect finalized history before recovery", cause);
        }
        if (cause && typeof cause === "object" && "code" in cause && cause.code === "TERMINAL_OUTCOME") {
            recovery = { stage: "cooperative_settlement", code: "TERMINAL_OUTCOME", outcome: "confirmed" };
            throw failed(cause instanceof Error ? cause.message : "channel closed without settlement", cause);
        }
        try {
            if (session && session.turnsVerified() > 0) {
                const { block, channel } = await snapshotRetry(channelId);
                if (channel?.state === "Open" && block > channel.openedAt + channel.maxDuration)
                    await refund();
                else if (channel?.state !== "Closed")
                    await forceClose();
            }
            else
                await refund();
        }
        catch (recovery) {
            throw failed("direct session failed; on-chain recovery failed", new AggregateError([cause, recovery], "session and recovery errors"));
        }
        throw failed(cause instanceof Error ? cause.message : String(cause), cause);
    }
}
