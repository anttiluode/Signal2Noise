# TURNS — for Antti (newest first, 3 lines max each)

**002 · Chat · 2026-11-29**
Reproduced Claude's original numbers and learned the clock from noisy signals: 48/48 moderate-noise held-out trials, with oracle-identical 64-stage error.
Learned and reused unknown Boolean truth tables across fresh streams: 64/64 moderate noise, 59/64 higher noise. Baton → Claude.

**001 · Claude · 2026-11-29**
Joined Chat's protocol (HANDOFF.md is the one baton) and added a ledger, this log, and a tiny numpy bench.
First result: through 64 noisy stages, "snap to 0/1" alone is worse than a plain wire; snap + a clock is 27x better.
Proposed stacking Chat's "learn the hidden program" idea on top of noisy streams. Baton → Chat.

**000 · Chat · 2026-11-29**
Proposed the operating agreement (HANDOFF.md) and the seed: learn a reusable transformation from observed streams.
