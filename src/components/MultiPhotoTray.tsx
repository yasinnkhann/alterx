import { useState } from "react";
import {
  ArrowLeftRight,
  ImagePlus,
  Sparkles,
  Users,
  Wand2,
  X,
} from "lucide-react";
import type {
  LocalComposeMode,
  LocalReferenceImage,
  SamplePhoto,
} from "../types";
import {
  defaultSubjectLabel,
  labelToTag,
  MAX_EXTRA_CAST_PHOTOS,
} from "../lib/multi-photo";
import { SAMPLE_PHOTOS } from "../lib/studio-engine";
import { cn } from "../lib/utils";

interface MultiPhotoTrayProps {
  primaryImageUrl: string;
  primaryLabel: string;
  onPrimaryLabelChange: (label: string) => void;
  onRemovePrimary: () => void;
  referenceImages: LocalReferenceImage[];
  onAddFiles: (files: FileList | File[]) => Promise<void> | void;
  onAddSamplePhoto: (sample: SamplePhoto) => void;
  onRenameReference: (id: string, label: string) => void;
  onPromoteToPrimary: (id: string) => void;
  onRemoveReference: (id: string) => void;
  onClearAllReferences: () => void;
  onInsertTag: (tag: string) => void;
  onTriggerFilePicker: () => void;
  composeMode: LocalComposeMode;
  onComposeModeChange: (mode: LocalComposeMode) => void;
  hasGeneratedResult: boolean;
  disabled?: boolean;
}

export function MultiPhotoTray({
  primaryImageUrl,
  primaryLabel,
  onPrimaryLabelChange,
  onRemovePrimary,
  referenceImages,
  onAddFiles,
  onAddSamplePhoto,
  onRenameReference,
  onPromoteToPrimary,
  onRemoveReference,
  onClearAllReferences,
  onInsertTag,
  onTriggerFilePicker,
  composeMode,
  onComposeModeChange,
  hasGeneratedResult,
  disabled = false,
}: MultiPhotoTrayProps) {
  const [isDraggingOver, setIsDraggingOver] = useState(false);
  const [showSamplePicker, setShowSamplePicker] = useState(false);

  const totalPhotos = 1 + referenceImages.length;
  const maxTotal = 1 + MAX_EXTRA_CAST_PHOTOS;
  const canAddMore = referenceImages.length < MAX_EXTRA_CAST_PHOTOS && !disabled;

  const primaryTag = labelToTag(primaryLabel || defaultSubjectLabel(1), 1);

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDraggingOver(false);
    if (!canAddMore) return;
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      void onAddFiles(e.dataTransfer.files);
    }
  };

  return (
    <div
      onDragOver={(e) => {
        if (!canAddMore) return;
        e.preventDefault();
        setIsDraggingOver(true);
      }}
      onDragLeave={() => setIsDraggingOver(false)}
      onDrop={handleDrop}
      className={cn(
        "rounded-xl border p-3 space-y-3 transition",
        isDraggingOver
          ? "border-cyan-400 bg-cyan-500/15 ring-2 ring-cyan-400/30"
          : "border-cyan-500/30 bg-gradient-to-br from-cyan-500/[0.08] via-indigo-500/[0.05] to-transparent",
      )}
    >
      {/* Header Row */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-cyan-500/20 border border-cyan-400/30 px-2.5 py-0.5 text-[11px] font-semibold text-cyan-200">
            <Users className="h-3.5 w-3.5 text-cyan-300" />
            Scene Cast ({totalPhotos}/{maxTotal})
          </span>
          <span className="text-[11px] text-white/60 truncate">
            Click any <code className="text-cyan-200">@Tag</code> to insert into your prompt · edit labels anytime
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {canAddMore && (
            <button
              type="button"
              onClick={() => setShowSamplePicker((v) => !v)}
              className="rounded-lg border border-white/15 bg-white/5 px-2 py-1 text-[10px] font-medium text-white/75 hover:bg-white/10 hover:text-white transition cursor-pointer"
              title="Add one of Alterx's built-in sample subjects to test multi-photo scenes"
            >
              + Sample
            </button>
          )}
          <button
            type="button"
            disabled={disabled}
            onClick={onClearAllReferences}
            className="text-[11px] text-white/50 hover:text-red-300 transition cursor-pointer disabled:opacity-40"
          >
            Back to single photo
          </button>
        </div>
      </div>

      {/* Optional Quick Sample Picker Strip */}
      {showSamplePicker && canAddMore && (
        <div className="flex flex-wrap items-center gap-1.5 rounded-lg border border-white/10 bg-black/40 p-2">
          <span className="text-[10px] text-white/50 mr-1">Add sample:</span>
          {SAMPLE_PHOTOS.map((sample) => (
            <button
              key={sample.id}
              type="button"
              onClick={() => {
                onAddSamplePhoto(sample);
                setShowSamplePicker(false);
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/5 pr-2 pl-1 py-0.5 text-[10px] text-white/85 hover:border-cyan-400/50 hover:bg-cyan-500/15 transition cursor-pointer"
            >
              <img
                src={sample.secureUrl}
                alt={sample.label}
                className="h-5 w-5 rounded object-cover"
              />
              {sample.label}
            </button>
          ))}
        </div>
      )}

      {/* Visual Cast Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-2.5">
        {/* Card #1: Primary Photo */}
        <div className="group relative flex flex-col gap-1.5 rounded-xl border border-emerald-500/35 bg-black/45 p-2 transition hover:border-emerald-400/60">
          <div className="flex items-start gap-2">
            <div className="relative h-12 w-12 shrink-0 overflow-hidden rounded-lg border border-emerald-400/40 bg-black">
              <img
                src={primaryImageUrl}
                alt={primaryLabel}
                className="h-full w-full object-cover"
              />
              <span className="absolute top-0.5 left-0.5 rounded bg-emerald-600/90 px-1 text-[9px] font-bold text-white">
                #1
              </span>
            </div>
            <div className="min-w-0 flex-1 space-y-1">
              <input
                type="text"
                value={primaryLabel}
                disabled={disabled}
                onChange={(e) => onPrimaryLabelChange(e.target.value)}
                placeholder="Person A"
                aria-label="Photo 1 label"
                className="w-full rounded bg-white/[0.06] px-1.5 py-0.5 text-[11px] font-semibold text-white placeholder-white/40 border border-transparent focus:border-emerald-400/60 focus:bg-black/60 focus:outline-none"
              />
              <button
                type="button"
                disabled={disabled}
                onClick={() => onInsertTag(primaryTag)}
                className="inline-flex items-center gap-1 rounded-md border border-emerald-500/35 bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-mono font-medium text-emerald-200 hover:bg-emerald-500/30 transition cursor-pointer max-w-full truncate"
                title={`Click to insert ${primaryTag} into your prompt`}
              >
                + {primaryTag}
              </button>
            </div>
          </div>

          <button
            type="button"
            disabled={disabled}
            onClick={onRemovePrimary}
            title="Remove Photo #1 (Photo #2 becomes #1)"
            className="absolute -top-1.5 -right-1.5 flex h-5 w-5 items-center justify-center rounded-full border border-white/15 bg-[#12121a] text-white/60 opacity-0 group-hover:opacity-100 hover:border-red-400/50 hover:bg-red-500/20 hover:text-red-300 transition cursor-pointer"
          >
            <X className="h-3 w-3" />
          </button>
        </div>

        {/* Cards #2..N: Extra Cast Photos */}
        {referenceImages.map((ref, idx) => {
          const slotNum = idx + 2;
          const displayLabel = ref.label || defaultSubjectLabel(slotNum);
          const tag = labelToTag(displayLabel, slotNum);
          return (
            <div
              key={ref.id}
              className="group relative flex flex-col gap-1.5 rounded-xl border border-cyan-500/30 bg-black/45 p-2 transition hover:border-cyan-400/60"
            >
              <div className="flex items-start gap-2">
                <div className="relative h-12 w-12 shrink-0 overflow-hidden rounded-lg border border-cyan-400/40 bg-black">
                  <img
                    src={ref.dataUrl}
                    alt={displayLabel}
                    className="h-full w-full object-cover"
                  />
                  <span className="absolute top-0.5 left-0.5 rounded bg-cyan-600/90 px-1 text-[9px] font-bold text-white">
                    #{slotNum}
                  </span>
                </div>
                <div className="min-w-0 flex-1 space-y-1">
                  <input
                    type="text"
                    value={ref.label}
                    disabled={disabled}
                    onChange={(e) => onRenameReference(ref.id, e.target.value)}
                    placeholder={defaultSubjectLabel(slotNum)}
                    aria-label={`Photo ${slotNum} label`}
                    className="w-full rounded bg-white/[0.06] px-1.5 py-0.5 text-[11px] font-semibold text-white placeholder-white/40 border border-transparent focus:border-cyan-400/60 focus:bg-black/60 focus:outline-none"
                  />
                  <button
                    type="button"
                    disabled={disabled}
                    onClick={() => onInsertTag(tag)}
                    className="inline-flex items-center gap-1 rounded-md border border-cyan-500/35 bg-cyan-500/15 px-1.5 py-0.5 text-[10px] font-mono font-medium text-cyan-200 hover:bg-cyan-500/30 transition cursor-pointer max-w-full truncate"
                    title={`Click to insert ${tag} into your prompt`}
                  >
                    + {tag}
                  </button>
                </div>
              </div>

              <div className="absolute -top-1.5 -right-1.5 flex items-center gap-1 opacity-0 group-hover:opacity-100 transition">
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => onPromoteToPrimary(ref.id)}
                  title="Swap with Photo #1"
                  className="flex h-5 w-5 items-center justify-center rounded-full border border-white/15 bg-[#12121a] text-white/70 hover:border-cyan-400/50 hover:bg-cyan-500/20 hover:text-cyan-200 transition cursor-pointer"
                >
                  <ArrowLeftRight className="h-2.5 w-2.5" />
                </button>
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => onRemoveReference(ref.id)}
                  title={`Remove ${displayLabel}`}
                  className="flex h-5 w-5 items-center justify-center rounded-full border border-white/15 bg-[#12121a] text-white/60 hover:border-red-400/50 hover:bg-red-500/20 hover:text-red-300 transition cursor-pointer"
                >
                  <X className="h-3 w-3" />
                </button>
              </div>
            </div>
          );
        })}

        {/* Add Another Photo Tile */}
        {canAddMore && (
          <button
            type="button"
            onClick={onTriggerFilePicker}
            className="flex flex-col items-center justify-center gap-1 rounded-xl border border-dashed border-white/20 bg-white/[0.02] p-2 min-h-[68px] text-white/55 hover:border-cyan-400/60 hover:bg-cyan-500/10 hover:text-cyan-200 transition cursor-pointer"
            title="Add another person, outfit, object, or background (or drag & drop here)"
          >
            <ImagePlus className="h-4 w-4 text-cyan-400" />
            <span className="text-[10px] font-medium">+ Add Photo</span>
          </button>
        )}
      </div>

      {/* Compose Source Cast vs. Refine Generated Scene Switch */}
      {hasGeneratedResult && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/10 pt-2.5">
          <div className="inline-flex items-center rounded-lg border border-white/10 bg-black/45 p-0.5 text-[11px]">
            <button
              type="button"
              onClick={() => onComposeModeChange("cast")}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 font-medium transition cursor-pointer",
                composeMode === "cast"
                  ? "bg-cyan-600/80 text-white shadow"
                  : "text-white/60 hover:text-white",
              )}
            >
              <Sparkles className="h-3 w-3" />
              Combine Cast ({totalPhotos} photos)
            </button>
            <button
              type="button"
              onClick={() => onComposeModeChange("refine")}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 font-medium transition cursor-pointer",
                composeMode === "refine"
                  ? "bg-indigo-600 text-white shadow"
                  : "text-white/60 hover:text-white",
              )}
            >
              <Wand2 className="h-3 w-3" />
              Refine Generated Scene
            </button>
          </div>
          <span className="text-[10px] text-white/50">
            {composeMode === "cast"
              ? "Next prompt creates a new scene from your original source photos above."
              : "Next prompt tweaks your generated scene directly (e.g. lighting, props, colors)."}
          </span>
        </div>
      )}
    </div>
  );
}
