import { useEffect, useMemo, useState } from "react";
import {
  Download,
  Film,
  FolderOpen,
  ImagePlus,
  Images,
  Play,
  RefreshCw,
  Scissors,
  Search,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import type { LocalGalleryItem } from "../types";
import { cn } from "../lib/utils";

type GalleryFilterTab =
  | "all"
  | "photos"
  | "videos"
  | "edit"
  | "upscale"
  | "cutout";

interface LocalGalleryModalProps {
  items: LocalGalleryItem[];
  galleryDir?: string;
  loading: boolean;
  canAddAsReference: boolean;
  onRefresh: () => void;
  onOpenFolder: () => void;
  onLoadItem: (item: LocalGalleryItem) => void;
  onAnimatePhoto?: (item: LocalGalleryItem) => void;
  onOpenVideoInClipper?: (item: LocalGalleryItem) => void;
  onAddAsReference?: (item: LocalGalleryItem) => void;
  onDeleteItem: (itemId: string) => void;
  onClose: () => void;
}

function isVideoItem(item: LocalGalleryItem): boolean {
  return (
    item.mediaType === "video" ||
    Boolean(item.videoUrl) ||
    item.filename.toLowerCase().endsWith(".mp4")
  );
}

function getOperationBadge(item: LocalGalleryItem): string {
  switch (item.operation) {
    case "upscale":
      return "🔍 Upscale";
    case "cutout":
      return "✂️ Cutout";
    case "animate_portrait":
      return "🎬 Portrait MLX";
    case "animate_camera":
      return "🎥 2.5D Motion";
    case "video_generate":
      return "✨ AI Video";
    case "video_clip":
      return "✂️ Shorts Clip";
    case "faceless_short":
      return "🎬 Faceless Short";
    default: {
      if (item.model === "qwen-2.1") return "🎯 Qwen 2.1 Base";
      if (item.model === "qwen-2.1-turbo") return "⚡ Qwen 2.1 Turbo";
      if (item.model === "flux3-image-klein") return "✨ FLUX.3";
      if (item.model === "flux2-klein-9b") return "🔥 FLUX.2 9B";
      return "⚡ FLUX.2";
    }
  }
}

export function LocalGalleryModal({
  items,
  galleryDir,
  loading,
  canAddAsReference,
  onRefresh,
  onOpenFolder,
  onLoadItem,
  onAnimatePhoto,
  onOpenVideoInClipper,
  onAddAsReference,
  onDeleteItem,
  onClose,
}: LocalGalleryModalProps) {
  const [query, setQuery] = useState("");
  const [filterTab, setFilterTab] = useState<GalleryFilterTab>("all");
  const [previewVideo, setPreviewVideo] = useState<LocalGalleryItem | null>(
    null,
  );

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (previewVideo) setPreviewVideo(null);
        else onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose, previewVideo]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return items.filter((item) => {
      const vid = isVideoItem(item);
      if (filterTab === "photos" && vid) return false;
      if (filterTab === "videos" && !vid) return false;
      if (
        (filterTab === "edit" ||
          filterTab === "upscale" ||
          filterTab === "cutout") &&
        item.operation !== filterTab
      ) {
        return false;
      }
      if (!q) return true;
      return (
        item.prompt.toLowerCase().includes(q) ||
        item.model.toLowerCase().includes(q) ||
        String(item.seed || "").includes(q)
      );
    });
  }, [items, filterTab, query]);

  const videoCount = useMemo(
    () => items.filter((i) => isVideoItem(i)).length,
    [items],
  );

  const handleDownload = async (item: LocalGalleryItem) => {
    const vid = isVideoItem(item);
    const targetUrl = vid ? item.videoUrl || item.imageUrl : item.imageUrl;
    try {
      const res = await fetch(targetUrl);
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = item.filename || `${item.id}.${vid ? "mp4" : "png"}`;
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      window.open(targetUrl, "_blank");
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-md p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-5xl rounded-2xl border border-white/15 bg-[#0e0e16] shadow-2xl overflow-hidden flex flex-col max-h-[88vh]">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">
              <Images className="h-4 w-4" />
            </div>
            <div>
              <h3 className="text-sm font-semibold text-white">
                Alterx Library ({items.length} saved
                {videoCount > 0 ? ` · ${videoCount} videos` : ""})
              </h3>
              <p className="text-[11px] text-white/50 truncate max-w-md">
                Auto-saved PNGs &amp; MP4s in{" "}
                <code className="text-emerald-300/90">
                  {galleryDir || "~/Pictures/Alterx"}
                </code>
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onOpenFolder}
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-3 py-1.5 text-xs font-medium text-white/80 hover:bg-white/10 cursor-pointer"
            >
              <FolderOpen className="h-3.5 w-3.5 text-emerald-400" />
              Open in Finder
            </button>
            <button
              type="button"
              onClick={onRefresh}
              disabled={loading}
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-3 py-1.5 text-xs font-medium text-white/80 hover:bg-white/10 cursor-pointer"
            >
              <RefreshCw
                className={cn("h-3.5 w-3.5", loading && "animate-spin")}
              />
              Refresh
            </button>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1.5 text-white/50 hover:bg-white/10 hover:text-white cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Inline Video Lightbox */}
        {previewVideo && (
          <div className="border-b border-white/10 bg-black/75 p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <Film className="h-4 w-4 text-purple-400 shrink-0" />
                <span className="text-xs font-semibold text-white truncate">
                  {previewVideo.prompt}
                </span>
                {previewVideo.duration && (
                  <span className="rounded bg-white/10 px-1.5 py-0.5 font-mono text-[10px] text-white/70">
                    {previewVideo.duration}s
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={() => setPreviewVideo(null)}
                className="rounded-lg bg-white/10 hover:bg-white/20 px-2.5 py-1 text-[11px] text-white cursor-pointer"
              >
                Close Player
              </button>
            </div>
            <video
              key={previewVideo.videoUrl || previewVideo.imageUrl}
              src={previewVideo.videoUrl || previewVideo.imageUrl}
              controls
              autoPlay
              loop
              playsInline
              className="mx-auto max-h-[340px] w-full rounded-xl border border-white/10 bg-black object-contain"
            />
          </div>
        )}

        {/* Search & Filter Row */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 bg-white/[0.02] px-5 py-3">
          <div className="relative flex-1 min-w-[200px] max-w-md">
            <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-white/40" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search by prompt, model, or seed..."
              className="w-full rounded-lg border border-white/10 bg-black/40 pl-8 pr-3 py-1.5 text-xs text-white placeholder-white/40 focus:border-indigo-500 focus:outline-none"
            />
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { id: "all", label: "All" },
                { id: "photos", label: "Photos" },
                { id: "videos", label: "Videos (MP4)" },
                { id: "edit", label: "Edits" },
                { id: "upscale", label: "Upscaled" },
                { id: "cutout", label: "Cutouts" },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilterTab(tab.id)}
                className={cn(
                  "rounded-lg px-2.5 py-1 text-[11px] font-medium transition cursor-pointer border",
                  filterTab === tab.id
                    ? "border-indigo-500 bg-indigo-600/30 text-indigo-200"
                    : "border-white/10 bg-white/5 text-white/60 hover:text-white",
                )}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {/* Gallery Grid */}
        <div className="flex-1 overflow-y-auto p-5">
          {filtered.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-16 text-center">
              <Sparkles className="h-8 w-8 text-white/25 mb-3" />
              <p className="text-sm font-medium text-white/75">
                {items.length === 0
                  ? "No saved local renders yet"
                  : "No items match your filter"}
              </p>
              <p className="mt-1 text-xs text-white/45 max-w-sm">
                Every Local Mac AI photo edit, portrait animation, AI video, and
                Shorts clip is auto-saved to your Mac so you never lose work.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {filtered.map((item) => {
                const vid = isVideoItem(item);
                return (
                  <div
                    key={item.id}
                    className="group rounded-xl border border-white/10 bg-white/[0.03] overflow-hidden flex flex-col hover:border-indigo-500/40 transition"
                  >
                    <div
                      onClick={vid ? () => setPreviewVideo(item) : undefined}
                      className={cn(
                        "relative aspect-square overflow-hidden",
                        vid && "cursor-pointer",
                        item.operation === "cutout"
                          ? "bg-[repeating-conic-gradient(#1f2937_0%_25%,#111827_0%_50%)] bg-[length:16px_16px]"
                          : "bg-black/50",
                      )}
                    >
                      {vid && !item.thumbUrl ? (
                        <video
                          src={item.videoUrl}
                          muted
                          playsInline
                          className="h-full w-full object-contain"
                        />
                      ) : (
                        <img
                          src={vid ? item.thumbUrl || item.imageUrl : item.imageUrl}
                          alt={item.prompt}
                          loading="lazy"
                          className="h-full w-full object-contain"
                        />
                      )}

                      {vid && (
                        <div className="absolute inset-0 flex items-center justify-center bg-black/25 group-hover:bg-black/10 transition">
                          <div className="flex h-11 w-11 items-center justify-center rounded-full bg-black/70 border border-white/25 text-white shadow-lg group-hover:scale-110 transition-transform">
                            <Play className="h-5 w-5 fill-current ml-0.5" />
                          </div>
                        </div>
                      )}

                      <div className="absolute top-2 left-2 flex flex-wrap gap-1">
                        <span
                          className={cn(
                            "rounded-md bg-black/75 backdrop-blur-sm px-2 py-0.5 text-[10px] font-medium border border-white/10",
                            vid ? "text-purple-300" : "text-emerald-300",
                          )}
                        >
                          {getOperationBadge(item)}
                        </span>
                        {item.seed && (
                          <span className="rounded-md bg-black/75 px-1.5 py-0.5 font-mono text-[9px] text-white/70">
                            #{item.seed}
                          </span>
                        )}
                      </div>

                      {vid && (
                        <div className="absolute bottom-2 right-2 rounded-md bg-black/80 px-2 py-0.5 font-mono text-[10px] text-white/85 border border-white/10">
                          MP4
                          {item.duration ? ` · ${item.duration}s` : ""}
                        </div>
                      )}
                    </div>

                    <div className="p-3 flex-1 flex flex-col justify-between gap-2.5">
                      <div>
                        <p
                          className="text-xs font-medium text-white/90 line-clamp-2"
                          title={item.prompt}
                        >
                          {item.prompt}
                        </p>
                        <p className="mt-1 text-[10px] text-white/45">
                          {new Date(item.createdAt).toLocaleString()}
                          {item.elapsed ? ` · ${item.elapsed}s` : ""}
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-white/5">
                        {vid ? (
                          <>
                            <button
                              type="button"
                              onClick={() => setPreviewVideo(item)}
                              className="flex-1 rounded-lg bg-purple-600 hover:bg-purple-500 px-2.5 py-1.5 text-[11px] font-semibold text-white transition cursor-pointer text-center"
                            >
                              Play MP4
                            </button>
                            {onOpenVideoInClipper && (
                              <button
                                type="button"
                                title="Open MP4 in Shorts Clipper & Captions"
                                onClick={() => {
                                  onOpenVideoInClipper(item);
                                  onClose();
                                }}
                                className="rounded-lg border border-white/15 bg-white/5 p-1.5 text-emerald-300 hover:bg-emerald-600/30 cursor-pointer"
                              >
                                <Scissors className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </>
                        ) : (
                          <>
                            <button
                              type="button"
                              onClick={() => {
                                onLoadItem(item);
                                onClose();
                              }}
                              className="flex-1 rounded-lg bg-indigo-600 hover:bg-indigo-500 px-2.5 py-1.5 text-[11px] font-semibold text-white transition cursor-pointer text-center"
                            >
                              Open in Studio
                            </button>

                            {onAnimatePhoto && (
                              <button
                                type="button"
                                title="Animate this photo in Motion mode"
                                onClick={() => {
                                  onAnimatePhoto(item);
                                  onClose();
                                }}
                                className="rounded-lg border border-white/15 bg-white/5 p-1.5 text-purple-300 hover:bg-purple-600/30 cursor-pointer"
                              >
                                <Film className="h-3.5 w-3.5" />
                              </button>
                            )}

                            {canAddAsReference && onAddAsReference && (
                              <button
                                type="button"
                                title="Add as Multi-Photo Reference image"
                                onClick={() => {
                                  onAddAsReference(item);
                                  onClose();
                                }}
                                className="rounded-lg border border-white/15 bg-white/5 p-1.5 text-white/75 hover:bg-emerald-600/30 hover:text-emerald-200 cursor-pointer"
                              >
                                <ImagePlus className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </>
                        )}

                        <button
                          type="button"
                          title={vid ? "Download MP4" : "Download PNG"}
                          onClick={() => handleDownload(item)}
                          className="rounded-lg border border-white/15 bg-white/5 p-1.5 text-white/75 hover:bg-white/15 cursor-pointer"
                        >
                          <Download className="h-3.5 w-3.5" />
                        </button>

                        <button
                          type="button"
                          title="Delete from Mac disk"
                          onClick={() => {
                            if (previewVideo?.id === item.id) {
                              setPreviewVideo(null);
                            }
                            onDeleteItem(item.id);
                          }}
                          className="rounded-lg border border-white/15 bg-white/5 p-1.5 text-white/60 hover:bg-red-500/20 hover:text-red-300 cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
