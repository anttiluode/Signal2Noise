"""Signal2Noise core: a stream, a chain of signal changers, noise between stages.

A "changer" is anything with __call__(x: np.ndarray, rng) -> np.ndarray on a 1-D
stream. Noise is added *between* stages, like every real wire / synapse /
neuron does. The question the repo starts from: which kinds of changers keep
a message alive through depth, and what does each one cost?
"""
from __future__ import annotations

import json
import time
from dataclasses import dataclass, field, asdict
from pathlib import Path

import numpy as np


# ---------------------------------------------------------------- streams

def encode(bits: np.ndarray, spb: int = 8) -> np.ndarray:
    """Bits {0,1} -> wave of +-1 held for `spb` samples per bit."""
    return np.repeat(2.0 * bits - 1.0, spb)


def decode(wave: np.ndarray, spb: int = 8) -> np.ndarray:
    """Wave -> bits by sign of the mean over each bit window."""
    n = len(wave) // spb
    return (wave[: n * spb].reshape(n, spb).mean(axis=1) > 0).astype(np.int8)


def snr_db(out: np.ndarray, clean: np.ndarray) -> float:
    """SNR of `out` against `clean`, after the best scalar gain fit."""
    g = float(out @ clean) / max(float(clean @ clean), 1e-12)
    err = out - g * clean
    return float(10 * np.log10(max(g * g * np.mean(clean**2), 1e-12) / max(np.mean(err**2), 1e-12)))


# ---------------------------------------------------------------- changers

class Identity:
    name = "identity"
    def __call__(self, x, rng):
        return x


class LowPass:
    """One-pole smoother (leaky integrator, the simplest dendrite)."""
    def __init__(self, a: float = 0.3):
        self.a = a
        self.name = f"lowpass(a={a})"
    def __call__(self, x, rng):
        y = np.empty_like(x)
        s = 0.0
        a = self.a
        for i, v in enumerate(x):
            s += a * (v - s)
            y[i] = s
        return y


class Saturate:
    """tanh(beta*x)/tanh(beta): beta->0 is linear (analog), beta->inf is sign (digital)."""
    def __init__(self, beta: float = 3.0):
        self.beta = beta
        self.name = f"tanh(b={beta})"
    def __call__(self, x, rng):
        return np.tanh(self.beta * x) / np.tanh(self.beta)


class Snap:
    """Hard restore to +-1 per sample (a digital gate's output stage)."""
    name = "snap"
    def __call__(self, x, rng):
        return np.where(x >= 0, 1.0, -1.0)


class BoxSmooth:
    """Unaligned moving average over n samples (knows the symbol length, not the clock)."""
    def __init__(self, n: int = 8):
        self.n = n
        self.name = f"box({n})"
    def __call__(self, x, rng):
        k = np.ones(self.n) / self.n
        return np.convolve(x, k, mode="same")


class ClockedSnap:
    """Regenerator that KNOWS the bit clock: mean over each symbol window, re-emit +-1.
    This is what a digital gate + clock does. The upper bound for v0."""
    def __init__(self, spb: int = 8):
        self.spb = spb
        self.name = f"clocked_snap({spb})"
    def __call__(self, x, rng):
        n = len(x) // self.spb
        m = x[: n * self.spb].reshape(n, self.spb).mean(axis=1)
        return np.repeat(np.where(m >= 0, 1.0, -1.0), self.spb)


class Chain:
    """Several changers applied in order as one stage."""
    def __init__(self, *parts):
        self.parts = parts
        self.name = "+".join(p.name for p in parts)
    def __call__(self, x, rng):
        for p in self.parts:
            x = p(x, rng)
        return x


# ---------------------------------------------------------------- running

def run_depth(stage, depth: int, sigma: float, nbits: int = 4000, spb: int = 8,
              seed: int = 0) -> dict:
    """Encode random bits, then `depth` times: add noise, apply `stage`. Decode."""
    rng = np.random.default_rng(seed)
    bits = rng.integers(0, 2, nbits).astype(np.int8)
    clean = encode(bits, spb)
    x = clean.copy()
    for _ in range(depth):
        x = x + sigma * rng.standard_normal(len(x))
        x = stage(x, rng)
    out = decode(x, spb)
    return {
        "stage": stage.name, "depth": depth, "sigma": sigma, "spb": spb,
        "nbits": nbits, "seed": seed,
        "ber": float(np.mean(out != bits)),
        "snr_db": snr_db(x, clean),
    }


def save(results: list[dict], path: str | Path, command: str, note: str = "") -> None:
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps({
        "command": command, "note": note,
        "utc": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "results": results,
    }, indent=1))
