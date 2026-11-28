#!/usr/bin/env python3
"""
Alterx Faceless YouTube Shorts Worker (runs inside local-server/.venv-video).
100% Free Local Apple Silicon Pipeline:
  1. Kokoro-82M MLX Voiceover (mlx-audio) — crisp human narration per scene
  2. FLUX.2 Klein 4B (mflux-generate-flux2) — 9:16 custom AI artwork per scene (~3.5 GB peak RAM)
  3. 2.5D Ken Burns Camera Motion (FFmpeg zoompan) — smooth motion synced to narration duration
  4. Word-synced Kinetic Captions (mlx-whisper + libass) + Hook Banner + Progress Bar + @Handle
  5. Studio Voice Polish (-14 LUFS) + Auto-Ducked Royalty-Free Background Music
"""

from __future__ import annotations

import argparse
import base64
import json
import os
import random
import subprocess
import sys
import tempfile
from pathlib import Path
from typing import Any

# Import sibling helpers
sys.path.insert(0, str(Path(__file__).resolve().parent))
from bgm import ensure_bgm_track  # noqa: E402
from clipper import (  # noqa: E402
    build_audio_processing_graph,
    detect_video_encoder,
    emit_progress,
    ffmpeg_has_filter,
    ffprobe_video,
    generate_kinetic_ass,
    run_cmd,
)

KOKORO_REPO = "mlx-community/Kokoro-82M-bf16"
KOKORO_SR = 24000
TTS_PREVIEW_DIR = Path.home() / ".cache" / "alterx" / "tts_previews"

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

STYLE_PROMPT_MODIFIERS: dict[str, str] = {
    "cinematic_noir": "cinematic dark noir film still, dramatic moody chiaroscuro lighting, rich shadows, 35mm anamorphic lens, ultra detailed, vertical composition, no text, no watermark",
    "photoreal_doc": "hyper-realistic documentary photograph, national geographic style, dramatic natural lighting, 85mm lens, shallow depth of field, vertical composition, no text",
    "vibrant_3d": "stylized 3D Pixar-inspired cinematic render, vibrant rim lighting, rich expressive textures, studio depth of field, vertical composition, no text",
    "historical_oil": "dramatic classical oil painting illustration, museum-grade brushstrokes, golden atmospheric lighting, epic storytelling framing, vertical composition, no text",
    "cyberpunk_neon": "futuristic cyberpunk cinematic still, glowing cyan and magenta neon reflections, wet dark streets, volumetric mist, vertical composition, no text",
    "anime_studio": "high-budget Japanese anime film background art, Makoto Shinkai sky lighting, vibrant detailed cel shading, dramatic framing, vertical composition, no text",
}


def _configure_espeak() -> None:
    try:
        import espeakng_loader  # type: ignore

        os.environ.setdefault("PHONEMIZER_ESPEAK_LIBRARY", espeakng_loader.get_library_path())
    except Exception:
        pass


def _voice_lang_code(voice_id: str) -> str:
    if voice_id.startswith(("bf_", "bm_")):
        return "b"
    return "a"


def synthesize_kokoro_wav(
    model: Any,
    text: str,
    voice_id: str,
    speed: float,
    out_wav: Path,
) -> float:
    import numpy as np  # type: ignore
    import soundfile as sf  # type: ignore

    clean = text.strip()
    if not clean:
        silence = np.zeros(int(KOKORO_SR * 1.5), dtype=np.float32)
        sf.write(str(out_wav), silence, KOKORO_SR, subtype="PCM_16")
        return 1.5

    lang_code = _voice_lang_code(voice_id)
    chunks: list[np.ndarray] = []
    for res in model.generate(text=clean, voice=voice_id, speed=float(speed), lang_code=lang_code):
        arr = np.asarray(res.audio, dtype=np.float32).reshape(-1)
        if arr.size > 0:
            chunks.append(arr)

    if not chunks:
        audio = np.zeros(int(KOKORO_SR * 1.5), dtype=np.float32)
    else:
        audio = np.concatenate(chunks)

    # Add a subtle 0.18s natural breathing pause at end of each scene
    pad = np.zeros(int(KOKORO_SR * 0.18), dtype=np.float32)
    audio = np.concatenate([audio, pad])
    sf.write(str(out_wav), audio, KOKORO_SR, subtype="PCM_16")
    return round(len(audio) / float(KOKORO_SR), 3)


def cmd_tts_preview(args: argparse.Namespace) -> None:
    _configure_espeak()
    from mlx_audio.tts.utils import load_model  # type: ignore

    voice = args.voice or "am_fenrir"
    speed = float(args.speed or 1.05)
    out_wav = Path(args.output)
    out_wav.parent.mkdir(parents=True, exist_ok=True)
    text = (
        args.text.strip()
        if args.text
        else "Here is a secret most people never notice until it is too late."
    )
    model = load_model(KOKORO_REPO)
    dur = synthesize_kokoro_wav(model, text, voice, speed, out_wav)
    print(json.dumps({"ok": True, "duration": dur, "voice": voice}), flush=True)


def cmd_synth_scenes(args: argparse.Namespace) -> None:
    """Dedicated subprocess so Kokoro-82M loads once, synthesizes all scenes, and releases 100% RAM on exit."""
    _configure_espeak()
    import numpy as np  # type: ignore
    import soundfile as sf  # type: ignore
    from mlx_audio.tts.utils import load_model  # type: ignore

    cfg = json.loads(Path(args.config_json).read_text(encoding="utf-8"))
    out_dir = Path(args.out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)

    scenes: list[dict[str, Any]] = cfg.get("scenes") or []
    voice_id = str(cfg.get("voiceId") or "am_fenrir")
    voice_speed = max(0.8, min(1.35, float(cfg.get("voiceSpeed") or 1.05)))

    model = load_model(KOKORO_REPO)
    durations: list[float] = []
    all_audio: list[np.ndarray] = []

    for idx, sc in enumerate(scenes):
        wav_path = out_dir / f"scene_{idx}.wav"
        dur = synthesize_kokoro_wav(
            model,
            str(sc.get("narration") or ""),
            voice_id,
            voice_speed,
            wav_path,
        )
        durations.append(dur)
        data, _ = sf.read(str(wav_path), dtype="float32")
        all_audio.append(data.reshape(-1))

    full_wav = out_dir / "full_narration.wav"
    if all_audio:
        sf.write(str(full_wav), np.concatenate(all_audio), KOKORO_SR, subtype="PCM_16")
    else:
        sf.write(str(full_wav), np.zeros(KOKORO_SR, dtype=np.float32), KOKORO_SR, subtype="PCM_16")

    Path(args.meta_out).write_text(
        json.dumps({"durations": durations, "fullWav": str(full_wav)}),
        encoding="utf-8",
    )


def _decode_custom_image(src: str, dest: Path) -> bool:
    try:
        if src.startswith("data:") and "," in src:
            _, b64 = src.split(",", 1)
            dest.write_bytes(base64.b64decode(b64))
            return dest.exists() and dest.stat().st_size > 100
        if src.startswith(("http://", "https://")):
            import urllib.request

            req = urllib.request.Request(src, headers={"User-Agent": "Alterx-Local/2.2"})
            with urllib.request.urlopen(req, timeout=25) as resp:
                dest.write_bytes(resp.read())
            return dest.exists() and dest.stat().st_size > 100
    except Exception:
        return False
    return False


def _fallback_word_timings(scenes: list[dict[str, Any]], durations: list[float]) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    """Deterministic word timing fallback if whisper transcription is unavailable."""
    segments: list[dict[str, Any]] = []
    words_flat: list[dict[str, Any]] = []
    cursor = 0.0
    for idx, (sc, dur) in enumerate(zip(scenes, durations)):
        text = str(sc.get("narration") or "").strip()
        tokens = [t for t in text.split() if t]
        speech_span = max(0.3, dur - 0.18)
        seg_words: list[dict[str, Any]] = []
        if tokens:
            step = speech_span / len(tokens)
            for w_i, tok in enumerate(tokens):
                ws = round(cursor + w_i * step, 3)
                we = round(cursor + (w_i + 1) * step, 3)
                wobj = {"word": tok, "start": ws, "end": we}
                seg_words.append(wobj)
                words_flat.append(wobj)
        segments.append(
            {
                "id": idx,
                "start": round(cursor, 3),
                "end": round(cursor + speech_span, 3),
                "text": text,
                "words": seg_words,
            }
        )
        cursor += dur
    return segments, words_flat


def cmd_render_short(args: argparse.Namespace) -> None:
    cfg = json.loads(Path(args.config_json).read_text(encoding="utf-8"))
    ffmpeg_bin = args.ffmpeg
    ffprobe_bin = args.ffprobe
    mflux_bin = args.mflux_bin
    output_path = str(cfg["outputPath"])
    transcript_out_path = Path(args.transcript_out) if args.transcript_out else None

    scenes: list[dict[str, Any]] = cfg.get("scenes") or []
    if not scenes:
        raise ValueError("At least 1 scene is required to render a Faceless Short.")

    visual_style = str(cfg.get("visualStyle") or "cinematic_noir")
    style_suffix = STYLE_PROMPT_MODIFIERS.get(visual_style, STYLE_PROMPT_MODIFIERS["cinematic_noir"])
    caption_preset = str(cfg.get("captionPreset") or "hormozi")
    caption_font_size = float(cfg.get("captionFontSize") or 1.0)
    hook_banner = str(cfg.get("hookBanner") or "").strip()
    hook_duration = float(cfg.get("hookDuration") or 3.5)
    show_progress_bar = bool(cfg.get("showProgressBar", True))
    watermark_text = str(cfg.get("watermarkText") or "").strip()
    audio_polish = bool(cfg.get("audioPolish", True))
    bgm_preset = str(cfg.get("bgmPreset") or "dark_suspense")
    bgm_custom_path = str(cfg.get("bgmCustomPath") or "").strip()
    bgm_volume = float(cfg.get("bgmVolume", 0.16))
    bgm_auto_duck = bool(cfg.get("bgmAutoDuck", True))
    whisper_model = str(cfg.get("whisperModel") or "mlx-community/whisper-large-v3-turbo")

    enc_args = detect_video_encoder(ffmpeg_bin)
    py_bin = sys.executable
    self_script = str(Path(__file__).resolve())
    clipper_script = str(Path(__file__).resolve().parent / "clipper.py")

    with tempfile.TemporaryDirectory(prefix="alterx-faceless-") as td:
        td_path = Path(td)

        # ------------------------------------------------------------------
        # STEP 1: Kokoro-82M MLX Narration (runs in isolated subprocess)
        # ------------------------------------------------------------------
        emit_progress(5, "Generating AI voiceover with Kokoro-82M (Apple Silicon MLX)...", phase="generating")
        tts_meta_path = td_path / "tts_meta.json"
        tts_dir = td_path / "tts"
        run_cmd(
            [
                py_bin,
                self_script,
                "synth-scenes",
                "--config-json",
                args.config_json,
                "--out-dir",
                str(tts_dir),
                "--meta-out",
                str(tts_meta_path),
            ]
        )
        tts_meta = json.loads(tts_meta_path.read_text(encoding="utf-8"))
        durations: list[float] = [max(1.2, float(d)) for d in tts_meta["durations"]]
        full_wav = Path(tts_meta["fullWav"])
        total_dur = sum(durations)
        emit_progress(18, f"Voiceover ready ({total_dur:.1f}s across {len(scenes)} scenes)", phase="generating")

        # ------------------------------------------------------------------
        # STEP 2: Generate 9:16 Scene Artwork via FLUX.2 Klein 4B (~3.5 GB RAM)
        # ------------------------------------------------------------------
        scene_imgs: list[Path] = []
        base_seed = int(cfg.get("seed") or random.randint(1000, 9_999_999))

        for idx, sc in enumerate(scenes):
            pct = 20 + int(round((idx / max(1, len(scenes))) * 44))
            img_path = td_path / f"scene_{idx}.png"

            custom_src = str(sc.get("customImageDataUrl") or sc.get("customImageUrl") or "").strip()
            if custom_src and _decode_custom_image(custom_src, img_path):
                emit_progress(pct, f"Using custom artwork for scene {idx + 1}/{len(scenes)}...", phase="generating")
                scene_imgs.append(img_path)
                continue

            if not mflux_bin or not Path(mflux_bin).exists():
                raise RuntimeError("mflux-generate-flux2 not found. Install mflux or attach custom scene images.")

            raw_prompt = str(sc.get("visualPrompt") or sc.get("narration") or "cinematic dramatic scene").strip()
            full_prompt = f"{raw_prompt}, {style_suffix}"
            emit_progress(
                pct,
                f"Painting scene {idx + 1}/{len(scenes)} with FLUX.2 Klein 4B...",
                phase="generating",
            )
            run_cmd(
                [
                    mflux_bin,
                    "--model",
                    "flux2-klein-4b",
                    "--quantize",
                    "4",
                    "--low-ram",
                    "--small-decoder",
                    "--width",
                    "512",
                    "--height",
                    "896",
                    "--steps",
                    "4",
                    "--seed",
                    str(base_seed + idx * 137),
                    "--prompt",
                    full_prompt,
                    "--output",
                    str(img_path),
                ]
            )
            if not img_path.exists():
                raise RuntimeError(f"FLUX.2 failed to produce artwork for scene {idx + 1}")
            scene_imgs.append(img_path)

        # ------------------------------------------------------------------
        # STEP 3: Animate Each Scene with 2.5D Ken Burns Camera Motion
        # ------------------------------------------------------------------
        motions_cycle = ["dolly_in", "pan_right", "dolly_out", "pan_left", "orbit_breathe"]
        scene_clips: list[Path] = []
        for idx, (sc, img_path, dur) in enumerate(zip(scenes, scene_imgs, durations)):
            pct = 66 + int(round((idx / max(1, len(scenes))) * 12))
            motion = str(sc.get("cameraMotion") or motions_cycle[idx % len(motions_cycle)])
            clip_mp4 = td_path / f"scene_{idx}.mp4"
            emit_progress(pct, f"Animating scene {idx + 1}/{len(scenes)} ({motion.replace('_', ' ')})...", phase="rendering")
            run_cmd(
                [
                    py_bin,
                    clipper_script,
                    "camera-animate",
                    "--input",
                    str(img_path),
                    "--output",
                    str(clip_mp4),
                    "--preset",
                    motion,
                    "--duration",
                    f"{dur:.3f}",
                    "--aspect",
                    "9:16",
                    "--ffmpeg",
                    ffmpeg_bin,
                ]
            )
            scene_clips.append(clip_mp4)

        # Concatenate animated video clips cleanly
        concat_list = td_path / "concat.txt"
        concat_list.write_text(
            "\n".join(f"file '{p.as_posix()}'" for p in scene_clips) + "\n",
            encoding="utf-8",
        )
        visual_track = td_path / "visual_track.mp4"
        run_cmd(
            [
                ffmpeg_bin,
                "-y",
                "-f",
                "concat",
                "-safe",
                "0",
                "-i",
                str(concat_list),
                "-c",
                "copy",
                str(visual_track),
            ]
        )

        # Mux narration WAV onto visual track into a clean master
        narrated_master = td_path / "narrated_master.mp4"
        run_cmd(
            [
                ffmpeg_bin,
                "-y",
                "-i",
                str(visual_track),
                "-i",
                str(full_wav),
                "-map",
                "0:v:0",
                "-map",
                "1:a:0",
                "-c:v",
                "copy",
                "-c:a",
                "aac",
                "-b:a",
                "192k",
                "-shortest",
                str(narrated_master),
            ]
        )

        # ------------------------------------------------------------------
        # STEP 4: Word-Level Caption Alignment via mlx-whisper
        # ------------------------------------------------------------------
        emit_progress(80, "Syncing word-by-word captions with mlx-whisper...", phase="transcribing")
        whisper_json = td_path / "whisper_transcript.json"
        segments: list[dict[str, Any]] = []
        words_flat: list[dict[str, Any]] = []
        transcript_payload: dict[str, Any] = {
            "text": " ".join(str(s.get("narration") or "").strip() for s in scenes).strip(),
            "language": "en",
            "model": whisper_model,
            "duration": round(total_dur, 2),
            "segments": [],
        }
        try:
            run_cmd(
                [
                    py_bin,
                    clipper_script,
                    "transcribe",
                    "--input",
                    str(full_wav),
                    "--out-json",
                    str(whisper_json),
                    "--model",
                    whisper_model,
                    "--ffmpeg",
                    ffmpeg_bin,
                    "--ffprobe",
                    ffprobe_bin,
                ]
            )
            if whisper_json.exists():
                t_data = json.loads(whisper_json.read_text(encoding="utf-8"))
                segments = t_data.get("segments") or []
                for seg in segments:
                    for w in seg.get("words") or []:
                        if str(w.get("word", "")).strip():
                            words_flat.append(
                                {
                                    "word": str(w["word"]).strip(),
                                    "start": float(w["start"]),
                                    "end": float(w["end"]),
                                }
                            )
                transcript_payload = t_data
        except Exception:
            pass

        if not words_flat:
            segments, words_flat = _fallback_word_timings(scenes, durations)
            transcript_payload["segments"] = segments

        if transcript_out_path:
            transcript_out_path.write_text(json.dumps(transcript_payload, indent=2), encoding="utf-8")

        # ------------------------------------------------------------------
        # STEP 5: Final 1080×1920 Assembly (Captions + Hook + Bar + Audio Polish + Auto-Duck BGM)
        # ------------------------------------------------------------------
        emit_progress(90, "Mixing auto-ducked music, burning kinetic captions & exporting 1080×1920 MP4...", phase="rendering")
        out_w, out_h = 1080, 1920
        master_meta = ffprobe_video(ffprobe_bin, str(narrated_master))
        final_dur = max(0.5, float(master_meta["duration"] or total_dur))

        bgm_path: Path | None = None
        if bgm_custom_path and Path(bgm_custom_path).exists():
            bgm_path = Path(bgm_custom_path)
        elif bgm_preset and bgm_preset != "none":
            bgm_path = ensure_bgm_track(bgm_preset)

        ffmpeg_inputs: list[str] = ["-i", str(narrated_master)]
        bgm_input_idx: int | None = None
        if bgm_path:
            bgm_input_idx = 1
            ffmpeg_inputs.extend(["-stream_loop", "-1", "-i", str(bgm_path)])

        audio_fc, audio_map = build_audio_processing_graph(
            has_voice=True,
            audio_polish=audio_polish,
            bgm_input_idx=bgm_input_idx,
            bgm_volume=bgm_volume,
            bgm_auto_duck=bgm_auto_duck,
            final_duration=final_dur,
        )

        fc_blocks: list[str] = [f"[0:v]scale={out_w}:{out_h}:flags=lanczos[vscaled]"]
        has_ass = ffmpeg_has_filter(ffmpeg_bin, "ass")
        if has_ass and (
            (caption_preset != "none" and words_flat)
            or hook_banner
            or show_progress_bar
            or watermark_text
        ):
            ass_path = td_path / "faceless_captions.ass"
            ass_path.write_text(
                generate_kinetic_ass(
                    words_flat if caption_preset != "none" else [],
                    caption_preset,
                    out_w,
                    out_h,
                    font_size_scale=caption_font_size,
                    total_duration=final_dur,
                    hook_banner=hook_banner,
                    hook_duration=hook_duration,
                    show_progress_bar=show_progress_bar,
                    watermark_text=watermark_text,
                    caption_position="bottom",
                ),
                encoding="utf-8",
            )
            escaped_ass = str(ass_path).replace("\\", "\\\\").replace(":", "\\:").replace("'", "\\'")
            fc_blocks.append(f"[vscaled]ass='{escaped_ass}'[vout]")
        else:
            fc_blocks.append("[vscaled]null[vout]")

        if audio_fc:
            fc_blocks.append(audio_fc)

        run_cmd(
            [
                ffmpeg_bin,
                "-y",
                *ffmpeg_inputs,
                "-filter_complex",
                ";".join(fc_blocks),
                "-map",
                "[vout]",
                *audio_map,
                *enc_args,
                "-movflags",
                "+faststart",
                output_path,
            ]
        )

    emit_progress(100, "Faceless YouTube Short complete!", phase="done")


def main() -> None:
    parser = argparse.ArgumentParser(description="Alterx Faceless Shorts Worker")
    sub = parser.add_subparsers(dest="command", required=True)

    p_prev = sub.add_parser("tts-preview")
    p_prev.add_argument("--voice", default="am_fenrir")
    p_prev.add_argument("--speed", default="1.05")
    p_prev.add_argument("--text", default="")
    p_prev.add_argument("--output", required=True)

    p_sy = sub.add_parser("synth-scenes")
    p_sy.add_argument("--config-json", required=True)
    p_sy.add_argument("--out-dir", required=True)
    p_sy.add_argument("--meta-out", required=True)

    p_rn = sub.add_parser("render-short")
    p_rn.add_argument("--config-json", required=True)
    p_rn.add_argument("--ffmpeg", default="ffmpeg")
    p_rn.add_argument("--ffprobe", default="ffprobe")
    p_rn.add_argument("--mflux-bin", default="")
    p_rn.add_argument("--transcript-out", default="")

    args = parser.parse_args()
    if args.command == "tts-preview":
        cmd_tts_preview(args)
    elif args.command == "synth-scenes":
        cmd_synth_scenes(args)
    elif args.command == "render-short":
        cmd_render_short(args)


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
