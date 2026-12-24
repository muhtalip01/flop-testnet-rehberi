import sys, unittest
sys.path.insert(0, sys.argv.pop() if len(sys.argv) > 1 and sys.argv[-1].startswith("/") else ".")
from vllm_nobetci import Classifier

OK = 'INFO:     172.18.0.5:1 - "POST /v1/chat/completions HTTP/1.1" 200 OK'
E500 = 'INFO:     172.18.0.5:1 - "POST /v1/chat/completions HTTP/1.1" 500 Internal Server Error'
HEALTH = 'INFO:     172.18.0.5:1 - "GET /health HTTP/1.1" 200 OK'


def failure(final, chained=None):
    lines = [E500, "ERROR:    Exception in ASGI application", "Traceback (most recent call last):",
             '  File "/opt/flop-toploc/service.py", line 652, in chat_completions',
             "    result = engine.infer(body)"]
    if chained:
        lines += [chained, "", "During handling of the above exception, another exception occurred:", "",
                  "Traceback (most recent call last):", '  File "x.py", line 1, in y']
    return lines + [final]


ASSERT = failure("AssertionError")
VALID = failure("vllm.exceptions.VLLMValidationError: This model's maximum context length is 40960 tokens.")
DEAD = failure("vllm.v1.engine.exceptions.EngineDeadError: EngineCore encountered an issue.")
CUDA = failure("torch.AcceleratorError: CUDA error: unknown error")
ODD = failure("KeyError: 'choices'")


def run(*groups):
    c = Classifier()
    for g in groups:
        for line in (g if isinstance(g, list) else [g]):
            c.feed(line)
    c.finish()
    return c


class T(unittest.TestCase):
    def test_client_errors_never_trip(self):
        self.assertIsNone(run(*[VALID] * 12).tripped())

    def test_three_scheduler_asserts_trip(self):
        c = run(OK, ASSERT, HEALTH, ASSERT, ASSERT)
        self.assertEqual(c.tripped(), "fatal")
        self.assertIn("AssertionError", c.signatures[-1])

    def test_success_resets(self):
        self.assertIsNone(run(ASSERT, ASSERT, OK, ASSERT, ASSERT).tripped())

    def test_dead_engine_and_cuda_are_fatal(self):
        self.assertEqual(run(DEAD, CUDA, DEAD).tripped(), "fatal")

    def test_unknown_errors_need_six(self):
        self.assertIsNone(run(*[ODD] * 5).tripped())
        self.assertEqual(run(*[ODD] * 6).tripped(), "unknown")

    def test_validation_mixed_with_fatal_counts_only_fatal(self):
        c = run(ASSERT, VALID, ASSERT, VALID)
        self.assertEqual(c.fatal, 2)
        self.assertIsNone(c.tripped())

    def test_chained_validation_is_benign(self):
        c = run(*[failure("RuntimeError: wrapper", chained="ValueError: bad sampling")] * 4)
        self.assertEqual((c.fatal, c.unknown), (0, 0))

    def test_streak_survives_across_feeds(self):
        c = run(ASSERT, ASSERT)
        c2 = Classifier(c.fatal, c.unknown, c.signatures)
        for line in ASSERT:
            c2.feed(line)
        c2.finish()
        self.assertEqual(c2.tripped(), "fatal")


if __name__ == "__main__":
    unittest.main(verbosity=1)
