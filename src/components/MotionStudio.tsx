import { useState } from "react";
import {
  ChevronDown,
  Cpu,
  Film,
  Infinity as InfinityIcon,
  Loader2,
  Scissors,
  Sparkles,
  Wand2,
  Zap,
} from "lucide-react";
import type { EditEngine, LocalAiHealth, LocalGalleryItem } from "../types";
import type { useMotion } from "../hooks/use-motion";
import { AnimatePhotoWorkspace } from "./AnimatePhotoWorkspace";
import { VideoClipperWorkspace } from "./VideoClipperWorkspace";
import { FacelessShortsWorkspace } from "./FacelessShortsWorkspace";
import { cn } from "../lib/utils";

type MotionController = ReturnType<typeof useMotion>;

interface MotionStudioProps {
  motion: MotionController;
  engine: EditEngine;
  onEngineChange: (engine: EditEngine) => void;
  localHealth: LocalAiHealth | null;
  checkingLocal: boolean;
  photoStudioImageUrl: string | null;
  onTryConnectLocal: () => Promise<void>;
  onOpenSetupModal: () => void;
  onOpenThumbnailInPhotoStudio: (item: LocalGalleryItem) => void;
}

export function MotionStudio({
  motion,
  engine,
  onEngineChange,
  localHealth,
  checkingLocal,
  photoStudioImageUrl,
  onTryConnectLocal,
  onOpenSetupModal,
  onOpenThumbnailInPhotoStudio,
}: MotionStudioProps) {
  const [showHardwareDetails, setShowHardwareDetails] = useState(false);
  const localConnected = Boolean(localHealth?.ok);
  const vcap = localHealth?.video;

  return (
    <main className="mx-auto max-w-7xl px-4 py-6 pb-16 space-y-5">
      {/* CLEAN, DE-CLUTTERED MOTION TOOLBAR */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        {/* 3 SIMPLE CREATOR TABS */}
        <div className="inline-flex flex-wrap items-center gap-1 rounded-xl border border-white/10 bg-white/[0.04] p-1 self-start">
          <button
            type="button"
            onClick={() => motion.setMotionTab("clipper")}
            className={cn(
              "inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-semibold transition cursor-pointer",
              motion.motionTab === "clipper"
                ? "bg-gradient-to-r from-emerald-600 to-teal-600 text-white shadow-md shadow-emerald-600/25"
                : "text-white/70 hover:text-white hover:bg-white/5",
            )}
          >
            <Scissors className="h-3.5 w-3.5" />
            <span>Shorts Clipper</span>
          </button>

          <button
            type="button"
            onClick={() => motion.setMotionTab("faceless")}
            className={cn(
              "inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-semibold transition cursor-pointer",
              motion.motionTab === "faceless"
                ? "bg-gradient-to-r from-amber-500 to-rose-600 text-white shadow-md shadow-rose-600/25"
                : "text-white/70 hover:text-white hover:bg-white/5",
            )}
          >
            <Wand2 className="h-3.5 w-3.5" />
            <span>Faceless Shorts</span>
            <span className="rounded-full bg-black/25 px-1.5 py-0.2 text-[9px] font-bold uppercase tracking-wider">
              New
            </span>
          </button>

          <button
            type="button"
            onClick={() => motion.setMotionTab("animate")}
            className={cn(
              "inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-semibold transition cursor-pointer",
              motion.motionTab === "animate"
                ? "bg-gradient-to-r from-indigo-600 to-purple-600 text-white shadow-md shadow-indigo-600/25"
                : "text-white/70 hover:text-white hover:bg-white/5",
            )}
          >
            <Film className="h-3.5 w-3.5" />
            <span>Animate Photo</span>
          </button>
        </div>

        {/* RIGHT: COMPACT ENGINE TOGGLE + COLLAPSIBLE SYSTEM STATUS */}
        <div className="flex flex-wrap items-center gap-2">
          {localConnected && vcap && (
            <button
              type="button"
              onClick={() => setShowHardwareDetails((prev) => !prev)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.03] hover:bg-white/[0.07] px-3 py-1.5 text-[11px] text-white/70 transition cursor-pointer"
              title="Toggle local engine status details"
            >
              <span className="h-2 w-2 rounded-full bg-emerald-400" />
              <span>Mac AI Ready</span>
              <ChevronDown
                className={cn(
                  "h-3 w-3 text-white/50 transition-transform",
                  showHardwareDetails && "rotate-180",
                )}
              />
            </button>
          )}

          <div className="inline-flex items-center gap-1 rounded-xl border border-white/10 bg-white/[0.04] p-1">
            <button
              type="button"
              disabled={checkingLocal}
              onClick={() => {
                if (localConnected) {
                  onEngineChange("local");
                } else {
                  void onTryConnectLocal();
                }
              }}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition cursor-pointer",
                engine === "local"
                  ? "bg-emerald-600 text-white shadow-md shadow-emerald-600/25"
                  : "text-white/70 hover:text-white hover:bg-white/5",
              )}
            >
              {checkingLocal ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin text-emerald-300" />
              ) : (
                <InfinityIcon className="h-3.5 w-3.5" />
              )}
              <span>{checkingLocal ? "Checking..." : "Local ($0)"}</span>
            </button>

            <button
              type="button"
              onClick={() => onEngineChange("cloud")}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition cursor-pointer",
                engine === "cloud"
                  ? "bg-indigo-600 text-white shadow-md shadow-indigo-600/25"
                  : "text-white/70 hover:text-white hover:bg-white/5",
              )}
            >
              <Zap className="h-3.5 w-3.5" />
              <span>Cloud</span>
            </button>
          </div>
        </div>
      </div>

      {/* OPTIONAL EXPANDED HARDWARE DETAILS (HIDDEN BY DEFAULT FOR CALM UI) */}
      {showHardwareDetails && localConnected && vcap && (
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-white/10 bg-white/[0.025] px-3.5 py-2.5 text-[11px] text-white/70 animate-in fade-in duration-150">
          <span className="inline-flex items-center gap-1.5 font-semibold text-white">
            <Cpu className="h-3.5 w-3.5 text-emerald-400" />
            Apple Silicon ({vcap.ramGb ?? 16} GB RAM · {vcap.diskFreeGb ?? "?"} GB free):
          </span>
          <span className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-emerald-300">
            FFmpeg {vcap.ffmpeg.hasLibass ? "+ libass" : ""}
          </span>
          <span
            className={cn(
              "rounded-full px-2 py-0.5 border",
              vcap.whisper.installed
                ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
                : "border-white/10 bg-white/5 text-white/45",
            )}
          >
            Whisper Captions {vcap.whisper.installed ? "Ready" : "Off"}
          </span>
          <span
            className={cn(
              "rounded-full px-2 py-0.5 border",
              vcap.tts?.installed
                ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
                : "border-white/10 bg-white/5 text-white/45",
            )}
          >
            Kokoro Voice {vcap.tts?.installed ? "Ready" : "Off"}
          </span>
          <span
            className={cn(
              "rounded-full px-2 py-0.5 border",
              vcap.ytDlp?.installed
                ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
                : "border-white/10 bg-white/5 text-white/45",
            )}
          >
            Link Importer {vcap.ytDlp?.installed ? "Ready" : "Off"}
          </span>
          <span
            className={cn(
              "rounded-full px-2 py-0.5 border",
              vcap.portrait.installed
                ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
                : "border-white/10 bg-white/5 text-white/45",
            )}
          >
            Living Portrait {vcap.portrait.installed ? "Ready" : "Off"}
          </span>
          <span
            className={cn(
              "rounded-full px-2 py-0.5 border",
              vcap.cinematic.installed
                ? "border-indigo-500/30 bg-indigo-500/10 text-indigo-300"
                : "border-white/10 bg-white/5 text-white/45",
            )}
          >
            AI Video {vcap.cinematic.installed ? "Ready" : "Off"}
          </span>
          {localHealth?.ollama?.connected && (
            <span className="inline-flex items-center gap-1 rounded-full border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-amber-200">
              <Sparkles className="h-3 w-3" />
              Ollama AI
            </span>
          )}
        </div>
      )}

      {/* ACTIVE WORKFLOW */}
      {motion.motionTab === "clipper" ? (
        <VideoClipperWorkspace
          motion={motion}
          engine={engine}
          localHealth={localHealth}
          onEngineChange={onEngineChange}
          onTryConnectLocal={onTryConnectLocal}
          onOpenThumbnailInPhotoStudio={onOpenThumbnailInPhotoStudio}
        />
      ) : motion.motionTab === "faceless" ? (
        <FacelessShortsWorkspace
          motion={motion}
          localHealth={localHealth}
          onTryConnectLocal={onTryConnectLocal}
          onOpenSetupModal={onOpenSetupModal}
          onOpenThumbnailInPhotoStudio={onOpenThumbnailInPhotoStudio}
        />
      ) : (
        <AnimatePhotoWorkspace
          motion={motion}
          localHealth={localHealth}
          photoStudioImageUrl={photoStudioImageUrl}
          onTryConnectLocal={onTryConnectLocal}
          onOpenSetupModal={onOpenSetupModal}
          onSwitchToClipper={() => motion.setMotionTab("clipper")}
        />
      )}
    </main>
  );
}
