#!/usr/bin/env python3
"""Model sunucusu (vLLM) nöbetçisi. Madenci için, miner-vllm-toploc kapsayıcısını izler.

Türkçe özet: vLLM motoru çökünce /health adresi yine 200 döndürüyor. Madenci iş almaya devam ediyor ama her tur
hata veriyor. Bu betik kapsayıcının günlüğünü dakikada bir okur, art arda çökme hatası görürse yalnızca model
sunucusunu yeniden başlatır. Cüzdana, anahtara ve internete erişmez.
  python3 vllm_nobetci.py --once --dry-run   bir kez bakar, hiçbir şeyi yeniden başlatmaz
  python3 vllm_nobetci.py                    sürekli izler

Why: flop-labs/network#3937. After a fatal vLLM engine error (scheduler AssertionError,
EngineDeadError, CUDA error) the backend's /health keeps answering 200, so the worker keeps
taking sessions and every turn fails with HTTP 500 until someone restarts the backend.

What it does: reads only the backend's own logs (no keys, no wallet, no network calls).
Each failed /v1/chat/completions is classified by the exception in its traceback:
  - client errors (VLLMValidationError, ValueError: prompt too long etc.) are ignored;
  - fatal engine errors count toward FATAL_LIMIT;
  - unknown 500s count toward UNKNOWN_LIMIT.
Any successful completion resets the count. When a limit is reached the backend container
is restarted, at most once per MIN_GAP_S and MAX_PER_WINDOW times per WINDOW_S; after that it
only logs and waits for a human.
"""
import json, os, re, subprocess, sys, time
from datetime import datetime, timezone, timedelta

CONTAINER = os.environ.get("VLLM_KAPSAYICI", "")   # boşsa çalışan miner-vllm-toploc kapsayıcısı bulunur
STATE_DIR = os.environ.get("VLLM_NOBETCI_KLASOR", os.path.join(os.path.dirname(os.path.abspath(__file__)), "state"))
INTERVAL_S = 60
FATAL_LIMIT = 3          # consecutive failed requests with a fatal engine error
UNKNOWN_LIMIT = 6        # consecutive failed requests with an unrecognised error
MIN_GAP_S = 20 * 60      # never restart twice within 20 min
WINDOW_S, MAX_PER_WINDOW = 6 * 3600, 3

TS = re.compile(r"^(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d+Z) (.*)$")
CHAT = re.compile(r'"POST /v1/chat/completions HTTP/1\.\d" (\d{3})')
FATAL = re.compile(r"^(AssertionError\b|\S*EngineDeadError\b|\S*AcceleratorError\b|\S*OutOfMemoryError\b|"
                   r"RuntimeError: .*(CUDA|CUBLAS|cuDNN|NCCL|device-side)|.*cudaError|.*CUBLAS_STATUS)")
BENIGN = re.compile(r"^(\S*VLLMValidationError\b|ValueError\b|\S*DecodePolicyConflictError\b|\S*HTTPException\b)")
EXC_LINE = re.compile(r"^[A-Za-z_][\w.]*(Error|Exception|Exit|Interrupt)\b")


def now():
    return datetime.now(timezone.utc)


def log(event, **kw):
    print(json.dumps({"at": now().isoformat(timespec="seconds"), "event": event, **kw}), flush=True)


class Classifier:
    """Feeds log lines in order; keeps the failure streak across calls."""

    def __init__(self, fatal=0, unknown=0, signatures=None):
        self.fatal, self.unknown = fatal, unknown
        self.signatures = list(signatures or [])
        self.block = None            # exception lines of the traceback being read
        self.ok = self.failed = 0    # counts in the current feed, for the log

    def _close_block(self):
        if self.block is None:
            return
        exc = self.block
        self.block = None
        if any(BENIGN.match(x) for x in exc):
            return
        fatal = next((x for x in exc if FATAL.match(x)), None)
        if fatal:
            self.fatal += 1
            self.signatures = (self.signatures + [fatal[:160]])[-5:]
        else:
            self.unknown += 1
            if exc:
                self.signatures = (self.signatures + [exc[-1][:160]])[-5:]

    def feed(self, text):
        m = CHAT.search(text)
        if m:
            self._close_block()
            if m.group(1) == "200":
                self.ok += 1
                self.fatal = self.unknown = 0
                self.signatures = []
            elif m.group(1).startswith("5"):
                self.failed += 1
            return
        if text.startswith("ERROR:") and "Exception in ASGI application" in text:
            self._close_block()
            self.block = []
            return
        if self.block is None:
            return
        if text.startswith(("INFO:", "WARNING:", "ERROR:", "{")):
            self._close_block()
            return
        if EXC_LINE.match(text) or FATAL.match(text):
            self.block.append(text.strip())

    def finish(self):
        self._close_block()

    def tripped(self):
        if self.fatal >= FATAL_LIMIT:
            return "fatal"
        if self.fatal + self.unknown >= UNKNOWN_LIMIT:
            return "unknown"
        return None


def load_state():
    try:
        with open(os.path.join(STATE_DIR, "state.json")) as f:
            return json.load(f)
    except Exception:
        return {}


def save_state(state):
    os.makedirs(STATE_DIR, exist_ok=True)
    tmp = os.path.join(STATE_DIR, "state.json.tmp")
    with open(tmp, "w") as f:
        json.dump(state, f, indent=1)
    os.replace(tmp, os.path.join(STATE_DIR, "state.json"))


def docker(*args, timeout=60):
    return subprocess.run(["docker", *args], capture_output=True, text=True, timeout=timeout,
                          stdin=subprocess.DEVNULL)


def find_container():
    r = docker("ps", "-a", "--format", "{{.Names}} {{.Image}}")
    names = [x.split()[0] for x in r.stdout.splitlines() if "miner-vllm-toploc" in x.split()[-1] and "inventory" not in x.split()[0]]
    if len(names) != 1:
        sys.exit("Model sunucusu bulunamadı ya da birden fazla var. VLLM_KAPSAYICI ile adını yaz: " + (", ".join(names) or "yok"))
    return names[0]


def started_at():
    r = docker("inspect", "-f", "{{.State.StartedAt}} {{.State.Running}}", CONTAINER)
    return r.stdout.strip() if r.returncode == 0 else None


def read_logs(since):
    r = docker("logs", "--timestamps", "--since", since, CONTAINER, timeout=120)
    lines = (r.stdout + r.stderr).splitlines()
    out = []
    for line in lines:
        m = TS.match(line)
        if m:
            out.append((m.group(1), m.group(2)))
    out.sort(key=lambda x: x[0])   # stdout and stderr arrive separately
    return out


def tick(state, dry_run=False):
    start = started_at()
    if start is None:
        log("container_missing", container=CONTAINER)
        return state
    if state.get("startedAt") != start:
        # New container start: old failures belong to the previous engine.
        state.update(startedAt=start, fatal=0, unknown=0, signatures=[],
                     lastTs=None if not state.get("startedAt") else state.get("lastTs"))
    since = state.get("lastTs") or (now() - timedelta(minutes=10)).strftime("%Y-%m-%dT%H:%M:%S.%fZ")
    lines = [x for x in read_logs(since) if not state.get("lastTs") or x[0] > state["lastTs"]]
    c = Classifier(state.get("fatal", 0), state.get("unknown", 0), state.get("signatures"))
    for _, text in lines:
        c.feed(text)
    c.finish()
    if lines:
        state["lastTs"] = lines[-1][0]
    state.update(fatal=c.fatal, unknown=c.unknown, signatures=c.signatures,
                 lastCheckAt=now().isoformat(timespec="seconds"), lastOk=c.ok, lastFailed=c.failed)
    reason = c.tripped()
    if not reason:
        state["lastResult"] = "ok" if not (c.fatal or c.unknown) else f"watch fatal={c.fatal} unknown={c.unknown}"
        return state
    t = time.time()
    history = [x for x in state.get("restarts", []) if t - x < WINDOW_S]
    if history and t - history[-1] < MIN_GAP_S or len(history) >= MAX_PER_WINDOW:
        state["lastResult"] = "tripped_but_rate_limited"
        log("restart_suppressed", reason=reason, fatal=c.fatal, unknown=c.unknown,
            restarts_in_window=len(history), signatures=c.signatures)
        state["restarts"] = history
        return state
    log("restarting_backend", reason=reason, fatal=c.fatal, unknown=c.unknown, signatures=c.signatures,
        dry_run=dry_run)
    if not dry_run:
        r = docker("restart", "-t", "30", CONTAINER, timeout=180)
        log("restart_done", ok=r.returncode == 0, err=r.stderr.strip()[:300])
        with open(os.path.join(STATE_DIR, "events.log"), "a") as f:
            f.write(json.dumps({"at": now().isoformat(timespec="seconds"), "reason": reason,
                                "fatal": c.fatal, "unknown": c.unknown, "signatures": c.signatures,
                                "ok": r.returncode == 0}) + "\n")
        history.append(t)
        state.update(restarts=history, fatal=0, unknown=0, signatures=[],
                     lastRestartAt=now().isoformat(timespec="seconds"))
    state["lastResult"] = "restarted" if not dry_run else "would_restart"
    return state


def main():
    global CONTAINER
    CONTAINER = CONTAINER or find_container()
    dry = "--dry-run" in sys.argv
    once = "--once" in sys.argv
    log("start", container=CONTAINER, dry_run=dry, fatal_limit=FATAL_LIMIT, unknown_limit=UNKNOWN_LIMIT)
    while True:
        state = load_state()
        try:
            state = tick(state, dry)
        except Exception as e:  # keep running; a failed tick changes nothing
            state["lastResult"] = "error: " + str(e)[:200]
            log("tick_error", error=str(e)[:300])
        save_state(state)
        if once:
            print(json.dumps({k: state.get(k) for k in ("lastResult", "fatal", "unknown", "lastOk", "lastFailed", "lastTs")}))
            return
        time.sleep(INTERVAL_S)


if __name__ == "__main__":
    main()
