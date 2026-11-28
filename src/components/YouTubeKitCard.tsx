import { useState } from "react";
import {
  Check,
  Copy,
  Image as ImageIcon,
  Loader2,
  MessageSquare,
  PlaySquare,
  Sparkles,
} from "lucide-react";
import type { YouTubeUploadKit } from "../types";

interface YouTubeKitCardProps {
  kit: YouTubeUploadKit | null;
  modelName?: string | null;
  loading?: boolean;
  error?: string | null;
  canGenerate?: boolean;
  canExtractThumbnail?: boolean;
  extractingThumbnail?: boolean;
  onGenerate?: () => void;
  onExtractThumbnail?: () => void;
}

export function YouTubeKitCard({
  kit,
  modelName,
  loading = false,
  error,
  canGenerate = true,
  canExtractThumbnail = false,
  extractingThumbnail = false,
  onGenerate,
  onExtractThumbnail,
}: YouTubeKitCardProps) {
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const copyText = async (text: string, id: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 1800);
    } catch {
      // Ignore clipboard failures
    }
  };

  const handleCopyAll = () => {
    if (!kit) return;
    const combined = [
      `TITLE:\n${kit.titles[0] || ""}`,
      `\nDESCRIPTION:\n${kit.description}`,
      `\nHASHTAGS:\n${kit.hashtags.join(" ")}`,
      `\nPINNED COMMENT:\n${kit.pinnedComment}`,
    ].join("\n");
    void copyText(combined, "all");
  };

  return (
    <div className="glass-card border border-white/10 p-4 sm:p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-red-500/15 text-red-400 border border-red-500/30">
            <PlaySquare className="h-4 w-4" />
          </div>
          <div>
            <h3 className="text-xs font-semibold text-white flex items-center gap-1.5">
              YouTube Upload Kit
              {modelName && (
                <span className="rounded-full bg-white/10 px-2 py-0.5 text-[10px] font-normal text-white/65">
                  {modelName}
                </span>
              )}
            </h3>
            <p className="text-[11px] text-white/45">
              Click-worthy titles, SEO description, tags &amp; thumbnail frame
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canExtractThumbnail && onExtractThumbnail && (
            <button
              type="button"
              disabled={extractingThumbnail}
              onClick={onExtractThumbnail}
              className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-500/35 bg-indigo-500/15 hover:bg-indigo-500/25 px-3 py-1.5 text-[11px] font-semibold text-indigo-200 cursor-pointer disabled:opacity-40 transition"
            >
              {extractingThumbnail ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <ImageIcon className="h-3.5 w-3.5" />
              )}
              Thumbnail → Photo Studio
            </button>
          )}

          {onGenerate && (
            <button
              type="button"
              disabled={!canGenerate || loading}
              onClick={onGenerate}
              className="inline-flex items-center gap-1.5 rounded-lg bg-white/10 hover:bg-white/15 border border-white/15 px-3 py-1.5 text-[11px] font-semibold text-white cursor-pointer disabled:opacity-40 transition"
            >
              {loading ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Sparkles className="h-3.5 w-3.5 text-amber-300" />
              )}
              {kit ? "Regenerate Kit" : "Generate Titles & Tags"}
            </button>
          )}

          {kit && (
            <button
              type="button"
              onClick={handleCopyAll}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600/25 hover:bg-emerald-600/35 border border-emerald-500/35 px-3 py-1.5 text-[11px] font-semibold text-emerald-200 cursor-pointer transition"
            >
              {copiedId === "all" ? (
                <Check className="h-3.5 w-3.5 text-emerald-300" />
              ) : (
                <Copy className="h-3.5 w-3.5" />
              )}
              {copiedId === "all" ? "Copied All" : "Copy All"}
            </button>
          )}
        </div>
      </div>

      {error && (
        <p className="text-xs text-red-300 rounded-lg border border-red-500/25 bg-red-500/10 px-3 py-2">
          {error}
        </p>
      )}

      {kit ? (
        <div className="space-y-3.5">
          {/* 3 Titles */}
          <div className="space-y-1.5">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-white/45">
              High-CTR Title Options (Click to copy)
            </span>
            <div className="grid grid-cols-1 gap-1.5">
              {kit.titles.map((title, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => void copyText(title, `title-${idx}`)}
                  className="flex items-center justify-between gap-2 rounded-lg border border-white/10 bg-black/35 hover:bg-white/[0.06] px-3 py-2 text-left transition cursor-pointer"
                >
                  <span className="text-xs font-medium text-white">
                    {title}
                  </span>
                  <span className="shrink-0 text-[10px] text-white/50 inline-flex items-center gap-1">
                    {copiedId === `title-${idx}` ? (
                      <>
                        <Check className="h-3 w-3 text-emerald-400" />
                        <span className="text-emerald-300">Copied</span>
                      </>
                    ) : (
                      <Copy className="h-3 w-3" />
                    )}
                  </span>
                </button>
              ))}
            </div>
          </div>

          {/* Description + Hashtags */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div className="rounded-xl border border-white/10 bg-black/35 p-3 space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-white/45">
                  Description
                </span>
                <button
                  type="button"
                  onClick={() =>
                    void copyText(
                      `${kit.description}\n\n${kit.hashtags.join(" ")}`,
                      "desc",
                    )
                  }
                  className="text-[10px] text-indigo-300 hover:text-indigo-200 inline-flex items-center gap-1 cursor-pointer"
                >
                  {copiedId === "desc" ? (
                    <Check className="h-3 w-3 text-emerald-400" />
                  ) : (
                    <Copy className="h-3 w-3" />
                  )}
                  {copiedId === "desc" ? "Copied" : "Copy"}
                </button>
              </div>
              <p className="text-xs text-white/80 leading-relaxed whitespace-pre-line">
                {kit.description}
              </p>
              <div className="flex flex-wrap gap-1 pt-1">
                {kit.hashtags.map((tag, i) => (
                  <span
                    key={i}
                    className="rounded-md bg-indigo-500/15 border border-indigo-500/25 px-1.5 py-0.5 text-[10px] text-indigo-200"
                  >
                    {tag}
                  </span>
                ))}
              </div>
            </div>

            <div className="rounded-xl border border-white/10 bg-black/35 p-3 space-y-1.5 flex flex-col justify-between">
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-white/45 inline-flex items-center gap-1">
                    <MessageSquare className="h-3 w-3 text-amber-300" />
                    Pinned Comment Hook
                  </span>
                  <button
                    type="button"
                    onClick={() => void copyText(kit.pinnedComment, "pin")}
                    className="text-[10px] text-indigo-300 hover:text-indigo-200 inline-flex items-center gap-1 cursor-pointer"
                  >
                    {copiedId === "pin" ? (
                      <Check className="h-3 w-3 text-emerald-400" />
                    ) : (
                      <Copy className="h-3 w-3" />
                    )}
                    {copiedId === "pin" ? "Copied" : "Copy"}
                  </button>
                </div>
                <p className="text-xs text-white/85 leading-relaxed">
                  {kit.pinnedComment}
                </p>
              </div>
              <p className="text-[10px] text-white/40 pt-2">
                Tip: Post this as a pinned comment right after uploading to spark replies and boost Shorts reach.
              </p>
            </div>
          </div>
        </div>
      ) : (
        <p className="text-[11px] text-white/45">
          Click <strong>Generate Titles &amp; Tags</strong> to have your local AI write 3 viral YouTube titles, description, hashtags, and a pinned comment automatically.
        </p>
      )}
    </div>
  );
}
