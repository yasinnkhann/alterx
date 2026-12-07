import { useState } from "react";
import {
  ArrowLeftRight,
  Heart,
  ImagePlus,
  Layers,
  Sparkles,
  User,
  Users,
  Wand2,
  X,
} from "lucide-react";
import type {
  LocalCastGrouping,
  LocalComposeMode,
  LocalReferenceImage,
  SamplePhoto,
} from "../types";
import {
  defaultSubjectLabel,
  groupCastSubjects,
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
  castGrouping: LocalCastGrouping;
  onCastGroupingChange: (grouping: LocalCastGrouping) => void;
  hasGeneratedResult: boolean;
  disabled?: boolean;
}

const GROUPING_OPTIONS: Array<{
  id: LocalCastGrouping;
  label: string;
  shortHint: string;
  icon: typeof Users;
}> = [
  {
    id: "separate",
    label: "Separate Subjects",
    shortHint: "Combine Person A + Person B (match labels to group angles)",
    icon: Users,
  },
  {
    id: "same_couple",
    label: "Same Couple",
    shortHint: "All photos show the exact same 2 people from different angles",
    icon: Heart,
  },
  {
    id: "same_person",
    label: "Same Person",
    shortHint: "All photos show the exact same 1 person from different angles",
    icon: User,
  },
];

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
  castGrouping,
  onCastGroupingChange,
  hasGeneratedResult,
  disabled = false,
}: MultiPhotoTrayProps) {
  const [isDraggingOver, setIsDraggingOver] = useState(false);
  const [showSamplePicker, setShowSamplePicker] = useState(false);

  const totalPhotos = 1 + referenceImages.length;
  const maxTotal = 1 + MAX_EXTRA_CAST_PHOTOS;
  const canAddMore = referenceImages.length < MAX_EXTRA_CAST_PHOTOS && !disabled;

  const primaryTag = labelToTag(primaryLabel || defaultSubjectLabel(1), 1);

  const groupedSubjects = groupCastSubjects([
    { index: 1, label: primaryLabel || defaultSubjectLabel(1) },
    ...referenceImages.map((ref, idx) => ({
      index: idx + 2,
      label: ref.label || defaultSubjectLabel(idx + 2),
    })),
  ]);
  const hasLabelGroups =
    castGrouping === "separate" &&
    groupedSubjects.some((g) => g.indices.length > 1);
  const countByTagKey = new Map(
    groupedSubjects.map((g) => [g.tag.toLowerCase(), g.indices.length]),
  );

  const isMultiAnglePack =
    castGrouping === "same_couple" || castGrouping === "same_person";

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
          : isMultiAnglePack
            ? "border-pink-500/30 bg-gradient-to-br from-pink-500/[0.07] via-indigo-500/[0.06] to-transparent"
            : "border-cyan-500/30 bg-gradient-to-br from-cyan-500/[0.08] via-indigo-500/[0.05] to-transparent",
      )}
    >
      {/* Header Row */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <span
            className={cn(
              "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold",
              isMultiAnglePack
                ? "bg-pink-500/20 border-pink-400/35 text-pink-200"
                : "bg-cyan-500/20 border-cyan-400/30 text-cyan-200",
            )}
          >
            {castGrouping === "same_couple" ? (
              <Heart className="h-3.5 w-3.5 text-pink-300" />
            ) : castGrouping === "same_person" ? (
              <User className="h-3.5 w-3.5 text-pink-300" />
            ) : (
              <Users className="h-3.5 w-3.5 text-cyan-300" />
            )}
            {castGrouping === "same_couple"
              ? `Same Couple · ${totalPhotos}/${maxTotal} Angles`
              : castGrouping === "same_person"
                ? `Same Person · ${totalPhotos}/${maxTotal} Angles`
                : `Scene Cast (${totalPhotos}/${maxTotal})`}
          </span>

          {/* 3-Way Cast Grouping Mode Toggle */}
          <div className="inline-flex items-center rounded-lg border border-white/10 bg-black/45 p-0.5 text-[10px]">
            {GROUPING_OPTIONS.map((opt) => {
              const Icon = opt.icon;
              const active = castGrouping === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  disabled={disabled}
                  title={opt.shortHint}
                  onClick={() => onCastGroupingChange(opt.id)}
                  className={cn(
                    "inline-flex items-center gap-1 rounded-md px-2 py-1 font-medium transition cursor-pointer disabled:opacity-50",
                    active
                      ? opt.id === "separate"
                        ? "bg-cyan-600/80 text-white shadow"
                        : "bg-pink-600/80 text-white shadow"
                      : "text-white/60 hover:text-white",
                  )}
                >
                  <Icon className="h-3 w-3" />
                  <span>{opt.label}</span>
                </button>
              );
            })}
          </div>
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

      {/* Mode Explanation / Smart Label Grouping Pill */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
        {castGrouping === "same_couple" ? (
          <p className="text-pink-100/80">
            All <strong className="text-white">{totalPhotos} photos</strong> lock the faces, smiles &amp; height of the{" "}
            <strong className="text-white">exact same 2 people</strong> — just describe the scene below.{" "}
            <span className="text-white/50">
              Tip: clear faces without sunglasses give the sharpest likeness.
            </span>
          </p>
        ) : castGrouping === "same_person" ? (
          <p className="text-pink-100/80">
            All <strong className="text-white">{totalPhotos} photos</strong> train the AI on the{" "}
            <strong className="text-white">exact same person</strong> from multiple angles — just describe any scene below.
          </p>
        ) : hasLabelGroups ? (
          <div className="flex flex-wrap items-center gap-1.5 text-cyan-100/85">
            <Layers className="h-3.5 w-3.5 text-cyan-300 shrink-0" />
            <span className="font-medium">Smart Grouped:</span>
            {groupedSubjects.map((grp) => (
              <button
                key={grp.tag}
                type="button"
                onClick={() => onInsertTag(grp.tag)}
                className="inline-flex items-center gap-1 rounded-full border border-cyan-400/35 bg-cyan-500/15 px-2 py-0.5 text-[10px] font-mono text-cyan-100 hover:bg-cyan-500/25 cursor-pointer"
                title={`Click to insert ${grp.tag} (${grp.indices.length} photo${grp.indices.length > 1 ? "s" : ""})`}
              >
                {grp.tag}
                <span className="text-cyan-300/80 font-sans">
                  ({grp.indices.length}{" "}
                  {grp.indices.length > 1 ? "angles" : "photo"})
                </span>
              </button>
            ))}
          </div>
        ) : (
          <p className="text-white/60">
            Click any <code className="text-cyan-200">@Tag</code> to insert into your prompt ·{" "}
            <span className="text-white/45">
              Give 2+ photos the same label to group them as angles of one person, or switch to{" "}
              <button
                type="button"
                onClick={() => onCastGroupingChange("same_couple")}
                className="text-pink-300 underline decoration-pink-400/50 hover:text-pink-200 cursor-pointer"
              >
                Same Couple
              </button>
              .
            </span>
          </p>
        )}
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

      {/* Visual Cast / Reference Angle Cards */}
      <div
        className={cn(
          "grid gap-2.5",
          isMultiAnglePack
            ? "grid-cols-2 sm:grid-cols-3 md:grid-cols-4"
            : "grid-cols-1 sm:grid-cols-2 xl:grid-cols-3",
        )}
      >
        {/* Card #1: Primary Photo */}
        <div
          className={cn(
            "group relative flex flex-col gap-1.5 rounded-xl border bg-black/45 p-2 transition",
            isMultiAnglePack
              ? "border-pink-500/35 hover:border-pink-400/60"
              : "border-emerald-500/35 hover:border-emerald-400/60",
          )}
        >
          <div className="flex items-start gap-2">
            <div
              className={cn(
                "relative h-12 w-12 shrink-0 overflow-hidden rounded-lg border bg-black",
                isMultiAnglePack ? "border-pink-400/40" : "border-emerald-400/40",
              )}
            >
              <img
                src={primaryImageUrl}
                alt={isMultiAnglePack ? "Reference Angle 1" : primaryLabel}
                className="h-full w-full object-cover"
              />
              <span
                className={cn(
                  "absolute top-0.5 left-0.5 rounded px-1 text-[9px] font-bold text-white",
                  isMultiAnglePack ? "bg-pink-600/90" : "bg-emerald-600/90",
                )}
              >
                #1
              </span>
            </div>

            {isMultiAnglePack ? (
              <div className="min-w-0 flex-1 flex flex-col justify-center pt-0.5">
                <span className="text-[11px] font-semibold text-white">
                  Angle 1
                </span>
                <span className="text-[10px] text-pink-200/75 truncate">
                  {castGrouping === "same_couple" ? "Couple ref" : "Identity ref"}
                </span>
              </div>
            ) : (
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
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    disabled={disabled}
                    onClick={() => onInsertTag(primaryTag)}
                    className="inline-flex items-center gap-1 rounded-md border border-emerald-500/35 bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-mono font-medium text-emerald-200 hover:bg-emerald-500/30 transition cursor-pointer max-w-full truncate"
                    title={`Click to insert ${primaryTag} into your prompt`}
                  >
                    + {primaryTag}
                  </button>
                  {(countByTagKey.get(primaryTag.toLowerCase()) ?? 1) > 1 && (
                    <span className="rounded bg-cyan-500/20 px-1 py-0.5 text-[9px] font-semibold text-cyan-200 shrink-0">
                      ×{countByTagKey.get(primaryTag.toLowerCase())}
                    </span>
                  )}
                </div>
              </div>
            )}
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
          const groupCount = countByTagKey.get(tag.toLowerCase()) ?? 1;
          return (
            <div
              key={ref.id}
              className={cn(
                "group relative flex flex-col gap-1.5 rounded-xl border bg-black/45 p-2 transition",
                isMultiAnglePack
                  ? "border-pink-500/30 hover:border-pink-400/60"
                  : "border-cyan-500/30 hover:border-cyan-400/60",
              )}
            >
              <div className="flex items-start gap-2">
                <div
                  className={cn(
                    "relative h-12 w-12 shrink-0 overflow-hidden rounded-lg border bg-black",
                    isMultiAnglePack ? "border-pink-400/35" : "border-cyan-400/40",
                  )}
                >
                  <img
                    src={ref.dataUrl}
                    alt={isMultiAnglePack ? `Reference Angle ${slotNum}` : displayLabel}
                    className="h-full w-full object-cover"
                  />
                  <span
                    className={cn(
                      "absolute top-0.5 left-0.5 rounded px-1 text-[9px] font-bold text-white",
                      isMultiAnglePack ? "bg-pink-600/85" : "bg-cyan-600/90",
                    )}
                  >
                    #{slotNum}
                  </span>
                </div>

                {isMultiAnglePack ? (
                  <div className="min-w-0 flex-1 flex flex-col justify-center pt-0.5">
                    <span className="text-[11px] font-semibold text-white">
                      Angle {slotNum}
                    </span>
                    <span className="text-[10px] text-pink-200/75 truncate">
                      {castGrouping === "same_couple"
                        ? "Couple ref"
                        : "Identity ref"}
                    </span>
                  </div>
                ) : (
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
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        disabled={disabled}
                        onClick={() => onInsertTag(tag)}
                        className="inline-flex items-center gap-1 rounded-md border border-cyan-500/35 bg-cyan-500/15 px-1.5 py-0.5 text-[10px] font-mono font-medium text-cyan-200 hover:bg-cyan-500/30 transition cursor-pointer max-w-full truncate"
                        title={`Click to insert ${tag} into your prompt`}
                      >
                        + {tag}
                      </button>
                      {groupCount > 1 && (
                        <span className="rounded bg-cyan-500/20 px-1 py-0.5 text-[9px] font-semibold text-cyan-200 shrink-0">
                          ×{groupCount}
                        </span>
                      )}
                    </div>
                  </div>
                )}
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
                  title={`Remove ${isMultiAnglePack ? `Angle ${slotNum}` : displayLabel}`}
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
            title="Add another reference photo (or drag & drop here)"
          >
            <ImagePlus className="h-4 w-4 text-cyan-400" />
            <span className="text-[10px] font-medium">
              {isMultiAnglePack ? "+ Add Angle" : "+ Add Photo"}
            </span>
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
                  ? isMultiAnglePack
                    ? "bg-pink-600/85 text-white shadow"
                    : "bg-cyan-600/80 text-white shadow"
                  : "text-white/60 hover:text-white",
              )}
            >
              <Sparkles className="h-3 w-3" />
              {isMultiAnglePack
                ? `Use All ${totalPhotos} Angles`
                : `Combine Cast (${totalPhotos} photos)`}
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
              ? "Next prompt creates a new scene using all original reference photos above."
              : "Next prompt tweaks your generated scene directly (e.g. lighting, props, colors)."}
          </span>
        </div>
      )}
    </div>
  );
}
