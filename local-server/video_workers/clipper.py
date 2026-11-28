#!/usr/bin/env python3
"""
Alterx Motion Video Worker (runs inside local-server/.venv-video with Python 3.12).
Handles:
  1. transcribe     - Local speech-to-text with word timestamps via mlx-whisper
  2. render-clip    - Silence trim, smart 9:16 face-tracked or 2-speaker split-screen crop,
                      Studio Voice Polish (-14 LUFS), auto-ducked background music,
                      Hook Banner, Retention Progress Bar, @Handle Watermark,
                      kinetic ASS/Pillow captions, VideoToolbox H.264
  3. camera-animate - Instant 2.5D Ken Burns / cinematic camera motion from a still photo
  4. download-url   - Direct YouTube / Podcast / Video link download via yt-dlp with progress
  5. extract-frame  - Extract sharpest frame (or exact timestamp frame) for YouTube thumbnails
"""

from __future__ import annotations

import argparse
import json
import math
import os
import re
import subprocess
import sys
import tempfile
from pathlib import Path
from typing import Any

# Allow importing sibling modules (bgm.py)
sys.path.insert(0, str(Path(__file__).resolve().parent))
from bgm import ensure_bgm_track  # noqa: E402


def emit_progress(
    pct: int,
    stage: str,
    eta: str | None = None,
    phase: str | None = None,
) -> None:
    payload: dict[str, Any] = {"pct": max(0, min(100, int(pct))), "stage": stage, "eta": eta}
    if phase:
        payload["phase"] = phase
    print(f"ALTERX_PROGRESS:{json.dumps(payload)}", flush=True)


def run_cmd(cmd: list[str], check: bool = True) -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        cmd,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        text=True,
        check=check,
    )


def ffprobe_video(ffprobe_bin: str, video_path: str) -> dict[str, Any]:
    proc = run_cmd(
        [
            ffprobe_bin,
            "-v",
            "error",
            "-print_format",
            "json",
            "-show_format",
            "-show_streams",
            video_path,
        ]
    )
    info = json.loads(proc.stdout)
    streams = info.get("streams", [])
    v_stream = next((s for s in streams if s.get("codec_type") == "video"), None)
    a_stream = next((s for s in streams if s.get("codec_type") == "audio"), None)
    duration = float(info.get("format", {}).get("duration") or 0.0)
    if duration <= 0 and v_stream and v_stream.get("duration"):
        duration = float(v_stream["duration"])

    width = int(v_stream.get("width", 1280)) if v_stream else 1280
    height = int(v_stream.get("height", 720)) if v_stream else 720

    # Account for rotation metadata on iPhone/vertical videos
    tags = (v_stream or {}).get("tags", {}) or {}
    side_data = (v_stream or {}).get("side_data_list", []) or []
    rotation = int(tags.get("rotate", 0) or 0)
    for sd in side_data:
        if "rotation" in sd:
            try:
                rotation = int(float(sd["rotation"]))
            except Exception:
                pass
    if abs(rotation) in (90, 270):
        width, height = height, width

    fps = 30.0
    if v_stream and v_stream.get("avg_frame_rate") and "/" in str(v_stream["avg_frame_rate"]):
        num, den = str(v_stream["avg_frame_rate"]).split("/", 1)
        try:
            if float(den) > 0:
                fps = round(float(num) / float(den), 2)
        except Exception:
            pass
    if fps <= 0 or fps > 120:
        fps = 30.0

    return {
        "duration": round(duration, 2),
        "width": width,
        "height": height,
        "fps": fps,
        "hasAudio": a_stream is not None,
    }


def detect_video_encoder(ffmpeg_bin: str) -> list[str]:
    try:
        proc = run_cmd([ffmpeg_bin, "-hide_banner", "-encoders"], check=False)
        if "h264_videotoolbox" in proc.stdout:
            return [
                "-c:v",
                "h264_videotoolbox",
                "-b:v",
                "6500k",
                "-pix_fmt",
                "yuv420p",
            ]
    except Exception:
        pass
    return ["-c:v", "libx264", "-preset", "fast", "-crf", "20", "-pix_fmt", "yuv420p"]


def ffmpeg_has_filter(ffmpeg_bin: str, filter_name: str) -> bool:
    try:
        proc = run_cmd([ffmpeg_bin, "-hide_banner", "-filters"], check=False)
        return re.search(rf"\s{re.escape(filter_name)}\s", proc.stdout) is not None
    except Exception:
        return False


# ---------------------------------------------------------------------------
# 1. TRANSCRIBE (mlx-whisper)
# ---------------------------------------------------------------------------


def cmd_transcribe(args: argparse.Namespace) -> None:
    import mlx_whisper  # type: ignore

    input_path = Path(args.input)
    out_json = Path(args.out_json)
    ffmpeg_bin = args.ffmpeg
    ffprobe_bin = args.ffprobe
    model_repo = args.model or "mlx-community/whisper-large-v3-turbo"

    emit_progress(8, "Probing media & extracting 16 kHz audio track...")
    meta = ffprobe_video(ffprobe_bin, str(input_path))
    if not meta["hasAudio"]:
        result_payload = {
            "text": "",
            "language": "en",
            "model": model_repo,
            "duration": meta["duration"],
            "segments": [],
        }
        out_json.write_text(json.dumps(result_payload, indent=2), encoding="utf-8")
        emit_progress(100, "No audio track detected")
        return

    with tempfile.TemporaryDirectory(prefix="alterx-whisper-") as td:
        wav_path = Path(td) / "audio.wav"
        run_cmd(
            [
                ffmpeg_bin,
                "-y",
                "-i",
                str(input_path),
                "-vn",
                "-ac",
                "1",
                "-ar",
                "16000",
                "-f",
                "wav",
                str(wav_path),
            ]
        )

        emit_progress(
            24,
            f"Transcribing locally on Apple Silicon ({model_repo.split('/')[-1]})...",
        )
        raw = mlx_whisper.transcribe(
            str(wav_path),
            path_or_hf_repo=model_repo,
            word_timestamps=True,
            verbose=False,
        )

    emit_progress(90, "Formatting word-level timestamps...")
    segments_out: list[dict[str, Any]] = []
    for idx, seg in enumerate(raw.get("segments", [])):
        text = str(seg.get("text", "")).strip()
        if not text:
            continue
        words_out: list[dict[str, Any]] = []
        for w in seg.get("words", []) or []:
            w_text = str(w.get("word", "")).strip()
            if not w_text:
                continue
            words_out.append(
                {
                    "word": w_text,
                    "start": round(float(w.get("start", seg.get("start", 0.0))), 3),
                    "end": round(float(w.get("end", seg.get("end", 0.0))), 3),
                }
            )
        segments_out.append(
            {
                "id": idx,
                "start": round(float(seg.get("start", 0.0)), 3),
                "end": round(float(seg.get("end", 0.0)), 3),
                "text": text,
                "words": words_out,
            }
        )

    result_payload = {
        "text": str(raw.get("text", "")).strip(),
        "language": str(raw.get("language", "en")),
        "model": model_repo,
        "duration": meta["duration"],
        "segments": segments_out,
    }
    out_json.write_text(json.dumps(result_payload, indent=2), encoding="utf-8")
    emit_progress(100, "Transcription complete")


# ---------------------------------------------------------------------------
# 2. CLIP RENDER (Silence Trim + Face/Split-Screen Crop + Audio Polish + BGM + ASS)
# ---------------------------------------------------------------------------


def detect_speech_intervals(
    ffmpeg_bin: str,
    input_path: str,
    clip_start: float,
    clip_end: float,
    silence_db: float = -34.0,
    min_silence: float = 0.55,
    pad: float = 0.12,
) -> list[tuple[float, float]]:
    duration = max(0.1, clip_end - clip_start)
    proc = run_cmd(
        [
            ffmpeg_bin,
            "-ss",
            f"{clip_start:.3f}",
            "-t",
            f"{duration:.3f}",
            "-i",
            input_path,
            "-af",
            f"silencedetect=n={silence_db}dB:d={min_silence}",
            "-f",
            "null",
            "-",
        ],
        check=False,
    )
    stderr = proc.stderr
    silences: list[tuple[float, float]] = []
    cur_start: float | None = None
    for line in stderr.splitlines():
        m_start = re.search(r"silence_start:\s*([0-9.]+)", line)
        if m_start:
            cur_start = float(m_start.group(1))
            continue
        m_end = re.search(r"silence_end:\s*([0-9.]+)", line)
        if m_end and cur_start is not None:
            silences.append((cur_start, float(m_end.group(1))))
            cur_start = None
    if cur_start is not None:
        silences.append((cur_start, duration))

    if not silences:
        return [(0.0, duration)]

    kept: list[tuple[float, float]] = []
    cursor = 0.0
    for s_start, s_end in silences:
        seg_end = min(duration, s_start + pad)
        if seg_end - cursor >= 0.18:
            kept.append((cursor, seg_end))
        cursor = max(cursor, max(0.0, s_end - pad))
    if duration - cursor >= 0.18:
        kept.append((cursor, duration))

    if not kept:
        return [(0.0, duration)]

    merged: list[tuple[float, float]] = [kept[0]]
    for s, e in kept[1:]:
        ps, pe = merged[-1]
        if s <= pe + 0.05:
            merged[-1] = (ps, max(pe, e))
        else:
            merged.append((s, e))
    return merged


def remap_time_through_intervals(
    t_rel: float, intervals: list[tuple[float, float]]
) -> float | None:
    acc = 0.0
    for s, e in intervals:
        if s <= t_rel <= e:
            return acc + (t_rel - s)
        if t_rel < s:
            return acc
        acc += e - s
    return acc


def estimate_smart_crop_center_x(
    video_path: str,
    src_w: int,
    src_h: int,
    clip_start: float,
    clip_end: float,
) -> float:
    """Sample up to 16 frames and detect faces to compute a clean horizontal center (0..1)."""
    try:
        import cv2  # type: ignore

        cascade_path = str(Path(cv2.data.haarcascades) / "haarcascade_frontalface_default.xml")
        face_cascade = cv2.CascadeClassifier(cascade_path)
        if face_cascade.empty():
            return 0.5

        cap = cv2.VideoCapture(video_path)
        if not cap.isOpened():
            return 0.5

        samples = 16
        dur = max(0.5, clip_end - clip_start)
        centers: list[float] = []
        for i in range(samples):
            ts_ms = (clip_start + (dur * (i + 0.5) / samples)) * 1000.0
            cap.set(cv2.CAP_PROP_POS_MSEC, ts_ms)
            ok, frame = cap.read()
            if not ok or frame is None:
                continue
            fh, fw = frame.shape[:2]
            scale = 480.0 / max(fw, fh)
            small = cv2.resize(frame, (max(1, int(fw * scale)), max(1, int(fh * scale))))
            gray = cv2.cvtColor(small, cv2.COLOR_BGR2GRAY)
            faces = face_cascade.detectMultiScale(gray, scaleFactor=1.15, minNeighbors=4, minSize=(28, 28))
            if len(faces) > 0:
                fx, fy, face_w, face_h = max(faces, key=lambda b: b[2] * b[3])
                cx = (fx + face_w * 0.5) / small.shape[1]
                centers.append(float(cx))
        cap.release()

        if not centers:
            return 0.5
        centers.sort()
        median_x = centers[len(centers) // 2]
        return max(0.15, min(0.85, median_x))
    except Exception:
        return 0.5


def estimate_split_screen_centers(
    video_path: str,
    clip_start: float,
    clip_end: float,
) -> tuple[float, float]:
    """Detect left & right speaker centers for 2-speaker podcast split-screen framing."""
    try:
        import cv2  # type: ignore

        cascade_path = str(Path(cv2.data.haarcascades) / "haarcascade_frontalface_default.xml")
        face_cascade = cv2.CascadeClassifier(cascade_path)
        if face_cascade.empty():
            return (0.25, 0.75)

        cap = cv2.VideoCapture(video_path)
        if not cap.isOpened():
            return (0.25, 0.75)

        samples = 14
        dur = max(0.5, clip_end - clip_start)
        left_xs: list[float] = []
        right_xs: list[float] = []
        for i in range(samples):
            ts_ms = (clip_start + (dur * (i + 0.5) / samples)) * 1000.0
            cap.set(cv2.CAP_PROP_POS_MSEC, ts_ms)
            ok, frame = cap.read()
            if not ok or frame is None:
                continue
            fh, fw = frame.shape[:2]
            scale = 480.0 / max(fw, fh)
            small = cv2.resize(frame, (max(1, int(fw * scale)), max(1, int(fh * scale))))
            gray = cv2.cvtColor(small, cv2.COLOR_BGR2GRAY)
            faces = face_cascade.detectMultiScale(gray, scaleFactor=1.15, minNeighbors=4, minSize=(24, 24))
            for fx, _fy, face_w, _face_h in faces:
                cx = (fx + face_w * 0.5) / small.shape[1]
                if cx < 0.5:
                    left_xs.append(float(cx))
                else:
                    right_xs.append(float(cx))
        cap.release()

        left_x = sorted(left_xs)[len(left_xs) // 2] if left_xs else 0.25
        right_x = sorted(right_xs)[len(right_xs) // 2] if right_xs else 0.75
        return (
            max(0.14, min(0.42, left_x)),
            max(0.58, min(0.86, right_x)),
        )
    except Exception:
        return (0.25, 0.75)


def target_dimensions(aspect_ratio: str, src_w: int, src_h: int) -> tuple[int, int]:
    if aspect_ratio == "9:16":
        return (1080, 1920)
    if aspect_ratio == "4:5":
        return (1080, 1350)
    if aspect_ratio == "1:1":
        return (1080, 1080)
    if aspect_ratio == "16:9":
        return (1920, 1080)
    w = src_w if src_w % 2 == 0 else src_w - 1
    h = src_h if src_h % 2 == 0 else src_h - 1
    return (max(2, w), max(2, h))


def _single_crop_window(
    src_w: int,
    src_h: int,
    out_w: int,
    out_h: int,
    focus_x_norm: float,
    bias_top: bool = False,
) -> str:
    target_ratio = out_w / max(1, out_h)
    src_ratio = src_w / max(1, src_h)

    if abs(src_ratio - target_ratio) < 0.01:
        return f"scale={out_w}:{out_h}:flags=lanczos"

    if src_ratio > target_ratio:
        crop_h = src_h
        crop_w = int(round(src_h * target_ratio))
        crop_w = max(2, min(src_w, crop_w - (crop_w % 2)))
        cx_px = int(round(focus_x_norm * src_w))
        x = max(0, min(src_w - crop_w, cx_px - crop_w // 2))
        y = 0
    else:
        crop_w = src_w
        crop_h = int(round(src_w / target_ratio))
        crop_h = max(2, min(src_h, crop_h - (crop_h % 2)))
        x = 0
        y = int(round((src_h - crop_h) * 0.18)) if bias_top else (src_h - crop_h) // 2

    return f"crop={crop_w}:{crop_h}:{x}:{y},scale={out_w}:{out_h}:flags=lanczos"


def build_video_framing_graph(
    src_w: int,
    src_h: int,
    out_w: int,
    out_h: int,
    crop_mode: str,
    focus_x_norm: float,
    split_centers: tuple[float, float] = (0.25, 0.75),
    input_label: str = "[0:v]",
    output_label: str = "[vframed]",
) -> str:
    """Build filter_complex video framing chain supporting smart_face, center, top, original, and split_screen."""
    if crop_mode == "split_screen" and out_h > out_w:
        div_h = 4
        half_h = (out_h - div_h) // 2
        if half_h % 2 != 0:
            half_h -= 1
        div_h = out_h - (half_h * 2)

        # For 2-speaker horizontal video, crop each half independently (avoid bleeding across middle if wide)
        left_x, right_x = split_centers
        top_crop = _single_crop_window(src_w, src_h, out_w, half_h, left_x, bias_top=True)
        bot_crop = _single_crop_window(src_w, src_h, out_w, half_h, right_x, bias_top=True)
        return (
            f"{input_label}split=2[vs_a][vs_b];"
            f"[vs_a]{top_crop},pad={out_w}:{half_h + div_h}:0:0:color=#0f1118[vtop];"
            f"[vs_b]{bot_crop}[vbot];"
            f"[vtop][vbot]vstack=inputs=2{output_label}"
        )

    if crop_mode == "original":
        flt = f"scale={out_w}:{out_h}:force_original_aspect_ratio=decrease,pad={out_w}:{out_h}:(ow-iw)/2:(oh-ih)/2:black"
        return f"{input_label}{flt}{output_label}"

    flt = _single_crop_window(
        src_w,
        src_h,
        out_w,
        out_h,
        focus_x_norm if crop_mode == "smart_face" else 0.5,
        bias_top=(crop_mode == "top"),
    )
    return f"{input_label}{flt}{output_label}"


def ass_time(sec: float) -> str:
    sec = max(0.0, sec)
    h = int(sec // 3600)
    m = int((sec % 3600) // 60)
    s = int(sec % 60)
    cs = int(round((sec - math.floor(sec)) * 100))
    if cs >= 100:
        cs = 99
    return f"{h}:{m:02d}:{s:02d}.{cs:02d}"


def escape_ass_text(text: str) -> str:
    return text.replace("\\", r"\\").replace("{", r"\{").replace("}", r"\}").replace("\n", r"\N")


def wrap_banner_text(text: str, max_chars: int = 24) -> str:
    words = text.strip().split()
    if not words:
        return ""
    lines: list[str] = []
    cur: list[str] = []
    for w in words:
        cand = " ".join(cur + [w])
        if cur and len(cand) > max_chars:
            lines.append(" ".join(cur))
            cur = [w]
        else:
            cur.append(w)
    if cur:
        lines.append(" ".join(cur))
    return "\n".join(lines[:3])


def extract_remapped_words(
    segments: list[dict[str, Any]],
    clip_start: float,
    clip_end: float,
    kept_intervals: list[tuple[float, float]],
) -> list[dict[str, Any]]:
    words: list[dict[str, Any]] = []
    for seg in segments:
        seg_words = seg.get("words") or []
        if seg_words:
            for w in seg_words:
                ws = float(w.get("start", 0.0))
                we = float(w.get("end", ws + 0.2))
                if we <= clip_start or ws >= clip_end:
                    continue
                rel_s = max(0.0, ws - clip_start)
                rel_e = min(clip_end - clip_start, we - clip_start)
                ns = remap_time_through_intervals(rel_s, kept_intervals)
                ne = remap_time_through_intervals(rel_e, kept_intervals)
                if ns is None or ne is None or ne <= ns + 0.02:
                    continue
                txt = str(w.get("word", "")).strip()
                if txt:
                    words.append({"word": txt, "start": ns, "end": ne})
        else:
            ss = float(seg.get("start", 0.0))
            se = float(seg.get("end", ss + 1.0))
            if se <= clip_start or ss >= clip_end:
                continue
            tokens = [t for t in str(seg.get("text", "")).strip().split() if t]
            if not tokens:
                continue
            rel_s = max(0.0, ss - clip_start)
            rel_e = min(clip_end - clip_start, se - clip_start)
            ns = remap_time_through_intervals(rel_s, kept_intervals)
            ne = remap_time_through_intervals(rel_e, kept_intervals)
            if ns is None or ne is None or ne <= ns + 0.05:
                continue
            step = (ne - ns) / len(tokens)
            for idx, tok in enumerate(tokens):
                words.append(
                    {
                        "word": tok,
                        "start": ns + idx * step,
                        "end": ns + (idx + 1) * step,
                    }
                )
    return words


def generate_kinetic_ass(
    words: list[dict[str, Any]],
    preset: str,
    play_w: int,
    play_h: int,
    font_size_scale: float = 1.0,
    total_duration: float = 10.0,
    hook_banner: str = "",
    hook_duration: float = 3.5,
    show_progress_bar: bool = False,
    watermark_text: str = "",
    caption_position: str = "bottom",
) -> str:
    """Build a crisp ASS overlay script with kinetic captions, Hook Banner, Progress Bar, and @Watermark."""
    base_size = int(round(play_w * 0.068 * font_size_scale))
    margin_v = int(round(play_h * 0.16))
    alignment = 2  # bottom-center
    if caption_position == "center":
        alignment = 5
        margin_v = 0
    elif caption_position == "top":
        alignment = 8
        margin_v = int(round(play_h * 0.16))

    # Colors in ASS are &HAABBGGRR
    presets: dict[str, dict[str, Any]] = {
        "hormozi": {
            "font": "Arial Black",
            "size": int(base_size * 1.08),
            "primary": "&H00FFFFFF",
            "highlight": "&H0034F5FF",  # Bright golden yellow
            "outline_col": "&H00000000",
            "back_col": "&H80000000",
            "outline": 7,
            "shadow": 4,
            "border_style": 1,
            "upper": True,
            "words_per_chunk": 3,
            "pop_scale": 116,
            "bar_color": "&H0034F5FF",
        },
        "minimal": {
            "font": "Helvetica Neue",
            "size": int(base_size * 0.88),
            "primary": "&H00F8FAFC",
            "highlight": "&H00F1A581",  # Soft indigo/sky accent
            "outline_col": "&H900A0A0F",
            "back_col": "&H900A0A0F",
            "outline": 3,
            "shadow": 0,
            "border_style": 3,
            "upper": False,
            "words_per_chunk": 4,
            "pop_scale": 106,
            "bar_color": "&H00F16663",
        },
        "neon": {
            "font": "Arial Black",
            "size": int(base_size * 1.0),
            "primary": "&H00FFFFFF",
            "highlight": "&H00EEF322",  # Electric cyan
            "outline_col": "&H00B51E8C",  # Magenta glow outline
            "back_col": "&H70000000",
            "outline": 6,
            "shadow": 3,
            "border_style": 1,
            "upper": True,
            "words_per_chunk": 3,
            "pop_scale": 114,
            "bar_color": "&H00EEF322",
        },
        "karaoke": {
            "font": "Arial",
            "size": int(base_size * 0.96),
            "primary": "&H00FFFFFF",
            "highlight": "&H003BF534",  # Emerald green pop
            "outline_col": "&H00000000",
            "back_col": "&H80000000",
            "outline": 5,
            "shadow": 3,
            "border_style": 1,
            "upper": False,
            "words_per_chunk": 4,
            "pop_scale": 110,
            "bar_color": "&H0081B910",
        },
    }
    cfg = presets.get(preset, presets["hormozi"])

    hook_size = max(28, int(round(play_w * 0.056)))
    hook_margin_v = int(round(play_h * 0.11))
    wm_size = max(20, int(round(play_w * 0.032)))
    wm_margin_v = int(round(play_h * 0.045))

    styles = [
        (
            f"Style: Kinetic,{cfg['font']},{cfg['size']},{cfg['primary']},{cfg['highlight']},"
            f"{cfg['outline_col']},{cfg['back_col']},-1,0,0,0,100,100,0,0,"
            f"{cfg['border_style']},{cfg['outline']},{cfg['shadow']},{alignment},54,54,{margin_v},1"
        ),
        (
            f"Style: HookBanner,Arial Black,{hook_size},&H00FFFFFF,&H0034F5FF,"
            f"&H200D0E17,&H200D0E17,-1,0,0,0,100,100,0,0,"
            f"3,14,0,8,48,48,{hook_margin_v},1"
        ),
        (
            f"Style: Watermark,Helvetica Neue,{wm_size},&H48FFFFFF,&H48FFFFFF,"
            f"&H78000000,&H00000000,-1,0,0,0,100,100,0,0,"
            f"1,2,1,9,36,42,{wm_margin_v},1"
        ),
        (
            "Style: VectorDraw,Arial,12,&H00FFFFFF,&H00FFFFFF,"
            "&H00000000,&H00000000,0,0,0,0,100,100,0,0,1,0,0,7,0,0,0,1"
        ),
    ]

    header = "\n".join(
        [
            "[Script Info]",
            "ScriptType: v4.00+",
            f"PlayResX: {play_w}",
            f"PlayResY: {play_h}",
            "ScaledBorderAndShadow: yes",
            "WrapStyle: 2",
            "",
            "[V4+ Styles]",
            "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding",
            *styles,
            "",
            "[Events]",
            "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text",
        ]
    )

    events: list[str] = []
    safe_dur = max(0.5, float(total_duration))

    # 1. Retention Progress Bar along the top/bottom edge (Layer 3)
    if show_progress_bar:
        bar_h = max(8, int(round(play_h * 0.0065)))
        bar_y = play_h - bar_h - max(6, int(round(play_h * 0.008)))
        dur_ms = max(200, int(round(safe_dur * 1000)))
        bar_shape = f"m 0 0 l {play_w} 0 {play_w} {bar_h} 0 {bar_h}"
        events.append(
            f"Dialogue: 3,0:00:00.00,{ass_time(safe_dur)},VectorDraw,,0,0,0,,"
            f"{{\\an7\\pos(0,{bar_y})\\bord0\\shad0\\1c&H00FFFFFF\\1a&HB8&\\p1}}{bar_shape}"
        )
        events.append(
            f"Dialogue: 4,0:00:00.00,{ass_time(safe_dur)},VectorDraw,,0,0,0,,"
            f"{{\\an7\\pos(0,{bar_y})\\bord0\\shad0\\1c{cfg['bar_color']}\\1a&H00&"
            f"\\clip(0,{bar_y},0,{bar_y + bar_h})\\t(0,{dur_ms},\\clip(0,{bar_y},{play_w},{bar_y + bar_h}))\\p1}}{bar_shape}"
        )

    # 2. @Handle Watermark (Layer 2)
    clean_wm = watermark_text.strip()
    if clean_wm:
        safe_wm = escape_ass_text(clean_wm)
        events.append(
            f"Dialogue: 2,0:00:00.00,{ass_time(safe_dur)},Watermark,,0,0,0,,{safe_wm}"
        )

    # 3. Bold Hook Banner (First N seconds, Layer 2)
    clean_hook = hook_banner.strip()
    if clean_hook:
        hdur = max(1.0, min(safe_dur, float(hook_duration or 3.5)))
        wrapped_hook = escape_ass_text(wrap_banner_text(clean_hook.upper(), max_chars=24))
        events.append(
            f"Dialogue: 2,0:00:00.00,{ass_time(hdur)},HookBanner,,0,0,0,,"
            f"{{\\fad(160,300)\\1c&H0034F5FF}}{wrapped_hook}"
        )

    # 4. Kinetic Word-by-Word Captions (Layer 1)
    if preset != "none" and words:
        chunk_size = int(cfg["words_per_chunk"])
        chunks: list[list[dict[str, Any]]] = []
        cur: list[dict[str, Any]] = []
        for w in words:
            if cur and (len(cur) >= chunk_size or (w["start"] - cur[-1]["end"]) > 0.65):
                chunks.append(cur)
                cur = []
            cur.append(w)
        if cur:
            chunks.append(cur)

        for chunk in chunks:
            for active_idx, active_w in enumerate(chunk):
                ev_start = active_w["start"]
                ev_end = (
                    chunk[active_idx + 1]["start"]
                    if active_idx + 1 < len(chunk)
                    else active_w["end"] + 0.08
                )
                if ev_end <= ev_start + 0.03:
                    ev_end = ev_start + 0.08

                parts: list[str] = []
                for j, token in enumerate(chunk):
                    raw_txt = token["word"].upper() if cfg["upper"] else token["word"]
                    safe_txt = escape_ass_text(raw_txt)
                    if j == active_idx:
                        ps = cfg["pop_scale"]
                        parts.append(
                            f"{{\\c{cfg['highlight']}\\fscx{ps}\\fscy{ps}\\t(0,110,\\fscx100\\fscy100)}}{safe_txt}{{\\rKinetic}}"
                        )
                    else:
                        parts.append(safe_txt)
                line_text = " ".join(parts)
                events.append(
                    f"Dialogue: 1,{ass_time(ev_start)},{ass_time(ev_end)},Kinetic,,0,0,0,,{line_text}"
                )

    return header + "\n" + "\n".join(events) + "\n"


def render_pillow_caption_overlay_args(
    words: list[dict[str, Any]],
    preset: str,
    out_w: int,
    out_h: int,
    tmp_dir: Path,
    base_input_count: int = 1,
) -> tuple[list[str], str]:
    """Fallback kinetic caption overlay using Pillow transparent PNGs when ffmpeg lacks libass."""
    from PIL import Image, ImageDraw, ImageFont  # type: ignore

    font_size = max(28, int(out_w * 0.062))
    font = None
    for candidate in (
        "/System/Library/Fonts/Supplemental/Arial Bold.ttf",
        "/System/Library/Fonts/Helvetica.ttc",
        "/Library/Fonts/Arial Bold.ttf",
    ):
        if Path(candidate).exists():
            try:
                font = ImageFont.truetype(candidate, font_size)
                break
            except Exception:
                pass
    if font is None:
        font = ImageFont.load_default()

    chunks: list[list[dict[str, Any]]] = []
    cur: list[dict[str, Any]] = []
    for w in words:
        if cur and (len(cur) >= 4 or (w["start"] - cur[-1]["end"]) > 0.65):
            chunks.append(cur)
            cur = []
        cur.append(w)
    if cur:
        chunks.append(cur)
    chunks = chunks[:45]

    input_args: list[str] = []
    filter_parts: list[str] = []
    last_label = "[vframed]"

    highlight_rgb = (253, 224, 71, 255) if preset != "neon" else (34, 211, 238, 255)
    upper = preset in ("hormozi", "neon")

    for idx, chunk in enumerate(chunks):
        text_line = " ".join(w["word"] for w in chunk)
        if upper:
            text_line = text_line.upper()
        img = Image.new("RGBA", (out_w, int(out_h * 0.24)), (0, 0, 0, 0))
        draw = ImageDraw.Draw(img)
        bbox = draw.textbbox((0, 0), text_line, font=font, stroke_width=5)
        tw = bbox[2] - bbox[0]
        th = bbox[3] - bbox[1]
        tx = max(24, (out_w - tw) // 2)
        ty = max(12, (img.height - th) // 2)
        draw.text(
            (tx, ty),
            text_line,
            font=font,
            fill=highlight_rgb,
            stroke_width=6,
            stroke_fill=(0, 0, 0, 235),
        )
        png_path = tmp_dir / f"cap_{idx}.png"
        img.save(png_path)
        input_args.extend(["-i", str(png_path)])
        in_idx = base_input_count + idx
        s = chunk[0]["start"]
        e = chunk[-1]["end"] + 0.08
        next_label = f"[vc{idx}]"
        y_pos = int(out_h * 0.72)
        filter_parts.append(
            f"{last_label}[{in_idx}:v]overlay=0:{y_pos}:enable='between(t,{s:.3f},{e:.3f})'{next_label}"
        )
        last_label = next_label

    return input_args, ";".join(filter_parts) + f";{last_label}null[vout]"


def build_audio_processing_graph(
    has_voice: bool,
    audio_polish: bool,
    bgm_input_idx: int | None,
    bgm_volume: float,
    bgm_auto_duck: bool,
    final_duration: float,
) -> tuple[str | None, list[str]]:
    """Build FFmpeg audio filter_complex (Studio Voice Polish + auto-ducked BGM)."""
    voice_chain = (
        "highpass=f=75,equalizer=f=3200:t=q:w=1.2:g=2.2,"
        "acompressor=threshold=-20dB:ratio=3:attack=10:release=120:makeup=2,"
        "loudnorm=I=-14:TP=-1.5:LRA=11"
        if audio_polish
        else "anull"
    )
    safe_dur = max(0.3, float(final_duration))
    vol = max(0.02, min(0.8, float(bgm_volume)))
    fade_start = max(0.0, safe_dur - 1.2)

    if bgm_input_idx is not None:
        bgm_prep = (
            f"[{bgm_input_idx}:a]atrim=0:{safe_dur:.3f},asetpts=PTS-STARTPTS,"
            f"aformat=sample_rates=44100:channel_layouts=stereo,"
            f"volume={vol:.3f},afade=t=in:st=0:d=0.4,afade=t=out:st={fade_start:.3f}:d=1.1[bgm_raw]"
        )
        if has_voice:
            if bgm_auto_duck:
                fc = (
                    f"[0:a]{voice_chain},aformat=sample_rates=44100:channel_layouts=stereo,asplit=2[v_out][v_sc];"
                    f"{bgm_prep};"
                    f"[bgm_raw][v_sc]sidechaincompress=threshold=0.025:ratio=6:attack=40:release=350:makeup=1[bgm_duck];"
                    f"[v_out][bgm_duck]amix=inputs=2:duration=first:dropout_transition=2:normalize=0,"
                    f"alimiter=limit=0.95[aout]"
                )
            else:
                fc = (
                    f"[0:a]{voice_chain},aformat=sample_rates=44100:channel_layouts=stereo[v_out];"
                    f"{bgm_prep};"
                    f"[v_out][bgm_raw]amix=inputs=2:duration=first:dropout_transition=2:normalize=0,"
                    f"alimiter=limit=0.95[aout]"
                )
            return fc, ["-map", "[aout]", "-c:a", "aac", "-b:a", "192k"]
        else:
            return f"{bgm_prep};[bgm_raw]anull[aout]", ["-map", "[aout]", "-c:a", "aac", "-b:a", "192k"]

    if has_voice and audio_polish:
        return f"[0:a]{voice_chain}[aout]", ["-map", "[aout]", "-c:a", "aac", "-b:a", "192k"]

    if has_voice:
        return None, ["-map", "0:a?", "-c:a", "aac", "-b:a", "192k"]

    return None, []


def cmd_render_clip(args: argparse.Namespace) -> None:
    cfg = json.loads(Path(args.config_json).read_text(encoding="utf-8"))
    ffmpeg_bin = args.ffmpeg
    ffprobe_bin = args.ffprobe
    input_path = str(cfg["inputPath"])
    output_path = str(cfg["outputPath"])

    meta = ffprobe_video(ffprobe_bin, input_path)
    total_dur = max(0.2, float(meta["duration"]))
    clip_start = max(0.0, min(total_dur - 0.1, float(cfg.get("startTime", 0.0))))
    raw_end = float(cfg.get("endTime", total_dur))
    clip_end = total_dur if raw_end <= clip_start else min(total_dur, raw_end)

    aspect_ratio = str(cfg.get("aspectRatio", "9:16"))
    crop_mode = str(cfg.get("cropMode", "smart_face"))
    trim_silence = bool(cfg.get("trimSilence", False)) and bool(meta["hasAudio"])
    silence_db = float(cfg.get("silenceDb", -34.0))
    min_silence = float(cfg.get("minSilenceDuration", 0.55))
    caption_preset = str(cfg.get("captionPreset", "hormozi"))
    font_scale = float(cfg.get("captionFontSize", 1.0))
    caption_position = str(cfg.get("captionPosition") or ("center" if crop_mode == "split_screen" else "bottom"))
    segments = cfg.get("segments") or []

    # Pro Shorts overlays & audio polish
    hook_banner = str(cfg.get("hookBanner") or "").strip()
    hook_duration = float(cfg.get("hookDuration", 3.5))
    show_progress_bar = bool(cfg.get("showProgressBar", False))
    watermark_text = str(cfg.get("watermarkText") or "").strip()
    audio_polish = bool(cfg.get("audioPolish", False))
    bgm_preset = str(cfg.get("bgmPreset") or "none").strip()
    bgm_custom_path = str(cfg.get("bgmCustomPath") or "").strip()
    bgm_volume = float(cfg.get("bgmVolume", 0.18))
    bgm_auto_duck = bool(cfg.get("bgmAutoDuck", True))

    out_w, out_h = target_dimensions(aspect_ratio, meta["width"], meta["height"])
    enc_args = detect_video_encoder(ffmpeg_bin)

    with tempfile.TemporaryDirectory(prefix="alterx-clip-") as td:
        td_path = Path(td)

        # Step 1: Trim + optional silence removal into clean intermediate
        kept_intervals: list[tuple[float, float]] = [(0.0, clip_end - clip_start)]
        if trim_silence:
            emit_progress(14, "Detecting silence & cutting dead air...")
            kept_intervals = detect_speech_intervals(
                ffmpeg_bin,
                input_path,
                clip_start,
                clip_end,
                silence_db=silence_db,
                min_silence=min_silence,
            )

        trimmed_path = td_path / "trimmed.mp4"
        if len(kept_intervals) == 1 and not trim_silence:
            emit_progress(26, "Trimming clip window...")
            run_cmd(
                [
                    ffmpeg_bin,
                    "-y",
                    "-ss",
                    f"{clip_start:.3f}",
                    "-t",
                    f"{clip_end - clip_start:.3f}",
                    "-i",
                    input_path,
                    *enc_args,
                    "-c:a",
                    "aac",
                    "-b:a",
                    "160k",
                    str(trimmed_path),
                ]
            )
        else:
            emit_progress(26, f"Compacting {len(kept_intervals)} speech segments...")
            fc_parts: list[str] = []
            concat_inputs: list[str] = []
            for idx, (s, e) in enumerate(kept_intervals):
                abs_s = clip_start + s
                abs_e = clip_start + e
                fc_parts.append(
                    f"[0:v]trim=start={abs_s:.3f}:end={abs_e:.3f},setpts=PTS-STARTPTS[v{idx}]"
                )
                fc_parts.append(
                    f"[0:a]atrim=start={abs_s:.3f}:end={abs_e:.3f},asetpts=PTS-STARTPTS[a{idx}]"
                )
                concat_inputs.append(f"[v{idx}][a{idx}]")
            fc = ";".join(fc_parts) + f";{''.join(concat_inputs)}concat=n={len(kept_intervals)}:v=1:a=1[vcat][acat]"
            run_cmd(
                [
                    ffmpeg_bin,
                    "-y",
                    "-i",
                    input_path,
                    "-filter_complex",
                    fc,
                    "-map",
                    "[vcat]",
                    "-map",
                    "[acat]",
                    *enc_args,
                    "-c:a",
                    "aac",
                    "-b:a",
                    "160k",
                    str(trimmed_path),
                ]
            )

        trimmed_meta = ffprobe_video(ffprobe_bin, str(trimmed_path))
        final_dur = max(0.2, float(trimmed_meta["duration"] or sum(e - s for s, e in kept_intervals)))

        # Step 2: Smart face-centered OR 2-speaker split-screen framing
        focus_x = 0.5
        split_centers = (0.25, 0.75)
        if crop_mode == "split_screen" and out_h > out_w:
            emit_progress(44, "Detecting dual speakers for 2-person split-screen...")
            split_centers = estimate_split_screen_centers(str(trimmed_path), 0.0, final_dur)
        elif crop_mode == "smart_face" and aspect_ratio != "original":
            emit_progress(44, "Tracking speaker face for smart vertical framing...")
            focus_x = estimate_smart_crop_center_x(
                str(trimmed_path), meta["width"], meta["height"], 0.0, final_dur
            )

        video_framing_fc = build_video_framing_graph(
            trimmed_meta["width"],
            trimmed_meta["height"],
            out_w,
            out_h,
            crop_mode,
            focus_x,
            split_centers=split_centers,
            input_label="[0:v]",
            output_label="[vframed]",
        )

        # Step 3: Optional Background Music track
        bgm_path: Path | None = None
        if bgm_custom_path and Path(bgm_custom_path).exists():
            bgm_path = Path(bgm_custom_path)
        elif bgm_preset and bgm_preset != "none":
            emit_progress(54, f"Preparing royalty-free background music ({bgm_preset.replace('_', ' ')})...")
            bgm_path = ensure_bgm_track(bgm_preset)

        # Step 4: Kinetic captions, Hook Banner, Retention Bar, Watermark
        remapped_words = (
            extract_remapped_words(segments, clip_start, clip_end, kept_intervals)
            if caption_preset != "none" and segments
            else []
        )
        needs_ass_overlay = bool(remapped_words or hook_banner or show_progress_bar or watermark_text)
        has_ass = ffmpeg_has_filter(ffmpeg_bin, "ass")

        emit_progress(
            68,
            "Mixing audio, burning overlays & encoding H.264 MP4 (VideoToolbox)...",
        )

        ffmpeg_inputs: list[str] = ["-i", str(trimmed_path)]
        bgm_input_idx: int | None = None
        if bgm_path:
            bgm_input_idx = 1
            ffmpeg_inputs.extend(["-stream_loop", "-1", "-i", str(bgm_path)])

        audio_fc, audio_map = build_audio_processing_graph(
            has_voice=bool(trimmed_meta["hasAudio"]),
            audio_polish=audio_polish,
            bgm_input_idx=bgm_input_idx,
            bgm_volume=bgm_volume,
            bgm_auto_duck=bgm_auto_duck,
            final_duration=final_dur,
        )

        fc_blocks: list[str] = [video_framing_fc]
        if needs_ass_overlay and has_ass:
            ass_path = td_path / "captions.ass"
            ass_path.write_text(
                generate_kinetic_ass(
                    remapped_words,
                    caption_preset,
                    out_w,
                    out_h,
                    font_size_scale=font_scale,
                    total_duration=final_dur,
                    hook_banner=hook_banner,
                    hook_duration=hook_duration,
                    show_progress_bar=show_progress_bar,
                    watermark_text=watermark_text,
                    caption_position=caption_position,
                ),
                encoding="utf-8",
            )
            escaped_ass = str(ass_path).replace("\\", "\\\\").replace(":", "\\:").replace("'", "\\'")
            fc_blocks.append(f"[vframed]ass='{escaped_ass}'[vout]")
        elif remapped_words:
            ov_inputs, ov_fc = render_pillow_caption_overlay_args(
                remapped_words,
                caption_preset,
                out_w,
                out_h,
                td_path,
                base_input_count=2 if bgm_path else 1,
            )
            ffmpeg_inputs.extend(ov_inputs)
            fc_blocks.append(ov_fc)
        else:
            fc_blocks.append("[vframed]null[vout]")

        if audio_fc:
            fc_blocks.append(audio_fc)

        full_fc = ";".join(fc_blocks)
        run_cmd(
            [
                ffmpeg_bin,
                "-y",
                *ffmpeg_inputs,
                "-filter_complex",
                full_fc,
                "-map",
                "[vout]",
                *audio_map,
                *enc_args,
                "-movflags",
                "+faststart",
                output_path,
            ]
        )

    emit_progress(100, "Clip export complete")


# ---------------------------------------------------------------------------
# 3. INSTANT 2.5D CAMERA MOTION (FFmpeg Ken Burns / Parallax — 0 GB RAM)
# ---------------------------------------------------------------------------


def cmd_camera_animate(args: argparse.Namespace) -> None:
    ffmpeg_bin = args.ffmpeg
    input_path = args.input
    output_path = args.output
    preset = args.preset or "dolly_in"
    duration = max(1.5, min(20.0, float(args.duration or 4.0)))
    fps = 30
    frames = int(round(duration * fps))
    aspect = args.aspect or "9:16"

    if aspect == "9:16":
        out_w, out_h = 720, 1280
    elif aspect == "1:1":
        out_w, out_h = 960, 960
    elif aspect == "4:5":
        out_w, out_h = 800, 1000
    else:
        out_w, out_h = 1280, 720

    emit_progress(20, f"Rendering smooth {duration:.1f}s 2.5D camera motion ({preset})...")

    pre_w, pre_h = out_w * 2, out_h * 2
    prep = (
        f"scale={pre_w}:{pre_h}:force_original_aspect_ratio=increase,"
        f"crop={pre_w}:{pre_h}"
    )

    if preset == "dolly_out":
        z_expr = f"max(1.0,1.18-0.18*on/{frames})"
        x_expr = "iw/2-(iw/zoom/2)"
        y_expr = "ih/2-(ih/zoom/2)"
    elif preset == "pan_right":
        z_expr = "1.14"
        x_expr = f"(iw-iw/zoom)*on/{frames}"
        y_expr = "ih/2-(ih/zoom/2)"
    elif preset == "pan_left":
        z_expr = "1.14"
        x_expr = f"(iw-iw/zoom)*(1-on/{frames})"
        y_expr = "ih/2-(ih/zoom/2)"
    elif preset == "orbit_breathe":
        z_expr = f"1.06+0.05*sin(PI*on/{frames})"
        x_expr = f"iw/2-(iw/zoom/2)+sin(2*PI*on/{frames})*24"
        y_expr = f"ih/2-(ih/zoom/2)+cos(2*PI*on/{frames})*14"
    else:  # dolly_in
        z_expr = f"min(1.18,1.0+0.18*on/{frames})"
        x_expr = "iw/2-(iw/zoom/2)"
        y_expr = "ih/2-(ih/zoom/2)"

    vf = (
        f"{prep},"
        f"zoompan=z='{z_expr}':x='{x_expr}':y='{y_expr}':d={frames}:s={out_w}x{out_h}:fps={fps},"
        f"format=yuv420p"
    )
    enc_args = detect_video_encoder(ffmpeg_bin)
    run_cmd(
        [
            ffmpeg_bin,
            "-y",
            "-loop",
            "1",
            "-i",
            input_path,
            "-vf",
            vf,
            "-t",
            f"{duration:.2f}",
            *enc_args,
            "-movflags",
            "+faststart",
            output_path,
        ]
    )
    emit_progress(100, "2.5D camera animation ready")


# ---------------------------------------------------------------------------
# 4. DIRECT YOUTUBE / PODCAST / WEB LINK DOWNLOAD (yt-dlp)
# ---------------------------------------------------------------------------


def cmd_download_url(args: argparse.Namespace) -> None:
    import yt_dlp  # type: ignore

    url = args.url.strip()
    out_dir = Path(args.output_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    video_id = args.video_id.strip()
    out_meta_json = Path(args.out_json)
    ffmpeg_bin = args.ffmpeg
    ffprobe_bin = args.ffprobe

    emit_progress(5, "Inspecting link with yt-dlp...", phase="download")
    out_template = str(out_dir / f"{video_id}.%(ext)s")

    def progress_hook(d: dict[str, Any]) -> None:
        status = d.get("status")
        if status == "downloading":
            total = d.get("total_bytes") or d.get("total_bytes_estimate") or 0
            done = d.get("downloaded_bytes") or 0
            pct = int(round((done / total) * 80)) + 8 if total > 0 else 35
            eta_sec = d.get("eta")
            eta_str = None
            if isinstance(eta_sec, (int, float)) and eta_sec >= 0:
                m, s = divmod(int(eta_sec), 60)
                eta_str = f"{m:02d}:{s:02d}"
            emit_progress(min(88, max(8, pct)), "Downloading video from link...", eta=eta_str, phase="download")
        elif status == "finished":
            emit_progress(90, "Merging video & audio into MP4...", phase="preparing")

    ydl_opts: dict[str, Any] = {
        "outtmpl": out_template,
        "format": "bestvideo[height<=1080][ext=mp4]+bestaudio[ext=m4a]/best[height<=1080][ext=mp4]/best[height<=1080]/best",
        "merge_output_format": "mp4",
        "noplaylist": True,
        "quiet": True,
        "no_warnings": True,
        "ffmpeg_location": str(Path(ffmpeg_bin).parent) if "/" in ffmpeg_bin else None,
        "progress_hooks": [progress_hook],
        "max_filesize": 1024 * 1024 * 1024,  # 1 GB safety cap
    }
    if not ydl_opts["ffmpeg_location"]:
        ydl_opts.pop("ffmpeg_location", None)

    with yt_dlp.YoutubeDL(ydl_opts) as ydl:
        info = ydl.extract_info(url, download=True)

    # Locate downloaded file
    final_path: Path | None = None
    mp4_cand = out_dir / f"{video_id}.mp4"
    if mp4_cand.exists():
        final_path = mp4_cand
    else:
        for p in sorted(out_dir.glob(f"{video_id}.*")):
            if p.is_file() and p.suffix.lower() in (".mp4", ".mkv", ".webm", ".mov", ".m4v"):
                final_path = p
                break

    if not final_path or not final_path.exists():
        raise RuntimeError("yt-dlp completed but no playable video file was produced.")

    # Ensure browser-compatible MP4 container if mkv/webm landed
    if final_path.suffix.lower() not in (".mp4", ".mov", ".webm"):
        remux_path = out_dir / f"{video_id}.mp4"
        run_cmd(
            [
                ffmpeg_bin,
                "-y",
                "-i",
                str(final_path),
                "-c",
                "copy",
                "-movflags",
                "+faststart",
                str(remux_path),
            ],
            check=False,
        )
        if remux_path.exists() and remux_path.stat().st_size > 1024:
            final_path.unlink(missing_ok=True)
            final_path = remux_path

    meta = ffprobe_video(ffprobe_bin, str(final_path))
    title = str((info or {}).get("title") or "Downloaded Video").strip()[:120]
    uploader = str((info or {}).get("uploader") or (info or {}).get("channel") or "").strip()[:80]
    payload = {
        "videoId": video_id,
        "filePath": str(final_path),
        "filename": f"{re.sub(r'[^a-zA-Z0-9 _-]+', '', title).strip()[:60] or video_id}{final_path.suffix}",
        "title": title,
        "uploader": uploader,
        "sizeBytes": final_path.stat().st_size,
        **meta,
    }
    out_meta_json.write_text(json.dumps(payload, indent=2), encoding="utf-8")
    emit_progress(100, "Video ready in Clipper")


# ---------------------------------------------------------------------------
# 5. EXTRACT THUMBNAIL FRAME (Sharpest frame or exact timestamp)
# ---------------------------------------------------------------------------


def cmd_extract_frame(args: argparse.Namespace) -> None:
    ffmpeg_bin = args.ffmpeg
    input_path = args.input
    output_path = args.output
    ts = args.timestamp

    if ts is not None and float(ts) >= 0:
        run_cmd(
            [
                ffmpeg_bin,
                "-y",
                "-ss",
                f"{float(ts):.3f}",
                "-i",
                input_path,
                "-frames:v",
                "1",
                output_path,
            ]
        )
    else:
        # Automatically pick the sharpest, most representative frame
        proc = run_cmd(
            [
                ffmpeg_bin,
                "-y",
                "-i",
                input_path,
                "-vf",
                "thumbnail=60",
                "-frames:v",
                "1",
                output_path,
            ],
            check=False,
        )
        if proc.returncode != 0 or not Path(output_path).exists():
            run_cmd(
                [
                    ffmpeg_bin,
                    "-y",
                    "-ss",
                    "0.4",
                    "-i",
                    input_path,
                    "-frames:v",
                    "1",
                    output_path,
                ]
            )


def main() -> None:
    parser = argparse.ArgumentParser(description="Alterx Motion Video Worker")
    sub = parser.add_subparsers(dest="command", required=True)

    p_tr = sub.add_parser("transcribe")
    p_tr.add_argument("--input", required=True)
    p_tr.add_argument("--out-json", required=True)
    p_tr.add_argument("--model", default="mlx-community/whisper-large-v3-turbo")
    p_tr.add_argument("--ffmpeg", default="ffmpeg")
    p_tr.add_argument("--ffprobe", default="ffprobe")

    p_rc = sub.add_parser("render-clip")
    p_rc.add_argument("--config-json", required=True)
    p_rc.add_argument("--ffmpeg", default="ffmpeg")
    p_rc.add_argument("--ffprobe", default="ffprobe")

    p_ca = sub.add_parser("camera-animate")
    p_ca.add_argument("--input", required=True)
    p_ca.add_argument("--output", required=True)
    p_ca.add_argument("--preset", default="dolly_in")
    p_ca.add_argument("--duration", default="4.0")
    p_ca.add_argument("--aspect", default="9:16")
    p_ca.add_argument("--ffmpeg", default="ffmpeg")

    p_dl = sub.add_parser("download-url")
    p_dl.add_argument("--url", required=True)
    p_dl.add_argument("--output-dir", required=True)
    p_dl.add_argument("--video-id", required=True)
    p_dl.add_argument("--out-json", required=True)
    p_dl.add_argument("--ffmpeg", default="ffmpeg")
    p_dl.add_argument("--ffprobe", default="ffprobe")

    p_ef = sub.add_parser("extract-frame")
    p_ef.add_argument("--input", required=True)
    p_ef.add_argument("--output", required=True)
    p_ef.add_argument("--timestamp", type=float, default=None)
    p_ef.add_argument("--ffmpeg", default="ffmpeg")

    args = parser.parse_args()
    if args.command == "transcribe":
        cmd_transcribe(args)
    elif args.command == "render-clip":
        cmd_render_clip(args)
    elif args.command == "camera-animate":
        cmd_camera_animate(args)
    elif args.command == "download-url":
        cmd_download_url(args)
    elif args.command == "extract-frame":
        cmd_extract_frame(args)


if __name__ == "__main__":
    try:
        main()
    except subprocess.CalledProcessError as exc:
        err = (exc.stderr or exc.stdout or str(exc)).strip()
        print(f"ERROR: {err[-1000:]}", file=sys.stderr, flush=True)
        sys.exit(1)
    except Exception as exc:
        print(f"ERROR: {exc}", file=sys.stderr, flush=True)
        sys.exit(1)
