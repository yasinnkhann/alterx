import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  Check,
  ChevronDown,
  Clock,
  Copy,
  Cpu,
  Download,
  ExternalLink,
  Film,
  Layers,
  Link2,
  Loader2,
  Mic,
  Music,
  Plus,
  RefreshCw,
  Scissors,
  Sparkles,
  Subtitles,
  Trash2,
  Upload,
  Volume2,
  VolumeX,
  Wand2,
  X,
} from "lucide-react";
import type {
  BgmPresetId,
  CaptionPosition,
  CaptionPresetId,
  CloudVideoFilter,
  EditEngine,
  LocalAiHealth,
  LocalGalleryItem,
  SmartCropMode,
  TranscriptWord,
  VideoAspectPreset,
} from "../types";
import type { useMotion } from "../hooks/use-motion";
import { SAMPLE_VIDEOS, segmentsToSrt } from "../lib/cloud-video";
import { YouTubeKitCard } from "./YouTubeKitCard";
import { cn } from "../lib/utils";

type MotionController = ReturnType<typeof useMotion>;

interface VideoClipperWorkspaceProps {
  motion: MotionController;
  engine: EditEngine;
  localHealth: LocalAiHealth | null;
  onEngineChange: (engine: EditEngine) => void;
  onTryConnectLocal: () => Promise<void>;
  onOpenThumbnailInPhotoStudio: (item: LocalGalleryItem) => void;
}

const CAPTION_PRESETS: Array<{
  id: CaptionPresetId;
  name: string;
  previewText: string;
  previewClass: string;
}> = [
  {
    id: "hormozi",
    name: "Hormozi Pop",
    previewText: "BOLD YELLOW POP",
    previewClass:
      "font-black uppercase tracking-tight text-yellow-300 drop-shadow-[0_2px_2px_rgba(0,0,0,0.95)]",
  },
  {
    id: "minimal",
    name: "Clean Minimal",
    previewText: "Crisp modern pill",
    previewClass:
      "font-semibold text-white bg-black/70 px-2 py-0.5 rounded-md",
  },
  {
    id: "neon",
    name: "Neon Cyber",
    previewText: "ELECTRIC CYAN",
    previewClass:
      "font-extrabold uppercase text-cyan-300 drop-shadow-[0_0_8px_rgba(217,70,239,0.9)]",
  },
  {
    id: "karaoke",
    name: "Karaoke Fill",
    previewText: "Live word highlight",
    previewClass:
      "font-bold text-emerald-300 drop-shadow-[0_2px_2px_rgba(0,0,0,0.9)]",
  },
  {
    id: "none",
    name: "No Captions",
    previewText: "Clean video only",
    previewClass: "text-white/40 italic",
  },
];

const ASPECT_OPTIONS: Array<{ id: VideoAspectPreset; label: string }> = [
  { id: "9:16", label: "9:16 Shorts" },
  { id: "4:5", label: "4:5 Feed" },
  { id: "1:1", label: "1:1 Square" },
  { id: "16:9", label: "16:9 Wide" },
  { id: "original", label: "Original" },
];

const BGM_OPTIONS: Array<{ id: BgmPresetId; name: string; mood: string }> = [
  { id: "none", name: "No Music", mood: "Original audio" },
  { id: "lofi_chill", name: "Lo-Fi Chill", mood: "Warm podcasts" },
  { id: "dark_suspense", name: "Dark Suspense", mood: "Deep stories" },
  { id: "upbeat_pulse", name: "Upbeat Pulse", mood: "Tech & business" },
  { id: "cinematic_ambient", name: "Cinematic", mood: "Emotional swell" },
];

const CLOUD_FILTERS: Array<{ id: CloudVideoFilter; label: string }> = [
  { id: "none", label: "Original" },
  { id: "enhance", label: "Cinema Boost" },
  { id: "vivid", label: "Vivid Pop" },
  { id: "warm", label: "Warm Film" },
  { id: "bw", label: "B&W Noir" },
];

function formatSec(sec: number): string {
  const s = Math.max(0, sec);
  const mins = Math.floor(s / 60);
  const rem = (s % 60).toFixed(1).padStart(4, "0");
  return `${mins}:${rem}`;
}

export function VideoClipperWorkspace({
  motion,
  engine,
  localHealth,
  onEngineChange,
  onTryConnectLocal,
  onOpenThumbnailInPhotoStudio,
}: VideoClipperWorkspaceProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const audioInputRef = useRef<HTMLInputElement | null>(null);
  const sourceVideoRef = useRef<HTMLVideoElement | null>(null);

  const [previewTab, setPreviewTab] = useState<"source" | "output">("source");
  const [showSafeZone, setShowSafeZone] = useState(true);
  const [showLiveOverlay, setShowLiveOverlay] = useState(true);
  const [playheadTime, setPlayheadTime] = useState(0);
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [linkUrl, setLinkUrl] = useState("");
  const [newCapStart, setNewCapStart] = useState("0");
  const [newCapEnd, setNewCapEnd] = useState("3");
  const [newCapText, setNewCapText] = useState("");
  const [cloudReadyUrl, setCloudReadyUrl] = useState<string | null>(null);

  // Clean collapsible accordions so right panel never feels overwhelming
  const [openBranding, setOpenBranding] = useState(false);
  const [openAudio, setOpenAudio] = useState(false);
  const [selectedBatchPreviewUrl, setSelectedBatchPreviewUrl] = useState<
    string | null
  >(null);

  const localOnline = Boolean(localHealth?.ok);
  const isLocalMode = engine === "local" && localOnline;
  const whisperReady = Boolean(localHealth?.video?.whisper?.installed);
  const ytDlpReady = Boolean(localHealth?.video?.ytDlp?.installed);
  const ollamaReady = Boolean(localHealth?.ollama?.connected);

  const isDownloadingLink =
    motion.downloadJob?.status === "queued" ||
    motion.downloadJob?.status === "running";
  const isTranscribing =
    motion.transcribeJob?.status === "queued" ||
    motion.transcribeJob?.status === "running";
  const isRendering =
    motion.clipJob?.status === "queued" || motion.clipJob?.status === "running";
  const isBatchRendering =
    motion.batchJob?.status === "queued" ||
    motion.batchJob?.status === "running";

  const activeSourcePreviewUrl = isLocalMode
    ? motion.localVideoMeta?.previewUrl || motion.cloudVideoUrl
    : motion.cloudVideoUrl;

  const activeOutputUrl = isLocalMode
    ? selectedBatchPreviewUrl || motion.clipResultUrl
    : motion.cloudTransformedVideoUrl;

  const cloudEncoding = Boolean(
    !isLocalMode &&
      previewTab === "output" &&
      motion.cloudTransformedVideoUrl &&
      cloudReadyUrl !== motion.cloudTransformedVideoUrl,
  );

  useEffect(() => {
    if (!cloudEncoding || !motion.cloudTransformedVideoUrl) return;
    const targetUrl = motion.cloudTransformedVideoUrl;

    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let attempts = 0;

    const probe = async () => {
      if (cancelled) return;
      try {
        const res = await fetch(targetUrl, { method: "HEAD" });
        if (cancelled) return;
        if (res.status === 423 && attempts < 18) {
          attempts += 1;
          timer = setTimeout(probe, 2200);
          return;
        }
        setCloudReadyUrl(targetUrl);
      } catch {
        if (!cancelled) {
          setCloudReadyUrl(targetUrl);
        }
      }
    };

    void probe();
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [cloudEncoding, motion.cloudTransformedVideoUrl]);

  // Flatten transcript words for real-time HTML caption preview synced to <video>
  const allPreviewWords = useMemo<TranscriptWord[]>(() => {
    if (!motion.transcript?.segments.length) return [];
    const out: TranscriptWord[] = [];
    for (const seg of motion.transcript.segments) {
      if (seg.words && seg.words.length > 0) {
        out.push(...seg.words);
      } else {
        const toks = seg.text.trim().split(/\s+/).filter(Boolean);
        const span = Math.max(0.2, seg.end - seg.start);
        const step = span / Math.max(1, toks.length);
        toks.forEach((w, i) => {
          out.push({
            word: w,
            start: seg.start + i * step,
            end: seg.start + (i + 1) * step,
          });
        });
      }
    }
    return out;
  }, [motion.transcript]);

  const activeLiveCaptionChunk = useMemo(() => {
    if (
      motion.captionPreset === "none" ||
      allPreviewWords.length === 0
    ) {
      return null;
    }
    const chunkSize =
      motion.captionPreset === "hormozi" || motion.captionPreset === "neon"
        ? 3
        : 4;
    const chunks: TranscriptWord[][] = [];
    let cur: TranscriptWord[] = [];
    for (const w of allPreviewWords) {
      if (
        cur.length > 0 &&
        (cur.length >= chunkSize || w.start - cur[cur.length - 1].end > 0.65)
      ) {
        chunks.push(cur);
        cur = [];
      }
      cur.push(w);
    }
    if (cur.length > 0) chunks.push(cur);

    const t = playheadTime;
    const hit = chunks.find(
      (c) => t >= c[0].start - 0.05 && t <= c[c.length - 1].end + 0.15,
    );
    if (!hit) return null;
    const activeIdx = Math.max(
      0,
      hit.findIndex((w) => t >= w.start - 0.05 && t <= w.end + 0.08),
    );
    return { words: hit, activeIdx };
  }, [allPreviewWords, motion.captionPreset, playheadTime]);

  const liveProgressPct = useMemo(() => {
    const span = Math.max(0.2, motion.clipEnd - motion.clipStart);
    const rel = Math.max(0, Math.min(span, playheadTime - motion.clipStart));
    return Math.round((rel / span) * 100);
  }, [playheadTime, motion.clipStart, motion.clipEnd]);

  const showLiveHookNow = Boolean(
    motion.hookBanner.trim() &&
      playheadTime >= Math.max(0, motion.clipStart - 0.2) &&
      playheadTime <= motion.clipStart + motion.hookDuration,
  );

  const handleFiles = (files: FileList | null) => {
    const file = files?.[0];
    if (!file) return;
    setPreviewTab("source");
    setSelectedBatchPreviewUrl(null);
    void motion.handleVideoFileUpload(file);
  };

  const handleDownloadOutput = async (urlOverride?: string, titleOverride?: string) => {
    const url = urlOverride || activeOutputUrl;
    if (!url) return;
    try {
      const res = await fetch(url);
      const blob = await res.blob();
      const objUrl = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = objUrl;
      a.download = `${(titleOverride || motion.clipTitle || "alterx-short").replace(/[^a-z0-9-_]+/gi, "-")}.mp4`;
      a.click();
      URL.revokeObjectURL(objUrl);
    } catch {
      window.open(url, "_blank");
    }
  };

  const handleDownloadSrt = () => {
    if (!motion.transcript?.segments.length) return;
    const srt = segmentsToSrt(
      motion.transcript.segments,
      motion.clipStart,
      motion.clipEnd,
    );
    const blob = new Blob([srt], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${(motion.clipTitle || "alterx-captions").replace(/[^a-z0-9-_]+/gi, "-")}.srt`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleCopyCloudUrl = async () => {
    if (!motion.cloudTransformedVideoUrl) return;
    await navigator.clipboard.writeText(motion.cloudTransformedVideoUrl);
    setCopiedUrl(true);
    setTimeout(() => setCopiedUrl(false), 2000);
  };

  const handleExtractThumb = async (galleryIdOverride?: string) => {
    const item = await motion.extractFrameForThumbnail({
      galleryId: galleryIdOverride || motion.clipResultGalleryId || undefined,
      videoId: motion.localVideoMeta?.videoId,
      timestamp:
        !galleryIdOverride && !motion.clipResultGalleryId && playheadTime > 0
          ? playheadTime
          : undefined,
      title: motion.clipTitle || "Shorts Thumbnail",
    });
    if (item) {
      onOpenThumbnailInPhotoStudio(item);
    }
  };

  const seekSourceTo = (sec: number) => {
    if (sourceVideoRef.current) {
      sourceVideoRef.current.currentTime = sec;
      setPlayheadTime(sec);
    }
  };

  // =========================================================================
  // EMPTY STATE: Upload OR Paste YouTube/Podcast Link + Sample Demos
  // =========================================================================
  if (!motion.hasClipVideo) {
    return (
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 items-start">
        <div className="lg:col-span-7 space-y-4">
          <div
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              handleFiles(e.dataTransfer.files);
            }}
            className="glass-card border-2 border-dashed border-white/15 hover:border-emerald-500/50 p-7 sm:p-9 text-center transition"
          >
            <input
              ref={fileInputRef}
              type="file"
              accept="video/mp4,video/quicktime,video/webm,video/*"
              className="hidden"
              onChange={(e) => {
                handleFiles(e.target.files);
                e.target.value = "";
              }}
            />
            <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-emerald-500/20 to-indigo-500/20 border border-emerald-500/30 text-emerald-300">
              {motion.uploadingVideo || isDownloadingLink ? (
                <Loader2 className="h-7 w-7 animate-spin text-emerald-400" />
              ) : (
                <Upload className="h-7 w-7" />
              )}
            </div>

            <h2 className="text-xl font-bold text-white tracking-tight">
              Turn Any Video or Link Into{" "}
              <span className="gradient-text">Viral 9:16 Shorts</span>
            </h2>
            <p className="mx-auto mt-2 max-w-lg text-xs sm:text-sm text-white/60 leading-relaxed">
              Auto captions, dead-air removal, 2-speaker split screen, background music auto-ducking, and AI viral clip finder — all free on your Mac.
            </p>

            {/* Upload OR yt-dlp Link Download Progress */}
            {motion.uploadingVideo && (
              <div className="mx-auto mt-5 max-w-sm space-y-1.5">
                <div className="flex justify-between text-[11px] text-emerald-300">
                  <span>
                    {isLocalMode
                      ? "Loading video into Mac studio..."
                      : "Uploading to Cloud Video..."}
                  </span>
                  <span className="font-mono">{motion.uploadProgress}%</span>
                </div>
                <div className="h-2 rounded-full bg-white/10 overflow-hidden">
                  <div
                    className="h-full bg-gradient-to-r from-emerald-500 to-indigo-500 transition-all"
                    style={{ width: `${Math.max(8, motion.uploadProgress)}%` }}
                  />
                </div>
              </div>
            )}

            {isDownloadingLink && motion.downloadJob && (
              <div className="mx-auto mt-5 max-w-md rounded-xl border border-emerald-500/25 bg-emerald-500/10 p-3.5 space-y-2 text-left">
                <div className="flex items-center justify-between text-xs text-emerald-200">
                  <span className="truncate font-medium">
                    {motion.downloadJob.stage}
                  </span>
                  <span className="font-mono shrink-0 ml-2">
                    {motion.downloadJob.progress ?? 10}%
                    {motion.downloadJob.eta
                      ? ` · ${motion.downloadJob.eta}`
                      : ""}
                  </span>
                </div>
                <div className="h-1.5 rounded-full bg-white/10 overflow-hidden">
                  <div
                    className="h-full bg-emerald-400 transition-all"
                    style={{
                      width: `${Math.max(8, motion.downloadJob.progress ?? 10)}%`,
                    }}
                  />
                </div>
                <button
                  type="button"
                  onClick={() => void motion.cancelDownloadJob()}
                  className="text-[11px] text-red-300 hover:text-red-200 cursor-pointer"
                >
                  Cancel download
                </button>
              </div>
            )}

            {(motion.videoUploadError ||
              motion.downloadJob?.status === "error") && (
              <div className="mx-auto mt-4 max-w-md rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-200">
                {motion.videoUploadError || motion.downloadJob?.error}
              </div>
            )}

            <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
              <button
                type="button"
                disabled={motion.uploadingVideo || isDownloadingLink}
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 px-6 py-3 text-xs sm:text-sm font-semibold text-white shadow-lg shadow-emerald-600/25 cursor-pointer transition disabled:opacity-50"
              >
                <Upload className="h-4 w-4" />
                Upload Video File
              </button>
              <button
                type="button"
                disabled={motion.uploadingVideo || isDownloadingLink}
                onClick={() => void motion.loadSampleVideo(SAMPLE_VIDEOS[0])}
                className="inline-flex items-center gap-2 rounded-xl border border-white/15 bg-white/5 hover:bg-white/10 px-5 py-3 text-xs sm:text-sm font-medium text-white cursor-pointer transition"
              >
                ⚡ Try Sample Video
              </button>
            </div>

            {/* Direct YouTube / Podcast / Video Link Importer */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!linkUrl.trim() || !isLocalMode || isDownloadingLink) return;
                void motion.startDownloadFromUrl(linkUrl);
              }}
              className="mx-auto mt-6 max-w-lg"
            >
              <div className="flex items-center gap-2 rounded-xl border border-white/15 bg-black/45 p-1.5 focus-within:border-emerald-500/60 transition">
                <Link2 className="ml-2 h-4 w-4 text-white/40 shrink-0" />
                <input
                  type="url"
                  value={linkUrl}
                  onChange={(e) => setLinkUrl(e.target.value)}
                  disabled={!isLocalMode || isDownloadingLink}
                  placeholder={
                    isLocalMode && ytDlpReady
                      ? "Or paste a YouTube, Podcast, Twitch, or X video link..."
                      : "Connect Local Mac AI to import YouTube/podcast links"
                  }
                  className="flex-1 bg-transparent px-1.5 py-1.5 text-xs text-white placeholder-white/40 focus:outline-none disabled:opacity-50"
                />
                <button
                  type="submit"
                  disabled={
                    !isLocalMode ||
                    !ytDlpReady ||
                    !linkUrl.trim() ||
                    isDownloadingLink
                  }
                  className="rounded-lg bg-white/10 hover:bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white transition cursor-pointer disabled:opacity-35 shrink-0"
                >
                  Import Link
                </button>
              </div>
            </form>
          </div>
        </div>

        {/* Right Sample Cards */}
        <div className="lg:col-span-5 space-y-3">
          <div className="glass-card border border-white/10 p-5 space-y-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-white">
                Quick Demo Videos
              </span>
              <span className="rounded-full bg-emerald-500/15 border border-emerald-500/25 px-2 py-0.5 text-[10px] font-medium text-emerald-300">
                {isLocalMode ? "Local ($0)" : "Cloud"}
              </span>
            </div>

            <div className="space-y-2.5">
              {SAMPLE_VIDEOS.map((sample) => (
                <button
                  key={sample.id}
                  type="button"
                  disabled={motion.uploadingVideo || isDownloadingLink}
                  onClick={() => void motion.loadSampleVideo(sample)}
                  className="w-full flex items-center justify-between gap-3 rounded-xl border border-white/10 bg-white/[0.03] hover:bg-white/[0.07] hover:border-emerald-500/40 p-3 text-left transition cursor-pointer"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">
                      <Film className="h-5 w-5" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-white truncate">
                        {sample.label}
                      </p>
                      <p className="text-[11px] text-white/50">
                        {sample.category} · {sample.duration}s
                      </p>
                    </div>
                  </div>
                  <span className="shrink-0 rounded-lg bg-white/10 px-2.5 py-1 text-[11px] font-semibold text-white">
                    Open →
                  </span>
                </button>
              ))}
            </div>

            {!isLocalMode && (
              <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/[0.06] p-3 text-[11px] text-emerald-200/90 flex items-center justify-between gap-2">
                <span>
                  Connect Mac for $0 link imports, auto captions &amp; silence cutting.
                </span>
                <button
                  type="button"
                  onClick={() => void onTryConnectLocal()}
                  className="shrink-0 rounded-lg bg-emerald-600 hover:bg-emerald-500 px-2.5 py-1 text-[11px] font-semibold text-white cursor-pointer"
                >
                  Connect
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }

  // =========================================================================
  // WORKSPACE MODE
  // =========================================================================
  return (
    <div className="space-y-5">
      {/* Compact Clip Header */}
      <div className="glass-card border border-white/10 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-500/15 text-emerald-400 border border-emerald-500/30 shrink-0">
            <Scissors className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <input
              type="text"
              value={motion.clipTitle}
              onChange={(e) => motion.setClipTitle(e.target.value)}
              placeholder="Untitled Shorts Clip"
              className="bg-transparent text-sm font-semibold text-white focus:outline-none border-b border-transparent focus:border-emerald-500 max-w-xs truncate"
            />
            <p className="text-[11px] text-white/50">
              {motion.localVideoMeta
                ? `${motion.localVideoMeta.duration}s · ${motion.localVideoMeta.width}×${motion.localVideoMeta.height}`
                : `${motion.activeClipDuration}s · Cloud Video`}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => {
            setSelectedBatchPreviewUrl(null);
            motion.resetClipper();
          }}
          className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/5 hover:bg-white/10 px-3 py-1.5 text-xs font-medium text-white/80 cursor-pointer"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          Change Video
        </button>
      </div>

      {/* Main 2-Pane Clipper Grid */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 items-start">
        {/* LEFT STAGE: Player + Live Preview + Trim + AI Highlights + Transcript (7 cols) */}
        <div className="lg:col-span-7 space-y-5">
          {/* Video Player Card */}
          <div className="glass-card border border-white/10 p-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="inline-flex rounded-lg border border-white/10 bg-black/40 p-0.5 text-xs">
                <button
                  type="button"
                  onClick={() => setPreviewTab("source")}
                  className={cn(
                    "rounded-md px-3 py-1 font-medium transition cursor-pointer",
                    previewTab === "source"
                      ? "bg-indigo-600 text-white"
                      : "text-white/60 hover:text-white",
                  )}
                >
                  Source &amp; Live Preview
                </button>
                <button
                  type="button"
                  disabled={!activeOutputUrl}
                  onClick={() => setPreviewTab("output")}
                  className={cn(
                    "rounded-md px-3 py-1 font-medium transition cursor-pointer disabled:opacity-40",
                    previewTab === "output"
                      ? "bg-emerald-600 text-white"
                      : "text-white/60 hover:text-white",
                  )}
                >
                  {isLocalMode ? "Finished Short" : "Cloud Output"}
                </button>
              </div>

              {previewTab === "source" && (
                <div className="flex items-center gap-3 text-[11px] text-white/65">
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={showLiveOverlay}
                      onChange={(e) => setShowLiveOverlay(e.target.checked)}
                      className="accent-amber-500"
                    />
                    Live Captions
                  </label>
                  {motion.clipAspect === "9:16" && (
                    <label className="inline-flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={showSafeZone}
                        onChange={(e) => setShowSafeZone(e.target.checked)}
                        className="accent-emerald-500"
                      />
                      9:16 Guide
                    </label>
                  )}
                </div>
              )}
            </div>

            {isRendering && motion.clipJob ? (
              <div className="flex min-h-[340px] flex-col items-center justify-center rounded-xl bg-black/55 border border-emerald-500/25 p-6 text-center">
                <Loader2 className="h-9 w-9 animate-spin text-emerald-400 mb-3" />
                <h4 className="text-sm font-semibold text-white">
                  Rendering Your Short on Apple Silicon
                </h4>
                <p className="mt-1 text-xs text-emerald-300/90">
                  {motion.clipJob.stage}
                </p>
                <div className="mt-4 w-full max-w-sm space-y-1.5">
                  <div className="flex justify-between text-[11px] font-mono text-emerald-300">
                    <span>{motion.clipJob.elapsed}s elapsed</span>
                    <span>{motion.clipJob.progress ?? 10}%</span>
                  </div>
                  <div className="h-2 w-full rounded-full bg-white/10 overflow-hidden">
                    <div
                      className="h-full bg-gradient-to-r from-emerald-500 to-indigo-400 transition-all duration-300"
                      style={{
                        width: `${Math.max(5, motion.clipJob.progress ?? 10)}%`,
                      }}
                    />
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void motion.cancelClipJob()}
                  className="mt-4 inline-flex items-center gap-1.5 rounded-lg border border-red-500/30 bg-red-500/10 px-3.5 py-1.5 text-xs font-medium text-red-300 hover:bg-red-500/20 cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" />
                  Cancel
                </button>
              </div>
            ) : previewTab === "output" && !isLocalMode && cloudEncoding ? (
              <div className="flex min-h-[340px] flex-col items-center justify-center rounded-xl bg-black/55 border border-indigo-500/25 p-6 text-center">
                <Loader2 className="h-9 w-9 animate-spin text-indigo-400 mb-3" />
                <h4 className="text-sm font-semibold text-white">
                  Encoding Cloud Video Transformation...
                </h4>
                <p className="mt-1 text-xs text-indigo-200/80 max-w-sm">
                  Cloudinary is rendering your smart crop, trim, filters, and subtitles on the fly.
                </p>
              </div>
            ) : (
              <div className="relative overflow-hidden rounded-xl border border-white/10 bg-black flex items-center justify-center">
                {previewTab === "output" && activeOutputUrl ? (
                  <video
                    key={activeOutputUrl}
                    src={activeOutputUrl}
                    controls
                    playsInline
                    className="max-h-[480px] w-full object-contain"
                  />
                ) : activeSourcePreviewUrl ? (
                  <div className="relative w-full flex items-center justify-center">
                    <video
                      ref={sourceVideoRef}
                      key={activeSourcePreviewUrl}
                      src={activeSourcePreviewUrl}
                      controls
                      playsInline
                      onTimeUpdate={(e) =>
                        setPlayheadTime(e.currentTarget.currentTime)
                      }
                      className="max-h-[440px] w-full object-contain"
                    />

                    {/* Framing Guide: 9:16 Single OR 2-Speaker Split */}
                    {showSafeZone && motion.clipAspect === "9:16" && (
                      motion.cropMode === "split_screen" ? (
                        <div className="pointer-events-none absolute inset-2 grid grid-cols-2 gap-1.5">
                          <div className="rounded-lg border-2 border-dashed border-amber-400/75 flex items-start justify-center pt-2">
                            <span className="rounded bg-black/80 px-2 py-0.5 text-[10px] font-semibold text-amber-300">
                              Top Half (Speaker 1)
                            </span>
                          </div>
                          <div className="rounded-lg border-2 border-dashed border-emerald-400/75 flex items-start justify-center pt-2">
                            <span className="rounded bg-black/80 px-2 py-0.5 text-[10px] font-semibold text-emerald-300">
                              Bottom Half (Speaker 2)
                            </span>
                          </div>
                        </div>
                      ) : (
                        <div className="pointer-events-none absolute inset-y-2 left-1/2 -translate-x-1/2 aspect-[9/16] max-w-full border-2 border-dashed border-emerald-400/65 rounded-lg shadow-[0_0_0_9999px_rgba(0,0,0,0.32)]" />
                      )
                    )}

                    {/* REAL-TIME LIVE OVERLAY PREVIEW (Hook, Captions, Watermark, Progress Bar) */}
                    {showLiveOverlay && (
                      <div className="pointer-events-none absolute inset-0 flex flex-col justify-between px-6 py-8">
                        {/* Top: Watermark + Hook Banner */}
                        <div className="space-y-2">
                          {motion.watermarkText.trim() && (
                            <div className="text-right text-[11px] font-semibold text-white/75 drop-shadow-[0_1px_2px_rgba(0,0,0,0.9)]">
                              {motion.watermarkText.trim()}
                            </div>
                          )}
                          {showLiveHookNow && (
                            <div className="mx-auto max-w-[260px] rounded-lg bg-[#0d0e17]/90 border border-amber-400/40 px-3 py-1.5 text-center text-xs font-black uppercase tracking-tight text-amber-300 shadow-lg">
                              {motion.hookBanner.trim()}
                            </div>
                          )}
                        </div>

                        {/* Middle/Bottom: Live Synced Kinetic Captions */}
                        <div
                          className={cn(
                            "flex flex-col items-center",
                            motion.captionPosition === "top"
                              ? "-mt-auto mb-auto"
                              : motion.captionPosition === "center" ||
                                  motion.cropMode === "split_screen"
                                ? "my-auto"
                                : "mt-auto mb-6",
                          )}
                        >
                          {activeLiveCaptionChunk && (
                            <div
                              className={cn(
                                "px-3 py-1 rounded-lg text-center max-w-[300px] leading-tight transition-all",
                                motion.captionPreset === "minimal" &&
                                  "bg-black/75 backdrop-blur-sm",
                              )}
                              style={{
                                fontSize: `${Math.round(18 * motion.captionFontSize)}px`,
                              }}
                            >
                              {activeLiveCaptionChunk.words.map((w, idx) => {
                                const isActive =
                                  idx === activeLiveCaptionChunk.activeIdx;
                                const label =
                                  motion.captionPreset === "hormozi" ||
                                  motion.captionPreset === "neon"
                                    ? w.word.toUpperCase()
                                    : w.word;
                                return (
                                  <span
                                    key={`${w.start}-${idx}`}
                                    className={cn(
                                      "inline-block mx-1 transition-transform duration-75",
                                      motion.captionPreset === "hormozi" &&
                                        (isActive
                                          ? "font-black text-yellow-300 scale-110 drop-shadow-[0_2px_3px_rgba(0,0,0,0.95)]"
                                          : "font-black text-white drop-shadow-[0_2px_3px_rgba(0,0,0,0.95)]"),
                                      motion.captionPreset === "neon" &&
                                        (isActive
                                          ? "font-extrabold text-cyan-300 scale-110 drop-shadow-[0_0_8px_rgba(217,70,239,0.95)]"
                                          : "font-extrabold text-white drop-shadow-[0_0_6px_rgba(217,70,239,0.85)]"),
                                      motion.captionPreset === "karaoke" &&
                                        (isActive
                                          ? "font-bold text-emerald-300 scale-105 drop-shadow-[0_2px_2px_rgba(0,0,0,0.95)]"
                                          : "font-bold text-white drop-shadow-[0_2px_2px_rgba(0,0,0,0.95)]"),
                                      motion.captionPreset === "minimal" &&
                                        (isActive
                                          ? "font-semibold text-indigo-300"
                                          : "font-semibold text-white/95"),
                                    )}
                                  >
                                    {label}
                                  </span>
                                );
                              })}
                            </div>
                          )}
                        </div>

                        {/* Bottom: Live Retention Progress Bar */}
                        {motion.showProgressBar && (
                          <div className="h-1.5 w-full rounded-full bg-white/25 overflow-hidden">
                            <div
                              className="h-full bg-amber-400 transition-all duration-150"
                              style={{ width: `${liveProgressPct}%` }}
                            />
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                ) : null}
              </div>
            )}

            {/* Trim Range Sliders */}
            <div className="rounded-xl border border-white/10 bg-black/35 p-3.5 space-y-2.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-white flex items-center gap-1.5">
                  <Clock className="h-3.5 w-3.5 text-indigo-400" />
                  Clip Window
                </span>
                <span className="font-mono text-emerald-300">
                  {formatSec(motion.clipStart)} → {formatSec(motion.clipEnd)} (
                  {Math.max(0, motion.clipEnd - motion.clipStart).toFixed(1)}s)
                </span>
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-[10px] text-white/50 mb-1">
                    Start ({formatSec(motion.clipStart)})
                  </label>
                  <input
                    type="range"
                    min={0}
                    max={Math.max(0.5, motion.activeClipDuration - 0.5)}
                    step={0.1}
                    value={motion.clipStart}
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      motion.setClipStart(val);
                      seekSourceTo(val);
                      if (val >= motion.clipEnd - 0.5) {
                        motion.setClipEnd(
                          Math.min(motion.activeClipDuration, val + 1),
                        );
                      }
                    }}
                    className="w-full accent-indigo-500"
                  />
                </div>
                <div>
                  <label className="block text-[10px] text-white/50 mb-1">
                    End ({formatSec(motion.clipEnd)})
                  </label>
                  <input
                    type="range"
                    min={0.5}
                    max={motion.activeClipDuration}
                    step={0.1}
                    value={motion.clipEnd}
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      motion.setClipEnd(val);
                      if (val <= motion.clipStart + 0.5) {
                        motion.setClipStart(Math.max(0, val - 1));
                      }
                    }}
                    className="w-full accent-emerald-500"
                  />
                </div>
              </div>
            </div>

            {motion.clipJob?.status === "error" && (
              <div className="flex items-start gap-2.5 rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-200">
                <AlertCircle className="h-4 w-4 shrink-0 text-red-400 mt-0.5" />
                <div className="break-words">{motion.clipJob.error}</div>
              </div>
            )}
          </div>

          {/* Ollama AI Viral Highlight Finder + BATCH RENDER ALL */}
          {isLocalMode && (
            <div className="glass-card border border-white/10 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Sparkles className="h-4 w-4 text-amber-400" />
                  <h3 className="text-xs font-semibold text-white">
                    AI Viral Highlight Finder
                  </h3>
                  {ollamaReady && (
                    <span className="rounded-full bg-emerald-500/15 border border-emerald-500/25 px-2 py-0.5 text-[10px] text-emerald-300">
                      Ollama
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {motion.highlights.length > 1 && (
                    <button
                      type="button"
                      disabled={isBatchRendering || isRendering}
                      onClick={() => void motion.runBatchHighlightExport()}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-white cursor-pointer disabled:opacity-40 transition"
                    >
                      {isBatchRendering ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Layers className="h-3.5 w-3.5" />
                      )}
                      {isBatchRendering
                        ? `Rendering ${motion.batchJob?.step ?? 1}/${motion.highlights.length}...`
                        : `Render All ${motion.highlights.length} Clips`}
                    </button>
                  )}

                  <button
                    type="button"
                    disabled={
                      !motion.transcript?.segments.length ||
                      motion.suggestingHighlights
                    }
                    onClick={() => void motion.runSuggestHighlights()}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/35 px-3 py-1.5 text-xs font-semibold text-amber-200 cursor-pointer disabled:opacity-40 transition"
                  >
                    {motion.suggestingHighlights ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Wand2 className="h-3.5 w-3.5" />
                    )}
                    Find Best Moments
                  </button>
                </div>
              </div>

              {/* Batch Progress */}
              {isBatchRendering && motion.batchJob && (
                <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/10 p-3 space-y-2">
                  <div className="flex items-center justify-between text-xs text-emerald-200">
                    <span className="truncate font-medium">
                      {motion.batchJob.stage}
                    </span>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="font-mono">
                        {motion.batchJob.progress ?? 5}%
                      </span>
                      <button
                        type="button"
                        onClick={() => void motion.cancelBatchJob()}
                        className="rounded bg-red-500/20 px-2 py-0.5 text-[10px] text-red-200 cursor-pointer"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                  <div className="h-1.5 rounded-full bg-white/10 overflow-hidden">
                    <div
                      className="h-full bg-emerald-400 transition-all"
                      style={{
                        width: `${Math.max(5, motion.batchJob.progress ?? 5)}%`,
                      }}
                    />
                  </div>
                </div>
              )}

              {motion.highlightsError && (
                <p className="text-xs text-red-300">{motion.highlightsError}</p>
              )}

              {motion.highlights.length > 0 ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {motion.highlights.map((clip) => (
                    <button
                      key={clip.id}
                      type="button"
                      onClick={() => {
                        motion.applyHighlightClip(clip);
                        seekSourceTo(clip.start);
                        setPreviewTab("source");
                      }}
                      className="rounded-xl border border-white/10 bg-white/[0.03] hover:bg-indigo-500/15 hover:border-indigo-500/40 p-3 text-left transition cursor-pointer space-y-1.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-white line-clamp-1">
                          {clip.title}
                        </span>
                        <span className="shrink-0 rounded-full bg-emerald-500/20 px-2 py-0.5 text-[10px] font-mono font-bold text-emerald-300">
                          {clip.hookScore}/100
                        </span>
                      </div>
                      <p className="text-[11px] text-white/55 line-clamp-2">
                        {clip.reason}
                      </p>
                      <div className="flex items-center justify-between text-[10px] font-mono text-indigo-300">
                        <span>
                          {formatSec(clip.start)} → {formatSec(clip.end)}
                        </span>
                        <span className="font-sans font-semibold">
                          Load Clip →
                        </span>
                      </div>
                    </button>
                  ))}
                </div>
              ) : (
                <p className="text-[11px] text-white/45">
                  First transcribe your video below, then click <strong>Find Best Moments</strong> to auto-pick viral hooks — or batch-export all of them in 1 click.
                </p>
              )}

              {/* Batch Rendered Clips Tray */}
              {motion.batchResults.length > 0 && (
                <div className="pt-2 border-t border-white/10 space-y-2">
                  <p className="text-[11px] font-semibold text-emerald-300">
                    ✓ {motion.batchResults.length} Batch Clips Saved to ~/Pictures/Alterx
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {motion.batchResults.map((item) => (
                      <div
                        key={item.id}
                        className="flex items-center justify-between gap-2 rounded-lg border border-emerald-500/25 bg-emerald-500/[0.06] px-2.5 py-2"
                      >
                        <button
                          type="button"
                          onClick={() => {
                            if (item.videoUrl) {
                              setSelectedBatchPreviewUrl(item.videoUrl);
                              setPreviewTab("output");
                            }
                          }}
                          className="text-left min-w-0 flex-1 cursor-pointer"
                        >
                          <p className="text-xs font-medium text-white truncate">
                            {item.prompt}
                          </p>
                          <p className="text-[10px] text-emerald-300/80">
                            {item.duration}s · Play preview
                          </p>
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            void handleDownloadOutput(item.videoUrl, item.prompt)
                          }
                          className="rounded-md bg-white/10 hover:bg-emerald-600 p-1.5 text-white cursor-pointer"
                          title="Download MP4"
                        >
                          <Download className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Transcript & Caption Editor */}
          <div className="glass-card border border-white/10 p-4 space-y-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Mic className="h-4 w-4 text-emerald-400" />
                <h3 className="text-xs font-semibold text-white">
                  Auto Subtitles &amp; Transcript
                </h3>
                {motion.transcript && (
                  <span className="rounded-full bg-white/10 px-2 py-0.5 text-[10px] text-white/70">
                    {motion.transcript.segments.length} lines
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {isLocalMode && (
                  <button
                    type="button"
                    disabled={
                      !whisperReady || !motion.localVideoMeta || isTranscribing
                    }
                    onClick={() => void motion.runTranscribe()}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-white cursor-pointer disabled:opacity-40 transition"
                  >
                    {isTranscribing ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Mic className="h-3.5 w-3.5" />
                    )}
                    {isTranscribing
                      ? `Transcribing ${motion.transcribeJob?.progress ?? 0}%`
                      : "Transcribe Free"}
                  </button>
                )}

                {motion.transcript && motion.transcript.segments.length > 0 && (
                  <button
                    type="button"
                    onClick={handleDownloadSrt}
                    className="rounded-lg border border-white/15 bg-white/5 hover:bg-white/10 px-2.5 py-1.5 text-[11px] text-white/80 cursor-pointer"
                  >
                    .SRT
                  </button>
                )}
              </div>
            </div>

            {isTranscribing && motion.transcribeJob && (
              <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/10 p-3 flex items-center justify-between gap-3 text-xs">
                <div className="flex items-center gap-2 text-emerald-200">
                  <Loader2 className="h-4 w-4 animate-spin text-emerald-400" />
                  <span>{motion.transcribeJob.stage}</span>
                </div>
                <button
                  type="button"
                  onClick={() => void motion.cancelTranscribeJob()}
                  className="rounded-md bg-red-500/20 px-2 py-1 text-[11px] text-red-200 cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            )}

            {motion.transcribeJob?.status === "error" && (
              <div className="rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-200">
                {motion.transcribeJob.error}
              </div>
            )}

            {motion.transcript && motion.transcript.segments.length > 0 ? (
              <div className="max-h-56 overflow-y-auto space-y-1.5 pr-1">
                {motion.transcript.segments.map((seg) => (
                  <div
                    key={seg.id}
                    className="flex items-center gap-2 rounded-lg border border-white/10 bg-black/35 px-2.5 py-1.5"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        motion.setClipStart(seg.start);
                        seekSourceTo(seg.start);
                      }}
                      title="Jump here & set clip start"
                      className="shrink-0 rounded bg-white/10 px-1.5 py-0.5 font-mono text-[10px] text-indigo-300 hover:bg-indigo-600 hover:text-white cursor-pointer"
                    >
                      {formatSec(seg.start)}
                    </button>
                    <input
                      type="text"
                      value={seg.text}
                      onChange={(e) =>
                        motion.updateSegmentText(seg.id, e.target.value)
                      }
                      className="flex-1 bg-transparent text-xs text-white/90 focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => motion.removeCaptionSegment(seg.id)}
                      className="p-1 text-white/35 hover:text-red-300 cursor-pointer"
                      title="Delete caption line"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs text-white/45">
                {isLocalMode
                  ? "Click “Transcribe Free” to auto-generate word-synced subtitles, or add lines manually below."
                  : "Add caption lines below and click “Burn .SRT Subtitles” in Cloud mode."}
              </p>
            )}

            {/* Quick Manual Caption Adder */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const s = Math.max(0, parseFloat(newCapStart) || 0);
                const end = Math.max(s + 0.5, parseFloat(newCapEnd) || s + 3);
                motion.addManualCaptionSegment(s, end, newCapText);
                setNewCapStart(String(Math.round(end * 10) / 10));
                setNewCapEnd(
                  String(
                    Math.min(
                      motion.activeClipDuration,
                      Math.round((end + 3) * 10) / 10,
                    ),
                  ),
                );
                setNewCapText("");
              }}
              className="grid grid-cols-12 gap-1.5 pt-1"
            >
              <input
                type="number"
                step="0.5"
                min="0"
                value={newCapStart}
                onChange={(e) => setNewCapStart(e.target.value)}
                placeholder="0s"
                className="col-span-2 rounded-lg border border-white/10 bg-black/50 px-2 py-1.5 text-[11px] font-mono text-white"
              />
              <input
                type="number"
                step="0.5"
                min="0.5"
                value={newCapEnd}
                onChange={(e) => setNewCapEnd(e.target.value)}
                placeholder="3s"
                className="col-span-2 rounded-lg border border-white/10 bg-black/50 px-2 py-1.5 text-[11px] font-mono text-white"
              />
              <input
                type="text"
                value={newCapText}
                onChange={(e) => setNewCapText(e.target.value)}
                placeholder="Add caption line..."
                className="col-span-6 rounded-lg border border-white/10 bg-black/50 px-2.5 py-1.5 text-xs text-white placeholder-white/40"
              />
              <button
                type="submit"
                disabled={!newCapText.trim()}
                className="col-span-2 inline-flex items-center justify-center gap-1 rounded-lg bg-white/10 hover:bg-indigo-600 text-xs font-semibold text-white cursor-pointer disabled:opacity-40"
              >
                <Plus className="h-3.5 w-3.5" />
                Add
              </button>
            </form>
          </div>
        </div>

        {/* RIGHT INSPECTOR: Clean Essential Controls + Pro Accordions (5 cols) */}
        <div className="lg:col-span-5 space-y-4">
          <div className="glass-card border border-white/10 p-5 space-y-5">
            {/* Aspect Ratio */}
            <div>
              <label className="block text-[11px] font-semibold uppercase tracking-wider text-white/50 mb-2">
                Format
              </label>
              <div className="grid grid-cols-3 gap-1.5">
                {ASPECT_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => motion.setClipAspect(opt.id)}
                    className={cn(
                      "rounded-lg px-2 py-1.5 text-[11px] font-medium border transition cursor-pointer",
                      motion.clipAspect === opt.id
                        ? "border-indigo-500 bg-indigo-600/30 text-indigo-200"
                        : "border-white/10 bg-white/[0.03] text-white/60 hover:text-white",
                    )}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Smart Framing (Now with 2-Speaker Split Screen!) */}
            {isLocalMode ? (
              <div>
                <label className="block text-[11px] font-semibold uppercase tracking-wider text-white/50 mb-2">
                  Framing Layout
                </label>
                <div className="grid grid-cols-2 gap-1.5">
                  {(
                    [
                      { id: "smart_face", label: "🎯 Face Track" },
                      { id: "split_screen", label: "👥 2-Speaker Split" },
                      { id: "center", label: "Center Fill" },
                      { id: "original", label: "Fit Original" },
                    ] as Array<{ id: SmartCropMode; label: string }>
                  ).map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => motion.setCropMode(m.id)}
                      className={cn(
                        "rounded-lg px-2.5 py-2 text-[11px] font-medium border transition cursor-pointer",
                        motion.cropMode === m.id
                          ? "border-emerald-500 bg-emerald-600/25 text-emerald-200"
                          : "border-white/10 bg-white/[0.03] text-white/65 hover:text-white",
                      )}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              /* Cloud Filters */
              <div className="space-y-4">
                <div>
                  <label className="block text-[11px] font-semibold uppercase tracking-wider text-white/50 mb-2">
                    Color Look
                  </label>
                  <div className="grid grid-cols-3 gap-1.5">
                    {CLOUD_FILTERS.map((f) => (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => motion.setCloudFilter(f.id)}
                        className={cn(
                          "rounded-lg px-2 py-1.5 text-[11px] font-medium border transition cursor-pointer",
                          motion.cloudFilter === f.id
                            ? "border-indigo-500 bg-indigo-600/30 text-indigo-200"
                            : "border-white/10 bg-white/[0.03] text-white/60 hover:text-white",
                        )}
                      >
                        {f.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-medium text-white/60 mb-1">
                    Speed ({motion.cloudSpeedPercent >= 0 ? "+" : ""}
                    {motion.cloudSpeedPercent}%)
                  </label>
                  <input
                    type="range"
                    min={-25}
                    max={50}
                    step={5}
                    value={motion.cloudSpeedPercent}
                    onChange={(e) =>
                      motion.setCloudSpeedPercent(Number(e.target.value))
                    }
                    className="w-full accent-indigo-500"
                  />
                </div>
              </div>
            )}

            {/* Silence Trimming Toggle */}
            {isLocalMode && (
              <div className="rounded-xl border border-white/10 bg-white/[0.03] px-3.5 py-2.5 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <VolumeX className="h-4 w-4 text-sky-400" />
                  <div>
                    <p className="text-xs font-semibold text-white">
                      Cut Dead Silence
                    </p>
                    <p className="text-[10px] text-white/50">
                      Removes pauses &amp; keeps captions synced
                    </p>
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={motion.trimSilence}
                  onChange={(e) => motion.setTrimSilence(e.target.checked)}
                  className="accent-emerald-500 h-4 w-4 cursor-pointer"
                />
              </div>
            )}

            {/* Caption Style Picker */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label className="block text-[11px] font-semibold uppercase tracking-wider text-white/50">
                  Subtitle Style
                </label>
                {isLocalMode && motion.captionPreset !== "none" && (
                  <div className="inline-flex rounded-md border border-white/10 bg-black/40 p-0.5 text-[10px]">
                    {(["bottom", "center", "top"] as CaptionPosition[]).map(
                      (pos) => (
                        <button
                          key={pos}
                          type="button"
                          onClick={() => motion.setCaptionPosition(pos)}
                          className={cn(
                            "rounded px-2 py-0.5 capitalize cursor-pointer",
                            motion.captionPosition === pos
                              ? "bg-indigo-600 text-white"
                              : "text-white/55 hover:text-white",
                          )}
                        >
                          {pos}
                        </button>
                      ),
                    )}
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 gap-1.5">
                {CAPTION_PRESETS.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => motion.setCaptionPreset(preset.id)}
                    className={cn(
                      "flex items-center justify-between rounded-xl border px-3 py-2 text-left transition cursor-pointer",
                      motion.captionPreset === preset.id
                        ? "border-indigo-500 bg-indigo-600/20"
                        : "border-white/10 bg-white/[0.03] hover:bg-white/[0.06]",
                    )}
                  >
                    <span className="text-xs font-medium text-white/85">
                      {preset.name}
                    </span>
                    <span className={cn("text-[11px]", preset.previewClass)}>
                      {preset.previewText}
                    </span>
                  </button>
                ))}
              </div>
            </div>

            {/* ACCORDION 1: Hook Banner, Retention Progress Bar & @Watermark */}
            {isLocalMode && (
              <div className="rounded-xl border border-white/10 bg-white/[0.025] overflow-hidden">
                <button
                  type="button"
                  onClick={() => setOpenBranding((p) => !p)}
                  className="w-full flex items-center justify-between px-3.5 py-2.5 text-left cursor-pointer hover:bg-white/[0.04]"
                >
                  <div className="flex items-center gap-2">
                    <Sparkles className="h-3.5 w-3.5 text-amber-400" />
                    <span className="text-xs font-semibold text-white">
                      Hook Banner, Progress Bar &amp; @Handle
                    </span>
                  </div>
                  <ChevronDown
                    className={cn(
                      "h-4 w-4 text-white/50 transition-transform",
                      openBranding && "rotate-180",
                    )}
                  />
                </button>

                {openBranding && (
                  <div className="border-t border-white/10 p-3.5 space-y-3">
                    <div>
                      <label className="block text-[10px] text-white/55 mb-1">
                        Top Hook Banner (shown for first {motion.hookDuration}s)
                      </label>
                      <input
                        type="text"
                        value={motion.hookBanner}
                        onChange={(e) => motion.setHookBanner(e.target.value)}
                        placeholder="e.g. WAIT UNTIL HE SAYS THIS..."
                        className="w-full rounded-lg border border-white/15 bg-black/50 px-3 py-1.5 text-xs text-white placeholder-white/35"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] text-white/55 mb-1">
                        Channel Watermark (Anti-Repost)
                      </label>
                      <input
                        type="text"
                        value={motion.watermarkText}
                        onChange={(e) => motion.setWatermarkText(e.target.value)}
                        placeholder="@YourChannel"
                        className="w-full rounded-lg border border-white/15 bg-black/50 px-3 py-1.5 text-xs text-white placeholder-white/35"
                      />
                    </div>
                    <div className="flex items-center justify-between text-xs text-white/80">
                      <span>Animated Retention Progress Bar</span>
                      <input
                        type="checkbox"
                        checked={motion.showProgressBar}
                        onChange={(e) =>
                          motion.setShowProgressBar(e.target.checked)
                        }
                        className="accent-amber-500 h-4 w-4 cursor-pointer"
                      />
                    </div>
                    {motion.captionPreset !== "none" && (
                      <div>
                        <label className="block text-[10px] text-white/55 mb-1">
                          Caption Size: {Math.round(motion.captionFontSize * 100)}%
                        </label>
                        <input
                          type="range"
                          min={0.75}
                          max={1.35}
                          step={0.05}
                          value={motion.captionFontSize}
                          onChange={(e) =>
                            motion.setCaptionFontSize(Number(e.target.value))
                          }
                          className="w-full accent-indigo-500"
                        />
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* ACCORDION 2: Studio Voice Polish & Background Music Auto-Ducking */}
            {isLocalMode && (
              <div className="rounded-xl border border-white/10 bg-white/[0.025] overflow-hidden">
                <button
                  type="button"
                  onClick={() => setOpenAudio((p) => !p)}
                  className="w-full flex items-center justify-between px-3.5 py-2.5 text-left cursor-pointer hover:bg-white/[0.04]"
                >
                  <div className="flex items-center gap-2">
                    <Music className="h-3.5 w-3.5 text-indigo-400" />
                    <span className="text-xs font-semibold text-white">
                      Voice Polish &amp; Background Music
                    </span>
                    {(motion.audioPolish || motion.bgmPreset !== "none") && (
                      <span className="rounded-full bg-emerald-500/20 px-1.5 py-0.2 text-[9px] text-emerald-300">
                        Active
                      </span>
                    )}
                  </div>
                  <ChevronDown
                    className={cn(
                      "h-4 w-4 text-white/50 transition-transform",
                      openAudio && "rotate-180",
                    )}
                  />
                </button>

                {openAudio && (
                  <div className="border-t border-white/10 p-3.5 space-y-3">
                    <label className="flex items-center justify-between text-xs text-white/85 cursor-pointer">
                      <span className="inline-flex items-center gap-1.5">
                        <Volume2 className="h-3.5 w-3.5 text-emerald-400" />
                        Studio Voice Polish (-14 LUFS EQ)
                      </span>
                      <input
                        type="checkbox"
                        checked={motion.audioPolish}
                        onChange={(e) =>
                          motion.setAudioPolish(e.target.checked)
                        }
                        className="accent-emerald-500 h-4 w-4"
                      />
                    </label>

                    <div className="space-y-1.5">
                      <span className="block text-[10px] text-white/55">
                        Royalty-Free Music Bed
                      </span>
                      <div className="grid grid-cols-2 gap-1.5">
                        {BGM_OPTIONS.map((m) => (
                          <button
                            key={m.id}
                            type="button"
                            onClick={() => {
                              motion.clearCustomBgm();
                              motion.setBgmPreset(m.id);
                            }}
                            className={cn(
                              "rounded-lg border px-2.5 py-1.5 text-left transition cursor-pointer",
                              !motion.bgmCustomMeta && motion.bgmPreset === m.id
                                ? "border-indigo-500 bg-indigo-600/25 text-white"
                                : "border-white/10 bg-white/[0.03] text-white/65 hover:text-white",
                            )}
                          >
                            <p className="text-[11px] font-medium">{m.name}</p>
                            <p className="text-[9px] text-white/45 truncate">
                              {m.mood}
                            </p>
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* Custom MP3/WAV Upload */}
                    <input
                      ref={audioInputRef}
                      type="file"
                      accept="audio/*"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) void motion.uploadCustomBgmFile(f);
                        e.target.value = "";
                      }}
                    />
                    {motion.bgmCustomMeta ? (
                      <div className="flex items-center justify-between rounded-lg border border-indigo-500/35 bg-indigo-500/15 px-2.5 py-1.5 text-[11px] text-indigo-200">
                        <span className="truncate">
                          🎵 {motion.bgmCustomMeta.filename}
                        </span>
                        <button
                          type="button"
                          onClick={motion.clearCustomBgm}
                          className="text-white/60 hover:text-white cursor-pointer"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        disabled={motion.uploadingAudio}
                        onClick={() => audioInputRef.current?.click()}
                        className="w-full rounded-lg border border-dashed border-white/15 bg-white/[0.02] hover:bg-white/[0.06] py-1.5 text-[11px] text-white/70 cursor-pointer"
                      >
                        {motion.uploadingAudio
                          ? "Uploading audio..."
                          : "+ Upload Custom MP3 / WAV"}
                      </button>
                    )}

                    {(motion.bgmPreset !== "none" || motion.bgmCustomMeta) && (
                      <div className="space-y-2 pt-1">
                        <div className="flex items-center justify-between text-[11px] text-white/65">
                          <span>
                            Music Volume: {Math.round(motion.bgmVolume * 100)}%
                          </span>
                          <input
                            type="range"
                            min={0.05}
                            max={0.45}
                            step={0.02}
                            value={motion.bgmVolume}
                            onChange={(e) =>
                              motion.setBgmVolume(Number(e.target.value))
                            }
                            className="w-28 accent-indigo-500"
                          />
                        </div>
                        <label className="flex items-center justify-between text-[11px] text-white/75 cursor-pointer">
                          <span>Auto-Duck Music Under Voice</span>
                          <input
                            type="checkbox"
                            checked={motion.bgmAutoDuck}
                            onChange={(e) =>
                              motion.setBgmAutoDuck(e.target.checked)
                            }
                            className="accent-indigo-500"
                          />
                        </label>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Primary Render CTA */}
            {isLocalMode ? (
              <div className="space-y-2.5 pt-1">
                <button
                  type="button"
                  disabled={
                    isRendering || isBatchRendering || !motion.localVideoMeta
                  }
                  onClick={() => {
                    setSelectedBatchPreviewUrl(null);
                    setPreviewTab("output");
                    void motion.runLocalClipExport();
                  }}
                  className={cn(
                    "w-full inline-flex items-center justify-center gap-2 rounded-xl px-5 py-3 text-sm font-semibold text-white transition cursor-pointer shadow-lg",
                    !isRendering && !isBatchRendering && motion.localVideoMeta
                      ? "bg-emerald-600 hover:bg-emerald-500 shadow-emerald-600/25"
                      : "bg-white/10 text-white/40 cursor-not-allowed shadow-none",
                  )}
                >
                  {isRendering ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Rendering Short...
                    </>
                  ) : (
                    <>
                      <Scissors className="h-4 w-4" />
                      Export Short MP4 ($0 Local)
                    </>
                  )}
                </button>

                {activeOutputUrl && (
                  <button
                    type="button"
                    onClick={() => void handleDownloadOutput()}
                    className="w-full inline-flex items-center justify-center gap-2 rounded-xl border border-indigo-500/40 bg-indigo-600/20 hover:bg-indigo-600/35 px-4 py-2.5 text-xs font-semibold text-indigo-100 cursor-pointer transition"
                  >
                    <Download className="h-4 w-4" />
                    Download MP4
                  </button>
                )}
              </div>
            ) : (
              /* Cloud Export Controls */
              <div className="space-y-2.5 pt-1">
                {motion.transcript && motion.transcript.segments.length > 0 && (
                  <button
                    type="button"
                    disabled={motion.syncingCloudSubtitles}
                    onClick={() => {
                      setPreviewTab("output");
                      void motion.syncCloudSubtitles();
                    }}
                    className="w-full inline-flex items-center justify-center gap-2 rounded-xl border border-amber-500/35 bg-amber-500/15 hover:bg-amber-500/25 px-4 py-2.5 text-xs font-semibold text-amber-200 cursor-pointer transition"
                  >
                    {motion.syncingCloudSubtitles ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Subtitles className="h-3.5 w-3.5" />
                    )}
                    {motion.cloudSubtitlePublicId
                      ? "Update Cloud .SRT Subtitles"
                      : "Burn .SRT Subtitles (Cloud)"}
                  </button>
                )}

                <button
                  type="button"
                  disabled={!motion.cloudTransformedVideoUrl}
                  onClick={() => {
                    setPreviewTab("output");
                    void handleDownloadOutput();
                  }}
                  className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 px-5 py-3 text-sm font-semibold text-white shadow-lg shadow-indigo-600/25 cursor-pointer transition"
                >
                  <Download className="h-4 w-4" />
                  Download Cloud MP4
                </button>

                {motion.cloudTransformedVideoUrl && (
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => void handleCopyCloudUrl()}
                      className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.03] px-3 py-2 text-[11px] text-white/75 hover:bg-white/10 cursor-pointer"
                    >
                      {copiedUrl ? (
                        <Check className="h-3 w-3 text-emerald-400" />
                      ) : (
                        <Copy className="h-3 w-3" />
                      )}
                      {copiedUrl ? "Copied" : "Copy URL"}
                    </button>
                    <a
                      href={motion.cloudTransformedVideoUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.03] px-3 py-2 text-[11px] text-white/75 hover:bg-white/10"
                    >
                      <ExternalLink className="h-3 w-3" />
                      Open MP4
                    </a>
                  </div>
                )}

                {!localOnline && (
                  <button
                    type="button"
                    onClick={() => {
                      onEngineChange("local");
                      void onTryConnectLocal();
                    }}
                    className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg border border-emerald-500/25 bg-emerald-500/10 px-3 py-2 text-[11px] font-medium text-emerald-300 hover:bg-emerald-500/20 cursor-pointer"
                  >
                    <Cpu className="h-3.5 w-3.5" />
                    Switch to Local Mac AI ($0)
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* AUTO YOUTUBE UPLOAD KIT + 1-CLICK THUMBNAIL FRAME */}
      {isLocalMode && (
        <YouTubeKitCard
          kit={motion.youtubeKit}
          modelName={motion.youtubeKitModel}
          loading={motion.generatingYouTubeKit}
          error={motion.youtubeKitError}
          canGenerate={Boolean(motion.transcript?.text || motion.clipTitle)}
          canExtractThumbnail={Boolean(
            motion.clipResultGalleryId || motion.localVideoMeta?.videoId,
          )}
          extractingThumbnail={motion.extractingThumbnail}
          onGenerate={() => void motion.runGenerateYouTubeKit()}
          onExtractThumbnail={() => void handleExtractThumb()}
        />
      )}
    </div>
  );
}
