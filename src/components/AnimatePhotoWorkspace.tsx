import { useRef, useState } from "react";
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  Camera,
  Check,
  ChevronDown,
  Clock,
  Cpu,
  Download,
  Film,
  Image as ImageIcon,
  Loader2,
  Move,
  Play,
  Scissors,
  Smile,
  Sparkles,
  Upload,
  Video,
  Wand2,
  X,
} from "lucide-react";
import type {
  AnimateEngineMode,
  CameraMotionPreset,
  LocalAiHealth,
  VideoAspectPreset,
} from "../types";
import type { useMotion } from "../hooks/use-motion";
import { SAMPLE_PHOTOS } from "../lib/studio-engine";
import { cn } from "../lib/utils";
import { WebcamRecorderModal } from "./WebcamRecorderModal";

type MotionController = ReturnType<typeof useMotion>;

interface AnimatePhotoWorkspaceProps {
  motion: MotionController;
  localHealth: LocalAiHealth | null;
  photoStudioImageUrl: string | null;
  onTryConnectLocal: () => Promise<void>;
  onOpenSetupModal: () => void;
  onSwitchToClipper: () => void;
}

const CAMERA_PRESETS: Array<{
  id: CameraMotionPreset;
  label: string;
  desc: string;
}> = [
  { id: "dolly_in", label: "Slow Zoom In", desc: "Smooth cinematic push forward" },
  { id: "dolly_out", label: "Cinematic Pull Out", desc: "Dramatic reveal zoom back" },
  { id: "pan_right", label: "Pan Right", desc: "Steady horizontal camera glide" },
  { id: "pan_left", label: "Pan Left", desc: "Reverse horizontal slide" },
  { id: "orbit_breathe", label: "Subtle Float", desc: "Organic breathing parallax" },
];

const CINEMATIC_PROMPT_IDEAS = [
  "A glowing paper lantern drifting over a rain-slicked Tokyo canal at twilight, neon reflections, 35mm film",
  "Subtle golden hour breeze moving hair and clothing, soft 35mm cinematic camera push-in, photorealistic",
  "Ocean waves rolling gently over black volcanic sand at sunrise, warm volumetric mist, serene documentary shot",
];

const DEFAULT_PORTRAIT_PRESETS = [
  {
    id: "natural-smile",
    name: "Natural Smile & Blink",
    description: "Warm smile with subtle head tilt and realistic blinks",
    filename: "d14.mp4",
  },
  {
    id: "conversational",
    name: "Conversational Talk",
    description: "Expressive speaking head motion",
    filename: "d0.mp4",
  },
  {
    id: "gentle-nod",
    name: "Gentle Nod & Glance",
    description: "Subtle listening nod and natural gaze shift",
    filename: "d6.mp4",
  },
  {
    id: "expressive-look",
    name: "Expressive Portrait",
    description: "Dynamic eyebrows, smile, and smooth head motion",
    filename: "d11.mp4",
  },
  {
    id: "subtle-breathe",
    name: "Subtle Living Photo",
    description: "Calm micro-expressions for headshots",
    filename: "d3.mp4",
  },
];

export function AnimatePhotoWorkspace({
  motion,
  localHealth,
  photoStudioImageUrl,
  onTryConnectLocal,
  onOpenSetupModal,
  onSwitchToClipper,
}: AnimatePhotoWorkspaceProps) {
  const photoInputRef = useRef<HTMLInputElement | null>(null);
  const drivingInputRef = useRef<HTMLInputElement | null>(null);
  const [webcamOpen, setWebcamOpen] = useState(false);
  const [showAdvanced, setShowAdvanced] = useState(false);

  const localOnline = Boolean(localHealth?.ok);
  const videoCap = localHealth?.video;
  const portraitReady = Boolean(videoCap?.portrait?.installed);
  const cinematicReady = Boolean(videoCap?.cinematic?.installed);
  const portraitPresets =
    videoCap?.portrait?.presets && videoCap.portrait.presets.length > 0
      ? videoCap.portrait.presets
      : DEFAULT_PORTRAIT_PRESETS;

  const isGenerating =
    motion.animateJob?.status === "queued" ||
    motion.animateJob?.status === "running";

  const needsPhoto =
    motion.animateMode === "fast_portrait" ||
    motion.animateMode === "camera_25d";

  const handlePhotoFile = (files: FileList | null) => {
    const file = files?.[0];
    if (!file || !file.type.startsWith("image/")) return;
    void motion.uploadPhotoFileForAnimation(file);
  };

  const handleDrivingFile = (files: FileList | null) => {
    const file = files?.[0];
    if (!file) return;
    void motion.uploadDrivingVideoFile(file);
  };

  const handleDownloadResult = async () => {
    if (!motion.animateResultUrl) return;
    try {
      const res = await fetch(motion.animateResultUrl);
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `alterx-motion-${Date.now()}.mp4`;
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      window.open(motion.animateResultUrl, "_blank");
    }
  };

  // Plain-English, goal-first cards instead of intimidating model names
  const modeCards: Array<{
    id: AnimateEngineMode;
    title: string;
    badge: string;
    desc: string;
    icon: typeof Smile;
    accent: string;
  }> = [
    {
      id: "camera_25d",
      title: "Instant Camera Motion",
      badge: "~3 seconds",
      desc: "Add smooth movie zoom, pan, or float to any photo",
      icon: Move,
      accent: "sky",
    },
    {
      id: "fast_portrait",
      title: "Living Portrait",
      badge: "~20 seconds",
      desc: "Make a face smile, blink, nod, or copy your webcam",
      icon: Smile,
      accent: "emerald",
    },
    {
      id: "cinematic_ai",
      title: "Text → AI Video",
      badge: "~2 minutes",
      desc: "Type any scene description to generate a short clip from scratch",
      icon: Film,
      accent: "indigo",
    },
  ];

  const canRun =
    localOnline &&
    !isGenerating &&
    (motion.animateMode === "cinematic_ai"
      ? Boolean(motion.cinematicPrompt.trim()) && cinematicReady
      : Boolean(motion.sourcePhotoUrl) &&
        (motion.animateMode === "camera_25d" || portraitReady));

  const handleRun = () => {
    if (motion.animateMode === "fast_portrait") {
      void motion.runPortraitAnimate();
    } else if (motion.animateMode === "camera_25d") {
      void motion.runCameraAnimate();
    } else {
      void motion.runCinematicGenerate();
    }
  };

  return (
    <div className="space-y-5">
      {/* Simple 3-Goal Selector */}
      <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
        {modeCards.map((card) => {
          const Icon = card.icon;
          const active = motion.animateMode === card.id;
          return (
            <button
              key={card.id}
              type="button"
              onClick={() => motion.setAnimateMode(card.id)}
              className={cn(
                "text-left rounded-2xl border p-4 transition cursor-pointer",
                active
                  ? card.accent === "emerald"
                    ? "border-emerald-500/60 bg-emerald-500/12 shadow-lg shadow-emerald-600/10"
                    : card.accent === "sky"
                      ? "border-sky-500/60 bg-sky-500/12 shadow-lg shadow-sky-600/10"
                      : "border-indigo-500/60 bg-indigo-500/12 shadow-lg shadow-indigo-600/10"
                  : "border-white/10 bg-white/[0.03] hover:bg-white/[0.06] hover:border-white/20",
              )}
            >
              <div className="flex items-center justify-between gap-2 mb-1">
                <div className="flex items-center gap-2">
                  <Icon
                    className={cn(
                      "h-4 w-4",
                      card.accent === "emerald"
                        ? "text-emerald-400"
                        : card.accent === "sky"
                          ? "text-sky-400"
                          : "text-indigo-400",
                    )}
                  />
                  <span className="text-sm font-semibold text-white">
                    {card.title}
                  </span>
                </div>
                <span className="rounded-full bg-black/40 border border-white/10 px-2 py-0.5 text-[10px] font-medium text-white/70">
                  {card.badge}
                </span>
              </div>
              <p className="text-xs text-white/60 leading-relaxed">
                {card.desc}
              </p>
            </button>
          );
        })}
      </div>

      {/* Local Offline Notice */}
      {!localOnline && (
        <div className="glass-card border border-amber-500/30 bg-amber-500/[0.07] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <Cpu className="h-5 w-5 text-amber-400 shrink-0 mt-0.5" />
            <div className="text-xs text-amber-100/90 space-y-0.5">
              <p className="font-semibold text-white">
                Connect Your Mac to Animate Photos for $0
              </p>
              <p className="text-amber-100/75">
                Runs locally on your Apple Silicon GPU. Or switch to{" "}
                <button
                  type="button"
                  onClick={onSwitchToClipper}
                  className="underline text-indigo-300 hover:text-indigo-200 cursor-pointer"
                >
                  Shorts Clipper
                </button>{" "}
                for cloud video editing.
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
              className="rounded-xl border border-white/15 bg-white/5 hover:bg-white/10 px-3 py-2 text-xs font-medium text-white/80 cursor-pointer"
            >
              Setup
            </button>
          </div>
        </div>
      )}

      {/* Main 2-Pane Workspace */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 items-start">
        {/* LEFT STAGE: Source Photo / Progress / Video Output (7 cols) */}
        <div className="lg:col-span-7 space-y-4">
          <div className="glass-card border border-white/10 p-4 sm:p-5">
            {isGenerating && motion.animateJob ? (
              <div className="flex min-h-[380px] flex-col items-center justify-center rounded-xl bg-black/50 p-6 text-center border border-emerald-500/25">
                <Loader2 className="h-9 w-9 animate-spin text-emerald-400 mb-3" />
                <h3 className="text-base font-semibold text-white">
                  {motion.animateJob.phase === "download"
                    ? "Downloading Model (One-Time Setup)"
                    : "Rendering Video on Your Mac"}
                </h3>
                <p className="mt-1.5 max-w-md text-xs text-emerald-300/90">
                  {motion.animateJob.stage || "Running on Apple Silicon..."}
                </p>

                <div className="mt-4 w-full max-w-md space-y-2">
                  <div className="flex items-center justify-between text-[11px] font-medium">
                    <span className="text-white/70 inline-flex items-center gap-1">
                      <Clock className="h-3.5 w-3.5 text-emerald-400" />
                      {motion.animateJob.elapsed}s elapsed
                    </span>
                    <span className="font-mono text-emerald-300">
                      {typeof motion.animateJob.progress === "number"
                        ? `${motion.animateJob.progress}%`
                        : "Starting..."}
                      {motion.animateJob.eta
                        ? ` · ~${motion.animateJob.eta} left`
                        : ""}
                    </span>
                  </div>
                  <div className="h-2.5 w-full overflow-hidden rounded-full bg-white/10">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-emerald-500 to-indigo-400 transition-all duration-500"
                      style={{
                        width: `${Math.max(4, motion.animateJob.progress ?? 10)}%`,
                      }}
                    />
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => void motion.cancelAnimateJob()}
                  className="mt-5 inline-flex items-center gap-1.5 rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-1.5 text-xs font-medium text-red-300 hover:bg-red-500/20 cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" />
                  Cancel
                </button>
              </div>
            ) : motion.animateResultUrl ? (
              <div className="space-y-3.5">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span className="h-2 w-2 rounded-full bg-emerald-400" />
                    <span className="text-xs font-semibold text-white">
                      Video Ready
                    </span>
                    {motion.animateResultMeta?.duration && (
                      <span className="rounded-full bg-white/10 px-2 py-0.5 text-[10px] font-mono text-white/75">
                        {motion.animateResultMeta.duration}s
                      </span>
                    )}
                  </div>
                  <span className="text-[11px] text-emerald-300/80">
                    Saved in ~/Pictures/Alterx
                  </span>
                </div>

                <div className="overflow-hidden rounded-xl border border-white/15 bg-black">
                  <video
                    key={motion.animateResultUrl}
                    src={motion.animateResultUrl}
                    controls
                    autoPlay
                    loop
                    playsInline
                    className="mx-auto max-h-[480px] w-full object-contain"
                  />
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void handleDownloadResult()}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 px-4 py-2 text-xs font-semibold text-white cursor-pointer transition"
                    >
                      <Download className="h-3.5 w-3.5" />
                      Download MP4
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        void motion.sendVideoUrlToClipper(
                          motion.animateResultUrl!,
                          motion.animateResultMeta?.label || "Animated Clip",
                        )
                      }
                      className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/35 bg-emerald-500/15 hover:bg-emerald-500/25 px-3.5 py-2 text-xs font-semibold text-emerald-200 cursor-pointer transition"
                    >
                      <Scissors className="h-3.5 w-3.5" />
                      Add Captions in Clipper
                      <ArrowRight className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  {motion.sourcePhotoUrl && (
                    <button
                      type="button"
                      onClick={() =>
                        motion.loadPhotoForAnimation(
                          motion.sourcePhotoUrl!,
                          motion.sourcePhotoLabel,
                        )
                      }
                      className="rounded-lg border border-white/10 bg-white/5 px-3 py-1.5 text-[11px] text-white/70 hover:text-white cursor-pointer"
                    >
                      Back to Photo
                    </button>
                  )}
                </div>
              </div>
            ) : (
              /* Source Photo Dropzone */
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <ImageIcon className="h-4 w-4 text-indigo-400" />
                    <span className="text-xs font-semibold text-white">
                      {motion.animateMode === "cinematic_ai" &&
                      motion.cinematicModel === "wan2.1-1.3b-q4"
                        ? "Photo Not Needed (Pure Text → Video)"
                        : "1. Pick a Photo"}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {photoStudioImageUrl &&
                      photoStudioImageUrl !== motion.sourcePhotoUrl && (
                        <button
                          type="button"
                          onClick={() =>
                            motion.loadPhotoForAnimation(
                              photoStudioImageUrl,
                              "Photo Studio Edit",
                            )
                          }
                          className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-500/40 bg-indigo-500/15 hover:bg-indigo-500/25 px-2.5 py-1 text-[11px] font-semibold text-indigo-200 cursor-pointer"
                        >
                          <Sparkles className="h-3 w-3" />
                          Use Photo Studio Image
                        </button>
                      )}
                    {motion.sourcePhotoUrl && (
                      <button
                        type="button"
                        onClick={() => photoInputRef.current?.click()}
                        className="rounded-lg border border-white/15 bg-white/5 hover:bg-white/10 px-2.5 py-1 text-[11px] text-white/75 cursor-pointer"
                      >
                        Change Photo
                      </button>
                    )}
                  </div>
                </div>

                <input
                  ref={photoInputRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => {
                    handlePhotoFile(e.target.files);
                    e.target.value = "";
                  }}
                />

                {motion.sourcePhotoUrl ? (
                  <div className="relative overflow-hidden rounded-xl border border-white/10 bg-black/50">
                    <img
                      src={motion.sourcePhotoUrl}
                      alt="Source photo for animation"
                      className="mx-auto max-h-[420px] w-full object-contain"
                    />
                  </div>
                ) : (
                  <div
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={(e) => {
                      e.preventDefault();
                      handlePhotoFile(e.dataTransfer.files);
                    }}
                    className="flex min-h-[320px] flex-col items-center justify-center rounded-xl border-2 border-dashed border-white/15 bg-black/30 p-8 text-center hover:border-indigo-500/45 transition"
                  >
                    <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-indigo-500/15 text-indigo-400 border border-indigo-500/30">
                      <Upload className="h-6 w-6" />
                    </div>
                    <h3 className="text-sm font-semibold text-white">
                      {motion.animateMode === "cinematic_ai"
                        ? "Type Your Prompt on the Right to Generate a Video"
                        : "Drop 1 Photo Here to Animate It"}
                    </h3>
                    <p className="mt-1 max-w-sm text-xs text-white/55">
                      {motion.animateMode === "cinematic_ai"
                        ? "No photo needed for Text → AI Video! Your generated clip will play right here."
                        : "Just one single photo is all it takes — upload yours or click the demo button below."}
                    </p>
                    {needsPhoto && (
                      <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
                        <button
                          type="button"
                          onClick={() => photoInputRef.current?.click()}
                          className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 px-4 py-2.5 text-xs font-semibold text-white cursor-pointer transition"
                        >
                          <Upload className="h-3.5 w-3.5" />
                          Choose Photo
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            motion.loadPhotoForAnimation(
                              SAMPLE_PHOTOS[0].secureUrl,
                              SAMPLE_PHOTOS[0].label,
                            )
                          }
                          className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 hover:bg-white/10 px-4 py-2.5 text-xs font-medium text-white/85 cursor-pointer transition"
                        >
                          ⚡ Try Sample Portrait
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {motion.animateJob?.status === "error" && (
              <div className="mt-4 flex items-start gap-2.5 rounded-xl border border-red-500/30 bg-red-500/10 p-3.5 text-xs text-red-200">
                <AlertCircle className="h-4 w-4 shrink-0 text-red-400 mt-0.5" />
                <div className="break-words">{motion.animateJob.error}</div>
              </div>
            )}
          </div>
        </div>

        {/* RIGHT INSPECTOR: Clean Essential Controls (5 cols) */}
        <div className="lg:col-span-5 space-y-4">
          <div className="glass-card border border-white/10 p-5 space-y-5">
            {motion.animateMode === "camera_25d" && (
              <>
                <div>
                  <h3 className="text-sm font-semibold text-white">
                    2. Pick Camera Movement
                  </h3>
                  <p className="mt-0.5 text-xs text-white/55">
                    Works on any photo in ~3 seconds.
                  </p>
                </div>

                <div className="space-y-1.5">
                  {CAMERA_PRESETS.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => motion.setCameraPreset(p.id)}
                      className={cn(
                        "w-full flex items-center justify-between rounded-xl border px-3 py-2.5 text-left transition cursor-pointer",
                        motion.cameraPreset === p.id
                          ? "border-sky-500/60 bg-sky-500/15 text-white"
                          : "border-white/10 bg-white/[0.03] text-white/75 hover:bg-white/[0.06]",
                      )}
                    >
                      <div>
                        <div className="text-xs font-semibold">{p.label}</div>
                        <div className="text-[11px] text-white/50">{p.desc}</div>
                      </div>
                      {motion.cameraPreset === p.id && (
                        <Check className="h-4 w-4 text-sky-400" />
                      )}
                    </button>
                  ))}
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-medium text-white/60 mb-1.5">
                      Length: {motion.cameraDuration}s
                    </label>
                    <input
                      type="range"
                      min={2}
                      max={8}
                      step={1}
                      value={motion.cameraDuration}
                      onChange={(e) =>
                        motion.setCameraDuration(Number(e.target.value))
                      }
                      className="w-full accent-sky-500"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-white/60 mb-1.5">
                      Format
                    </label>
                    <div className="grid grid-cols-2 gap-1">
                      {(["9:16", "16:9", "1:1", "4:5"] as VideoAspectPreset[]).map(
                        (ar) => (
                          <button
                            key={ar}
                            type="button"
                            onClick={() => motion.setCameraAspect(ar)}
                            className={cn(
                              "rounded-lg py-1 text-[11px] font-medium border cursor-pointer",
                              motion.cameraAspect === ar
                                ? "border-sky-500 bg-sky-600/30 text-sky-200"
                                : "border-white/10 bg-white/[0.03] text-white/60",
                            )}
                          >
                            {ar}
                          </button>
                        ),
                      )}
                    </div>
                  </div>
                </div>
              </>
            )}

            {motion.animateMode === "fast_portrait" && (
              <>
                <div>
                  <h3 className="text-sm font-semibold text-white">
                    2. Choose an Expression
                  </h3>
                  <p className="mt-0.5 text-xs text-white/55">
                    Pick a preset expression or copy your own webcam face.
                  </p>
                </div>

                <div className="grid grid-cols-1 gap-1.5">
                  {portraitPresets.map((preset) => {
                    const active =
                      !motion.drivingVideoMeta &&
                      motion.drivingPresetId === preset.id;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => {
                          motion.clearDrivingVideo();
                          motion.setDrivingPresetId(preset.id);
                        }}
                        className={cn(
                          "flex items-center justify-between rounded-xl border px-3 py-2.5 text-left transition cursor-pointer",
                          active
                            ? "border-emerald-500/60 bg-emerald-500/15 text-white"
                            : "border-white/10 bg-white/[0.03] text-white/75 hover:bg-white/[0.06]",
                        )}
                      >
                        <div>
                          <div className="text-xs font-semibold">
                            {preset.name}
                          </div>
                          <div className="text-[11px] text-white/50">
                            {preset.description}
                          </div>
                        </div>
                        {active && (
                          <Check className="h-4 w-4 text-emerald-400 shrink-0" />
                        )}
                      </button>
                    );
                  })}
                </div>

                {/* Webcam / Driving Video */}
                <input
                  ref={drivingInputRef}
                  type="file"
                  accept="video/*"
                  className="hidden"
                  onChange={(e) => {
                    handleDrivingFile(e.target.files);
                    e.target.value = "";
                  }}
                />
                {motion.drivingVideoMeta ? (
                  <div className="flex items-center justify-between rounded-xl border border-emerald-500/35 bg-emerald-500/10 px-3 py-2 text-xs">
                    <span className="flex items-center gap-2 truncate text-emerald-200 font-medium">
                      <Video className="h-4 w-4 text-emerald-400 shrink-0" />
                      {motion.drivingVideoMeta.filename}
                    </span>
                    <button
                      type="button"
                      onClick={motion.clearDrivingVideo}
                      className="p-1 text-white/60 hover:text-white cursor-pointer"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ) : (
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      disabled={!localOnline}
                      onClick={() => setWebcamOpen(true)}
                      className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-white/15 bg-white/5 hover:bg-white/10 px-3 py-2 text-xs font-medium text-white/85 cursor-pointer disabled:opacity-40"
                    >
                      <Camera className="h-3.5 w-3.5 text-emerald-400" />
                      Record Webcam
                    </button>
                    <button
                      type="button"
                      disabled={!localOnline || motion.uploadingDrivingVideo}
                      onClick={() => drivingInputRef.current?.click()}
                      className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-white/15 bg-white/5 hover:bg-white/10 px-3 py-2 text-xs font-medium text-white/85 cursor-pointer disabled:opacity-40"
                    >
                      <Upload className="h-3.5 w-3.5 text-indigo-400" />
                      Driving Video
                    </button>
                  </div>
                )}

                {/* Collapsible Advanced Portrait Settings */}
                <div className="rounded-xl border border-white/10 bg-white/[0.02]">
                  <button
                    type="button"
                    onClick={() => setShowAdvanced((p) => !p)}
                    className="w-full flex items-center justify-between px-3 py-2 text-[11px] font-medium text-white/60 hover:text-white cursor-pointer"
                  >
                    <span>Advanced Options</span>
                    <ChevronDown
                      className={cn(
                        "h-3.5 w-3.5 transition-transform",
                        showAdvanced && "rotate-180",
                      )}
                    />
                  </button>
                  {showAdvanced && (
                    <div className="border-t border-white/10 p-3 grid grid-cols-2 gap-3">
                      <div className="grid grid-cols-3 gap-1">
                        {(["turbo", "speed", "quality"] as const).map((p) => (
                          <button
                            key={p}
                            type="button"
                            onClick={() => motion.setPortraitProfile(p)}
                            className={cn(
                              "rounded-lg py-1.5 text-[10px] font-medium capitalize border cursor-pointer",
                              motion.portraitProfile === p
                                ? "border-emerald-500 bg-emerald-600/30 text-emerald-200"
                                : "border-white/10 bg-white/[0.03] text-white/60",
                            )}
                          >
                            {p}
                          </button>
                        ))}
                      </div>
                      <label className="flex items-center justify-between rounded-lg border border-white/10 bg-white/[0.03] px-2.5 py-1.5 text-[11px] text-white/80 cursor-pointer">
                        <span>Full Scene</span>
                        <input
                          type="checkbox"
                          checked={motion.portraitPasteBack}
                          onChange={(e) =>
                            motion.setPortraitPasteBack(e.target.checked)
                          }
                          className="accent-emerald-500"
                        />
                      </label>
                    </div>
                  )}
                </div>
              </>
            )}

            {motion.animateMode === "cinematic_ai" && (
              <>
                <div>
                  <h3 className="text-sm font-semibold text-white">
                    Describe What You Want to See
                  </h3>
                  <p className="mt-0.5 text-xs text-white/55">
                    Type a short scene description — your Mac generates a brand new animated clip for $0.
                  </p>
                </div>

                {/* Prompt */}
                <div className="space-y-2">
                  <textarea
                    rows={4}
                    value={motion.cinematicPrompt}
                    onChange={(e) => motion.setCinematicPrompt(e.target.value)}
                    placeholder="e.g. A golden retriever puppy running through autumn leaves in slow motion, warm sunlight..."
                    className="w-full rounded-xl border border-white/15 bg-black/50 p-3 text-xs text-white placeholder-white/40 focus:border-indigo-500 focus:outline-none resize-none"
                  />
                  <div className="flex flex-wrap gap-1.5">
                    {CINEMATIC_PROMPT_IDEAS.map((idea, idx) => (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => motion.setCinematicPrompt(idea)}
                        className="rounded-lg border border-white/10 bg-white/[0.04] hover:bg-white/10 px-2.5 py-1 text-[10px] text-white/70 truncate max-w-full cursor-pointer"
                      >
                        ✨ {idea.slice(0, 46)}...
                      </button>
                    ))}
                  </div>
                </div>

                {/* Collapsible Advanced AI Video Options */}
                <div className="rounded-xl border border-white/10 bg-white/[0.02]">
                  <button
                    type="button"
                    onClick={() => setShowAdvanced((p) => !p)}
                    className="w-full flex items-center justify-between px-3 py-2 text-[11px] font-medium text-white/60 hover:text-white cursor-pointer"
                  >
                    <span>
                      Advanced Model &amp; Quality Settings (Wan2.1 · 640×384)
                    </span>
                    <ChevronDown
                      className={cn(
                        "h-3.5 w-3.5 transition-transform",
                        showAdvanced && "rotate-180",
                      )}
                    />
                  </button>
                  {showAdvanced && (
                    <div className="border-t border-white/10 p-3 space-y-3">
                      <div className="grid grid-cols-1 gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            motion.selectCinematicModel("wan2.1-1.3b-q4")
                          }
                          className={cn(
                            "rounded-lg border p-2.5 text-left transition cursor-pointer",
                            motion.cinematicModel === "wan2.1-1.3b-q4"
                              ? "border-emerald-500/60 bg-emerald-500/15"
                              : "border-white/10 bg-white/[0.03]",
                          )}
                        >
                          <div className="flex items-center justify-between text-xs font-semibold text-white">
                            <span>Wan2.1 1.3B (Recommended)</span>
                            <span className="text-[10px] text-emerald-300">
                              16GB Safe
                            </span>
                          </div>
                          <p className="text-[10px] text-white/55 mt-0.5">
                            ~5 GB one-time download · Best speed &amp; stability on M1 Pro
                          </p>
                        </button>

                        <button
                          type="button"
                          onClick={() =>
                            motion.selectCinematicModel("ltx-2-q4")
                          }
                          className={cn(
                            "rounded-lg border p-2.5 text-left transition cursor-pointer",
                            motion.cinematicModel === "ltx-2-q4"
                              ? "border-indigo-500/60 bg-indigo-500/15"
                              : "border-white/10 bg-white/[0.03]",
                          )}
                        >
                          <div className="flex items-center justify-between text-xs font-semibold text-white">
                            <span>LTX-2 (Image + Text to Video)</span>
                            <span className="text-[10px] text-amber-300">
                              Heavy (~20GB)
                            </span>
                          </div>
                        </button>
                      </div>

                      {motion.cinematicModel === "ltx-2-q4" && (
                        <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-2.5 flex items-start gap-2 text-[10px] text-amber-200/90">
                          <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-400 mt-0.5" />
                          <span>
                            Close heavy tabs on 16GB Mac and keep 512×320 resolution.
                          </span>
                        </div>
                      )}

                      <div className="grid grid-cols-2 gap-2.5">
                        <div>
                          <label className="block text-[10px] text-white/55 mb-1">
                            Resolution
                          </label>
                          <select
                            value={`${motion.cinematicWidth}x${motion.cinematicHeight}`}
                            onChange={(e) => {
                              const [w, h] = e.target.value
                                .split("x")
                                .map(Number);
                              motion.setCinematicWidth(w);
                              motion.setCinematicHeight(h);
                            }}
                            className="w-full rounded-lg border border-white/15 bg-black/60 px-2 py-1.5 text-[11px] text-white"
                          >
                            <option value="512x320">512×320 (Fast)</option>
                            <option value="640x384">640×384 (Balanced)</option>
                            <option value="832x480">832×480 (Crisp)</option>
                          </select>
                        </div>
                        <div>
                          <label className="block text-[10px] text-white/55 mb-1">
                            Length
                          </label>
                          <select
                            value={motion.cinematicFrames}
                            onChange={(e) =>
                              motion.setCinematicFrames(Number(e.target.value))
                            }
                            className="w-full rounded-lg border border-white/15 bg-black/60 px-2 py-1.5 text-[11px] text-white"
                          >
                            <option value={25}>~1.5s (Fast)</option>
                            <option value={33}>~2s (Ideal)</option>
                            <option value={49}>~3s (Longer)</option>
                          </select>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              </>
            )}

            {/* Primary CTA */}
            <button
              type="button"
              disabled={!canRun}
              onClick={handleRun}
              className={cn(
                "w-full inline-flex items-center justify-center gap-2 rounded-xl px-5 py-3 text-sm font-semibold text-white transition cursor-pointer shadow-lg",
                canRun
                  ? motion.animateMode === "fast_portrait"
                    ? "bg-emerald-600 hover:bg-emerald-500 shadow-emerald-600/25"
                    : motion.animateMode === "camera_25d"
                      ? "bg-sky-600 hover:bg-sky-500 shadow-sky-600/25"
                      : "bg-indigo-600 hover:bg-indigo-500 shadow-indigo-600/25"
                  : "bg-white/10 text-white/40 cursor-not-allowed shadow-none",
              )}
            >
              {isGenerating ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Rendering...
                </>
              ) : motion.animateMode === "fast_portrait" ? (
                <>
                  <Play className="h-4 w-4 fill-current" />
                  Animate Face ($0 Local)
                </>
              ) : motion.animateMode === "camera_25d" ? (
                <>
                  <Move className="h-4 w-4" />
                  Animate Camera (~3s)
                </>
              ) : (
                <>
                  <Wand2 className="h-4 w-4" />
                  Generate AI Clip ($0 Local)
                </>
              )}
            </button>

            {needsPhoto && !motion.sourcePhotoUrl && (
              <p className="text-[11px] text-center text-white/45">
                Pick a photo on the left (or click Sample Portrait) to begin.
              </p>
            )}
          </div>
        </div>
      </div>

      {webcamOpen && (
        <WebcamRecorderModal
          onClose={() => setWebcamOpen(false)}
          onUseRecording={(file) => {
            setWebcamOpen(false);
            void motion.uploadDrivingVideoFile(file);
          }}
        />
      )}
    </div>
  );
}
