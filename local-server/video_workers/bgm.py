#!/usr/bin/env python3
"""
Royalty-free procedural background music generator for Alterx Motion.
Synthesizes warm, seamless 32-second ambient loops cached locally in ~/.cache/alterx/bgm/
so creators can add studio-polished, copyright-safe background music with FFmpeg auto-ducking
for $0 and zero external asset dependencies.
"""

from __future__ import annotations

import math
from pathlib import Path
from typing import Any

import numpy as np  # type: ignore

BGM_CACHE_DIR = Path.home() / ".cache" / "alterx" / "bgm"
SAMPLE_RATE = 44100

BGM_PRESETS: list[dict[str, str]] = [
    {
        "id": "none",
        "name": "No Music",
        "mood": "Voice only",
    },
    {
        "id": "lofi_chill",
        "name": "Lo-Fi Chill",
        "mood": "Warm Rhodes chords · Podcasts & tips",
    },
    {
        "id": "dark_suspense",
        "name": "Dark Suspense",
        "mood": "Deep cinematic drone · Psychology & stories",
    },
    {
        "id": "upbeat_pulse",
        "name": "Upbeat Pulse",
        "mood": "Crisp synth motion · Tech & business",
    },
    {
        "id": "cinematic_ambient",
        "name": "Cinematic Swell",
        "mood": "Lush emotional pads · History & storytelling",
    },
]


def _midi_to_hz(midi: float) -> float:
    return 440.0 * (2.0 ** ((midi - 69.0) / 12.0))


def _lowpass_simple(x: np.ndarray, cutoff_hz: float, sr: int = SAMPLE_RATE) -> np.ndarray:
    """Fast vectorized single-pole low-pass via FFT for warm analog-style tone."""
    freqs = np.fft.rfftfreq(len(x), d=1.0 / sr)
    spec = np.fft.rfft(x)
    # Smooth Butterworth-like rolloff
    attenuation = 1.0 / np.sqrt(1.0 + (freqs / max(40.0, cutoff_hz)) ** 4)
    return np.fft.irfft(spec * attenuation, n=len(x))


def _envelope_segment(n: int, attack_s: float, release_s: float, sr: int = SAMPLE_RATE) -> np.ndarray:
    env = np.ones(n, dtype=np.float64)
    a = min(n // 2, max(1, int(attack_s * sr)))
    r = min(n // 2, max(1, int(release_s * sr)))
    env[:a] = 0.5 - 0.5 * np.cos(np.linspace(0, math.pi, a))
    env[-r:] = 0.5 + 0.5 * np.cos(np.linspace(0, math.pi, r))
    return env


def _synth_pad_progression(
    chords: list[list[int]],
    bar_sec: float,
    cutoff_hz: float,
    detune_cents: float = 6.0,
    pulse_hz: float = 0.0,
    pulse_depth: float = 0.0,
    sub_gain: float = 0.32,
) -> np.ndarray:
    total_sec = len(chords) * bar_sec
    n_total = int(round(total_sec * SAMPLE_RATE))
    left = np.zeros(n_total, dtype=np.float64)
    right = np.zeros(n_total, dtype=np.float64)

    detune_ratio = 2.0 ** (detune_cents / 1200.0)
    bar_n = int(round(bar_sec * SAMPLE_RATE))

    for idx, chord in enumerate(chords):
        start = idx * bar_n
        end = min(n_total, start + bar_n)
        seg_n = end - start
        t = np.arange(seg_n, dtype=np.float64) / SAMPLE_RATE
        env = _envelope_segment(seg_n, attack_s=0.45, release_s=0.55)

        seg_l = np.zeros(seg_n, dtype=np.float64)
        seg_r = np.zeros(seg_n, dtype=np.float64)

        for n_i, midi in enumerate(chord):
            f = _midi_to_hz(midi)
            # Warm electric-pad timbre (fundamental + 2nd + soft 3rd harmonic)
            w_l = (
                0.68 * np.sin(2.0 * math.pi * f * t)
                + 0.22 * np.sin(2.0 * math.pi * (f * 2.0) * t)
                + 0.08 * np.sin(2.0 * math.pi * (f * 3.0) * t)
            )
            w_r = (
                0.68 * np.sin(2.0 * math.pi * (f * detune_ratio) * t + 0.35)
                + 0.22 * np.sin(2.0 * math.pi * (f * 2.0 / detune_ratio) * t + 0.2)
                + 0.08 * np.sin(2.0 * math.pi * (f * 3.0) * t)
            )
            pan = 0.38 + 0.24 * ((n_i % 3) / 2.0)
            seg_l += w_l * (1.0 - pan)
            seg_r += w_r * pan

        # Deep sub-bass anchor on chord root
        root_f = _midi_to_hz(chord[0] - 12)
        sub = sub_gain * np.sin(2.0 * math.pi * root_f * t)
        seg_l = (seg_l / max(1, len(chord)) + sub) * env
        seg_r = (seg_r / max(1, len(chord)) + sub) * env

        left[start:end] += seg_l
        right[start:end] += seg_r

    if pulse_hz > 0 and pulse_depth > 0:
        t_all = np.arange(n_total, dtype=np.float64) / SAMPLE_RATE
        lfo = (1.0 - pulse_depth) + pulse_depth * (0.5 + 0.5 * np.sin(2.0 * math.pi * pulse_hz * t_all))
        left *= lfo
        right *= lfo

    left = _lowpass_simple(left, cutoff_hz)
    right = _lowpass_simple(right, cutoff_hz)

    stereo = np.stack([left, right], axis=1)
    peak = float(np.max(np.abs(stereo))) or 1.0
    stereo = (stereo / peak) * 0.78
    return stereo.astype(np.float32)


def _synth_lofi_chill() -> np.ndarray:
    # Dm9 -> G13 -> Cmaj9 -> A7alt warm progression (32s loop)
    chords = [
        [50, 57, 60, 64, 67],
        [43, 53, 59, 62, 64],
        [48, 55, 59, 62, 67],
        [45, 52, 55, 60, 64],
        [50, 57, 60, 64, 67],
        [43, 53, 59, 62, 64],
        [48, 55, 59, 64, 67],
        [48, 55, 59, 62, 64],
    ]
    stereo = _synth_pad_progression(
        chords, bar_sec=4.0, cutoff_hz=1150.0, detune_cents=7.5, pulse_hz=0.5, pulse_depth=0.14
    )
    # Soft warm rhythmic pulse (muted lo-fi kick feel)
    n = stereo.shape[0]
    t = np.arange(n, dtype=np.float64) / SAMPLE_RATE
    beat_sec = 0.75  # 80 BPM
    beat_phase = np.mod(t, beat_sec)
    kick = np.exp(-beat_phase * 14.0) * np.sin(2.0 * math.pi * (58.0 + 40.0 * np.exp(-beat_phase * 25.0)) * beat_phase)
    stereo[:, 0] = np.clip(stereo[:, 0] + (kick * 0.14).astype(np.float32), -0.95, 0.95)
    stereo[:, 1] = np.clip(stereo[:, 1] + (kick * 0.14).astype(np.float32), -0.95, 0.95)
    return stereo


def _synth_dark_suspense() -> np.ndarray:
    # Deep moody Cm / Ab / Fm / G tension drone (32s loop)
    chords = [
        [48, 55, 63, 67],
        [44, 51, 60, 63],
        [41, 48, 56, 63],
        [43, 50, 55, 62],
    ]
    stereo = _synth_pad_progression(
        chords,
        bar_sec=8.0,
        cutoff_hz=720.0,
        detune_cents=10.0,
        pulse_hz=1.0,
        pulse_depth=0.22,
        sub_gain=0.48,
    )
    return stereo


def _synth_upbeat_pulse() -> np.ndarray:
    # Bright modern synth bed (Fmaj7 -> G6 -> Am7 -> C) + gentle arpeggio shimmer
    chords = [
        [53, 57, 60, 64],
        [55, 59, 62, 64],
        [57, 60, 64, 67],
        [48, 55, 60, 64],
        [53, 57, 60, 64],
        [55, 59, 62, 67],
        [57, 60, 64, 67],
        [55, 59, 62, 67],
    ]
    stereo = _synth_pad_progression(
        chords, bar_sec=4.0, cutoff_hz=1850.0, detune_cents=5.0, pulse_hz=2.0, pulse_depth=0.20, sub_gain=0.28
    )
    # Soft plucky top arp
    n = stereo.shape[0]
    step_n = int(round(0.25 * SAMPLE_RATE))  # 120 BPM 8th notes
    arp = np.zeros(n, dtype=np.float64)
    for idx in range(n // step_n):
        chord = chords[(idx // 16) % len(chords)]
        note = chord[idx % len(chord)] + 12
        f = _midi_to_hz(note)
        s = idx * step_n
        e = min(n, s + step_n)
        t = np.arange(e - s, dtype=np.float64) / SAMPLE_RATE
        pluck = np.exp(-t * 9.0) * np.sin(2.0 * math.pi * f * t)
        arp[s:e] += pluck * 0.12
    arp = _lowpass_simple(arp, 2400.0)
    stereo[:, 0] = np.clip(stereo[:, 0] + arp.astype(np.float32), -0.95, 0.95)
    stereo[:, 1] = np.clip(stereo[:, 1] + (arp * 0.9).astype(np.float32), -0.95, 0.95)
    return stereo


def _synth_cinematic_ambient() -> np.ndarray:
    # Lush storytelling progression (Am -> F -> C -> G)
    chords = [
        [45, 52, 57, 60, 64],
        [41, 48, 53, 57, 60],
        [48, 55, 60, 64, 67],
        [43, 50, 55, 59, 62],
    ]
    return _synth_pad_progression(
        chords, bar_sec=8.0, cutoff_hz=1400.0, detune_cents=8.5, pulse_hz=0.25, pulse_depth=0.16, sub_gain=0.38
    )


def ensure_bgm_track(preset_id: str) -> Path | None:
    """Return path to cached royalty-free stereo WAV loop for the given preset ID."""
    clean = (preset_id or "none").strip().lower()
    if clean in ("", "none"):
        return None

    BGM_CACHE_DIR.mkdir(parents=True, exist_ok=True)
    wav_path = BGM_CACHE_DIR / f"{clean}_v1.wav"
    if wav_path.exists() and wav_path.stat().st_size > 10_000:
        return wav_path

    import soundfile as sf  # type: ignore

    generators: dict[str, Any] = {
        "lofi_chill": _synth_lofi_chill,
        "dark_suspense": _synth_dark_suspense,
        "upbeat_pulse": _synth_upbeat_pulse,
        "cinematic_ambient": _synth_cinematic_ambient,
    }
    gen = generators.get(clean)
    if not gen:
        return None

    audio = gen()
    sf.write(str(wav_path), audio, SAMPLE_RATE, subtype="PCM_16")
    return wav_path
