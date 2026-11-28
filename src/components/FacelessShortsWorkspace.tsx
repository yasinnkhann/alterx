import { useRef, useState } from "react";
import {
  AlertCircle,
  ArrowRight,
  Clock,
  Cpu,
  Download,
  Film,
  Image as ImageIcon,
  Loader2,
  Music,
  Play,
  Plus,
  Scissors,
  Sparkles,
  Square,
  Trash2,
  Upload,
  Volume2,
  Wand2,
  X,
} from "lucide-react";
import type {
  BgmPresetId,
  CameraMotionPreset,
  CaptionPresetId,
  FacelessVisualStyle,
  LocalAiHealth,
  LocalGalleryItem,
} from "../types";
import type { useMotion } from "../hooks/use-motion";
import { getLocalTtsPreviewUrl } from "../lib/local-video";
import { YouTubeKitCard } from "./YouTubeKitCard";
import { cn } from "../lib/utils";

type MotionController = ReturnType<typeof useMotion>;

interface FacelessShortsWorkspaceProps {
  motion: MotionController;
  localHealth: LocalAiHealth | null;
  onTryConnectLocal: () => Promise<void>;
  onOpenSetupModal: () => void;
  onOpenThumbnailInPhotoStudio: (item: LocalGalleryItem) => void;
}

const TOPIC_STARTERS = [
  {
    label: "Dark Psychology",
    topic: "3 dark psychology tricks people use in everyday conversations without you noticing",
    style: "cinematic_noir" as FacelessVisualStyle,
    bgm: "dark_suspense" as BgmPresetId,
  },
  {
    label: "Wild History",
    topic: "The craziest unsolved museum heist in history where $500 million vanished overnight",
    style: "historical_oil" as FacelessVisualStyle,
    bgm: "cinematic_ambient" as BgmPresetId,
  },
  {
    label: "Money Truths",
    topic: "Why most high earners stay broke while quiet savers build real freedom",
    style: "photoreal_doc" as FacelessVisualStyle,
    bgm: "lofi_chill" as BgmPresetId,
  },
  {
    label: "Space Mystery",
    topic: "What actually happens to time if you fall toward the edge of a black hole",
    style: "vibrant_3d" as FacelessVisualStyle,
    bgm: "dark_suspense" as BgmPresetId,
  },
];

const VISUAL_STYLES: Array<{
  id: FacelessVisualStyle;
  label: string;
  desc: string;
}> = [
  { id: "cinematic_noir", label: "Cinematic Noir", desc: "Moody film shadows" },
  { id: "photoreal_doc", label: "Photoreal Doc", desc: "Crisp 85mm realism" },
  { id: "vibrant_3d", label: "Vibrant 3D", desc: "Stylized Pixar look" },
  { id: "historical_oil", label: "Historical Art", desc: "Painterly epic scenes" },
  { id: "cyberpunk_neon", label: "Cyberpunk Neon", desc: "Futuristic glow" },
  { id: "anime_studio", label: "Anime Film", desc: "Vibrant cel art" },
];

const DEFAULT_VOICES = [
  { id: "am_fenrir", name: "Fenrir", style: "Deep Cinematic Male · Viral Stories" },
  { id: "am_michael", name: "Michael", style: "Clear Documentary Male" },
  { id: "af_heart", name: "Heart", style: "Warm Expressive Female" },
  { id: "af_bella", name: "Bella", style: "Crisp Storytelling Female" },
  { id: "bm_george", name: "George", style: "British Authority Male" },
  { id: "bf_emma", name: "Emma", style: "British Documentary Female" },
  { id: "am_adam", name: "Adam", style: "Punchy Shorts Male" },
  { id: "af_nova", name: "Nova", style: "Modern Tech Female" },
];

const BGM_OPTIONS: Array<{ id: BgmPresetId; label: string }> = [
  { id: "dark_suspense", label: "Dark Suspense" },
  { id: "lofi_chill", label: "Lo-Fi Chill" },
  { id: "cinematic_ambient", label: "Cinematic Swell" },
  { id: "upbeat_pulse", label: "Upbeat Pulse" },
  { id: "none", label: "No Music" },
];

const CAPTION_STYLES: Array<{ id: CaptionPresetId; label: string }> = [
  { id: "hormozi", label: "Hormozi Pop" },
  { id: "minimal", label: "Clean Minimal" },
  { id: "neon", label: "Neon Cyber" },
  { id: "karaoke", label: "Karaoke Fill" },
  { id: "none", label: "No Captions" },
];

const CAMERA_MOTIONS: Array<{ id: CameraMotionPreset; label: string }> = [
  { id: "dolly_in", label: "Slow Zoom In" },
  { id: "pan_right", label: "Pan Right" },
  { id: "dolly_out", label: "Zoom Out" },
  { id: "pan_left", label: "Pan Left" },
  { id: "orbit_breathe", label: "Subtle Breathe" },
];

export function FacelessShortsWorkspace({
  motion,
  localHealth,
  onTryConnectLocal,
  onOpenSetupModal,
  onOpenThumbnailInPhotoStudio,
}: FacelessShortsWorkspaceProps) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [previewingVoiceId, setPreviewingVoiceId] = useState<string | null>(
    null,
  );
  const [voicePreviewError, setVoicePreviewError] = useState<string | null>(
    null,
  );

  const localOnline = Boolean(localHealth?.ok);
  const vcap = localHealth?.video;
  const voices =
    vcap?.tts?.voices && vcap.tts.voices.length > 0
      ? vcap.tts.voices
      : DEFAULT_VOICES;

  const isRendering =
    motion.facelessJob?.status === "queued" ||
    motion.facelessJob?.status === "running";

  const handlePreviewVoice = async (voiceId: string) => {
    setVoicePreviewError(null);
    if (previewingVoiceId === voiceId && audioRef.current) {
      audioRef.current.pause();
      setPreviewingVoiceId(null);
      return;
    }
    setPreviewingVoiceId(voiceId);
    try {
      const url = getLocalTtsPreviewUrl(voiceId);
      if (audioRef.current) {
        audioRef.current.pause();
      }
      const audio = new Audio(url);
      audioRef.current = audio;
      audio.onended = () => setPreviewingVoiceId(null);
      audio.onerror = () => {
        setPreviewingVoiceId(null);
        setVoicePreviewError("Could not load local voice sample.");
      };
      await audio.play();
    } catch {
      setPreviewingVoiceId(null);
      setVoicePreviewError("Could not play local voice preview.");
    }
  };

  const handleDownloadOutput = async () => {
    if (!motion.facelessResultUrl) return;
    try {
      const res = await fetch(motion.facelessResultUrl);
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      const safeName = (motion.facelessPlan?.title || "faceless-short").replace(
        /[^a-z0-9-_]+/gi,
        "-",
      );
      a.download = `${safeName}.mp4`;
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      window.open(motion.facelessResultUrl, "_blank");
    }
  };

  const handleGrabThumbnail = async () => {
    if (!motion.facelessResultItem?.id) return;
    const item = await motion.extractFrameForThumbnail({
      galleryId: motion.facelessResultItem.id,
      title: motion.facelessPlan?.title || "Faceless Short",
    });
    if (item) {
      onOpenThumbnailInPhotoStudio(item);
    }
  };

  return (
    <div className="space-y-6">
      {/* Offline Guard */}
      {!localOnline && (
        <div className="glass-card border border-amber-500/30 bg-amber-500/[0.07] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <Cpu className="h-5 w-5 text-amber-400 shrink-0 mt-0.5" />
            <div className="text-xs text-amber-100/90 space-y-0.5">
              <p className="font-semibold text-white">
                Connect Your Mac to Generate Unlimited $0 Faceless Shorts
              </p>
              <p className="text-amber-100/75">
                Runs 100% locally using Ollama scripts, Kokoro-82M AI Voiceover,
                FLUX.2 artwork, and animated captions.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void onTryConnectLocal()}
              className="rounded-xl bg-emerald-600 hover:bg-emerald-500 px-3.5 py-2 text-xs font-semibold text-white cursor-pointer"
            >
              Connect Mac
            </button>
            <button
              type="button"
              onClick={onOpenSetupModal}
              className="rounded-xl border border-white/15 bg-white/5 hover:bg-white/10 px-3 py-2 text-xs text-white/80 cursor-pointer"
            >
              Setup Guide
            </button>
          </div>
        </div>
      )}

      {/* STEP 1: IDEA & STYLE COMPOSER */}
      <div className="glass-card border border-white/10 p-5 sm:p-6 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="inline-flex items-center gap-1.5 rounded-full bg-amber-500/15 border border-amber-500/30 px-2.5 py-0.5 text-[10px] font-semibold text-amber-200 mb-1.5">
              <Sparkles className="h-3 w-3" />
              100% Original · $0 Local YouTube Shorts Factory
            </div>
            <h2 className="text-lg sm:text-xl font-bold text-white tracking-tight">
              Type One Idea → Get a Complete{" "}
              <span className="gradient-text">Faceless YouTube Short</span>
            </h2>
            <p className="mt-1 text-xs text-white/55">
              Your Mac writes the script, records an AI voiceover, paints 9:16
              scenes, animates the camera, adds music, and burns in captions.
            </p>
          </div>
        </div>

        {/* Topic Input + Starter Ideas */}
        <div className="space-y-2.5">
          <div className="flex flex-col sm:flex-row gap-2.5">
            <input
              type="text"
              value={motion.facelessTopic}
              onChange={(e) => motion.setFacelessTopic(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && motion.facelessTopic.trim() && localOnline) {
                  void motion.runPlanFacelessShort();
                }
              }}
              placeholder="e.g. 3 dark psychology tricks nobody notices, or The craziest survival story in history..."
              className="flex-1 rounded-xl border border-white/15 bg-black/50 px-4 py-3 text-sm text-white placeholder-white/40 focus:border-amber-500 focus:outline-none"
            />
            <button
              type="button"
              disabled={
                !localOnline ||
                !motion.facelessTopic.trim() ||
                motion.planningFaceless ||
                isRendering
              }
              onClick={() => void motion.runPlanFacelessShort()}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-amber-500 to-rose-600 hover:from-amber-400 hover:to-rose-500 px-5 py-3 text-xs sm:text-sm font-semibold text-white shadow-lg shadow-rose-600/20 cursor-pointer disabled:opacity-45 transition shrink-0"
            >
              {motion.planningFaceless ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Writing Script...
                </>
              ) : (
                <>
                  <Wand2 className="h-4 w-4" />
                  Write Script &amp; Scenes
                </>
              )}
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] text-white/45 mr-1">Try a niche:</span>
            {TOPIC_STARTERS.map((starter) => (
              <button
                key={starter.label}
                type="button"
                disabled={motion.planningFaceless || isRendering}
                onClick={() => {
                  motion.setFacelessTopic(starter.topic);
                  motion.setFacelessStyle(starter.style);
                  motion.setFacelessBgmPreset(starter.bgm);
                }}
                className="rounded-lg border border-white/10 bg-white/[0.04] hover:bg-white/10 px-2.5 py-1 text-[11px] text-white/75 cursor-pointer transition"
              >
                ✨ {starter.label}
              </button>
            ))}
          </div>
        </div>

        {/* Visual Style + Length + Voice Row */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 pt-1 border-t border-white/10">
          {/* Visual Style */}
          <div className="lg:col-span-5 space-y-2">
            <label className="block text-[11px] font-semibold uppercase tracking-wider text-white/50">
              Visual Artwork Style
            </label>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
              {VISUAL_STYLES.map((st) => (
                <button
                  key={st.id}
                  type="button"
                  onClick={() => motion.setFacelessStyle(st.id)}
                  className={cn(
                    "rounded-xl border px-2.5 py-2 text-left transition cursor-pointer",
                    motion.facelessStyle === st.id
                      ? "border-amber-500/60 bg-amber-500/15 text-white"
                      : "border-white/10 bg-white/[0.03] text-white/65 hover:bg-white/[0.06]",
                  )}
                >
                  <p className="text-[11px] font-semibold leading-tight">
                    {st.label}
                  </p>
                  <p className="text-[10px] text-white/45 truncate mt-0.5">
                    {st.desc}
                  </p>
                </button>
              ))}
            </div>
          </div>

          {/* Narrator Voice + Preview */}
          <div className="lg:col-span-4 space-y-2">
            <div className="flex items-center justify-between">
              <label className="block text-[11px] font-semibold uppercase tracking-wider text-white/50">
                Free AI Voiceover (Kokoro)
              </label>
              <button
                type="button"
                disabled={!localOnline}
                onClick={() => void handlePreviewVoice(motion.facelessVoiceId)}
                className="inline-flex items-center gap-1 rounded-md border border-emerald-500/35 bg-emerald-500/15 hover:bg-emerald-500/25 px-2 py-0.5 text-[10px] font-semibold text-emerald-200 cursor-pointer disabled:opacity-40"
              >
                {previewingVoiceId === motion.facelessVoiceId ? (
                  <>
                    <Square className="h-2.5 w-2.5 fill-current" />
                    Stop
                  </>
                ) : (
                  <>
                    <Volume2 className="h-3 w-3" />
                    Preview Voice
                  </>
                )}
              </button>
            </div>
            <select
              value={motion.facelessVoiceId}
              onChange={(e) => motion.setFacelessVoiceId(e.target.value)}
              className="w-full rounded-xl border border-white/15 bg-black/60 px-3 py-2.5 text-xs text-white focus:border-amber-500 focus:outline-none"
            >
              {voices.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.name} — {v.style}
                </option>
              ))}
            </select>
            <div className="flex items-center justify-between gap-2 text-[10px] text-white/50">
              <span>Voice Pace: {motion.facelessVoiceSpeed.toFixed(2)}×</span>
              <input
                type="range"
                min={0.9}
                max={1.25}
                step={0.05}
                value={motion.facelessVoiceSpeed}
                onChange={(e) =>
                  motion.setFacelessVoiceSpeed(Number(e.target.value))
                }
                className="w-28 accent-amber-500"
              />
            </div>
            {voicePreviewError && (
              <p className="text-[10px] text-red-300">{voicePreviewError}</p>
            )}
          </div>

          {/* Length */}
          <div className="lg:col-span-3 space-y-2">
            <label className="block text-[11px] font-semibold uppercase tracking-wider text-white/50">
              Target Length
            </label>
            <div className="grid grid-cols-3 gap-1.5">
              {[
                { sec: 30, label: "30s", sub: "4 scenes" },
                { sec: 45, label: "45s", sub: "5 scenes" },
                { sec: 60, label: "60s", sub: "6 scenes" },
              ].map((opt) => (
                <button
                  key={opt.sec}
                  type="button"
                  onClick={() => motion.setFacelessDuration(opt.sec)}
                  className={cn(
                    "rounded-xl border py-2 px-1.5 text-center transition cursor-pointer",
                    motion.facelessDuration === opt.sec
                      ? "border-amber-500/60 bg-amber-500/15 text-white"
                      : "border-white/10 bg-white/[0.03] text-white/65 hover:bg-white/[0.06]",
                  )}
                >
                  <div className="text-xs font-bold">{opt.label}</div>
                  <div className="text-[9px] text-white/50">{opt.sub}</div>
                </button>
              ))}
            </div>
            <p className="text-[10px] text-white/40">
              ~25–30s per scene on M1 Pro (~3.5 GB peak RAM)
            </p>
          </div>
        </div>

        {motion.facelessPlanError && (
          <div className="rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-200 flex items-center gap-2">
            <AlertCircle className="h-4 w-4 text-red-400 shrink-0" />
            {motion.facelessPlanError}
          </div>
        )}
      </div>

      {/* STEP 2 & 3: STORYBOARD + LIVE RENDER / OUTPUT */}
      {motion.facelessPlan && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* LEFT: EDITABLE STORYBOARD SCENES (7 cols) */}
          <div className="lg:col-span-7 space-y-4">
            <div className="glass-card border border-white/10 p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-white flex items-center gap-2">
                    <Film className="h-4 w-4 text-amber-400" />
                    Storyboard ({motion.facelessPlan.scenes.length} Scenes)
                    {motion.facelessPlanModel && (
                      <span className="rounded-full bg-white/10 px-2 py-0.5 text-[10px] font-normal text-white/60">
                        {motion.facelessPlanModel}
                      </span>
                    )}
                  </h3>
                  <p className="text-[11px] text-white/45 mt-0.5">
                    Edit any spoken line, visual prompt, or swap in your own image before rendering.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={isRendering}
                  onClick={motion.addFacelessScene}
                  className="inline-flex items-center gap-1 rounded-lg border border-white/15 bg-white/5 hover:bg-white/10 px-2.5 py-1.5 text-[11px] font-medium text-white/80 cursor-pointer"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Add Scene
                </button>
              </div>

              {/* Title + Hook Banner */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 rounded-xl border border-white/10 bg-black/35 p-3">
                <div>
                  <label className="block text-[10px] uppercase tracking-wider text-white/45 mb-1">
                    Video Title
                  </label>
                  <input
                    type="text"
                    value={motion.facelessPlan.title}
                    onChange={(e) =>
                      motion.updateFacelessPlanMeta({ title: e.target.value })
                    }
                    className="w-full rounded-lg border border-white/10 bg-black/50 px-2.5 py-1.5 text-xs text-white focus:border-amber-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[10px] uppercase tracking-wider text-white/45 mb-1">
                    Top Hook Banner (First 3.5s)
                  </label>
                  <input
                    type="text"
                    value={motion.facelessPlan.hookBanner}
                    onChange={(e) =>
                      motion.updateFacelessPlanMeta({
                        hookBanner: e.target.value,
                      })
                    }
                    placeholder="Leave empty for no banner"
                    className="w-full rounded-lg border border-white/10 bg-black/50 px-2.5 py-1.5 text-xs font-semibold uppercase text-amber-200 focus:border-amber-500 focus:outline-none"
                  />
                </div>
              </div>

              {/* Scene Cards */}
              <div className="space-y-3">
                {motion.facelessPlan.scenes.map((scene, idx) => (
                  <div
                    key={scene.id}
                    className="rounded-xl border border-white/10 bg-white/[0.025] p-3.5 space-y-2.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-white">
                        <span className="flex h-5 w-5 items-center justify-center rounded-md bg-amber-500/20 text-[10px] font-bold text-amber-300">
                          {idx + 1}
                        </span>
                        Scene {idx + 1}
                        {idx === 0 && (
                          <span className="rounded bg-rose-500/20 px-1.5 py-0.5 text-[9px] font-bold uppercase text-rose-300">
                            Hook
                          </span>
                        )}
                      </span>

                      <div className="flex items-center gap-2">
                        <select
                          value={scene.cameraMotion}
                          onChange={(e) =>
                            motion.updateFacelessScene(scene.id, {
                              cameraMotion: e.target
                                .value as CameraMotionPreset,
                            })
                          }
                          className="rounded-lg border border-white/10 bg-black/60 px-2 py-1 text-[10px] text-white/80"
                        >
                          {CAMERA_MOTIONS.map((m) => (
                            <option key={m.id} value={m.id}>
                              {m.label}
                            </option>
                          ))}
                        </select>

                        <label className="inline-flex items-center gap-1 rounded-lg border border-white/10 bg-white/5 hover:bg-white/10 px-2 py-1 text-[10px] text-white/75 cursor-pointer">
                          <Upload className="h-3 w-3" />
                          <span>
                            {scene.customImageName ? "Swap Art" : "Custom Art"}
                          </span>
                          <input
                            type="file"
                            accept="image/*"
                            className="hidden"
                            onChange={(e) => {
                              const f = e.target.files?.[0];
                              if (f) {
                                void motion.uploadFacelessSceneImage(
                                  scene.id,
                                  f,
                                );
                              }
                              e.target.value = "";
                            }}
                          />
                        </label>

                        {motion.facelessPlan!.scenes.length > 1 && (
                          <button
                            type="button"
                            onClick={() => motion.removeFacelessScene(scene.id)}
                            className="p-1 text-white/35 hover:text-red-300 cursor-pointer"
                            title="Delete scene"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </div>

                    <div>
                      <label className="block text-[10px] text-white/45 mb-1">
                        Voiceover Narration
                      </label>
                      <textarea
                        rows={2}
                        value={scene.narration}
                        onChange={(e) =>
                          motion.updateFacelessScene(scene.id, {
                            narration: e.target.value,
                          })
                        }
                        className="w-full rounded-lg border border-white/10 bg-black/50 px-2.5 py-2 text-xs text-white focus:border-amber-500 focus:outline-none resize-none"
                      />
                    </div>

                    <div className="flex items-start gap-2.5">
                      {scene.customImageDataUrl && (
                        <div className="relative shrink-0">
                          <img
                            src={scene.customImageDataUrl}
                            alt="Custom scene"
                            className="h-14 w-10 rounded-lg object-cover border border-emerald-500/40"
                          />
                          <button
                            type="button"
                            onClick={() =>
                              motion.updateFacelessScene(scene.id, {
                                customImageDataUrl: undefined,
                                customImageName: undefined,
                              })
                            }
                            className="absolute -top-1.5 -right-1.5 rounded-full bg-black/90 p-0.5 text-white/75 hover:text-red-300 cursor-pointer"
                            title="Use AI generated art instead"
                          >
                            <X className="h-2.5 w-2.5" />
                          </button>
                        </div>
                      )}
                      <div className="flex-1">
                        <label className="block text-[10px] text-white/45 mb-1 flex items-center gap-1">
                          <ImageIcon className="h-3 w-3 text-indigo-400" />
                          {scene.customImageDataUrl
                            ? `Using custom image (${scene.customImageName})`
                            : "AI Artwork Prompt (FLUX.2 Klein 4B)"}
                        </label>
                        {!scene.customImageDataUrl && (
                          <input
                            type="text"
                            value={scene.visualPrompt}
                            onChange={(e) =>
                              motion.updateFacelessScene(scene.id, {
                                visualPrompt: e.target.value,
                              })
                            }
                            className="w-full rounded-lg border border-white/10 bg-black/40 px-2.5 py-1.5 text-[11px] text-white/80 focus:border-indigo-500 focus:outline-none"
                          />
                        )}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* RIGHT: FINISH SETTINGS + RENDER + RESULT PLAYER (5 cols) */}
          <div className="lg:col-span-5 space-y-4">
            {/* Render / Result Stage */}
            <div className="glass-card border border-white/10 p-5 space-y-4">
              {isRendering && motion.facelessJob ? (
                <div className="flex min-h-[340px] flex-col items-center justify-center rounded-xl bg-black/55 border border-amber-500/30 p-6 text-center">
                  <Loader2 className="h-9 w-9 animate-spin text-amber-400 mb-3" />
                  <h4 className="text-sm font-semibold text-white">
                    Building Your 9:16 YouTube Short
                  </h4>
                  <p className="mt-1 text-xs text-amber-200/90 max-w-xs">
                    {motion.facelessJob.stage}
                  </p>
                  <div className="mt-4 w-full space-y-1.5">
                    <div className="flex justify-between text-[11px] font-mono text-amber-300">
                      <span className="inline-flex items-center gap-1">
                        <Clock className="h-3 w-3" />
                        {motion.facelessJob.elapsed}s
                      </span>
                      <span>{motion.facelessJob.progress ?? 5}%</span>
                    </div>
                    <div className="h-2.5 w-full rounded-full bg-white/10 overflow-hidden">
                      <div
                        className="h-full bg-gradient-to-r from-amber-500 via-rose-500 to-indigo-500 transition-all duration-500"
                        style={{
                          width: `${Math.max(4, motion.facelessJob.progress ?? 5)}%`,
                        }}
                      />
                    </div>
                  </div>
                  <p className="mt-3 text-[10px] text-white/45">
                    Runs sequentially so your 16 GB Mac stays cool &amp; fast.
                  </p>
                  <button
                    type="button"
                    onClick={() => void motion.cancelFacelessJob()}
                    className="mt-4 inline-flex items-center gap-1.5 rounded-lg border border-red-500/30 bg-red-500/10 px-3.5 py-1.5 text-xs font-medium text-red-300 hover:bg-red-500/20 cursor-pointer"
                  >
                    <X className="h-3.5 w-3.5" />
                    Cancel
                  </button>
                </div>
              ) : motion.facelessResultUrl ? (
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-300">
                      <span className="h-2 w-2 rounded-full bg-emerald-400" />
                      Finished 1080×1920 Short Ready
                    </span>
                    <span className="text-[10px] text-white/45">
                      Saved to ~/Pictures/Alterx
                    </span>
                  </div>
                  <div className="overflow-hidden rounded-xl border border-white/15 bg-black">
                    <video
                      key={motion.facelessResultUrl}
                      src={motion.facelessResultUrl}
                      controls
                      playsInline
                      className="mx-auto max-h-[440px] w-full object-contain"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={handleDownloadOutput}
                      className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 px-3 py-2.5 text-xs font-semibold text-white cursor-pointer"
                    >
                      <Download className="h-3.5 w-3.5" />
                      Download MP4
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        void motion.sendVideoUrlToClipper(
                          motion.facelessResultUrl!,
                          motion.facelessPlan?.title || "Faceless Short",
                        )
                      }
                      className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-white/15 bg-white/5 hover:bg-white/10 px-3 py-2.5 text-xs font-semibold text-white cursor-pointer"
                    >
                      <Scissors className="h-3.5 w-3.5" />
                      Edit in Clipper
                      <ArrowRight className="h-3 w-3" />
                    </button>
                  </div>
                </div>
              ) : (
                <div className="space-y-4">
                  <h3 className="text-sm font-semibold text-white">
                    Style &amp; Finishing Touches
                  </h3>

                  {/* Captions */}
                  <div>
                    <label className="block text-[11px] font-medium text-white/60 mb-1.5">
                      Kinetic Captions
                    </label>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                      {CAPTION_STYLES.map((cp) => (
                        <button
                          key={cp.id}
                          type="button"
                          onClick={() => motion.setFacelessCaptionPreset(cp.id)}
                          className={cn(
                            "rounded-lg border px-2 py-1.5 text-[11px] font-medium transition cursor-pointer",
                            motion.facelessCaptionPreset === cp.id
                              ? "border-amber-500 bg-amber-500/20 text-amber-200"
                              : "border-white/10 bg-white/[0.03] text-white/65 hover:text-white",
                          )}
                        >
                          {cp.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Background Music + Auto-Duck */}
                  <div className="space-y-2">
                    <label className="block text-[11px] font-medium text-white/60 flex items-center gap-1.5">
                      <Music className="h-3.5 w-3.5 text-emerald-400" />
                      Background Music (Auto-Ducks Under Voice)
                    </label>
                    <div className="grid grid-cols-2 gap-1.5">
                      {BGM_OPTIONS.map((b) => (
                        <button
                          key={b.id}
                          type="button"
                          onClick={() => motion.setFacelessBgmPreset(b.id)}
                          className={cn(
                            "rounded-lg border px-2.5 py-1.5 text-[11px] font-medium text-left transition cursor-pointer",
                            motion.facelessBgmPreset === b.id
                              ? "border-emerald-500 bg-emerald-500/20 text-emerald-200"
                              : "border-white/10 bg-white/[0.03] text-white/65 hover:text-white",
                          )}
                        >
                          {b.label}
                        </button>
                      ))}
                    </div>
                    {motion.facelessBgmPreset !== "none" && (
                      <div className="flex items-center justify-between text-[10px] text-white/55 pt-1">
                        <span>
                          Music Level: {Math.round(motion.facelessBgmVolume * 100)}%
                        </span>
                        <input
                          type="range"
                          min={0.06}
                          max={0.35}
                          step={0.02}
                          value={motion.facelessBgmVolume}
                          onChange={(e) =>
                            motion.setFacelessBgmVolume(Number(e.target.value))
                          }
                          className="w-32 accent-emerald-500"
                        />
                      </div>
                    )}
                  </div>

                  {/* Watermark + Toggles */}
                  <div className="space-y-2.5 pt-1 border-t border-white/10">
                    <input
                      type="text"
                      value={motion.facelessWatermark}
                      onChange={(e) =>
                        motion.setFacelessWatermark(e.target.value)
                      }
                      placeholder="@YourChannelHandle (optional watermark)"
                      className="w-full rounded-lg border border-white/15 bg-black/50 px-3 py-2 text-xs text-white placeholder-white/40"
                    />
                    <div className="flex flex-wrap gap-4 text-[11px] text-white/75">
                      <label className="inline-flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={motion.facelessShowProgressBar}
                          onChange={(e) =>
                            motion.setFacelessShowProgressBar(e.target.checked)
                          }
                          className="accent-amber-500"
                        />
                        Retention Progress Bar
                      </label>
                      <label className="inline-flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={motion.facelessAudioPolish}
                          onChange={(e) =>
                            motion.setFacelessAudioPolish(e.target.checked)
                          }
                          className="accent-emerald-500"
                        />
                        Studio Voice Polish
                      </label>
                    </div>
                  </div>
                </div>
              )}

              {motion.facelessJob?.status === "error" && (
                <div className="rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-200 flex items-start gap-2">
                  <AlertCircle className="h-4 w-4 text-red-400 shrink-0 mt-0.5" />
                  <span className="break-words">{motion.facelessJob.error}</span>
                </div>
              )}

              {/* Primary Render CTA */}
              <button
                type="button"
                disabled={!localOnline || isRendering}
                onClick={() => void motion.runRenderFacelessShort()}
                className={cn(
                  "w-full inline-flex items-center justify-center gap-2 rounded-xl px-5 py-3 text-sm font-semibold text-white shadow-lg transition cursor-pointer",
                  localOnline && !isRendering
                    ? "bg-gradient-to-r from-amber-500 to-rose-600 hover:from-amber-400 hover:to-rose-500 shadow-rose-600/25"
                    : "bg-white/10 text-white/40 cursor-not-allowed shadow-none",
                )}
              >
                {isRendering ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Generating YouTube Short...
                  </>
                ) : (
                  <>
                    <Play className="h-4 w-4 fill-current" />
                    {motion.facelessResultUrl
                      ? "Re-Render Complete 9:16 Short"
                      : "Generate Complete 9:16 Short ($0 Local)"}
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* AUTO YOUTUBE UPLOAD KIT FOR THIS FACELESS SHORT */}
      {motion.facelessPlan && (
        <YouTubeKitCard
          kit={motion.facelessPlan.youtubeKit}
          modelName={motion.facelessPlanModel}
          canGenerate={false}
          canExtractThumbnail={Boolean(motion.facelessResultItem?.id)}
          extractingThumbnail={motion.extractingThumbnail}
          onExtractThumbnail={() => void handleGrabThumbnail()}
        />
      )}
    </div>
  );
}
