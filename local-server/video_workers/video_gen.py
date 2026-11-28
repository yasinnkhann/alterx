#!/usr/bin/env python3
"""
Alterx Motion Cinematic Video Worker (mlx-video: Wan2.1 1.3B 4-bit & LTX-2 Distilled).
Runs inside local-server/.venv-video.
Downloads / quantizes weights lazily on first run (never during install).
Emits ALTERX_PROGRESS JSON lines for live UI progress & ETA.
"""

from __future__ import annotations

import argparse
import json
import os
import re
import subprocess
import sys
import tempfile
from pathlib import Path
from typing import Any

CACHE_ROOT = Path.home() / ".cache" / "alterx" / "models"
WAN_Q4_DIR = CACHE_ROOT / "wan21-1.3b-mlx-q4"
WAN_HF_REPO = os.environ.get("ALTERX_WAN_REPO", "Wan-AI/Wan2.1-T2V-1.3B")
LTX2_HF_REPO = os.environ.get("ALTERX_LTX2_REPO", "Lightricks/LTX-2")

TQDM_RE = re.compile(r"(\d{1,3})%\|[^|]*\|\s*(\d+)/(\d+)\s*\[[^\]]*<([^,\]]+)")


def emit_progress(
    pct: int,
    stage: str,
    phase: str = "generating",
    step: int | None = None,
    total: int | None = None,
    eta: str | None = None,
) -> None:
    payload: dict[str, Any] = {
        "pct": max(0, min(100, int(pct))),
        "stage": stage,
        "phase": phase,
        "step": step,
        "total": total,
        "eta": eta,
    }
    print(f"ALTERX_PROGRESS:{json.dumps(payload)}", flush=True)


def remux_web_mp4(ffmpeg_bin: str, src: Path, dst: Path) -> None:
    proc = subprocess.run(
        [ffmpeg_bin, "-hide_banner", "-encoders"],
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        text=True,
        check=False,
    )
    enc = (
        ["-c:v", "h264_videotoolbox", "-b:v", "6500k", "-pix_fmt", "yuv420p"]
        if "h264_videotoolbox" in proc.stdout
        else ["-c:v", "libx264", "-preset", "fast", "-crf", "20", "-pix_fmt", "yuv420p"]
    )
    subprocess.run(
        [
            ffmpeg_bin,
            "-y",
            "-i",
            str(src),
            *enc,
            "-c:a",
            "aac",
            "-b:a",
            "160k",
            "-movflags",
            "+faststart",
            str(dst),
        ],
        check=True,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
    )


def ensure_wan21_q4(python_bin: str) -> Path:
    if (WAN_Q4_DIR / "config.json").exists():
        return WAN_Q4_DIR

    from huggingface_hub import snapshot_download  # type: ignore

    CACHE_ROOT.mkdir(parents=True, exist_ok=True)
    emit_progress(
        4,
        f"First-time download: fetching {WAN_HF_REPO} from Hugging Face...",
        phase="download",
    )
    snap_dir = snapshot_download(repo_id=WAN_HF_REPO)

    emit_progress(
        18,
        "Converting & quantizing Wan2.1 1.3B to 4-bit MLX (cached forever)...",
        phase="download",
    )
    proc = subprocess.Popen(
        [
            python_bin,
            "-m",
            "mlx_video.models.wan_2.convert",
            "--checkpoint-dir",
            str(snap_dir),
            "--output-dir",
            str(WAN_Q4_DIR),
            "--model-version",
            "2.1",
            "--quantize",
            "--bits",
            "4",
            "--group-size",
            "64",
        ],
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        text=True,
        bufsize=1,
    )
    assert proc.stdout is not None
    tail: list[str] = []
    for line in proc.stdout:
        clean = line.strip()
        if clean:
            tail.append(clean)
            if len(tail) > 12:
                tail = tail[-12:]
            print(clean, flush=True)
    ret = proc.wait()
    if ret != 0 or not (WAN_Q4_DIR / "config.json").exists():
        raise RuntimeError(f"Wan2.1 4-bit conversion failed (exit {ret}): {' | '.join(tail[-4:])}")
    return WAN_Q4_DIR


def stream_cli(cmd: list[str], base_pct: int, span_pct: int, label: str) -> None:
    proc = subprocess.Popen(
        cmd,
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        text=True,
        bufsize=1,
    )
    assert proc.stdout is not None
    tail: list[str] = []
    for raw in proc.stdout:
        cleaned = re.sub(r"\x1b\[[0-9;]*[a-zA-Z]", "", raw).strip()
        if not cleaned:
            continue
        tail.append(cleaned)
        if len(tail) > 20:
            tail = tail[-20:]
        print(cleaned, flush=True)

        lower = cleaned.lower()
        m = TQDM_RE.search(cleaned)
        if "downloading" in lower or "fetching" in lower:
            if m:
                pct, cur, total, eta = int(m.group(1)), int(m.group(2)), int(m.group(3)), m.group(4).strip()
                emit_progress(
                    max(5, int(pct * 0.25)),
                    f"Downloading weights ({cur}/{total})...",
                    phase="download",
                    step=cur,
                    total=total,
                    eta=None if eta == "?" else eta,
                )
            else:
                emit_progress(10, "Downloading model weights from Hugging Face...", phase="download")
        elif m:
            pct, cur, total, eta = int(m.group(1)), int(m.group(2)), int(m.group(3)), m.group(4).strip()
            mapped = base_pct + int((pct / 100.0) * span_pct)
            emit_progress(
                mapped,
                f"{label} — step {cur}/{total} on Apple Silicon MLX...",
                phase="generating",
                step=cur,
                total=total,
                eta=None if eta == "?" else eta,
            )
        elif "decoding" in lower or "vae" in lower:
            emit_progress(92, "Decoding video latents via tiled MLX VAE...", phase="decoding")

    ret = proc.wait()
    if ret != 0:
        raise RuntimeError(f"{label} exited with code {ret}: {' | '.join(tail[-5:])}")


def main() -> None:
    parser = argparse.ArgumentParser(description="Alterx Cinematic Video Worker (mlx-video)")
    parser.add_argument("--model", required=True, choices=["wan2.1-1.3b-q4", "ltx-2-q4"])
    parser.add_argument("--prompt", required=True)
    parser.add_argument("--negative-prompt", default="")
    parser.add_argument("--image", default=None)
    parser.add_argument("--width", type=int, default=640)
    parser.add_argument("--height", type=int, default=384)
    parser.add_argument("--num-frames", type=int, default=33)
    parser.add_argument("--steps", type=int, default=20)
    parser.add_argument("--seed", type=int, default=42)
    parser.add_argument("--output", required=True)
    parser.add_argument("--ffmpeg", default="ffmpeg")
    args = parser.parse_args()

    python_bin = sys.executable
    out_path = Path(args.output)

    with tempfile.TemporaryDirectory(prefix="alterx-mlxvid-") as td:
        raw_out = Path(td) / "raw.mp4"

        if args.model == "wan2.1-1.3b-q4":
            model_dir = ensure_wan21_q4(python_bin)
            # Wan requires 4n + 1 frames and multiples of 16 for dimensions
            nf = max(17, min(81, ((max(17, args.num_frames) - 1) // 4) * 4 + 1))
            w = max(256, min(832, (args.width // 16) * 16))
            h = max(256, min(480, (args.height // 16) * 16))
            emit_progress(25, f"Launching Wan2.1 1.3B 4-bit MLX ({w}x{h}, {nf} frames)...")
            cmd = [
                python_bin,
                "-m",
                "mlx_video.models.wan_2.generate",
                "--model-dir",
                str(model_dir),
                "--prompt",
                args.prompt,
                "--width",
                str(w),
                "--height",
                str(h),
                "--num-frames",
                str(nf),
                "--steps",
                str(max(8, min(40, args.steps))),
                "--seed",
                str(args.seed),
                "--tiling",
                "aggressive",
                "--output-path",
                str(raw_out),
            ]
            if args.negative_prompt:
                cmd.extend(["--negative-prompt", args.negative_prompt])
            stream_cli(cmd, base_pct=28, span_pct=64, label="Wan2.1 1.3B (4-bit MLX)")

        else:  # ltx-2-q4
            # LTX-2 requires 8n + 1 frames and multiples of 32 for dimensions
            nf = max(17, min(65, ((max(17, args.num_frames) - 1) // 8) * 8 + 1))
            w = max(320, min(768, (args.width // 32) * 32))
            h = max(256, min(512, (args.height // 32) * 32))
            emit_progress(15, f"Launching LTX-2 Distilled MLX ({w}x{h}, {nf} frames)...")
            cmd = [
                python_bin,
                "-m",
                "mlx_video.models.ltx_2.generate",
                "--pipeline",
                "distilled",
                "--model-repo",
                LTX2_HF_REPO,
                "--prompt",
                args.prompt,
                "--width",
                str(w),
                "--height",
                str(h),
                "--num-frames",
                str(nf),
                "--seed",
                str(args.seed),
                "--tiling",
                "aggressive",
                "--stream",
                "--output-path",
                str(raw_out),
            ]
            if args.image and Path(args.image).exists():
                cmd.extend(["--image", str(args.image)])
            stream_cli(cmd, base_pct=20, span_pct=72, label="LTX-2 Distilled (MLX)")

        if not raw_out.exists():
            raise RuntimeError("Video generator finished without writing an output MP4.")

        emit_progress(95, "Finalizing web-ready H.264 MP4...", phase="decoding")
        remux_web_mp4(args.ffmpeg, raw_out, out_path)

    emit_progress(100, "Cinematic video ready!", phase="done")


if __name__ == "__main__":
    try:
        main()
    except Exception as exc:
        print(f"ERROR: {exc}", file=sys.stderr, flush=True)
        sys.exit(1)
