#!/usr/bin/env python3
"""
Alterx Motion Portrait Animator (FasterLivePortrait-MLX worker).
Runs inside local-server/.venv-video with PYTHONPATH pointing at
local-server/engines/fasterliveportrait-mlx.
Emits ALTERX_PROGRESS JSON lines for live UI progress & ETA.
"""

from __future__ import annotations

import argparse
import json
import os
import pickle
import subprocess
import sys
import tempfile
import time
from pathlib import Path
from typing import Any


def emit_progress(pct: int, stage: str, step: int | None = None, total: int | None = None, eta: str | None = None) -> None:
    payload: dict[str, Any] = {
        "pct": max(0, min(100, int(pct))),
        "stage": stage,
        "step": step,
        "total": total,
        "eta": eta,
    }
    print(f"ALTERX_PROGRESS:{json.dumps(payload)}", flush=True)


def fmt_eta(seconds: float) -> str:
    s = max(0, int(round(seconds)))
    m, sec = divmod(s, 60)
    return f"{m:02d}:{sec:02d}"


def detect_encoder(ffmpeg_bin: str) -> list[str]:
    try:
        proc = subprocess.run(
            [ffmpeg_bin, "-hide_banner", "-encoders"],
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
            check=False,
        )
        if "h264_videotoolbox" in proc.stdout:
            return ["-c:v", "h264_videotoolbox", "-b:v", "6500k", "-pix_fmt", "yuv420p"]
    except Exception:
        pass
    return ["-c:v", "libx264", "-preset", "fast", "-crf", "20", "-pix_fmt", "yuv420p"]


def has_audio_stream(ffprobe_bin: str, path: str) -> bool:
    try:
        proc = subprocess.run(
            [
                ffprobe_bin,
                "-v",
                "error",
                "-select_streams",
                "a:0",
                "-show_entries",
                "stream=codec_type",
                "-of",
                "csv=p=0",
                path,
            ],
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
            check=False,
        )
        return "audio" in proc.stdout
    except Exception:
        return False


def main() -> None:
    parser = argparse.ArgumentParser(description="Alterx FasterLivePortrait-MLX Worker")
    parser.add_argument("--repo-dir", required=True)
    parser.add_argument("--src-image", required=True)
    parser.add_argument("--dri-video", required=True)
    parser.add_argument("--output", required=True)
    parser.add_argument("--profile", default="speed", choices=["speed", "quality", "turbo"])
    parser.add_argument("--paste-back", action="store_true", default=True)
    parser.add_argument("--no-paste-back", dest="paste_back", action="store_false")
    parser.add_argument("--ffmpeg", default="ffmpeg")
    parser.add_argument("--ffprobe", default="ffprobe")
    args = parser.parse_args()

    repo_dir = Path(args.repo_dir).resolve()
    if not repo_dir.exists():
        raise RuntimeError(f"FasterLivePortrait-MLX repo not found at {repo_dir}")

    # FasterLivePortrait uses relative paths (./checkpoints, ./assets) from its repo root
    os.chdir(str(repo_dir))
    if str(repo_dir) not in sys.path:
        sys.path.insert(0, str(repo_dir))

    import cv2  # type: ignore
    from omegaconf import OmegaConf  # type: ignore
    from src.runtime_assets import ensure_runtime_assets  # type: ignore
    from src.utils.mlx_profiles import apply_mlx_profile  # type: ignore

    # Must apply MLX profile env vars BEFORE importing FasterLivePortraitPipeline
    apply_mlx_profile(args.profile)
    from src.pipelines.faster_live_portrait_pipeline import FasterLivePortraitPipeline  # type: ignore

    emit_progress(5, "Loading FasterLivePortrait-MLX config & checking 182 MB weights...")
    infer_cfg = OmegaConf.load(str(repo_dir / "configs" / "mlx_infer.yaml"))
    ensure_runtime_assets(infer_cfg)
    infer_cfg.infer_params.flag_pasteback = bool(args.paste_back)

    emit_progress(14, "Initializing Apple Silicon MLX portrait pipeline...")
    pipe = FasterLivePortraitPipeline(cfg=infer_cfg, is_animal=False)

    emit_progress(20, "Detecting face & extracting portrait features...")
    ret = pipe.prepare_source(args.src_image, realtime=False)
    if not ret:
        raise RuntimeError(
            "No human face detected in the source photo. Try a clear front-facing portrait."
        )

    h, w = pipe.src_imgs[0].shape[:2]
    # Guarantee even H.264 dimensions
    out_w = w if w % 2 == 0 else w - 1
    out_h = h if h % 2 == 0 else h - 1
    if not args.paste_back:
        out_w, out_h = 512, 512

    dri_path = Path(args.dri_video)
    is_pkl = dri_path.suffix.lower() == ".pkl"

    with tempfile.TemporaryDirectory(prefix="alterx-flp-") as td:
        raw_mp4 = Path(td) / "raw_anim.mp4"
        fourcc = cv2.VideoWriter_fourcc(*"mp4v")

        if is_pkl:
            with open(dri_path, "rb") as fin:
                dri_motion_infos = pickle.load(fin)
            fps = max(15, int(dri_motion_infos.get("output_fps", 25)))
            motions = dri_motion_infos.get("motion", [])
            c_eyes_lst = dri_motion_infos.get("c_eyes_lst", [])
            c_lip_lst = dri_motion_infos.get("c_lip_lst", [])
            total_frames = max(1, len(motions))
            vout = cv2.VideoWriter(str(raw_mp4), fourcc, fps, (out_w, out_h))
            t_start = time.time()
            for idx in range(total_frames):
                first_frame = idx == 0
                dri_info = [
                    motions[idx],
                    c_eyes_lst[idx] if idx < len(c_eyes_lst) else None,
                    c_lip_lst[idx] if idx < len(c_lip_lst) else None,
                ]
                out_crop, out_org = pipe.run_with_pkl(
                    dri_info,
                    pipe.src_imgs[0],
                    pipe.src_infos[0],
                    first_frame=first_frame,
                )
                frame_rgb = out_org if args.paste_back else out_crop
                if frame_rgb is None:
                    continue
                if frame_rgb.shape[1] != out_w or frame_rgb.shape[0] != out_h:
                    frame_rgb = cv2.resize(frame_rgb, (out_w, out_h))
                vout.write(cv2.cvtColor(frame_rgb, cv2.COLOR_RGB2BGR))

                if idx % 3 == 0 or idx == total_frames - 1:
                    elapsed = max(0.05, time.time() - t_start)
                    rem = (elapsed / (idx + 1)) * (total_frames - (idx + 1))
                    pct = 24 + int(((idx + 1) / total_frames) * 66)
                    emit_progress(
                        pct,
                        f"Animating frame {idx + 1}/{total_frames} on Apple Silicon MLX...",
                        step=idx + 1,
                        total=total_frames,
                        eta=fmt_eta(rem),
                    )
            vout.release()
        else:
            vcap = cv2.VideoCapture(str(dri_path))
            if not vcap.isOpened():
                raise RuntimeError(f"Could not open driving video: {dri_path}")
            fps = vcap.get(cv2.CAP_PROP_FPS) or 25.0
            if fps <= 0 or fps > 60:
                fps = 25.0
            total_frames = max(1, int(vcap.get(cv2.CAP_PROP_FRAME_COUNT) or 90))
            # Cap driving frames to keep 16GB fast & snappy (max ~10s / 250 frames)
            max_frames = min(total_frames, 250)
            vout = cv2.VideoWriter(str(raw_mp4), fourcc, fps, (out_w, out_h))
            t_start = time.time()
            frame_idx = 0
            written = 0
            while vcap.isOpened() and frame_idx < max_frames:
                ok, frame = vcap.read()
                if not ok:
                    break
                dri_crop, out_crop, out_org, _ = pipe.run(
                    frame,
                    pipe.src_imgs[0],
                    pipe.src_infos[0],
                    first_frame=(frame_idx == 0),
                    realtime=False,
                )
                frame_idx += 1
                frame_rgb = out_org if args.paste_back else out_crop
                if frame_rgb is None:
                    continue
                if frame_rgb.shape[1] != out_w or frame_rgb.shape[0] != out_h:
                    frame_rgb = cv2.resize(frame_rgb, (out_w, out_h))
                vout.write(cv2.cvtColor(frame_rgb, cv2.COLOR_RGB2BGR))
                written += 1

                if frame_idx % 3 == 0 or frame_idx >= max_frames:
                    elapsed = max(0.05, time.time() - t_start)
                    rem = (elapsed / frame_idx) * max(0, max_frames - frame_idx)
                    pct = 24 + int((frame_idx / max_frames) * 66)
                    emit_progress(
                        pct,
                        f"Animating frame {frame_idx}/{max_frames} on Apple Silicon MLX...",
                        step=frame_idx,
                        total=max_frames,
                        eta=fmt_eta(rem),
                    )
            vcap.release()
            vout.release()
            if written == 0:
                raise RuntimeError("No faces could be animated from the driving video.")

        emit_progress(92, "Encoding web-ready H.264 MP4 (VideoToolbox)...")
        enc_args = detect_encoder(args.ffmpeg)
        cmd = [args.ffmpeg, "-y", "-i", str(raw_mp4)]
        if not is_pkl and has_audio_stream(args.ffprobe, str(dri_path)):
            cmd.extend(
                [
                    "-i",
                    str(dri_path),
                    "-map",
                    "0:v:0",
                    "-map",
                    "1:a:0",
                    *enc_args,
                    "-c:a",
                    "aac",
                    "-b:a",
                    "160k",
                    "-shortest",
                ]
            )
        else:
            cmd.extend([*enc_args, "-an"])
        cmd.extend(["-movflags", "+faststart", args.output])
        subprocess.run(cmd, check=True, stdout=subprocess.PIPE, stderr=subprocess.PIPE)

    emit_progress(100, "Portrait animation ready!")


if __name__ == "__main__":
    try:
        main()
    except subprocess.CalledProcessError as exc:
        err = (exc.stderr or b"").decode("utf-8", errors="ignore") if isinstance(exc.stderr, bytes) else str(exc.stderr or exc)
        print(f"ERROR: {err[-1000:]}", file=sys.stderr, flush=True)
        sys.exit(1)
    except Exception as exc:
        print(f"ERROR: {exc}", file=sys.stderr, flush=True)
        sys.exit(1)
