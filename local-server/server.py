#!/usr/bin/env python3
"""
Local AI Photo & Motion Studio Server (Apple Silicon MLX)
Runs 100% locally on your Mac for $0 with:
  - Photo Studio: FLUX.2 Klein 4B, Qwen Image 2.1 Turbo, SeedVR2 Upscale, FIBO Cutout
  - Motion Studio:
      * Animate Photo (Fast Portrait via FasterLivePortrait-MLX, Instant 2.5D Camera, Cinematic via mlx-video)
      * AI Video Clipper & Captions (mlx-whisper, Ollama highlight picker, FFmpeg silence trim + smart 9:16 + kinetic captions)
  - Auto-saved local gallery in ~/Pictures/Alterx (PNG + MP4 + thumbnails + metadata)

Start with:
  npm run local-ai
  # or: python3 local-server/server.py
"""

from __future__ import annotations

import base64
import json
import math
import os
import random
import re
import shutil
import signal
import subprocess
import tempfile
import threading
import time
import urllib.parse
import urllib.request
import uuid
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any

HOST = os.environ.get("LOCAL_AI_HOST", "127.0.0.1")
PORT = int(os.environ.get("LOCAL_AI_PORT", "8787"))

SERVER_DIR = Path(__file__).resolve().parent
WORKERS_DIR = SERVER_DIR / "video_workers"
VIDEO_VENV_PYTHON = SERVER_DIR / ".venv-video" / "bin" / "python"
FLP_REPO_DIR = SERVER_DIR / "engines" / "fasterliveportrait-mlx"
WAN_Q4_DIR = Path.home() / ".cache" / "alterx" / "models" / "wan21-1.3b-mlx-q4"
HF_HUB_DIR = Path.home() / ".cache" / "huggingface" / "hub"

# Ensure uv tools, keg-only ffmpeg-full, and homebrew bins are searchable even when launched via LaunchAgent
for extra in (
    str(Path.home() / ".local" / "bin"),
    "/opt/homebrew/opt/ffmpeg-full/bin",
    "/opt/homebrew/bin",
    "/usr/local/bin",
):
    if extra not in os.environ.get("PATH", ""):
        os.environ["PATH"] = f"{extra}:{os.environ.get('PATH', '')}"

TMP_DIR = Path(tempfile.gettempdir()) / "alterx-local"
TMP_DIR.mkdir(parents=True, exist_ok=True)
UPLOADED_VIDEOS_DIR = TMP_DIR / "videos"
UPLOADED_VIDEOS_DIR.mkdir(parents=True, exist_ok=True)
UPLOADED_AUDIO_DIR = TMP_DIR / "audio"
UPLOADED_AUDIO_DIR.mkdir(parents=True, exist_ok=True)
TTS_PREVIEW_DIR = Path.home() / ".cache" / "alterx" / "tts_previews"
TTS_PREVIEW_DIR.mkdir(parents=True, exist_ok=True)

KOKORO_VOICES: list[dict[str, str]] = [
    {"id": "am_fenrir", "name": "Fenrir", "style": "Deep Cinematic Male · Viral Stories"},
    {"id": "am_michael", "name": "Michael", "style": "Clear Documentary Male · Explainer"},
    {"id": "af_heart", "name": "Heart", "style": "Warm Expressive Female · Top Rated"},
    {"id": "af_bella", "name": "Bella", "style": "Crisp Storytelling Female"},
    {"id": "bm_george", "name": "George", "style": "British Authority Male · History"},
    {"id": "bf_emma", "name": "Emma", "style": "British Documentary Female"},
    {"id": "am_adam", "name": "Adam", "style": "Punchy Shorts Male · Fast Hooks"},
    {"id": "af_nova", "name": "Nova", "style": "Modern Tech Female"},
]

BGM_PRESETS: list[dict[str, str]] = [
    {"id": "none", "name": "No Music", "mood": "Voice only"},
    {"id": "lofi_chill", "name": "Lo-Fi Chill", "mood": "Warm chords · Podcasts & tips"},
    {"id": "dark_suspense", "name": "Dark Suspense", "mood": "Deep cinematic · Stories & psychology"},
    {"id": "upbeat_pulse", "name": "Upbeat Pulse", "mood": "Crisp synth · Tech & business"},
    {"id": "cinematic_ambient", "name": "Cinematic Swell", "mood": "Emotional pads · History & storytelling"},
]

GALLERY_DIR = Path(
    os.environ.get(
        "ALTERX_GALLERY_DIR",
        os.environ.get(
            "AI_STUDIO_GALLERY_DIR",
            str(Path.home() / "Pictures" / "Alterx"),
        ),
    )
)
GALLERY_DIR.mkdir(parents=True, exist_ok=True)

# Automatically migrate legacy photos from AI-Photo-Studio so no user images are lost
LEGACY_GALLERY_DIR = Path.home() / "Pictures" / "AI-Photo-Studio"
if LEGACY_GALLERY_DIR.exists() and LEGACY_GALLERY_DIR != GALLERY_DIR:
    try:
        for legacy_file in LEGACY_GALLERY_DIR.glob("*.*"):
            dest = GALLERY_DIR / legacy_file.name
            if not dest.exists():
                shutil.copy2(legacy_file, dest)
    except Exception as e:
        print(f"[Alterx Local] Could not migrate legacy gallery images: {e}")

LAUNCH_AGENT_PLISTS = [
    Path.home() / "Library" / "LaunchAgents" / "com.yasinkhan.alterx-local.plist",
    Path.home() / "Library" / "LaunchAgents" / "com.yasinkhan.ai-photo-studio.plist",
]

JOBS: dict[str, dict[str, Any]] = {}
JOBS_LOCK = threading.Lock()
ACTIVE_PROCESSES: dict[str, subprocess.Popen[str]] = {}
GEN_SEMAPHORE = threading.Semaphore(1)  # Serialize MLX GPU runs so 16GB RAM never thrashes

LOCAL_MODELS = {
    "flux3-image-klein": {
        "id": "flux3-image-klein",
        "name": "FLUX.3 Klein (New · Best Realism)",
        "description": "Latest FLUX 3 architecture (16 steps, 1-10 ref photos, ~5.3GB 4-bit — free HF license accept once)",
        "binary": "mflux-generate-flux3-edit",
        "cli_model": "flux3-image-klein",
        "family": "flux3",
        "hf_repo": "black-forest-labs/flux-3-image-klein",
        "gated": True,
        "default_steps": 16,
        "supports_auto_mask": False,
        "supports_brush_mask": False,
        "supports_verify": False,
        "supports_strength": False,
        "supports_multi_image": True,
        "supports_negative_prompt": False,
    },
    "qwen-2.1": {
        "id": "qwen-2.1",
        "name": "Qwen 2.1 Base (Full CFG · No Login)",
        "description": "Undistilled 20-step Qwen 2.1 with real CFG & negative prompts — more natural skin & expressions (ungated, ~2-3 min)",
        "binary": "mflux-generate-qwen-2.1-edit",
        "cli_model": "qwen-image-2.1",
        "family": "qwen",
        "hf_repo": "Qwen/Qwen-Image-2.1",
        "gated": False,
        "default_steps": 20,
        "supports_auto_mask": True,
        "supports_brush_mask": True,
        "supports_verify": True,
        "supports_strength": True,
        "supports_multi_image": True,
        "supports_negative_prompt": True,
    },
    "qwen-2.1-turbo": {
        "id": "qwen-2.1-turbo",
        "name": "Qwen 2.1 Turbo (Fast · Multi-Photo)",
        "description": "Fast 8-step editing with brush masking, Auto-Mask & multi-photo refs (~1-2 min)",
        "binary": "mflux-generate-qwen-2.1-edit",
        "cli_model": "qwen-image-2.1-turbo",
        "family": "qwen_turbo",
        "hf_repo": "Qwen/Qwen-Image-2.1-Turbo",
        "gated": False,
        "default_steps": 8,
        "supports_auto_mask": True,
        "supports_brush_mask": True,
        "supports_verify": True,
        "supports_strength": True,
        "supports_multi_image": True,
        "supports_negative_prompt": False,
    },
    "flux2-klein-9b": {
        "id": "flux2-klein-9b",
        "name": "FLUX.2 Klein 9B (9B · Multi-Photo)",
        "description": "Larger 9B 4-step FLUX.2 model with sharper faces & poses (~7GB 4-bit — free HF license accept once)",
        "binary": "mflux-generate-flux2-edit",
        "cli_model": "flux2-klein-9b",
        "family": "flux2",
        "hf_repo": "black-forest-labs/FLUX.2-klein-9B",
        "gated": True,
        "default_steps": 4,
        "supports_auto_mask": False,
        "supports_brush_mask": False,
        "supports_verify": False,
        "supports_strength": False,
        "supports_multi_image": True,
        "supports_negative_prompt": False,
    },
    "flux2-klein-4b": {
        "id": "flux2-klein-4b",
        "name": "FLUX.2 Klein 4B (Fastest)",
        "description": "Fastest 4-step local editing & multi-photo drafts (~20-60s on M1 Pro)",
        "binary": "mflux-generate-flux2-edit",
        "cli_model": "flux2-klein-4b",
        "family": "flux2",
        "hf_repo": "black-forest-labs/FLUX.2-klein-4B",
        "gated": False,
        "default_steps": 4,
        "supports_auto_mask": False,
        "supports_brush_mask": False,
        "supports_verify": False,
        "supports_strength": False,
        "supports_multi_image": True,
        "supports_negative_prompt": False,
    },
}

DEFAULT_REALISM_NEGATIVE_PROMPT = (
    "plastic skin, overly smooth airbrushed skin, synthetic CGI sheen, "
    "uncanny frozen smile, distorted hands, extra fingers, melted limbs, watermark"
)

PORTRAIT_DRIVING_PRESETS: list[dict[str, str]] = [
    {
        "id": "natural-smile",
        "name": "Natural Smile & Blink",
        "description": "Warm smile with subtle head tilt and realistic eye blinks",
        "filename": "d14.mp4",
    },
    {
        "id": "conversational",
        "name": "Conversational Talk",
        "description": "Expressive talking head movement ideal for avatars",
        "filename": "d0.mp4",
    },
    {
        "id": "gentle-nod",
        "name": "Gentle Nod & Glance",
        "description": "Subtle listening nod and natural gaze shift",
        "filename": "d6.mp4",
    },
    {
        "id": "expressive-look",
        "name": "Expressive Portrait",
        "description": "Dynamic eyebrows, smile, and smooth head motion",
        "filename": "d11.mp4",
    },
    {
        "id": "subtle-breathe",
        "name": "Subtle Living Photo",
        "description": "Calm micro-expressions that bring a headshot to life",
        "filename": "d3.mp4",
    },
]

STYLE_DIRECTIVES: dict[str, str] = {
    "candid": "Raw unretouched candid photograph shot on a 35mm camera, authentic skin pores and natural skin texture, realistic clothing folds and anatomy, natural ambient lighting, subtle grain, no airbrushing or CGI sheen.",
    "couple": "Authentic candid couple photograph captured on 35mm film, natural unposed chemistry and realistic relative body proportions, genuine unforced facial expressions matching the moment, real unretouched skin texture and pores, coherent ambient lighting and contact shadows, zero plastic AI sheen.",
    "identity": "Strictly preserve the subject's exact facial geometry, natural skin texture, eye shape, and identity.",
    "portrait": "Shot on 85mm f/1.4 prime lens, natural soft key lighting, crisp catchlights, editorial portrait photography.",
    "cinematic": "Anamorphic 35mm cinematic film still, subtle halation, rich natural shadows, volumetric depth, realistic color grading.",
    "storyboard": "Clean cinematic storyboard illustration frame, expressive ink lines, balanced visual storytelling composition.",
    "illustration": "High-craft digital concept art illustration, painterly brushwork, cohesive lighting and rich detail.",
}


def is_hf_repo_cached(hf_repo: str) -> bool:
    slug = "models--" + hf_repo.replace("/", "--")
    return (HF_HUB_DIR / slug).exists()


def is_hf_logged_in() -> bool:
    return bool(
        os.environ.get("HF_TOKEN")
        or os.environ.get("HUGGING_FACE_HUB_TOKEN")
        or (Path.home() / ".cache" / "huggingface" / "token").exists()
    )

TQDM_PROGRESS_RE = re.compile(
    r"(\d{1,3})%\|[^|]*\|\s*(\d+)/(\d+)\s*\[[^\]]*<([^,\]]+)"
)
SAFE_ID_RE = re.compile(r"^[a-zA-Z0-9_-]+$")

_FFMPEG_CAP_CACHE: dict[str, Any] | None = None
_VIDEO_PKG_CACHE: dict[str, bool] | None = None


def find_binary(name: str) -> str | None:
    if name in ("ffmpeg", "ffprobe"):
        full_candidate = Path("/opt/homebrew/opt/ffmpeg-full/bin") / name
        if full_candidate.exists():
            return str(full_candidate)
    found = shutil.which(name)
    if found:
        return found
    candidate = Path.home() / ".local" / "bin" / name
    if candidate.exists():
        return str(candidate)
    return None


def get_ffmpeg_capabilities() -> dict[str, Any]:
    global _FFMPEG_CAP_CACHE
    ffmpeg_bin = find_binary("ffmpeg")
    if _FFMPEG_CAP_CACHE is not None and _FFMPEG_CAP_CACHE.get("path") == ffmpeg_bin:
        return _FFMPEG_CAP_CACHE

    if not ffmpeg_bin:
        return {
            "installed": False,
            "path": None,
            "version": None,
            "hasLibass": False,
            "hasDrawtext": False,
            "hasVideoToolbox": False,
        }

    version = None
    has_libass = False
    has_drawtext = False
    has_vt = False
    try:
        v_proc = subprocess.run(
            [ffmpeg_bin, "-version"],
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
            timeout=15,
            check=False,
        )
        first_line = (v_proc.stdout.splitlines() or [""])[0]
        m = re.search(r"ffmpeg version\s+([^\s]+)", first_line)
        if m:
            version = m.group(1)
        f_proc = subprocess.run(
            [ffmpeg_bin, "-hide_banner", "-filters"],
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
            timeout=15,
            check=False,
        )
        has_libass = re.search(r"\sass\s", f_proc.stdout) is not None
        has_drawtext = re.search(r"\sdrawtext\s", f_proc.stdout) is not None
        e_proc = subprocess.run(
            [ffmpeg_bin, "-hide_banner", "-encoders"],
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
            timeout=15,
            check=False,
        )
        has_vt = "h264_videotoolbox" in e_proc.stdout
    except Exception:
        pass

    result = {
        "installed": True,
        "path": ffmpeg_bin,
        "version": version,
        "hasLibass": has_libass,
        "hasDrawtext": has_drawtext,
        "hasVideoToolbox": has_vt,
    }
    if version:
        _FFMPEG_CAP_CACHE = result
    return result


def get_video_python_packages() -> dict[str, bool]:
    global _VIDEO_PKG_CACHE
    if _VIDEO_PKG_CACHE is not None:
        return _VIDEO_PKG_CACHE
    empty = {
        "mlx_whisper": False,
        "mlx_video": False,
        "cv2": False,
        "omegaconf": False,
        "yt_dlp": False,
        "mlx_audio": False,
        "misaki": False,
    }
    if not VIDEO_VENV_PYTHON.exists():
        return empty
    try:
        proc = subprocess.run(
            [
                str(VIDEO_VENV_PYTHON),
                "-c",
                (
                    "import importlib.util, json; "
                    "pkgs = ['mlx_whisper', 'mlx_video', 'cv2', 'omegaconf', 'yt_dlp', 'mlx_audio', 'misaki']; "
                    "print(json.dumps({p: importlib.util.find_spec(p) is not None for p in pkgs}))"
                ),
            ],
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
            timeout=5,
            check=False,
        )
        if proc.returncode == 0 and proc.stdout.strip():
            _VIDEO_PKG_CACHE = json.loads(proc.stdout.strip())
            return _VIDEO_PKG_CACHE
    except Exception:
        pass
    return empty


def get_system_resources() -> tuple[int | None, float | None]:
    ram_gb: int | None = None
    disk_free_gb: float | None = None
    try:
        sysctl_bin = "/usr/sbin/sysctl" if Path("/usr/sbin/sysctl").exists() else "sysctl"
        out = subprocess.check_output([sysctl_bin, "-n", "hw.memsize"], text=True, timeout=2).strip()
        ram_gb = int(round(int(out) / (1024**3)))
    except Exception:
        pass
    try:
        usage = shutil.disk_usage(str(GALLERY_DIR))
        disk_free_gb = round(usage.free / (1024**3), 1)
    except Exception:
        pass
    return ram_gb, disk_free_gb


def list_cached_whisper_models() -> list[str]:
    if not HF_HUB_DIR.exists():
        return []
    found: list[str] = []
    for d in sorted(HF_HUB_DIR.glob("models--*whisper*")):
        found.append(d.name.removeprefix("models--").replace("--", "/"))
    return found


def get_available_portrait_presets() -> list[dict[str, str]]:
    driving_dir = FLP_REPO_DIR / "assets" / "examples" / "driving"
    if not driving_dir.exists():
        return []
    return [p for p in PORTRAIT_DRIVING_PRESETS if (driving_dir / p["filename"]).exists()]


def get_video_capabilities() -> dict[str, Any]:
    ff = get_ffmpeg_capabilities()
    pkgs = get_video_python_packages()
    ram_gb, disk_free_gb = get_system_resources()

    portrait_installed = (
        VIDEO_VENV_PYTHON.exists()
        and pkgs.get("cv2", False)
        and pkgs.get("omegaconf", False)
        and (FLP_REPO_DIR / "configs" / "mlx_infer.yaml").exists()
    )
    portrait_weights_cached = (
        (FLP_REPO_DIR / "checkpoints" / "liveportrait_mlx" / "warping_module.npz").exists()
        or (HF_HUB_DIR / "models--ivanfioravanti--FasterLivePortrait-MLX-weights").exists()
    )

    ltx2_cached = any(HF_HUB_DIR.glob("models--*LTX-2*")) or any(HF_HUB_DIR.glob("models--*ltx-2*"))
    wan_cached = (WAN_Q4_DIR / "config.json").exists()

    cinematic_models = [
        {
            "id": "wan2.1-1.3b-q4",
            "name": "Wan2.1 1.3B (4-bit MLX)",
            "description": "16GB-safe Text-to-Video at 480p with tiled VAE decoding",
            "supportsI2V": False,
            "supportsT2V": True,
            "ramGbEstimate": "~10-13 GB",
            "diskGbEstimate": "~5 GB",
            "recommendedFor16Gb": True,
            "cached": wan_cached,
        },
        {
            "id": "ltx-2-q4",
            "name": "LTX-2 Distilled (I2V + T2V)",
            "description": "True Image-to-Video & Text-to-Video (tight on 16GB — use 512×320 draft frames)",
            "supportsI2V": True,
            "supportsT2V": True,
            "ramGbEstimate": "~14-16 GB+",
            "diskGbEstimate": "~20-35 GB",
            "recommendedFor16Gb": False,
            "cached": ltx2_cached,
        },
    ]

    tts_installed = (
        VIDEO_VENV_PYTHON.exists()
        and pkgs.get("mlx_audio", False)
        and pkgs.get("misaki", False)
    )
    yt_dlp_installed = VIDEO_VENV_PYTHON.exists() and pkgs.get("yt_dlp", False)
    flux2_t2i_installed = find_binary("mflux-generate-flux2") is not None

    return {
        "ffmpeg": ff,
        "whisper": {
            "installed": VIDEO_VENV_PYTHON.exists() and pkgs.get("mlx_whisper", False),
            "defaultModel": "mlx-community/whisper-large-v3-turbo",
            "cachedModels": list_cached_whisper_models(),
        },
        "portrait": {
            "installed": portrait_installed,
            "weightsCached": portrait_weights_cached,
            "presets": get_available_portrait_presets(),
        },
        "cinematic": {
            "installed": VIDEO_VENV_PYTHON.exists() and pkgs.get("mlx_video", False),
            "models": cinematic_models,
        },
        "ytDlp": {
            "installed": yt_dlp_installed,
        },
        "tts": {
            "installed": tts_installed,
            "engine": "Kokoro-82M MLX",
            "voices": KOKORO_VOICES,
        },
        "bgmPresets": BGM_PRESETS,
        "facelessReady": bool(ff.get("installed") and tts_installed and flux2_t2i_installed),
        "ramGb": ram_gb,
        "diskFreeGb": disk_free_gb,
    }


def check_ollama() -> tuple[bool, list[str]]:
    try:
        req = urllib.request.Request("http://127.0.0.1:11434/api/tags", method="GET")
        with urllib.request.urlopen(req, timeout=1.0) as resp:
            data = json.loads(resp.read().decode("utf-8"))
            models = [m.get("name", "") for m in data.get("models", []) if m.get("name")]
            return True, models
    except Exception:
        return False, []


def unload_ollama_models() -> None:
    """Release any resident Ollama model from unified RAM before running heavy MLX video generation."""
    ok, models = check_ollama()
    if not ok:
        return
    for model in models:
        if ":cloud" in model:
            continue
        try:
            body = json.dumps({"model": model, "keep_alive": 0}).encode("utf-8")
            req = urllib.request.Request(
                "http://127.0.0.1:11434/api/generate",
                data=body,
                headers={"Content-Type": "application/json"},
                method="POST",
            )
            with urllib.request.urlopen(req, timeout=2.0):
                pass
        except Exception:
            pass


ASPECT_RATIO_MAP: dict[str, float] = {
    "1:1": 1.0,
    "4:3": 4.0 / 3.0,
    "16:9": 16.0 / 9.0,
    "3:4": 3.0 / 4.0,
    "9:16": 9.0 / 16.0,
}


def compute_output_dimensions(resolution: int, aspect_ratio: str) -> tuple[int, int] | None:
    """Compute area-matched (width, height) multiples of 32 for an explicit aspect ratio."""
    ratio = ASPECT_RATIO_MAP.get(aspect_ratio)
    if ratio is None or resolution <= 0:
        return None
    target_w = math.sqrt(resolution * resolution * ratio)
    out_w = max(256, round(target_w / 32) * 32)
    out_h = max(256, round((target_w / ratio) / 32) * 32)
    return out_w, out_h


def decode_image_source(source: str, dest_path: Path) -> None:
    if source.startswith("data:") and "," in source:
        _, b64 = source.split(",", 1)
        dest_path.write_bytes(base64.b64decode(b64))
        return

    if source.startswith(("http://", "https://")):
        req = urllib.request.Request(
            source,
            headers={"User-Agent": "Alterx-Local/2.1"},
        )
        with urllib.request.urlopen(req, timeout=30) as resp:
            dest_path.write_bytes(resp.read())
        return

    raise ValueError("Unsupported image source format")


def decode_input_image(payload: dict[str, Any], dest_path: Path) -> None:
    image_data_url = payload.get("imageDataUrl")
    image_url = payload.get("imageUrl")

    if image_data_url and isinstance(image_data_url, str) and "," in image_data_url:
        decode_image_source(image_data_url, dest_path)
        return

    if image_url and isinstance(image_url, str) and image_url.startswith(("http://", "https://")):
        decode_image_source(image_url, dest_path)
        return

    raise ValueError("Missing valid imageDataUrl or imageUrl")


def probe_video_file(video_path: Path) -> dict[str, Any]:
    ffprobe_bin = find_binary("ffprobe")
    if not ffprobe_bin:
        return {"duration": 0.0, "width": 1280, "height": 720, "fps": 30.0, "hasAudio": True}
    proc = subprocess.run(
        [
            ffprobe_bin,
            "-v",
            "error",
            "-print_format",
            "json",
            "-show_format",
            "-show_streams",
            str(video_path),
        ],
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        text=True,
        check=False,
    )
    if proc.returncode != 0 or not proc.stdout.strip():
        return {"duration": 0.0, "width": 1280, "height": 720, "fps": 30.0, "hasAudio": True}

    info = json.loads(proc.stdout)
    streams = info.get("streams", [])
    v_stream = next((s for s in streams if s.get("codec_type") == "video"), None)
    a_stream = next((s for s in streams if s.get("codec_type") == "audio"), None)
    duration = float(info.get("format", {}).get("duration") or 0.0)
    if duration <= 0 and v_stream and v_stream.get("duration"):
        duration = float(v_stream["duration"])

    width = int(v_stream.get("width", 1280)) if v_stream else 1280
    height = int(v_stream.get("height", 720)) if v_stream else 720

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


def extract_video_thumbnail(video_path: Path, thumb_path: Path) -> bool:
    ffmpeg_bin = find_binary("ffmpeg")
    if not ffmpeg_bin:
        return False
    proc = subprocess.run(
        [
            ffmpeg_bin,
            "-y",
            "-ss",
            "0.2",
            "-i",
            str(video_path),
            "-vframes",
            "1",
            "-vf",
            "scale='min(640,iw)':-2",
            "-q:v",
            "3",
            str(thumb_path),
        ],
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        check=False,
    )
    if proc.returncode == 0 and thumb_path.exists():
        return True
    # Retry at t=0 for ultra-short videos
    proc2 = subprocess.run(
        [
            ffmpeg_bin,
            "-y",
            "-i",
            str(video_path),
            "-vframes",
            "1",
            "-vf",
            "scale='min(640,iw)':-2",
            "-q:v",
            "3",
            str(thumb_path),
        ],
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        check=False,
    )
    return proc2.returncode == 0 and thumb_path.exists()


def parse_progress_line(line: str) -> str | None:
    cleaned = re.sub(r"\x1b\[[0-9;]*[a-zA-Z]", "", line).strip()
    if not cleaned:
        return None
    if "NOTE: Redirects are currently not supported" in cleaned:
        return None
    return cleaned


def save_to_gallery(
    job_id: str,
    image_bytes: bytes,
    meta: dict[str, Any],
) -> dict[str, Any]:
    stamp = time.strftime("%Y%m%d-%H%M%S")
    item_id = f"{stamp}_{job_id}"
    img_path = GALLERY_DIR / f"{item_id}.png"
    meta_path = GALLERY_DIR / f"{item_id}.json"

    img_path.write_bytes(image_bytes)
    record = {
        "id": item_id,
        "filename": img_path.name,
        "mediaType": "image",
        "createdAt": int(time.time() * 1000),
        **meta,
    }
    meta_path.write_text(json.dumps(record, indent=2), encoding="utf-8")
    return record


def save_video_to_gallery(
    job_id: str,
    video_src_path: Path,
    meta: dict[str, Any],
) -> dict[str, Any]:
    stamp = time.strftime("%Y%m%d-%H%M%S")
    item_id = f"{stamp}_{job_id}"
    vid_path = GALLERY_DIR / f"{item_id}.mp4"
    thumb_path = GALLERY_DIR / f"{item_id}_thumb.jpg"
    meta_path = GALLERY_DIR / f"{item_id}.json"

    shutil.copy2(video_src_path, vid_path)
    has_thumb = extract_video_thumbnail(vid_path, thumb_path)
    probe = probe_video_file(vid_path)

    record = {
        "id": item_id,
        "filename": vid_path.name,
        "mediaType": "video",
        "duration": probe["duration"],
        "width": probe["width"],
        "height": probe["height"],
        "fps": probe["fps"],
        "createdAt": int(time.time() * 1000),
        **meta,
    }
    meta_path.write_text(json.dumps(record, indent=2), encoding="utf-8")

    record["videoUrl"] = f"http://{HOST}:{PORT}/gallery/{item_id}/video"
    record["thumbUrl"] = (
        f"http://{HOST}:{PORT}/gallery/{item_id}/thumb" if has_thumb else ""
    )
    record["imageUrl"] = record["thumbUrl"] or record["videoUrl"]
    return record


def list_gallery_items(limit: int = 100) -> list[dict[str, Any]]:
    items: list[dict[str, Any]] = []
    if not GALLERY_DIR.exists():
        return items

    for meta_file in sorted(GALLERY_DIR.glob("*.json"), reverse=True):
        try:
            data = json.loads(meta_file.read_text(encoding="utf-8"))
            item_id = str(data.get("id") or meta_file.stem)
            mp4_file = GALLERY_DIR / f"{item_id}.mp4"
            png_file = GALLERY_DIR / f"{item_id}.png"

            if mp4_file.exists():
                thumb_file = GALLERY_DIR / f"{item_id}_thumb.jpg"
                if not thumb_file.exists():
                    extract_video_thumbnail(mp4_file, thumb_file)
                data["id"] = item_id
                data["mediaType"] = "video"
                data["videoUrl"] = f"http://{HOST}:{PORT}/gallery/{item_id}/video"
                data["thumbUrl"] = (
                    f"http://{HOST}:{PORT}/gallery/{item_id}/thumb"
                    if thumb_file.exists()
                    else ""
                )
                data["imageUrl"] = data["thumbUrl"] or data["videoUrl"]
                items.append(data)
            elif png_file.exists():
                data["id"] = item_id
                data["mediaType"] = "image"
                data["imageUrl"] = f"http://{HOST}:{PORT}/gallery/{item_id}/image"
                items.append(data)
            else:
                continue

            if len(items) >= limit:
                break
        except Exception:
            continue
    return items


def delete_gallery_item(item_id: str) -> bool:
    if not SAFE_ID_RE.match(item_id):
        return False
    removed = False
    for suffix in (".png", ".mp4", "_thumb.jpg", ".json"):
        p = GALLERY_DIR / f"{item_id}{suffix}"
        if p.exists():
            try:
                p.unlink()
                removed = True
            except OSError:
                pass
    return removed


def count_gallery_items() -> int:
    if not GALLERY_DIR.exists():
        return 0
    return sum(1 for _ in GALLERY_DIR.glob("*.png")) + sum(
        1 for _ in GALLERY_DIR.glob("*.mp4")
    )


def terminate_process(proc: subprocess.Popen[str]) -> None:
    if proc.poll() is not None:
        return
    try:
        os.killpg(os.getpgid(proc.pid), signal.SIGTERM)
    except Exception:
        try:
            proc.terminate()
        except Exception:
            pass
    try:
        proc.wait(timeout=3)
    except Exception:
        try:
            os.killpg(os.getpgid(proc.pid), signal.SIGKILL)
        except Exception:
            try:
                proc.kill()
            except Exception:
                pass


def update_job_progress(job: dict[str, Any], cleaned: str) -> None:
    if cleaned.startswith("ALTERX_PROGRESS:"):
        try:
            info = json.loads(cleaned.removeprefix("ALTERX_PROGRESS:"))
            if "pct" in info and info["pct"] is not None:
                job["progress"] = int(info["pct"])
            if info.get("stage"):
                job["stage"] = str(info["stage"])
            if info.get("phase"):
                job["phase"] = str(info["phase"])
            if info.get("step") is not None:
                job["step"] = int(info["step"])
            if info.get("total") is not None:
                job["totalSteps"] = int(info["total"])
            if info.get("eta") is not None:
                job["eta"] = str(info["eta"])
            return
        except Exception:
            pass

    lower = cleaned.lower()
    m = TQDM_PROGRESS_RE.search(cleaned)

    if "downloading" in lower or "fetching" in lower:
        job["phase"] = "download"
        if m:
            pct, cur, total, eta = (
                int(m.group(1)),
                int(m.group(2)),
                int(m.group(3)),
                m.group(4).strip(),
            )
            job["progress"] = pct
            job["step"] = cur
            job["totalSteps"] = total
            job["eta"] = None if eta == "?" else eta
            job["stage"] = f"Downloading model weights ({cur}/{total} files) — cached locally forever..."
        else:
            job["stage"] = "First-time model download from Hugging Face (cached locally forever)..."
        return

    if "enhancing" in lower or "rewriting" in lower:
        job["phase"] = "enhancing"
        job["stage"] = "Auto-enhancing prompt with Qwen3-VL..."
        return

    if "verifying" in lower or (
        "verify" in lower and ("pass" in lower or "fail" in lower or "check" in lower)
    ):
        job["phase"] = "verifying"
        job["stage"] = "AI Self-Verify inspecting output quality..."
        return

    if "decoding" in lower or "vae" in lower:
        job["phase"] = "decoding"
        job["progress"] = max(job.get("progress") or 0, 95)
        job["eta"] = "00:05"
        job["stage"] = "Decoding high-resolution output..."
        return

    if m:
        pct, cur, total, eta = (
            int(m.group(1)),
            int(m.group(2)),
            int(m.group(3)),
            m.group(4).strip(),
        )
        job["phase"] = "generating"
        job["progress"] = pct
        job["step"] = cur
        job["totalSteps"] = total
        job["eta"] = None if eta == "?" else eta
        job["stage"] = f"Rendering step {cur}/{total} on Apple Silicon GPU..."
    elif "step" in lower or "%" in cleaned:
        job["stage"] = cleaned[:110]


def run_subprocess_for_job(job_id: str, cmd: list[str], env: dict[str, str] | None = None) -> int:
    proc = subprocess.Popen(
        cmd,
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        text=True,
        bufsize=1,
        start_new_session=True,
        env=env,
    )
    ACTIVE_PROCESSES[job_id] = proc
    assert proc.stdout is not None
    for raw_line in proc.stdout:
        cleaned = parse_progress_line(raw_line)
        if not cleaned:
            continue
        with JOBS_LOCK:
            job = JOBS.get(job_id)
            if not job or job["status"] == "cancelled":
                break
            if not cleaned.startswith("ALTERX_PROGRESS:"):
                job["logs"].append(cleaned)
                if len(job["logs"]) > 60:
                    job["logs"] = job["logs"][-60:]
            update_job_progress(job, cleaned)

    ret = proc.wait()
    ACTIVE_PROCESSES.pop(job_id, None)
    return ret


def run_mflux_job(job_id: str, payload: dict[str, Any]) -> None:
    with GEN_SEMAPHORE:
        with JOBS_LOCK:
            job = JOBS.get(job_id)
            if not job or job["status"] == "cancelled":
                return
            job["status"] = "running"
            job["phase"] = "preparing"
            job["progress"] = 2
            job["stage"] = "Preparing input image..."
            job["startedAt"] = time.time()

        input_path = TMP_DIR / f"{job_id}_in.png"
        output_path = TMP_DIR / f"{job_id}_out.png"
        temp_files: list[Path] = [input_path, output_path]

        try:
            decode_input_image(payload, input_path)

            operation = str(payload.get("operation") or "edit").strip().lower()
            raw_seed = payload.get("seed")
            if raw_seed is not None and str(raw_seed).strip().isdigit():
                seed_val = int(str(raw_seed).strip())
            else:
                seed_val = random.randint(1, 2_147_483_647)

            with JOBS_LOCK:
                job["seed"] = seed_val

            prompt = str(payload.get("prompt") or "").strip()
            display_prompt = str(payload.get("displayPrompt") or "").strip()
            negative_prompt = str(payload.get("negativePrompt") or "").strip()
            style_mode = str(payload.get("styleMode") or "").strip().lower()
            aspect_ratio = str(payload.get("aspectRatio") or "auto").strip().lower()
            lora_path = str(payload.get("loraPath") or "").strip()
            lora_scale = payload.get("loraScale")
            auto_mask = str(payload.get("autoMask") or "").strip()
            mask_data_url = payload.get("maskDataUrl")
            ref_images = payload.get("referenceImages") or []
            if not isinstance(ref_images, list):
                ref_images = []

            model_id = str(payload.get("model") or "flux2-klein-4b")
            resolution = int(payload.get("resolution") or 768)
            strength = payload.get("strength")
            quantize = int(payload.get("quantize") or 4)
            cmd: list[str] = []
            launch_label = ""
            saved_prompt = display_prompt or prompt

            if operation == "upscale":
                binary = find_binary("mflux-upscale-seedvr2")
                if not binary:
                    raise RuntimeError(
                        "'mflux-upscale-seedvr2' not found. Run: uv tool install --python 3.12 --upgrade mflux"
                    )
                scale = str(payload.get("upscaleFactor") or "2x").strip() or "2x"
                softness = max(0.0, min(1.0, float(payload.get("softness") or 0.0)))
                cmd = [
                    binary,
                    "--model",
                    "seedvr2-3b",
                    "--quantize",
                    str(quantize),
                    "--low-ram",
                    "--image-path",
                    str(input_path),
                    "--resolution",
                    scale,
                    "--softness",
                    f"{softness:.2f}",
                    "--seed",
                    str(seed_val),
                    "--output",
                    str(output_path),
                ]
                model_id = "seedvr2-3b"
                saved_prompt = f"Local AI Super-Upscale ({scale})"
                launch_label = f"SeedVR2 3B Super-Resolution ({scale}, {quantize}-bit MLX)"

            elif operation == "cutout":
                binary = find_binary("mflux-generate-fibo-edit")
                if not binary:
                    raise RuntimeError(
                        "'mflux-generate-fibo-edit' not found. Run: uv tool install --python 3.12 --upgrade mflux"
                    )
                steps = int(payload.get("steps") or 8)
                cmd = [
                    binary,
                    "--model",
                    "fibo-edit-rmbg",
                    "--quantize",
                    str(quantize),
                    "--low-ram",
                    "--image-path",
                    str(input_path),
                    "--steps",
                    str(steps),
                    "--seed",
                    str(seed_val),
                    "--output",
                    str(output_path),
                ]
                model_id = "fibo-edit-rmbg"
                saved_prompt = "Local AI Transparent PNG Cutout"
                launch_label = f"FIBO RMBG Cutout ({steps} steps, {quantize}-bit MLX)"

            else:
                if not prompt:
                    raise ValueError("Prompt cannot be empty")
                if model_id not in LOCAL_MODELS:
                    model_id = "flux2-klein-4b"
                spec = LOCAL_MODELS[model_id]
                binary = find_binary(spec["binary"])
                if not binary:
                    raise RuntimeError(
                        f"'{spec['binary']}' not found. Run: uv tool install --python 3.12 --upgrade mflux"
                    )

                effective_prompt = prompt
                if style_mode and style_mode in STYLE_DIRECTIVES:
                    effective_prompt = f"{prompt}. {STYLE_DIRECTIVES[style_mode]}"

                image_paths_args: list[str] = [str(input_path)]
                for idx, ref_src in enumerate(ref_images[:5]):
                    if isinstance(ref_src, str) and ref_src.strip():
                        ref_path = TMP_DIR / f"{job_id}_ref_{idx}.png"
                        decode_image_source(ref_src.strip(), ref_path)
                        temp_files.append(ref_path)
                        image_paths_args.append(str(ref_path))

                is_multi_image = len(image_paths_args) > 1
                out_dims = compute_output_dimensions(resolution, aspect_ratio)

                steps = int(payload.get("steps") or spec["default_steps"])
                cli_model = str(spec["cli_model"])
                family = str(spec["family"])
                cmd = [
                    binary,
                    "--model",
                    cli_model,
                    "--quantize",
                    str(quantize),
                    "--low-ram",
                    "--compute-precision",
                    "float16",
                    "--image-paths",
                    *image_paths_args,
                    "--prompt",
                    effective_prompt,
                    "--steps",
                    str(steps),
                    "--seed",
                    str(seed_val),
                    "--output",
                    str(output_path),
                ]

                effective_negative = negative_prompt
                if family == "qwen" and not effective_negative:
                    effective_negative = DEFAULT_REALISM_NEGATIVE_PROMPT

                if effective_negative and spec.get("supports_negative_prompt"):
                    cmd.extend(["--negative-prompt", effective_negative])

                if lora_path:
                    scale_str = "1.0"
                    if lora_scale is not None:
                        try:
                            scale_str = f"{max(0.1, min(2.0, float(lora_scale))):.2f}"
                        except (TypeError, ValueError):
                            pass
                    cmd.extend(["--lora", lora_path, scale_str])

                if family == "flux2":
                    cmd.append("--small-decoder")
                    if out_dims:
                        cmd.extend(["--width", str(out_dims[0]), "--height", str(out_dims[1])])
                    elif resolution:
                        cmd.extend(["--width", str(resolution), "--height", str(resolution)])
                elif family == "flux3":
                    if out_dims:
                        cmd.extend(["--width", str(out_dims[0]), "--height", str(out_dims[1])])
                    elif resolution:
                        cmd.extend(["--width", str(resolution), "--height", str(resolution)])
                else:
                    # Qwen 2.1 Base (full CFG) & Qwen 2.1 Turbo
                    cmd.extend(["--output-resolution", str(resolution)])
                    if out_dims:
                        cmd.extend(["--width", str(out_dims[0]), "--height", str(out_dims[1])])
                    if family == "qwen":
                        cmd.extend(["--guidance", "3.0", "--use-step-cache"])

                    if mask_data_url and isinstance(mask_data_url, str) and "," in mask_data_url:
                        mask_path = TMP_DIR / f"{job_id}_mask.png"
                        decode_image_source(mask_data_url, mask_path)
                        temp_files.append(mask_path)
                        cmd.extend(["--mask-image", str(mask_path)])
                    elif auto_mask and not is_multi_image:
                        cmd.extend(["--auto-mask", auto_mask])

                    if strength is not None:
                        try:
                            s_val = max(0.1, min(1.0, float(strength)))
                            if s_val < 0.99:
                                cmd.extend(["--strength", f"{s_val:.2f}"])
                        except (TypeError, ValueError):
                            pass
                    # Skip Qwen3-VL prompt rewriter for multi-photo jobs: its single-image
                    # template strips <image1>/<image2> tags and locks Pose/Background to Photo 1.
                    if payload.get("enhancePrompt") and not is_multi_image:
                        cmd.append("--enhance-prompt")
                    if payload.get("verify") and not is_multi_image:
                        cmd.append("--verify")

                photo_note = f" · {len(image_paths_args)} photos" if is_multi_image else ""
                dims_note = f", {out_dims[0]}×{out_dims[1]}" if out_dims else ""
                launch_label = f"{spec['name']}{photo_note} ({steps} steps{dims_note}, seed {seed_val}, {quantize}-bit MLX)"

            with JOBS_LOCK:
                job["stage"] = f"Running {launch_label}..."
                job["logs"].append(f"Launching {launch_label}...")

            ret = run_subprocess_for_job(job_id, cmd)

            with JOBS_LOCK:
                if job["status"] == "cancelled":
                    return

            if ret != 0 or not output_path.exists():
                with JOBS_LOCK:
                    tail = " | ".join(job["logs"][-6:])
                lower_tail = tail.lower()
                if (
                    operation == "edit"
                    and model_id in LOCAL_MODELS
                    and LOCAL_MODELS[model_id].get("gated")
                    and any(
                        tok in lower_tail
                        for tok in (
                            "401",
                            "403",
                            "gated",
                            "authorized",
                            "access to model",
                            "token",
                            "repository not found",
                        )
                    )
                ):
                    repo = LOCAL_MODELS[model_id]["hf_repo"]
                    raise RuntimeError(
                        f"{LOCAL_MODELS[model_id]['name']} requires a free Hugging Face license click (no credit card): "
                        f"1) Click Agree at https://huggingface.co/{repo}  "
                        f"2) Run 'hf auth login' in Terminal once, then retry. "
                        f"(Or use Qwen 2.1 Base — zero login needed!)"
                    )
                raise RuntimeError(f"mflux exited with code {ret}. {tail}")

            out_bytes = output_path.read_bytes()
            data_url = "data:image/png;base64," + base64.b64encode(out_bytes).decode("ascii")
            finished_at = time.time()
            elapsed = round(finished_at - (job.get("startedAt") or finished_at), 1)

            gallery_item = save_to_gallery(
                job_id,
                out_bytes,
                {
                    "prompt": saved_prompt,
                    "negativePrompt": negative_prompt,
                    "model": model_id,
                    "operation": operation,
                    "seed": seed_val,
                    "strength": strength if strength is not None else 1.0,
                    "resolution": resolution,
                    "aspectRatio": aspect_ratio,
                    "styleMode": style_mode,
                    "loraPath": lora_path,
                    "autoMask": auto_mask,
                    "hadBrushMask": bool(mask_data_url),
                    "referenceCount": len(ref_images[:5]),
                    "elapsed": elapsed,
                },
            )
            gallery_item["imageUrl"] = f"http://{HOST}:{PORT}/gallery/{gallery_item['id']}/image"

            with JOBS_LOCK:
                job["status"] = "done"
                job["phase"] = "done"
                job["progress"] = 100
                job["eta"] = "00:00"
                job["stage"] = "Complete"
                job["imageDataUrl"] = data_url
                job["galleryItem"] = gallery_item
                job["finishedAt"] = finished_at

        except Exception as exc:
            ACTIVE_PROCESSES.pop(job_id, None)
            with JOBS_LOCK:
                if job_id in JOBS and JOBS[job_id]["status"] != "cancelled":
                    JOBS[job_id]["status"] = "error"
                    JOBS[job_id]["phase"] = "error"
                    JOBS[job_id]["error"] = str(exc)
                    JOBS[job_id]["finishedAt"] = time.time()
        finally:
            for p in temp_files:
                try:
                    if p.exists():
                        p.unlink()
                except OSError:
                    pass


def resolve_temp_video_path(video_id: str) -> Path | None:
    if not SAFE_ID_RE.match(video_id):
        return None
    for p in UPLOADED_VIDEOS_DIR.glob(f"{video_id}.*"):
        if p.is_file():
            return p
    return None


def resolve_temp_audio_path(audio_id: str) -> Path | None:
    if not audio_id or not SAFE_ID_RE.match(audio_id):
        return None
    for p in UPLOADED_AUDIO_DIR.glob(f"{audio_id}.*"):
        if p.is_file():
            return p
    return None


def run_transcribe_job(job_id: str, payload: dict[str, Any]) -> None:
    with GEN_SEMAPHORE:
        with JOBS_LOCK:
            job = JOBS.get(job_id)
            if not job or job["status"] == "cancelled":
                return
            job["status"] = "running"
            job["phase"] = "transcribing"
            job["progress"] = 5
            job["stage"] = "Starting mlx-whisper transcription..."
            job["startedAt"] = time.time()

        out_json = TMP_DIR / f"{job_id}_transcript.json"
        try:
            if not VIDEO_VENV_PYTHON.exists():
                raise RuntimeError("Local video Python environment (.venv-video) not installed.")
            video_id = str(payload.get("videoId") or "").strip()
            video_path = resolve_temp_video_path(video_id)
            if not video_path:
                raise ValueError("Uploaded video not found. Please re-upload the clip.")

            model = str(payload.get("model") or "mlx-community/whisper-large-v3-turbo").strip()
            ffmpeg_bin = find_binary("ffmpeg") or "ffmpeg"
            ffprobe_bin = find_binary("ffprobe") or "ffprobe"

            cmd = [
                str(VIDEO_VENV_PYTHON),
                str(WORKERS_DIR / "clipper.py"),
                "transcribe",
                "--input",
                str(video_path),
                "--out-json",
                str(out_json),
                "--model",
                model,
                "--ffmpeg",
                ffmpeg_bin,
                "--ffprobe",
                ffprobe_bin,
            ]
            ret = run_subprocess_for_job(job_id, cmd)
            with JOBS_LOCK:
                if job["status"] == "cancelled":
                    return
            if ret != 0 or not out_json.exists():
                with JOBS_LOCK:
                    tail = " | ".join(job["logs"][-5:])
                raise RuntimeError(f"mlx-whisper failed (exit {ret}). {tail}")

            transcript = json.loads(out_json.read_text(encoding="utf-8"))
            with JOBS_LOCK:
                job["status"] = "done"
                job["phase"] = "done"
                job["progress"] = 100
                job["eta"] = "00:00"
                job["stage"] = "Transcript ready"
                job["transcript"] = transcript
                job["finishedAt"] = time.time()
        except Exception as exc:
            ACTIVE_PROCESSES.pop(job_id, None)
            with JOBS_LOCK:
                if job_id in JOBS and JOBS[job_id]["status"] != "cancelled":
                    JOBS[job_id]["status"] = "error"
                    JOBS[job_id]["phase"] = "error"
                    JOBS[job_id]["error"] = str(exc)
                    JOBS[job_id]["finishedAt"] = time.time()
        finally:
            try:
                if out_json.exists():
                    out_json.unlink()
            except OSError:
                pass


def run_clip_render_job(job_id: str, payload: dict[str, Any]) -> None:
    with JOBS_LOCK:
        job = JOBS.get(job_id)
        if not job or job["status"] == "cancelled":
            return
        job["status"] = "running"
        job["phase"] = "rendering"
        job["progress"] = 5
        job["stage"] = "Preparing Shorts/Reels FFmpeg pipeline..."
        job["startedAt"] = time.time()

    cfg_path = TMP_DIR / f"{job_id}_clip_cfg.json"
    out_mp4 = TMP_DIR / f"{job_id}_clip.mp4"
    try:
        video_id = str(payload.get("videoId") or "").strip()
        video_path = resolve_temp_video_path(video_id)
        if not video_path:
            raise ValueError("Uploaded video not found. Please re-upload the clip.")

        ffmpeg_bin = find_binary("ffmpeg")
        ffprobe_bin = find_binary("ffprobe")
        if not ffmpeg_bin or not ffprobe_bin:
            raise RuntimeError("ffmpeg / ffprobe not installed on Mac.")
        py_bin = str(VIDEO_VENV_PYTHON) if VIDEO_VENV_PYTHON.exists() else (find_binary("python3") or "python3")

        bgm_audio_id = str(payload.get("bgmAudioId") or "").strip()
        bgm_custom_path = resolve_temp_audio_path(bgm_audio_id) if bgm_audio_id else None

        worker_cfg = {
            "inputPath": str(video_path),
            "outputPath": str(out_mp4),
            "startTime": float(payload.get("startTime") or 0.0),
            "endTime": float(payload.get("endTime") or 0.0),
            "aspectRatio": str(payload.get("aspectRatio") or "9:16"),
            "cropMode": str(payload.get("cropMode") or "smart_face"),
            "trimSilence": bool(payload.get("trimSilence", False)),
            "silenceDb": float(payload.get("silenceDb", -34.0)),
            "minSilenceDuration": float(payload.get("minSilenceDuration", 0.55)),
            "captionPreset": str(payload.get("captionPreset") or "hormozi"),
            "captionFontSize": float(payload.get("captionFontSize", 1.0)),
            "captionPosition": str(payload.get("captionPosition") or ""),
            "hookBanner": str(payload.get("hookBanner") or ""),
            "hookDuration": float(payload.get("hookDuration", 3.5)),
            "showProgressBar": bool(payload.get("showProgressBar", False)),
            "watermarkText": str(payload.get("watermarkText") or ""),
            "audioPolish": bool(payload.get("audioPolish", False)),
            "bgmPreset": str(payload.get("bgmPreset") or "none"),
            "bgmCustomPath": str(bgm_custom_path) if bgm_custom_path else "",
            "bgmVolume": float(payload.get("bgmVolume", 0.18)),
            "bgmAutoDuck": bool(payload.get("bgmAutoDuck", True)),
            "segments": payload.get("segments") or [],
        }
        cfg_path.write_text(json.dumps(worker_cfg), encoding="utf-8")

        cmd = [
            py_bin,
            str(WORKERS_DIR / "clipper.py"),
            "render-clip",
            "--config-json",
            str(cfg_path),
            "--ffmpeg",
            ffmpeg_bin,
            "--ffprobe",
            ffprobe_bin,
        ]
        ret = run_subprocess_for_job(job_id, cmd)
        with JOBS_LOCK:
            if job["status"] == "cancelled":
                return
        if ret != 0 or not out_mp4.exists():
            with JOBS_LOCK:
                tail = " | ".join(job["logs"][-5:])
            raise RuntimeError(f"Clip render failed (exit {ret}). {tail}")

        finished_at = time.time()
        elapsed = round(finished_at - (job.get("startedAt") or finished_at), 1)
        title = str(payload.get("title") or "").strip() or f"Shorts Clip ({worker_cfg['aspectRatio']})"
        gallery_item = save_video_to_gallery(
            job_id,
            out_mp4,
            {
                "prompt": title,
                "model": f"ffmpeg-{worker_cfg['captionPreset']}",
                "operation": "video_clip",
                "elapsed": elapsed,
            },
        )
        with JOBS_LOCK:
            job["status"] = "done"
            job["phase"] = "done"
            job["progress"] = 100
            job["eta"] = "00:00"
            job["stage"] = "Clip exported"
            job["videoUrl"] = gallery_item["videoUrl"]
            job["thumbUrl"] = gallery_item["thumbUrl"]
            job["duration"] = gallery_item.get("duration")
            job["width"] = gallery_item.get("width")
            job["height"] = gallery_item.get("height")
            job["galleryItem"] = gallery_item
            job["finishedAt"] = finished_at
    except Exception as exc:
        ACTIVE_PROCESSES.pop(job_id, None)
        with JOBS_LOCK:
            if job_id in JOBS and JOBS[job_id]["status"] != "cancelled":
                JOBS[job_id]["status"] = "error"
                JOBS[job_id]["phase"] = "error"
                JOBS[job_id]["error"] = str(exc)
                JOBS[job_id]["finishedAt"] = time.time()
    finally:
        for p in (cfg_path, out_mp4):
            try:
                if p.exists():
                    p.unlink()
            except OSError:
                pass


def run_camera_animate_job(job_id: str, payload: dict[str, Any]) -> None:
    with JOBS_LOCK:
        job = JOBS.get(job_id)
        if not job or job["status"] == "cancelled":
            return
        job["status"] = "running"
        job["phase"] = "rendering"
        job["progress"] = 10
        job["stage"] = "Preparing photo for 2.5D camera motion..."
        job["startedAt"] = time.time()

    src_img = TMP_DIR / f"{job_id}_cam_in.png"
    out_mp4 = TMP_DIR / f"{job_id}_cam_out.mp4"
    try:
        decode_input_image(payload, src_img)
        ffmpeg_bin = find_binary("ffmpeg")
        if not ffmpeg_bin:
            raise RuntimeError("ffmpeg not found on Mac.")
        py_bin = str(VIDEO_VENV_PYTHON) if VIDEO_VENV_PYTHON.exists() else (find_binary("python3") or "python3")

        preset = str(payload.get("motionPreset") or "dolly_in")
        duration = float(payload.get("durationSeconds") or 4.0)
        aspect = str(payload.get("aspectRatio") or "9:16")

        cmd = [
            py_bin,
            str(WORKERS_DIR / "clipper.py"),
            "camera-animate",
            "--input",
            str(src_img),
            "--output",
            str(out_mp4),
            "--preset",
            preset,
            "--duration",
            f"{duration:.1f}",
            "--aspect",
            aspect,
            "--ffmpeg",
            ffmpeg_bin,
        ]
        ret = run_subprocess_for_job(job_id, cmd)
        with JOBS_LOCK:
            if job["status"] == "cancelled":
                return
        if ret != 0 or not out_mp4.exists():
            with JOBS_LOCK:
                tail = " | ".join(job["logs"][-5:])
            raise RuntimeError(f"2.5D camera animation failed (exit {ret}). {tail}")

        finished_at = time.time()
        elapsed = round(finished_at - (job.get("startedAt") or finished_at), 1)
        label = str(payload.get("label") or f"2.5D Camera Motion ({preset.replace('_', ' ')})")
        gallery_item = save_video_to_gallery(
            job_id,
            out_mp4,
            {
                "prompt": label,
                "model": "ffmpeg-2.5d",
                "operation": "animate_camera",
                "elapsed": elapsed,
            },
        )
        with JOBS_LOCK:
            job["status"] = "done"
            job["phase"] = "done"
            job["progress"] = 100
            job["eta"] = "00:00"
            job["stage"] = "Animation complete"
            job["videoUrl"] = gallery_item["videoUrl"]
            job["thumbUrl"] = gallery_item["thumbUrl"]
            job["duration"] = gallery_item.get("duration")
            job["width"] = gallery_item.get("width")
            job["height"] = gallery_item.get("height")
            job["galleryItem"] = gallery_item
            job["finishedAt"] = finished_at
    except Exception as exc:
        ACTIVE_PROCESSES.pop(job_id, None)
        with JOBS_LOCK:
            if job_id in JOBS and JOBS[job_id]["status"] != "cancelled":
                JOBS[job_id]["status"] = "error"
                JOBS[job_id]["phase"] = "error"
                JOBS[job_id]["error"] = str(exc)
                JOBS[job_id]["finishedAt"] = time.time()
    finally:
        for p in (src_img, out_mp4):
            try:
                if p.exists():
                    p.unlink()
            except OSError:
                pass


def run_portrait_animate_job(job_id: str, payload: dict[str, Any]) -> None:
    with GEN_SEMAPHORE:
        with JOBS_LOCK:
            job = JOBS.get(job_id)
            if not job or job["status"] == "cancelled":
                return
            job["status"] = "running"
            job["phase"] = "preparing"
            job["progress"] = 3
            job["stage"] = "Preparing FasterLivePortrait-MLX..."
            job["startedAt"] = time.time()

        src_img = TMP_DIR / f"{job_id}_flp_in.png"
        out_mp4 = TMP_DIR / f"{job_id}_flp_out.mp4"
        try:
            if not VIDEO_VENV_PYTHON.exists() or not FLP_REPO_DIR.exists():
                raise RuntimeError("FasterLivePortrait-MLX is not installed yet.")

            decode_input_image(payload, src_img)
            driving_video_id = str(payload.get("drivingVideoId") or "").strip()
            driving_preset_id = str(payload.get("drivingPresetId") or "natural-smile").strip()

            driving_path: Path | None = None
            preset_label = "Custom Driving Video"
            if driving_video_id:
                driving_path = resolve_temp_video_path(driving_video_id)
                if not driving_path:
                    raise ValueError("Uploaded driving video not found.")
            else:
                preset = next(
                    (p for p in PORTRAIT_DRIVING_PRESETS if p["id"] == driving_preset_id),
                    PORTRAIT_DRIVING_PRESETS[0],
                )
                preset_label = preset["name"]
                candidate = FLP_REPO_DIR / "assets" / "examples" / "driving" / preset["filename"]
                if candidate.exists():
                    driving_path = candidate
                else:
                    raise RuntimeError(f"Driving preset file missing: {candidate.name}")

            profile = str(payload.get("profile") or "speed")
            if profile not in ("speed", "quality", "turbo"):
                profile = "speed"
            paste_back = bool(payload.get("pasteBack", True))
            ffmpeg_bin = find_binary("ffmpeg") or "ffmpeg"
            ffprobe_bin = find_binary("ffprobe") or "ffprobe"

            cmd = [
                str(VIDEO_VENV_PYTHON),
                str(WORKERS_DIR / "portrait.py"),
                "--repo-dir",
                str(FLP_REPO_DIR),
                "--src-image",
                str(src_img),
                "--dri-video",
                str(driving_path),
                "--output",
                str(out_mp4),
                "--profile",
                profile,
                "--paste-back" if paste_back else "--no-paste-back",
                "--ffmpeg",
                ffmpeg_bin,
                "--ffprobe",
                ffprobe_bin,
            ]
            ret = run_subprocess_for_job(job_id, cmd)
            with JOBS_LOCK:
                if job["status"] == "cancelled":
                    return
            if ret != 0 or not out_mp4.exists():
                with JOBS_LOCK:
                    tail = " | ".join(job["logs"][-5:])
                raise RuntimeError(f"FasterLivePortrait-MLX failed (exit {ret}). {tail}")

            finished_at = time.time()
            elapsed = round(finished_at - (job.get("startedAt") or finished_at), 1)
            label = str(payload.get("label") or f"Portrait Motion — {preset_label}")
            gallery_item = save_video_to_gallery(
                job_id,
                out_mp4,
                {
                    "prompt": label,
                    "model": f"fasterliveportrait-mlx-{profile}",
                    "operation": "animate_portrait",
                    "elapsed": elapsed,
                },
            )
            with JOBS_LOCK:
                job["status"] = "done"
                job["phase"] = "done"
                job["progress"] = 100
                job["eta"] = "00:00"
                job["stage"] = "Portrait animation complete"
                job["videoUrl"] = gallery_item["videoUrl"]
                job["thumbUrl"] = gallery_item["thumbUrl"]
                job["duration"] = gallery_item.get("duration")
                job["width"] = gallery_item.get("width")
                job["height"] = gallery_item.get("height")
                job["galleryItem"] = gallery_item
                job["finishedAt"] = finished_at
        except Exception as exc:
            ACTIVE_PROCESSES.pop(job_id, None)
            with JOBS_LOCK:
                if job_id in JOBS and JOBS[job_id]["status"] != "cancelled":
                    JOBS[job_id]["status"] = "error"
                    JOBS[job_id]["phase"] = "error"
                    JOBS[job_id]["error"] = str(exc)
                    JOBS[job_id]["finishedAt"] = time.time()
        finally:
            for p in (src_img, out_mp4):
                try:
                    if p.exists():
                        p.unlink()
                except OSError:
                    pass


def run_cinematic_video_job(job_id: str, payload: dict[str, Any]) -> None:
    with GEN_SEMAPHORE:
        with JOBS_LOCK:
            job = JOBS.get(job_id)
            if not job or job["status"] == "cancelled":
                return
            job["status"] = "running"
            job["phase"] = "preparing"
            job["progress"] = 2
            job["stage"] = "Releasing background RAM & starting mlx-video..."
            job["startedAt"] = time.time()

        src_img: Path | None = None
        out_mp4 = TMP_DIR / f"{job_id}_vidgen.mp4"
        try:
            if not VIDEO_VENV_PYTHON.exists():
                raise RuntimeError("mlx-video environment (.venv-video) not installed.")

            # Free resident Ollama RAM so 16GB unified memory has maximum headroom
            unload_ollama_models()

            model = str(payload.get("model") or "wan2.1-1.3b-q4").strip()
            if model not in ("wan2.1-1.3b-q4", "ltx-2-q4"):
                model = "wan2.1-1.3b-q4"

            prompt = str(payload.get("prompt") or "").strip()
            if not prompt:
                raise ValueError("Prompt cannot be empty")
            negative_prompt = str(payload.get("negativePrompt") or "").strip()

            raw_seed = payload.get("seed")
            if raw_seed is not None and str(raw_seed).strip().isdigit():
                seed_val = int(str(raw_seed).strip())
            else:
                seed_val = random.randint(1, 2_147_483_647)
            with JOBS_LOCK:
                job["seed"] = seed_val

            width = int(payload.get("width") or (640 if model == "wan2.1-1.3b-q4" else 512))
            height = int(payload.get("height") or (384 if model == "wan2.1-1.3b-q4" else 320))
            num_frames = int(payload.get("numFrames") or 33)
            steps = int(payload.get("steps") or 20)

            if payload.get("imageDataUrl") or payload.get("imageUrl"):
                src_img = TMP_DIR / f"{job_id}_vidgen_in.png"
                decode_input_image(payload, src_img)

            ffmpeg_bin = find_binary("ffmpeg") or "ffmpeg"
            cmd = [
                str(VIDEO_VENV_PYTHON),
                str(WORKERS_DIR / "video_gen.py"),
                "--model",
                model,
                "--prompt",
                prompt,
                "--width",
                str(width),
                "--height",
                str(height),
                "--num-frames",
                str(num_frames),
                "--steps",
                str(steps),
                "--seed",
                str(seed_val),
                "--output",
                str(out_mp4),
                "--ffmpeg",
                ffmpeg_bin,
            ]
            if negative_prompt:
                cmd.extend(["--negative-prompt", negative_prompt])
            if src_img and src_img.exists():
                cmd.extend(["--image", str(src_img)])

            ret = run_subprocess_for_job(job_id, cmd)
            with JOBS_LOCK:
                if job["status"] == "cancelled":
                    return
            if ret != 0 or not out_mp4.exists():
                with JOBS_LOCK:
                    tail = " | ".join(job["logs"][-5:])
                raise RuntimeError(f"mlx-video exited with code {ret}. {tail}")

            finished_at = time.time()
            elapsed = round(finished_at - (job.get("startedAt") or finished_at), 1)
            gallery_item = save_video_to_gallery(
                job_id,
                out_mp4,
                {
                    "prompt": prompt,
                    "negativePrompt": negative_prompt,
                    "model": model,
                    "operation": "video_generate",
                    "seed": seed_val,
                    "elapsed": elapsed,
                },
            )
            with JOBS_LOCK:
                job["status"] = "done"
                job["phase"] = "done"
                job["progress"] = 100
                job["eta"] = "00:00"
                job["stage"] = "Cinematic video ready"
                job["videoUrl"] = gallery_item["videoUrl"]
                job["thumbUrl"] = gallery_item["thumbUrl"]
                job["duration"] = gallery_item.get("duration")
                job["width"] = gallery_item.get("width")
                job["height"] = gallery_item.get("height")
                job["galleryItem"] = gallery_item
                job["finishedAt"] = finished_at
        except Exception as exc:
            ACTIVE_PROCESSES.pop(job_id, None)
            with JOBS_LOCK:
                if job_id in JOBS and JOBS[job_id]["status"] != "cancelled":
                    JOBS[job_id]["status"] = "error"
                    JOBS[job_id]["phase"] = "error"
                    JOBS[job_id]["error"] = str(exc)
                    JOBS[job_id]["finishedAt"] = time.time()
        finally:
            for p in ([src_img] if src_img else []) + [out_mp4]:
                try:
                    if p.exists():
                        p.unlink()
                except OSError:
                    pass


def run_download_url_job(job_id: str, payload: dict[str, Any]) -> None:
    with JOBS_LOCK:
        job = JOBS.get(job_id)
        if not job or job["status"] == "cancelled":
            return
        job["status"] = "running"
        job["phase"] = "download"
        job["progress"] = 4
        job["stage"] = "Starting yt-dlp download..."
        job["startedAt"] = time.time()

    meta_json = TMP_DIR / f"{job_id}_ytdl_meta.json"
    try:
        if not VIDEO_VENV_PYTHON.exists():
            raise RuntimeError("Local video Python environment (.venv-video) not installed.")
        url = str(payload.get("url") or "").strip()
        if not url.startswith(("http://", "https://")):
            raise ValueError("Please paste a valid http:// or https:// video link.")

        video_id = uuid.uuid4().hex[:12]
        ffmpeg_bin = find_binary("ffmpeg") or "ffmpeg"
        ffprobe_bin = find_binary("ffprobe") or "ffprobe"
        cmd = [
            str(VIDEO_VENV_PYTHON),
            str(WORKERS_DIR / "clipper.py"),
            "download-url",
            "--url",
            url,
            "--output-dir",
            str(UPLOADED_VIDEOS_DIR),
            "--video-id",
            video_id,
            "--out-json",
            str(meta_json),
            "--ffmpeg",
            ffmpeg_bin,
            "--ffprobe",
            ffprobe_bin,
        ]
        ret = run_subprocess_for_job(job_id, cmd)
        with JOBS_LOCK:
            if job["status"] == "cancelled":
                return
        if ret != 0 or not meta_json.exists():
            with JOBS_LOCK:
                tail = " | ".join(job["logs"][-5:])
            raise RuntimeError(f"Could not download link with yt-dlp (exit {ret}). {tail}")

        meta = json.loads(meta_json.read_text(encoding="utf-8"))
        meta["previewUrl"] = f"http://{HOST}:{PORT}/video/temp/{video_id}"
        with JOBS_LOCK:
            job["status"] = "done"
            job["phase"] = "done"
            job["progress"] = 100
            job["eta"] = "00:00"
            job["stage"] = "Video downloaded"
            job["videoMeta"] = meta
            job["finishedAt"] = time.time()
    except Exception as exc:
        ACTIVE_PROCESSES.pop(job_id, None)
        with JOBS_LOCK:
            if job_id in JOBS and JOBS[job_id]["status"] != "cancelled":
                JOBS[job_id]["status"] = "error"
                JOBS[job_id]["phase"] = "error"
                JOBS[job_id]["error"] = str(exc)
                JOBS[job_id]["finishedAt"] = time.time()
    finally:
        try:
            if meta_json.exists():
                meta_json.unlink()
        except OSError:
            pass


def run_batch_clip_render_job(job_id: str, payload: dict[str, Any]) -> None:
    with JOBS_LOCK:
        job = JOBS.get(job_id)
        if not job or job["status"] == "cancelled":
            return
        job["status"] = "running"
        job["phase"] = "rendering"
        job["progress"] = 2
        job["stage"] = "Starting batch highlight export..."
        job["startedAt"] = time.time()

    try:
        video_id = str(payload.get("videoId") or "").strip()
        video_path = resolve_temp_video_path(video_id)
        if not video_path:
            raise ValueError("Uploaded video not found. Please re-upload the clip.")

        clips = payload.get("clips") or []
        if not isinstance(clips, list) or not clips:
            raise ValueError("No clips provided for batch rendering.")

        ffmpeg_bin = find_binary("ffmpeg")
        ffprobe_bin = find_binary("ffprobe")
        if not ffmpeg_bin or not ffprobe_bin:
            raise RuntimeError("ffmpeg / ffprobe not installed on Mac.")
        py_bin = str(VIDEO_VENV_PYTHON) if VIDEO_VENV_PYTHON.exists() else (find_binary("python3") or "python3")

        bgm_audio_id = str(payload.get("bgmAudioId") or "").strip()
        bgm_custom_path = resolve_temp_audio_path(bgm_audio_id) if bgm_audio_id else None

        results: list[dict[str, Any]] = []
        total_clips = len(clips)

        for idx, clip in enumerate(clips):
            with JOBS_LOCK:
                if job["status"] == "cancelled":
                    return
                clip_title = str(clip.get("title") or f"Highlight #{idx + 1}").strip()
                job["step"] = idx + 1
                job["totalSteps"] = total_clips
                job["progress"] = int(round((idx / total_clips) * 96)) + 2
                job["stage"] = f"Rendering clip {idx + 1}/{total_clips}: {clip_title}..."

            cfg_path = TMP_DIR / f"{job_id}_batch_{idx}_cfg.json"
            out_mp4 = TMP_DIR / f"{job_id}_batch_{idx}.mp4"
            try:
                hook_text = str(clip.get("hookBanner") or payload.get("hookBanner") or "").strip()
                if payload.get("autoHookFromTitle") and not hook_text:
                    hook_text = clip_title

                worker_cfg = {
                    "inputPath": str(video_path),
                    "outputPath": str(out_mp4),
                    "startTime": float(clip.get("start") or 0.0),
                    "endTime": float(clip.get("end") or 0.0),
                    "aspectRatio": str(payload.get("aspectRatio") or "9:16"),
                    "cropMode": str(payload.get("cropMode") or "smart_face"),
                    "trimSilence": bool(payload.get("trimSilence", False)),
                    "silenceDb": float(payload.get("silenceDb", -34.0)),
                    "minSilenceDuration": float(payload.get("minSilenceDuration", 0.55)),
                    "captionPreset": str(payload.get("captionPreset") or "hormozi"),
                    "captionFontSize": float(payload.get("captionFontSize", 1.0)),
                    "captionPosition": str(payload.get("captionPosition") or ""),
                    "hookBanner": hook_text,
                    "hookDuration": float(payload.get("hookDuration", 3.5)),
                    "showProgressBar": bool(payload.get("showProgressBar", False)),
                    "watermarkText": str(payload.get("watermarkText") or ""),
                    "audioPolish": bool(payload.get("audioPolish", False)),
                    "bgmPreset": str(payload.get("bgmPreset") or "none"),
                    "bgmCustomPath": str(bgm_custom_path) if bgm_custom_path else "",
                    "bgmVolume": float(payload.get("bgmVolume", 0.18)),
                    "bgmAutoDuck": bool(payload.get("bgmAutoDuck", True)),
                    "segments": payload.get("segments") or [],
                }
                cfg_path.write_text(json.dumps(worker_cfg), encoding="utf-8")

                cmd = [
                    py_bin,
                    str(WORKERS_DIR / "clipper.py"),
                    "render-clip",
                    "--config-json",
                    str(cfg_path),
                    "--ffmpeg",
                    ffmpeg_bin,
                    "--ffprobe",
                    ffprobe_bin,
                ]
                t0 = time.time()
                ret = run_subprocess_for_job(job_id, cmd)
                with JOBS_LOCK:
                    if job["status"] == "cancelled":
                        return
                if ret != 0 or not out_mp4.exists():
                    with JOBS_LOCK:
                        tail = " | ".join(job["logs"][-4:])
                    raise RuntimeError(f"Batch clip {idx + 1} failed (exit {ret}). {tail}")

                gallery_item = save_video_to_gallery(
                    f"{job_id}_c{idx + 1}",
                    out_mp4,
                    {
                        "prompt": clip_title,
                        "model": f"ffmpeg-{worker_cfg['captionPreset']}",
                        "operation": "video_clip",
                        "elapsed": round(time.time() - t0, 1),
                    },
                )
                results.append(gallery_item)
                with JOBS_LOCK:
                    job["batchResults"] = list(results)
            finally:
                for p in (cfg_path, out_mp4):
                    try:
                        if p.exists():
                            p.unlink()
                    except OSError:
                        pass

        finished_at = time.time()
        with JOBS_LOCK:
            job["status"] = "done"
            job["phase"] = "done"
            job["progress"] = 100
            job["eta"] = "00:00"
            job["stage"] = f"Rendered all {len(results)} Shorts clips!"
            job["batchResults"] = results
            if results:
                job["videoUrl"] = results[0]["videoUrl"]
                job["thumbUrl"] = results[0]["thumbUrl"]
                job["galleryItem"] = results[0]
            job["finishedAt"] = finished_at
    except Exception as exc:
        ACTIVE_PROCESSES.pop(job_id, None)
        with JOBS_LOCK:
            if job_id in JOBS and JOBS[job_id]["status"] != "cancelled":
                JOBS[job_id]["status"] = "error"
                JOBS[job_id]["phase"] = "error"
                JOBS[job_id]["error"] = str(exc)
                JOBS[job_id]["finishedAt"] = time.time()


def run_faceless_short_job(job_id: str, payload: dict[str, Any]) -> None:
    with GEN_SEMAPHORE:
        with JOBS_LOCK:
            job = JOBS.get(job_id)
            if not job or job["status"] == "cancelled":
                return
            job["status"] = "running"
            job["phase"] = "preparing"
            job["progress"] = 2
            job["stage"] = "Freeing background RAM & launching Faceless Shorts pipeline..."
            job["startedAt"] = time.time()

        cfg_path = TMP_DIR / f"{job_id}_faceless_cfg.json"
        out_mp4 = TMP_DIR / f"{job_id}_faceless.mp4"
        transcript_out = TMP_DIR / f"{job_id}_faceless_transcript.json"
        try:
            if not VIDEO_VENV_PYTHON.exists():
                raise RuntimeError("Local video Python environment (.venv-video) not installed.")

            # Immediately evict any Ollama model from unified RAM before Kokoro + FLUX.2
            unload_ollama_models()

            ffmpeg_bin = find_binary("ffmpeg")
            ffprobe_bin = find_binary("ffprobe")
            mflux_bin = find_binary("mflux-generate-flux2") or ""
            if not ffmpeg_bin or not ffprobe_bin:
                raise RuntimeError("ffmpeg / ffprobe not installed on Mac.")

            bgm_audio_id = str(payload.get("bgmAudioId") or "").strip()
            bgm_custom_path = resolve_temp_audio_path(bgm_audio_id) if bgm_audio_id else None

            raw_seed = payload.get("seed")
            seed_val = (
                int(str(raw_seed).strip())
                if raw_seed is not None and str(raw_seed).strip().isdigit()
                else random.randint(1000, 9_999_999)
            )
            with JOBS_LOCK:
                job["seed"] = seed_val

            worker_cfg = {
                "outputPath": str(out_mp4),
                "scenes": payload.get("scenes") or [],
                "voiceId": str(payload.get("voiceId") or "am_fenrir"),
                "voiceSpeed": float(payload.get("voiceSpeed") or 1.05),
                "visualStyle": str(payload.get("visualStyle") or "cinematic_noir"),
                "captionPreset": str(payload.get("captionPreset") or "hormozi"),
                "captionFontSize": float(payload.get("captionFontSize") or 1.0),
                "hookBanner": str(payload.get("hookBanner") or ""),
                "hookDuration": float(payload.get("hookDuration") or 3.5),
                "showProgressBar": bool(payload.get("showProgressBar", True)),
                "watermarkText": str(payload.get("watermarkText") or ""),
                "audioPolish": bool(payload.get("audioPolish", True)),
                "bgmPreset": str(payload.get("bgmPreset") or "dark_suspense"),
                "bgmCustomPath": str(bgm_custom_path) if bgm_custom_path else "",
                "bgmVolume": float(payload.get("bgmVolume") or 0.16),
                "bgmAutoDuck": bool(payload.get("bgmAutoDuck", True)),
                "whisperModel": str(payload.get("whisperModel") or "mlx-community/whisper-large-v3-turbo"),
                "seed": seed_val,
            }
            cfg_path.write_text(json.dumps(worker_cfg), encoding="utf-8")

            cmd = [
                str(VIDEO_VENV_PYTHON),
                str(WORKERS_DIR / "faceless.py"),
                "render-short",
                "--config-json",
                str(cfg_path),
                "--ffmpeg",
                ffmpeg_bin,
                "--ffprobe",
                ffprobe_bin,
                "--mflux-bin",
                mflux_bin,
                "--transcript-out",
                str(transcript_out),
            ]
            ret = run_subprocess_for_job(job_id, cmd)
            with JOBS_LOCK:
                if job["status"] == "cancelled":
                    return
            if ret != 0 or not out_mp4.exists():
                with JOBS_LOCK:
                    tail = " | ".join(job["logs"][-6:])
                raise RuntimeError(f"Faceless Short render failed (exit {ret}). {tail}")

            finished_at = time.time()
            elapsed = round(finished_at - (job.get("startedAt") or finished_at), 1)
            title = str(payload.get("title") or "Faceless YouTube Short").strip()[:100]
            gallery_item = save_video_to_gallery(
                job_id,
                out_mp4,
                {
                    "prompt": title,
                    "model": f"kokoro+flux2-{worker_cfg['visualStyle']}",
                    "operation": "faceless_short",
                    "seed": seed_val,
                    "elapsed": elapsed,
                },
            )
            transcript_data = None
            if transcript_out.exists():
                try:
                    transcript_data = json.loads(transcript_out.read_text(encoding="utf-8"))
                except Exception:
                    pass

            with JOBS_LOCK:
                job["status"] = "done"
                job["phase"] = "done"
                job["progress"] = 100
                job["eta"] = "00:00"
                job["stage"] = "Faceless YouTube Short ready!"
                job["videoUrl"] = gallery_item["videoUrl"]
                job["thumbUrl"] = gallery_item["thumbUrl"]
                job["duration"] = gallery_item.get("duration")
                job["width"] = gallery_item.get("width")
                job["height"] = gallery_item.get("height")
                job["transcript"] = transcript_data
                job["galleryItem"] = gallery_item
                job["finishedAt"] = finished_at
        except Exception as exc:
            ACTIVE_PROCESSES.pop(job_id, None)
            with JOBS_LOCK:
                if job_id in JOBS and JOBS[job_id]["status"] != "cancelled":
                    JOBS[job_id]["status"] = "error"
                    JOBS[job_id]["phase"] = "error"
                    JOBS[job_id]["error"] = str(exc)
                    JOBS[job_id]["finishedAt"] = time.time()
        finally:
            for p in (cfg_path, out_mp4, transcript_out):
                try:
                    if p.exists():
                        p.unlink()
                except OSError:
                    pass


def parse_prompt_with_ollama(prompt: str) -> list[dict[str, Any]] | None:
    ollama_ok, models = check_ollama()
    if not ollama_ok or not models:
        return None

    lower = prompt.lower()
    fantasy_kws = [
        "jedi",
        "sith",
        "lightsaber",
        "superhero",
        "cyborg",
        "anime",
        "pixar",
        "warrior",
        "knight",
        "robot",
    ]
    if any(k in lower for k in fantasy_kws):
        return []

    preferred = next((m for m in models if "llama3" in m), models[0])
    system_prompt = (
        "You convert a user's photo editing instruction into a JSON array of Photoshop layers. "
        "Allowed layer types (MAXIMUM 2 layers):\n"
        '1. {"type":"remove","prompt":"object to erase"}\n'
        '2. {"type":"replace","from":"visible clothing or item","to":"new clothing or item"}\n'
        '3. {"type":"recolor","target":"visible clothing or item","color":"color name or hex"}\n'
        '4. {"type":"background_replace","prompt":"new background scene"}\n'
        '5. {"type":"expand","aspectRatio":"16:9"|"9:16"|"4:5"|"1:1"|"3:2"}\n'
        '6. {"type":"restore"}\n'
        '7. {"type":"upscale"}\n'
        '8. {"type":"cutout"}\n'
        "CRITICAL RULES:\n"
        "- NEVER use placeholder words like 'existing object' or 'object'. 'from' MUST be a specific clothing item like 'shirt', 'jacket', 'tie', 'glasses'.\n"
        "- NEVER invent objects that do not already exist in the photo (no lightsabers, swords, wings).\n"
        "- NEVER combine 'cutout' and 'background_replace' (they are mutually exclusive).\n"
        "- Return at most 2 layers.\n"
        "Return ONLY valid JSON array, no markdown, no explanation."
    )
    body = json.dumps(
        {
            "model": preferred,
            "prompt": f"{system_prompt}\n\nUser instruction: {prompt}\nJSON:",
            "stream": False,
            "format": "json",
            "keep_alive": "30s",
        }
    ).encode("utf-8")

    try:
        req = urllib.request.Request(
            "http://127.0.0.1:11434/api/generate",
            data=body,
            headers={"Content-Type": "application/json"},
            method="POST",
        )
        with urllib.request.urlopen(req, timeout=15) as resp:
            data = json.loads(resp.read().decode("utf-8"))
            parsed = json.loads(data.get("response", "[]"))
            if isinstance(parsed, dict) and "layers" in parsed:
                parsed = parsed["layers"]
            if isinstance(parsed, list):
                cleaned: list[dict[str, Any]] = []
                for item in parsed[:3]:
                    if not isinstance(item, dict):
                        continue
                    if item.get("type") == "replace":
                        f = str(item.get("from", "")).lower().strip()
                        if not f or f in ("existing object", "object", "item", "something"):
                            continue
                    cleaned.append(item)
                return cleaned
    except Exception:
        return None
    return None


def suggest_highlights_with_ollama(
    segments: list[dict[str, Any]],
    duration: float,
    max_clips: int = 4,
) -> tuple[list[dict[str, Any]], str | None]:
    if not segments:
        return [], None

    # Heuristic fallback in case Ollama is offline or times out
    def fallback_clips() -> list[dict[str, Any]]:
        if duration <= 25:
            return [
                {
                    "id": "clip-full",
                    "title": "Full Highlight Hook",
                    "start": round(float(segments[0].get("start", 0.0)), 1),
                    "end": round(min(duration, float(segments[-1].get("end", duration))), 1),
                    "hookScore": 88,
                    "reason": "Complete spoken segment ready for Shorts/Reels",
                }
            ]
        clips: list[dict[str, Any]] = []
        window = min(30.0, max(12.0, duration / max(2, max_clips)))
        cursor = 0.0
        idx = 1
        while cursor < duration - 4.0 and len(clips) < max_clips:
            end_t = min(duration, cursor + window)
            seg_text = " ".join(
                str(s.get("text", "")).strip()
                for s in segments
                if float(s.get("end", 0)) > cursor and float(s.get("start", 0)) < end_t
            ).strip()
            snippet = (seg_text[:48] + "...") if len(seg_text) > 48 else (seg_text or f"Highlight #{idx}")
            clips.append(
                {
                    "id": f"clip-{idx}",
                    "title": snippet,
                    "start": round(cursor, 1),
                    "end": round(end_t, 1),
                    "hookScore": max(72, 92 - idx * 4),
                    "reason": "Timed spoken segment selected automatically",
                }
            )
            cursor = end_t
            idx += 1
        return clips

    ollama_ok, models = check_ollama()
    if not ollama_ok or not models:
        return fallback_clips(), "heuristic"

    preferred = next((m for m in models if "llama3" in m), models[0])
    transcript_lines = []
    for seg in segments[:140]:
        s = float(seg.get("start", 0.0))
        e = float(seg.get("end", s))
        txt = str(seg.get("text", "")).strip()
        if txt:
            transcript_lines.append(f"[{s:.1f}s - {e:.1f}s] {txt}")
    transcript_block = "\n".join(transcript_lines)[:8000]

    system_prompt = (
        "You are an expert short-form video editor (TikTok, Instagram Reels, YouTube Shorts). "
        f"Analyze the timestamped transcript (total duration {duration:.1f}s) and pick up to {max_clips} "
        "best standalone viral highlight clips (each ideally 8 to 45 seconds, within 0 to total duration).\n"
        'Return ONLY valid JSON of the form: {"clips": [{"title": "punchy 3-6 word hook title", '
        '"start": 0.0, "end": 18.5, "hookScore": 94, "reason": "1 concise sentence why this clip hooks viewers"}]}.'
    )
    body = json.dumps(
        {
            "model": preferred,
            "prompt": f"{system_prompt}\n\nTRANSCRIPT:\n{transcript_block}\n\nJSON:",
            "stream": False,
            "format": "json",
            "keep_alive": "0s",  # Immediately release RAM on 16GB M1 Pro after replying
        }
    ).encode("utf-8")

    try:
        req = urllib.request.Request(
            "http://127.0.0.1:11434/api/generate",
            data=body,
            headers={"Content-Type": "application/json"},
            method="POST",
        )
        with urllib.request.urlopen(req, timeout=45) as resp:
            data = json.loads(resp.read().decode("utf-8"))
            parsed = json.loads(data.get("response", "{}"))
            raw_clips = parsed.get("clips") if isinstance(parsed, dict) else parsed
            if isinstance(raw_clips, list):
                cleaned: list[dict[str, Any]] = []
                for idx, c in enumerate(raw_clips[:max_clips]):
                    if not isinstance(c, dict):
                        continue
                    st = max(0.0, min(duration - 1.0, float(c.get("start", 0.0))))
                    en = max(st + 2.0, min(duration, float(c.get("end", min(duration, st + 15.0)))))
                    cleaned.append(
                        {
                            "id": f"ai-clip-{idx + 1}",
                            "title": str(c.get("title") or f"Highlight Clip #{idx + 1}").strip()[:80],
                            "start": round(st, 1),
                            "end": round(en, 1),
                            "hookScore": max(50, min(99, int(c.get("hookScore", 85)))),
                            "reason": str(c.get("reason") or "High-engagement spoken moment").strip()[:180],
                        }
                    )
                if cleaned:
                    return cleaned, preferred
    except Exception:
        pass
    return fallback_clips(), "heuristic"


def generate_youtube_kit_with_ollama(
    transcript_text: str,
    clip_title: str = "",
    topic: str = "",
) -> tuple[dict[str, Any], str]:
    clean_title = clip_title.strip() or topic.strip() or "Watch Until The End"
    short_seed = re.sub(r"[^a-zA-Z0-9\s]", "", clean_title).strip()
    tag_words = [w.lower() for w in short_seed.split() if len(w) > 3][:4]

    def fallback_kit() -> dict[str, Any]:
        return {
            "titles": [
                f"{clean_title} (Most People Miss This)",
                f"Why Nobody Talks About {clean_title}",
                f"The Real Truth Behind {clean_title}",
            ],
            "description": (
                f"{clean_title}\n\n"
                "Watch until the very end for the biggest takeaway. "
                "Drop your thoughts in the comments and subscribe for daily Shorts!"
            ),
            "hashtags": [
                "#shorts",
                "#youtubeshorts",
                "#viral",
                "#storytime",
                *[f"#{w}" for w in tag_words],
            ],
            "pinnedComment": f"Did you expect that ending about {clean_title.lower()}? Drop a comment below!",
        }

    ollama_ok, models = check_ollama()
    if not ollama_ok or not models:
        return fallback_kit(), "template"

    preferred = next((m for m in models if "llama3" in m), models[0])
    context = (transcript_text or topic or clip_title).strip()[:4500]
    prompt = (
        "You are a top YouTube Shorts growth strategist who optimizes titles, descriptions, hashtags, "
        "and pinned comments for maximum click-through rate and comment velocity.\n"
        f"Clip Title / Topic: {clean_title}\n"
        f"Spoken Script / Transcript:\n{context}\n\n"
        'Return ONLY valid JSON of the exact shape: '
        '{"titles": ["Title 1 (under 65 chars, curiosity hook)", "Title 2", "Title 3"], '
        '"description": "2-3 crisp SEO sentences", '
        '"hashtags": ["#shorts", "#tag2", "#tag3", "#tag4", "#tag5", "#tag6"], '
        '"pinnedComment": "1 short engaging question to spark replies in comments"}.'
    )
    body = json.dumps(
        {
            "model": preferred,
            "prompt": prompt,
            "stream": False,
            "format": "json",
            "keep_alive": "0s",
        }
    ).encode("utf-8")

    try:
        req = urllib.request.Request(
            "http://127.0.0.1:11434/api/generate",
            data=body,
            headers={"Content-Type": "application/json"},
            method="POST",
        )
        with urllib.request.urlopen(req, timeout=45) as resp:
            data = json.loads(resp.read().decode("utf-8"))
            parsed = json.loads(data.get("response", "{}"))
            if isinstance(parsed, dict) and parsed.get("titles"):
                titles = [str(t).strip()[:90] for t in (parsed.get("titles") or []) if str(t).strip()][:3]
                hashtags = [
                    ("#" + str(h).lstrip("#").strip())
                    for h in (parsed.get("hashtags") or [])
                    if str(h).strip()
                ][:10]
                if not any(h.lower() == "#shorts" for h in hashtags):
                    hashtags.insert(0, "#shorts")
                return (
                    {
                        "titles": titles or fallback_kit()["titles"],
                        "description": str(parsed.get("description") or fallback_kit()["description"]).strip(),
                        "hashtags": hashtags or fallback_kit()["hashtags"],
                        "pinnedComment": str(parsed.get("pinnedComment") or fallback_kit()["pinnedComment"]).strip(),
                    },
                    preferred,
                )
    except Exception:
        pass
    return fallback_kit(), "template"


def plan_faceless_short_with_ollama(
    topic: str,
    visual_style: str = "cinematic_noir",
    duration_seconds: int = 35,
) -> tuple[dict[str, Any], str]:
    clean_topic = topic.strip() or "3 mind-blowing psychology facts about human memory"
    scene_count = 4 if duration_seconds <= 35 else (5 if duration_seconds <= 50 else 6)
    motions = ["dolly_in", "pan_right", "dolly_out", "pan_left", "orbit_breathe"]

    def fallback_plan() -> dict[str, Any]:
        scenes = [
            {
                "id": "scene-1",
                "narration": f"Most people never realize the wild truth behind {clean_topic}.",
                "visualPrompt": f"Dramatic opening close-up establishing shot representing {clean_topic}, glowing rim light, high tension",
                "cameraMotion": "dolly_in",
            },
            {
                "id": "scene-2",
                "narration": "At first glance everything seems completely normal, yet hidden beneath the surface is a pattern almost everyone misses.",
                "visualPrompt": f"Atmospheric wide shot uncovering hidden details of {clean_topic}, mysterious shadows and light shafts",
                "cameraMotion": "pan_right",
            },
            {
                "id": "scene-3",
                "narration": "Once you understand how it actually works, you start seeing it everywhere in everyday life.",
                "visualPrompt": f"Symbolic cinematic reveal illustrating the turning point of {clean_topic}, intense color contrast",
                "cameraMotion": "dolly_out",
            },
            {
                "id": "scene-4",
                "narration": "And that is why the smartest people pay attention to the details everyone else ignores. Follow for part two.",
                "visualPrompt": f"Epic finale silhouette framed against dramatic light symbolizing {clean_topic}, unforgettable closing frame",
                "cameraMotion": "orbit_breathe",
            },
        ][:scene_count]
        kit, _ = generate_youtube_kit_with_ollama(
            " ".join(s["narration"] for s in scenes), clean_topic, clean_topic
        )
        return {
            "title": clean_topic[:72],
            "hookBanner": clean_topic.upper()[:36],
            "scenes": scenes,
            "youtubeKit": kit,
        }

    ollama_ok, models = check_ollama()
    if not ollama_ok or not models:
        return fallback_plan(), "template"

    preferred = next((m for m in models if "llama3" in m), models[0])
    prompt = (
        "You are a viral YouTube Shorts scriptwriter and visual director for faceless storytelling channels.\n"
        f"Topic: {clean_topic}\n"
        f"Visual Aesthetic: {visual_style.replace('_', ' ')}\n"
        f"Target Length: ~{duration_seconds} seconds split into EXACTLY {scene_count} vivid scenes.\n\n"
        "RULES:\n"
        "- Scene 1 narration MUST start with a scroll-stopping 1-sentence hook (no 'Hey guys' or 'Welcome back').\n"
        "- Each scene narration must be 1 to 2 punchy, spoken sentences (~14-22 words each), easy to read aloud naturally.\n"
        "- Each scene visualPrompt must describe a rich, concrete visual scene (no text inside the image).\n"
        "- cameraMotion must be one of: dolly_in, dolly_out, pan_right, pan_left, orbit_breathe.\n"
        "- hookBanner must be 3 to 6 punchy words for a top-of-screen headline.\n\n"
        'Return ONLY valid JSON matching this exact structure:\n'
        '{"title": "Catchy YouTube Shorts title", '
        '"hookBanner": "SHORT 4 WORD HOOK", '
        '"scenes": [{"narration": "Spoken line...", "visualPrompt": "Detailed scene...", "cameraMotion": "dolly_in"}], '
        '"youtubeKit": {"titles": ["Title 1", "Title 2", "Title 3"], "description": "2 sentences", '
        '"hashtags": ["#shorts", "#facts"], "pinnedComment": "Engaging question?"}}'
    )
    body = json.dumps(
        {
            "model": preferred,
            "prompt": prompt,
            "stream": False,
            "format": "json",
            "keep_alive": "0s",  # Immediately release RAM for Kokoro & FLUX.2
        }
    ).encode("utf-8")

    try:
        req = urllib.request.Request(
            "http://127.0.0.1:11434/api/generate",
            data=body,
            headers={"Content-Type": "application/json"},
            method="POST",
        )
        with urllib.request.urlopen(req, timeout=60) as resp:
            data = json.loads(resp.read().decode("utf-8"))
            parsed = json.loads(data.get("response", "{}"))
            raw_scenes = parsed.get("scenes") if isinstance(parsed, dict) else None
            if isinstance(raw_scenes, list) and len(raw_scenes) >= 2:
                cleaned_scenes: list[dict[str, str]] = []
                for idx, sc in enumerate(raw_scenes[:7]):
                    if not isinstance(sc, dict):
                        continue
                    nar = str(sc.get("narration") or "").strip()
                    vis = str(sc.get("visualPrompt") or nar).strip()
                    cam = str(sc.get("cameraMotion") or motions[idx % len(motions)]).strip()
                    if cam not in motions:
                        cam = motions[idx % len(motions)]
                    if nar:
                        cleaned_scenes.append(
                            {
                                "id": f"scene-{idx + 1}",
                                "narration": nar,
                                "visualPrompt": vis,
                                "cameraMotion": cam,
                            }
                        )
                if cleaned_scenes:
                    raw_kit = parsed.get("youtubeKit") if isinstance(parsed.get("youtubeKit"), dict) else {}
                    kit_titles = [str(t).strip()[:90] for t in (raw_kit.get("titles") or []) if str(t).strip()][:3]
                    kit_tags = [
                        ("#" + str(h).lstrip("#").strip())
                        for h in (raw_kit.get("hashtags") or [])
                        if str(h).strip()
                    ][:10]
                    if not any(h.lower() == "#shorts" for h in kit_tags):
                        kit_tags.insert(0, "#shorts")
                    plan_title = str(parsed.get("title") or clean_topic).strip()[:90]
                    return (
                        {
                            "title": plan_title,
                            "hookBanner": str(parsed.get("hookBanner") or plan_title[:36]).strip().upper()[:48],
                            "scenes": cleaned_scenes,
                            "youtubeKit": {
                                "titles": kit_titles or [plan_title],
                                "description": str(raw_kit.get("description") or f"{plan_title} — Subscribe for more daily Shorts!").strip(),
                                "hashtags": kit_tags,
                                "pinnedComment": str(raw_kit.get("pinnedComment") or "What surprised you most? Comment below!").strip(),
                            },
                        },
                        preferred,
                    )
    except Exception:
        pass
    return fallback_plan(), "template"


ALLOWED_ORIGIN_PATTERNS = [
    re.compile(r"^https://alterx\.vercel\.app$"),
    re.compile(r"^https://alterx-[a-z0-9-]+-yasinnkhanns-projects\.vercel\.app$"),
    re.compile(r"^http://localhost(:\d+)?$"),
    re.compile(r"^http://127\.0\.0\.1(:\d+)?$"),
]

EXTRA_ALLOWED_ORIGINS = {
    o.strip().rstrip("/")
    for o in os.environ.get("ALTERX_ALLOWED_ORIGINS", "").split(",")
    if o.strip()
}


def is_allowed_origin(origin: str | None) -> bool:
    if not origin:
        return True
    cleaned = origin.strip().rstrip("/")
    if cleaned in EXTRA_ALLOWED_ORIGINS:
        return True
    return any(p.match(cleaned) for p in ALLOWED_ORIGIN_PATTERNS)


def create_queued_job(stage: str) -> str:
    job_id = uuid.uuid4().hex[:12]
    with JOBS_LOCK:
        JOBS[job_id] = {
            "status": "queued",
            "phase": "queued",
            "stage": stage,
            "progress": 0,
            "step": None,
            "totalSteps": None,
            "eta": None,
            "seed": None,
            "logs": [],
            "createdAt": time.time(),
        }
    return job_id


class StudioHandler(BaseHTTPRequestHandler):
    def log_message(self, format: str, *args: Any) -> None:
        print(f"[Alterx Local] {self.address_string()} - {format % args}")

    def _check_origin(self) -> bool:
        origin = self.headers.get("Origin")
        if not is_allowed_origin(origin):
            raw = json.dumps({"error": "Origin not allowed"}).encode("utf-8")
            self.send_response(403)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(raw)))
            self.end_headers()
            self.wfile.write(raw)
            return False
        return True

    def _send_cors_headers(self) -> None:
        origin = self.headers.get("Origin")
        if origin and is_allowed_origin(origin):
            self.send_header("Access-Control-Allow-Origin", origin)
            self.send_header("Access-Control-Allow-Methods", "GET, POST, DELETE, OPTIONS")
            self.send_header(
                "Access-Control-Allow-Headers",
                "Content-Type, Authorization, X-Filename, Range",
            )
            self.send_header(
                "Access-Control-Expose-Headers",
                "Content-Length, Content-Range, Accept-Ranges",
            )
            self.send_header("Access-Control-Allow-Private-Network", "true")
            self.send_header("Vary", "Origin")

    def _send_json(self, status: int, payload: dict[str, Any]) -> None:
        raw = json.dumps(payload).encode("utf-8")
        self.send_response(status)
        self._send_cors_headers()
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)

    def _send_bytes(self, status: int, content_type: str, data: bytes) -> None:
        self.send_response(status)
        self._send_cors_headers()
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "public, max-age=31536000, immutable")
        self.end_headers()
        self.wfile.write(data)

    def _send_file_range(self, file_path: Path, content_type: str) -> None:
        """Serve video/media files with HTTP 206 Range support for smooth browser seeking."""
        file_size = file_path.stat().st_size
        range_header = self.headers.get("Range")
        start = 0
        end = file_size - 1
        status = 200

        if range_header and range_header.startswith("bytes="):
            spec = range_header.removeprefix("bytes=").split(",", 1)[0].strip()
            parts = spec.split("-", 1)
            try:
                if parts[0]:
                    start = int(parts[0])
                if len(parts) > 1 and parts[1]:
                    end = int(parts[1])
                elif not parts[0] and len(parts) > 1 and parts[1]:
                    suffix = int(parts[1])
                    start = max(0, file_size - suffix)
                    end = file_size - 1
            except ValueError:
                start = 0
                end = file_size - 1
            end = min(end, file_size - 1)
            if start >= file_size or start > end:
                self.send_response(416)
                self._send_cors_headers()
                self.send_header("Content-Range", f"bytes */{file_size}")
                self.end_headers()
                return
            status = 206

        length = end - start + 1
        self.send_response(status)
        self._send_cors_headers()
        self.send_header("Content-Type", content_type)
        self.send_header("Accept-Ranges", "bytes")
        self.send_header("Content-Length", str(length))
        if status == 206:
            self.send_header("Content-Range", f"bytes {start}-{end}/{file_size}")
        self.send_header("Cache-Control", "no-cache")
        self.end_headers()

        try:
            with open(file_path, "rb") as f:
                f.seek(start)
                remaining = length
                chunk_size = 256 * 1024
                while remaining > 0:
                    chunk = f.read(min(chunk_size, remaining))
                    if not chunk:
                        break
                    self.wfile.write(chunk)
                    remaining -= len(chunk)
        except (BrokenPipeError, ConnectionResetError):
            pass

    def _read_json(self) -> dict[str, Any]:
        length = int(self.headers.get("Content-Length", "0"))
        if length <= 0:
            return {}
        raw = self.rfile.read(length)
        return json.loads(raw.decode("utf-8"))

    def do_OPTIONS(self) -> None:
        if not self._check_origin():
            return
        self.send_response(204)
        self._send_cors_headers()
        self.end_headers()

    def do_GET(self) -> None:
        if not self._check_origin():
            return
        path = self.path.split("?", 1)[0]

        if path == "/health":
            available_models = []
            for model_id, spec in LOCAL_MODELS.items():
                available_models.append(
                    {
                        "id": model_id,
                        "name": spec["name"],
                        "description": spec["description"],
                        "installed": find_binary(spec["binary"]) is not None,
                        "cached": is_hf_repo_cached(spec["hf_repo"]),
                        "gated": bool(spec.get("gated", False)),
                        "hfRepo": spec["hf_repo"],
                        "defaultSteps": spec["default_steps"],
                        "supportsAutoMask": spec["supports_auto_mask"],
                        "supportsBrushMask": spec["supports_brush_mask"],
                        "supportsVerify": spec["supports_verify"],
                        "supportsStrength": spec["supports_strength"],
                        "supportsMultiImage": spec["supports_multi_image"],
                        "supportsNegativePrompt": bool(
                            spec.get("supports_negative_prompt", False)
                        ),
                    }
                )
            ollama_ok, ollama_models = check_ollama()
            self._send_json(
                200,
                {
                    "ok": True,
                    "mfluxInstalled": any(m["installed"] for m in available_models),
                    "models": available_models,
                    "upscalerInstalled": find_binary("mflux-upscale-seedvr2") is not None,
                    "cutoutInstalled": find_binary("mflux-generate-fibo-edit") is not None,
                    "galleryDir": str(GALLERY_DIR),
                    "galleryCount": count_gallery_items(),
                    "autoStartInstalled": any(p.exists() for p in LAUNCH_AGENT_PLISTS),
                    "hfLoggedIn": is_hf_logged_in(),
                    "ollama": {"connected": ollama_ok, "models": ollama_models},
                    "busy": len(ACTIVE_PROCESSES) > 0,
                    "video": get_video_capabilities(),
                },
            )
            return

        if path == "/gallery":
            self._send_json(
                200,
                {
                    "dir": str(GALLERY_DIR),
                    "items": list_gallery_items(),
                },
            )
            return

        if path.startswith("/gallery/") and path.endswith("/image"):
            item_id = path.removeprefix("/gallery/").removesuffix("/image").strip("/")
            if not SAFE_ID_RE.match(item_id):
                self._send_json(400, {"error": "Invalid gallery ID"})
                return
            img_path = GALLERY_DIR / f"{item_id}.png"
            if not img_path.exists():
                self._send_json(404, {"error": "Image not found"})
                return
            self._send_bytes(200, "image/png", img_path.read_bytes())
            return

        if path.startswith("/gallery/") and path.endswith("/thumb"):
            item_id = path.removeprefix("/gallery/").removesuffix("/thumb").strip("/")
            if not SAFE_ID_RE.match(item_id):
                self._send_json(400, {"error": "Invalid gallery ID"})
                return
            thumb_path = GALLERY_DIR / f"{item_id}_thumb.jpg"
            if not thumb_path.exists():
                mp4_path = GALLERY_DIR / f"{item_id}.mp4"
                if mp4_path.exists():
                    extract_video_thumbnail(mp4_path, thumb_path)
            if not thumb_path.exists():
                self._send_json(404, {"error": "Thumbnail not found"})
                return
            self._send_bytes(200, "image/jpeg", thumb_path.read_bytes())
            return

        if path.startswith("/gallery/") and (path.endswith("/video") or path.endswith("/media")):
            item_id = (
                path.removeprefix("/gallery/")
                .removesuffix("/video")
                .removesuffix("/media")
                .strip("/")
            )
            if not SAFE_ID_RE.match(item_id):
                self._send_json(400, {"error": "Invalid gallery ID"})
                return
            mp4_path = GALLERY_DIR / f"{item_id}.mp4"
            if mp4_path.exists():
                self._send_file_range(mp4_path, "video/mp4")
                return
            png_path = GALLERY_DIR / f"{item_id}.png"
            if png_path.exists():
                self._send_bytes(200, "image/png", png_path.read_bytes())
                return
            self._send_json(404, {"error": "Media not found"})
            return

        if path.startswith("/video/temp/"):
            video_id = path.removeprefix("/video/temp/").strip("/")
            vpath = resolve_temp_video_path(video_id)
            if not vpath:
                self._send_json(404, {"error": "Temporary video not found"})
                return
            ext = vpath.suffix.lower()
            ctype = (
                "video/webm"
                if ext == ".webm"
                else "video/quicktime"
                if ext == ".mov"
                else "video/mp4"
            )
            self._send_file_range(vpath, ctype)
            return

        if path == "/video/tts-preview":
            qs = urllib.parse.parse_qs(
                self.path.split("?", 1)[1] if "?" in self.path else ""
            )
            voice = (qs.get("voice") or ["am_fenrir"])[0].strip()
            if not SAFE_ID_RE.match(voice):
                self._send_json(400, {"error": "Invalid voice ID"})
                return
            wav_path = TTS_PREVIEW_DIR / f"{voice}_v1.wav"
            if not wav_path.exists() or wav_path.stat().st_size < 1000:
                if not VIDEO_VENV_PYTHON.exists():
                    self._send_json(503, {"error": "Local video Python environment not installed"})
                    return
                proc = subprocess.run(
                    [
                        str(VIDEO_VENV_PYTHON),
                        str(WORKERS_DIR / "faceless.py"),
                        "tts-preview",
                        "--voice",
                        voice,
                        "--output",
                        str(wav_path),
                    ],
                    stdout=subprocess.PIPE,
                    stderr=subprocess.PIPE,
                    text=True,
                    timeout=90,
                    check=False,
                )
                if proc.returncode != 0 or not wav_path.exists():
                    self._send_json(
                        500,
                        {"error": f"Voice preview failed: {(proc.stderr or proc.stdout)[-300:]}"},
                    )
                    return
            self._send_bytes(200, "audio/wav", wav_path.read_bytes())
            return

        if path.startswith("/jobs/"):
            job_id = path.split("/jobs/", 1)[1].strip("/")
            with JOBS_LOCK:
                job = JOBS.get(job_id)
                if not job:
                    self._send_json(404, {"error": "Job not found"})
                    return
                now = job.get("finishedAt") or time.time()
                started = job.get("startedAt") or job.get("createdAt") or now
                resp = {
                    "jobId": job_id,
                    "status": job["status"],
                    "phase": job.get("phase", "queued"),
                    "stage": job.get("stage", ""),
                    "progress": job.get("progress"),
                    "step": job.get("step"),
                    "totalSteps": job.get("totalSteps"),
                    "eta": job.get("eta"),
                    "seed": job.get("seed"),
                    "elapsed": round(now - started, 1),
                    "logs": job.get("logs", [])[-16:],
                    "imageDataUrl": job.get("imageDataUrl"),
                    "videoUrl": job.get("videoUrl"),
                    "thumbUrl": job.get("thumbUrl"),
                    "duration": job.get("duration"),
                    "width": job.get("width"),
                    "height": job.get("height"),
                    "transcript": job.get("transcript"),
                    "videoMeta": job.get("videoMeta"),
                    "batchResults": job.get("batchResults"),
                    "galleryItem": job.get("galleryItem"),
                    "error": job.get("error"),
                }
            self._send_json(200, resp)
            return

        self._send_json(404, {"error": "Not found"})

    def do_DELETE(self) -> None:
        if not self._check_origin():
            return
        path = self.path.split("?", 1)[0]
        if path.startswith("/gallery/"):
            item_id = path.removeprefix("/gallery/").strip("/")
            if delete_gallery_item(item_id):
                self._send_json(200, {"ok": True, "deleted": item_id})
            else:
                self._send_json(404, {"error": "Gallery item not found"})
            return
        self._send_json(404, {"error": "Not found"})

    def do_POST(self) -> None:
        if not self._check_origin():
            return
        path = self.path.split("?", 1)[0]

        if path == "/edit":
            try:
                payload = self._read_json()
            except Exception as exc:
                self._send_json(400, {"error": f"Invalid JSON: {exc}"})
                return

            operation = str(payload.get("operation") or "edit").strip().lower()
            if operation == "edit" and not str(payload.get("prompt", "")).strip():
                self._send_json(400, {"error": "Prompt is required"})
                return

            job_id = create_queued_job("Queued for Apple Silicon GPU...")
            threading.Thread(
                target=run_mflux_job, args=(job_id, payload), daemon=True
            ).start()
            self._send_json(202, {"jobId": job_id})
            return

        if path == "/video/upload":
            length = int(self.headers.get("Content-Length", "0"))
            if length <= 0:
                self._send_json(400, {"error": "Empty video upload"})
                return
            if length > 1024 * 1024 * 1024:  # 1 GB safety limit
                self._send_json(413, {"error": "Video exceeds 1 GB local limit"})
                return

            raw_name = urllib.parse.unquote(self.headers.get("X-Filename") or "clip.mp4")
            ext = Path(raw_name).suffix.lower()
            if ext not in (".mp4", ".mov", ".webm", ".m4v", ".mkv"):
                ext = ".mp4"
            video_id = uuid.uuid4().hex[:12]
            dest = UPLOADED_VIDEOS_DIR / f"{video_id}{ext}"

            try:
                remaining = length
                with open(dest, "wb") as out_f:
                    while remaining > 0:
                        chunk = self.rfile.read(min(256 * 1024, remaining))
                        if not chunk:
                            break
                        out_f.write(chunk)
                        remaining -= len(chunk)
                meta = probe_video_file(dest)
                self._send_json(
                    200,
                    {
                        "videoId": video_id,
                        "filename": Path(raw_name).name,
                        "sizeBytes": dest.stat().st_size,
                        "previewUrl": f"http://{HOST}:{PORT}/video/temp/{video_id}",
                        **meta,
                    },
                )
            except Exception as exc:
                self._send_json(500, {"error": f"Failed to save uploaded video: {exc}"})
            return

        if path == "/video/import-url":
            try:
                payload = self._read_json()
                video_url = str(payload.get("videoUrl") or "").strip()
                if not video_url.startswith(("http://", "https://")):
                    raise ValueError("Invalid video URL")
                raw_name = str(payload.get("filename") or "sample.mp4")
                ext = Path(raw_name).suffix.lower()
                if ext not in (".mp4", ".mov", ".webm", ".m4v"):
                    ext = ".mp4"
                video_id = uuid.uuid4().hex[:12]
                dest = UPLOADED_VIDEOS_DIR / f"{video_id}{ext}"
                req = urllib.request.Request(
                    video_url, headers={"User-Agent": "Alterx-Local/2.1"}
                )
                with urllib.request.urlopen(req, timeout=60) as resp, open(dest, "wb") as out_f:
                    shutil.copyfileobj(resp, out_f)
                meta = probe_video_file(dest)
                self._send_json(
                    200,
                    {
                        "videoId": video_id,
                        "filename": Path(raw_name).name,
                        "sizeBytes": dest.stat().st_size,
                        "previewUrl": f"http://{HOST}:{PORT}/video/temp/{video_id}",
                        **meta,
                    },
                )
            except Exception as exc:
                self._send_json(400, {"error": f"Could not import video: {exc}"})
            return

        if path == "/video/transcribe":
            try:
                payload = self._read_json()
            except Exception as exc:
                self._send_json(400, {"error": f"Invalid JSON: {exc}"})
                return
            job_id = create_queued_job("Queued for mlx-whisper local transcription...")
            threading.Thread(
                target=run_transcribe_job, args=(job_id, payload), daemon=True
            ).start()
            self._send_json(202, {"jobId": job_id})
            return

        if path == "/video/suggest-clips":
            try:
                payload = self._read_json()
            except Exception as exc:
                self._send_json(400, {"error": f"Invalid JSON: {exc}"})
                return
            segments = payload.get("segments") or []
            duration = float(payload.get("duration") or 30.0)
            max_clips = max(1, min(6, int(payload.get("maxClips") or 4)))
            clips, model_used = suggest_highlights_with_ollama(segments, duration, max_clips)
            self._send_json(200, {"clips": clips, "model": model_used})
            return

        if path == "/video/render-clip":
            try:
                payload = self._read_json()
            except Exception as exc:
                self._send_json(400, {"error": f"Invalid JSON: {exc}"})
                return
            job_id = create_queued_job("Queued for FFmpeg Shorts/Reels render...")
            threading.Thread(
                target=run_clip_render_job, args=(job_id, payload), daemon=True
            ).start()
            self._send_json(202, {"jobId": job_id})
            return

        if path == "/video/upload-audio":
            length = int(self.headers.get("Content-Length", "0"))
            if length <= 0 or length > 100 * 1024 * 1024:
                self._send_json(400, {"error": "Audio file must be between 1B and 100MB"})
                return
            raw_name = urllib.parse.unquote(self.headers.get("X-Filename") or "music.mp3")
            ext = Path(raw_name).suffix.lower()
            if ext not in (".mp3", ".wav", ".m4a", ".aac", ".ogg", ".flac"):
                ext = ".mp3"
            audio_id = uuid.uuid4().hex[:12]
            dest = UPLOADED_AUDIO_DIR / f"{audio_id}{ext}"
            try:
                remaining = length
                with open(dest, "wb") as out_f:
                    while remaining > 0:
                        chunk = self.rfile.read(min(256 * 1024, remaining))
                        if not chunk:
                            break
                        out_f.write(chunk)
                        remaining -= len(chunk)
                self._send_json(
                    200,
                    {
                        "audioId": audio_id,
                        "filename": Path(raw_name).name,
                        "sizeBytes": dest.stat().st_size,
                    },
                )
            except Exception as exc:
                self._send_json(500, {"error": f"Failed to save audio: {exc}"})
            return

        if path == "/video/download-url":
            try:
                payload = self._read_json()
            except Exception as exc:
                self._send_json(400, {"error": f"Invalid JSON: {exc}"})
                return
            if not str(payload.get("url") or "").strip():
                self._send_json(400, {"error": "URL is required"})
                return
            job_id = create_queued_job("Queued for yt-dlp video download...")
            threading.Thread(
                target=run_download_url_job, args=(job_id, payload), daemon=True
            ).start()
            self._send_json(202, {"jobId": job_id})
            return

        if path == "/video/render-batch":
            try:
                payload = self._read_json()
            except Exception as exc:
                self._send_json(400, {"error": f"Invalid JSON: {exc}"})
                return
            if not payload.get("clips"):
                self._send_json(400, {"error": "At least one clip is required"})
                return
            job_id = create_queued_job("Queued for batch Shorts export...")
            threading.Thread(
                target=run_batch_clip_render_job, args=(job_id, payload), daemon=True
            ).start()
            self._send_json(202, {"jobId": job_id})
            return

        if path == "/video/youtube-kit":
            try:
                payload = self._read_json()
            except Exception as exc:
                self._send_json(400, {"error": f"Invalid JSON: {exc}"})
                return
            kit, model_used = generate_youtube_kit_with_ollama(
                str(payload.get("transcript") or ""),
                str(payload.get("clipTitle") or ""),
                str(payload.get("topic") or ""),
            )
            self._send_json(200, {"kit": kit, "model": model_used})
            return

        if path == "/video/extract-frame":
            try:
                payload = self._read_json()
                video_id = str(payload.get("videoId") or "").strip()
                gallery_id = str(payload.get("galleryId") or "").strip()
                timestamp = payload.get("timestamp")
                title = str(payload.get("title") or "Video Thumbnail").strip()

                src_path: Path | None = None
                if gallery_id and SAFE_ID_RE.match(gallery_id):
                    cand = GALLERY_DIR / f"{gallery_id}.mp4"
                    if cand.exists():
                        src_path = cand
                if src_path is None and video_id:
                    src_path = resolve_temp_video_path(video_id)
                if src_path is None or not src_path.exists():
                    raise ValueError("Source video not found for thumbnail extraction.")

                ffmpeg_bin = find_binary("ffmpeg") or "ffmpeg"
                py_bin = str(VIDEO_VENV_PYTHON) if VIDEO_VENV_PYTHON.exists() else (find_binary("python3") or "python3")
                out_png = TMP_DIR / f"thumb_{uuid.uuid4().hex[:10]}.png"
                cmd = [
                    py_bin,
                    str(WORKERS_DIR / "clipper.py"),
                    "extract-frame",
                    "--input",
                    str(src_path),
                    "--output",
                    str(out_png),
                    "--ffmpeg",
                    ffmpeg_bin,
                ]
                if timestamp is not None:
                    cmd.extend(["--timestamp", str(float(timestamp))])
                proc = subprocess.run(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, check=False)
                if proc.returncode != 0 or not out_png.exists():
                    raise RuntimeError(f"Frame extraction failed: {(proc.stderr or proc.stdout)[-300:]}")

                img_bytes = out_png.read_bytes()
                out_png.unlink(missing_ok=True)
                gallery_item = save_to_gallery(
                    uuid.uuid4().hex[:8],
                    img_bytes,
                    {
                        "prompt": f"Thumbnail — {title}",
                        "model": "ffmpeg-thumbnail",
                        "operation": "edit",
                    },
                )
                gallery_item["imageUrl"] = f"http://{HOST}:{PORT}/gallery/{gallery_item['id']}/image"
                data_url = "data:image/png;base64," + base64.b64encode(img_bytes).decode("ascii")
                self._send_json(200, {"imageDataUrl": data_url, "galleryItem": gallery_item})
            except Exception as exc:
                self._send_json(400, {"error": str(exc)})
            return

        if path == "/video/faceless/plan":
            try:
                payload = self._read_json()
            except Exception as exc:
                self._send_json(400, {"error": f"Invalid JSON: {exc}"})
                return
            topic = str(payload.get("topic") or "").strip()
            if not topic:
                self._send_json(400, {"error": "Please enter a video idea or topic."})
                return
            visual_style = str(payload.get("visualStyle") or "cinematic_noir").strip()
            duration_sec = max(20, min(65, int(payload.get("durationSeconds") or 35)))
            plan, model_used = plan_faceless_short_with_ollama(topic, visual_style, duration_sec)
            self._send_json(200, {"plan": plan, "model": model_used})
            return

        if path == "/video/faceless/render":
            try:
                payload = self._read_json()
            except Exception as exc:
                self._send_json(400, {"error": f"Invalid JSON: {exc}"})
                return
            if not payload.get("scenes"):
                self._send_json(400, {"error": "Storyboard scenes are required."})
                return
            job_id = create_queued_job("Queued for Faceless YouTube Short generator...")
            threading.Thread(
                target=run_faceless_short_job, args=(job_id, payload), daemon=True
            ).start()
            self._send_json(202, {"jobId": job_id})
            return

        if path == "/video/animate-portrait":
            try:
                payload = self._read_json()
            except Exception as exc:
                self._send_json(400, {"error": f"Invalid JSON: {exc}"})
                return
            job_id = create_queued_job("Queued for FasterLivePortrait-MLX...")
            threading.Thread(
                target=run_portrait_animate_job, args=(job_id, payload), daemon=True
            ).start()
            self._send_json(202, {"jobId": job_id})
            return

        if path == "/video/animate-camera":
            try:
                payload = self._read_json()
            except Exception as exc:
                self._send_json(400, {"error": f"Invalid JSON: {exc}"})
                return
            job_id = create_queued_job("Queued for 2.5D camera motion...")
            threading.Thread(
                target=run_camera_animate_job, args=(job_id, payload), daemon=True
            ).start()
            self._send_json(202, {"jobId": job_id})
            return

        if path == "/video/generate":
            try:
                payload = self._read_json()
            except Exception as exc:
                self._send_json(400, {"error": f"Invalid JSON: {exc}"})
                return
            if not str(payload.get("prompt") or "").strip():
                self._send_json(400, {"error": "Prompt is required"})
                return
            job_id = create_queued_job("Queued for mlx-video Apple Silicon GPU...")
            threading.Thread(
                target=run_cinematic_video_job, args=(job_id, payload), daemon=True
            ).start()
            self._send_json(202, {"jobId": job_id})
            return

        if path.startswith("/jobs/") and path.endswith("/cancel"):
            job_id = path.removeprefix("/jobs/").removesuffix("/cancel").strip("/")
            with JOBS_LOCK:
                if job_id in JOBS:
                    JOBS[job_id]["status"] = "cancelled"
                    JOBS[job_id]["phase"] = "cancelled"
                    JOBS[job_id]["stage"] = "Cancelled by user"
                    JOBS[job_id]["finishedAt"] = time.time()
            proc = ACTIVE_PROCESSES.pop(job_id, None)
            if proc:
                terminate_process(proc)
            self._send_json(200, {"ok": True, "cancelled": job_id})
            return

        if path == "/gallery/open-folder":
            try:
                subprocess.Popen(["open", str(GALLERY_DIR)])
                self._send_json(200, {"ok": True, "dir": str(GALLERY_DIR)})
            except Exception as exc:
                self._send_json(500, {"error": str(exc)})
            return

        if path == "/parse-prompt":
            try:
                payload = self._read_json()
            except Exception:
                self._send_json(400, {"error": "Invalid JSON"})
                return
            prompt = str(payload.get("prompt", "")).strip()
            layers = parse_prompt_with_ollama(prompt)
            self._send_json(200, {"layers": layers})
            return

        self._send_json(404, {"error": "Not found"})


class ReusableThreadingHTTPServer(ThreadingHTTPServer):
    allow_reuse_address = True


def main() -> None:
    server = ReusableThreadingHTTPServer((HOST, PORT), StudioHandler)
    vcap = get_video_capabilities()
    ff = vcap["ffmpeg"]
    print(f"✨ Alterx Local MLX Photo + Motion Server listening on http://{HOST}:{PORT}")
    print(f"   mflux-generate-flux2-edit:    {find_binary('mflux-generate-flux2-edit') or 'NOT FOUND'}")
    print(f"   mflux-generate-qwen-2.1-edit: {find_binary('mflux-generate-qwen-2.1-edit') or 'NOT FOUND'}")
    print(
        f"   ffmpeg:                       {ff['path'] or 'NOT FOUND'} "
        f"(libass={ff['hasLibass']}, videotoolbox={ff['hasVideoToolbox']})"
    )
    print(f"   mlx-whisper:                  {'ready' if vcap['whisper']['installed'] else 'not installed'}")
    print(f"   FasterLivePortrait-MLX:       {'ready' if vcap['portrait']['installed'] else 'not installed'}")
    print(f"   mlx-video (Wan2.1 / LTX-2):   {'ready' if vcap['cinematic']['installed'] else 'not installed'}")
    print(f"   Auto-saved gallery folder:    {GALLERY_DIR}")
    ollama_ok, ollama_models = check_ollama()
    print(
        f"   Ollama smart assistant:       {'connected (' + ', '.join(ollama_models) + ')' if ollama_ok else 'offline'}"
    )
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nShutting down Alterx Local MLX Server...")
        server.server_close()


if __name__ == "__main__":
    main()
