import { cld } from "../cloudinary/config";
import { fill } from "@cloudinary/url-gen/actions/resize";
import { autoGravity } from "@cloudinary/url-gen/qualifiers/gravity";
import { trim } from "@cloudinary/url-gen/actions/videoEdit";
import { source } from "@cloudinary/url-gen/actions/overlay";
import { subtitles, text } from "@cloudinary/url-gen/qualifiers/source";
import { TextStyle } from "@cloudinary/url-gen/qualifiers/textStyle";
import { Position } from "@cloudinary/url-gen/qualifiers/position";
import { compass } from "@cloudinary/url-gen/qualifiers/gravity";
import { format, quality } from "@cloudinary/url-gen/actions/delivery";
import { auto as autoQuality } from "@cloudinary/url-gen/qualifiers/quality";
import {
  grayscale,
  sepia,
  accelerate,
} from "@cloudinary/url-gen/actions/effect";
import { contrast, vibrance } from "@cloudinary/url-gen/actions/adjust";
import type {
  CaptionPresetId,
  CloudVideoFilter,
  SampleVideoItem,
  TranscriptSegment,
  VideoAspectPreset,
} from "../types";

export const SAMPLE_VIDEOS: SampleVideoItem[] = [
  {
    id: "sea-turtle",
    label: "Ocean Documentary",
    category: "Nature",
    publicId: "samples/sea-turtle",
    secureUrl:
      "https://res.cloudinary.com/dwbhfydeg/video/upload/samples/sea-turtle.mp4",
    duration: 12,
    width: 1280,
    height: 720,
    sampleCaptions: [
      {
        id: 0,
        start: 0.4,
        end: 3.4,
        text: "Watch how effortless smart 9:16 vertical tracking looks.",
        words: [
          { word: "Watch", start: 0.4, end: 0.9 },
          { word: "how", start: 0.9, end: 1.2 },
          { word: "effortless", start: 1.2, end: 1.8 },
          { word: "smart", start: 1.8, end: 2.1 },
          { word: "9:16", start: 2.1, end: 2.5 },
          { word: "vertical", start: 2.5, end: 2.9 },
          { word: "tracking", start: 2.9, end: 3.2 },
          { word: "looks.", start: 3.2, end: 3.4 },
        ],
      },
      {
        id: 1,
        start: 3.8,
        end: 7.4,
        text: "Turn any widescreen clip into Shorts or Reels in seconds.",
        words: [
          { word: "Turn", start: 3.8, end: 4.1 },
          { word: "any", start: 4.1, end: 4.4 },
          { word: "widescreen", start: 4.4, end: 5.0 },
          { word: "clip", start: 5.0, end: 5.3 },
          { word: "into", start: 5.3, end: 5.6 },
          { word: "Shorts", start: 5.6, end: 6.1 },
          { word: "or", start: 6.1, end: 6.3 },
          { word: "Reels", start: 6.3, end: 6.8 },
          { word: "in", start: 6.8, end: 7.0 },
          { word: "seconds.", start: 7.0, end: 7.4 },
        ],
      },
      {
        id: 2,
        start: 7.8,
        end: 11.4,
        text: "Burn kinetic captions locally on Mac or via Cloud Video.",
        words: [
          { word: "Burn", start: 7.8, end: 8.2 },
          { word: "kinetic", start: 8.2, end: 8.7 },
          { word: "captions", start: 8.7, end: 9.3 },
          { word: "locally", start: 9.3, end: 9.8 },
          { word: "on", start: 9.8, end: 10.0 },
          { word: "Mac", start: 10.0, end: 10.4 },
          { word: "or", start: 10.4, end: 10.6 },
          { word: "via", start: 10.6, end: 10.9 },
          { word: "Cloud", start: 10.9, end: 11.1 },
          { word: "Video.", start: 11.1, end: 11.4 },
        ],
      },
    ],
  },
  {
    id: "elephants",
    label: "Wildlife Safari",
    category: "Action",
    publicId: "samples/elephants",
    secureUrl:
      "https://res.cloudinary.com/dwbhfydeg/video/upload/samples/elephants.mp4",
    duration: 15,
    width: 1280,
    height: 720,
    sampleCaptions: [
      {
        id: 0,
        start: 0.5,
        end: 4.5,
        text: "Auto-crop keeps the main subject locked right in the frame.",
        words: [],
      },
      {
        id: 1,
        start: 5.0,
        end: 9.8,
        text: "Trim highlights, apply cinema color grades, and export MP4.",
        words: [],
      },
    ],
  },
];

export interface CloudVideoTransformOptions {
  publicId: string;
  aspectRatio: VideoAspectPreset;
  startOffset?: number;
  endOffset?: number;
  filter: CloudVideoFilter;
  subtitlePublicId?: string | null;
  captionBannerText?: string;
  captionPreset?: CaptionPresetId;
  speedPercent?: number;
}

function getVideoDimensions(
  aspectRatio: VideoAspectPreset,
): { width: number; height: number } | null {
  switch (aspectRatio) {
    case "9:16":
      return { width: 720, height: 1280 };
    case "4:5":
      return { width: 800, height: 1000 };
    case "1:1":
      return { width: 720, height: 720 };
    case "16:9":
      return { width: 1280, height: 720 };
    case "original":
    default:
      return null;
  }
}

export function buildCloudVideoUrl(opts: CloudVideoTransformOptions): string {
  const vid = cld.video(opts.publicId);

  const hasTrim =
    (typeof opts.startOffset === "number" && opts.startOffset > 0.05) ||
    (typeof opts.endOffset === "number" && opts.endOffset > 0);
  if (hasTrim) {
    const t = trim();
    if (typeof opts.startOffset === "number" && opts.startOffset >= 0) {
      t.startOffset(Math.round(opts.startOffset * 10) / 10);
    }
    if (
      typeof opts.endOffset === "number" &&
      opts.endOffset > (opts.startOffset ?? 0) + 0.2
    ) {
      t.endOffset(Math.round(opts.endOffset * 10) / 10);
    }
    vid.videoEdit(t);
  }

  const dims = getVideoDimensions(opts.aspectRatio);
  if (dims) {
    vid.resize(
      fill().width(dims.width).height(dims.height).gravity(autoGravity()),
    );
  }

  switch (opts.filter) {
    case "enhance":
      vid.adjust(contrast().level(12)).adjust(vibrance().strength(18));
      break;
    case "vivid":
      vid.adjust(contrast().level(20)).adjust(vibrance().strength(45));
      break;
    case "bw":
      vid.effect(grayscale());
      break;
    case "warm":
      vid.effect(sepia().level(38));
      break;
    case "none":
    default:
      break;
  }

  if (opts.speedPercent && opts.speedPercent !== 0) {
    vid.effect(accelerate().rate(opts.speedPercent));
  }

  // Burn in uploaded SRT subtitles via Cloudinary SubtitlesSource when available
  if (opts.subtitlePublicId && opts.captionPreset !== "none") {
    const colorMap: Record<CaptionPresetId, string> = {
      hormozi: "#fde047",
      minimal: "#ffffff",
      neon: "#22d3ee",
      karaoke: "#fbbf24",
      none: "#ffffff",
    };
    const subColor = colorMap[opts.captionPreset ?? "hormozi"] || "#fde047";
    const subStyle = new TextStyle("Arial", 34).fontWeight("bold");
    vid.overlay(
      source(
        subtitles(opts.subtitlePublicId)
          .textStyle(subStyle)
          .textColor(subColor)
          .backgroundColor("#00000099"),
      ).position(new Position().gravity(compass("south")).offsetY(96)),
    );
  } else if (
    opts.captionBannerText &&
    opts.captionBannerText.trim() &&
    opts.captionPreset !== "none"
  ) {
    const cleanText = opts.captionBannerText.trim().slice(0, 72);
    const bannerColor =
      opts.captionPreset === "neon"
        ? "#22d3ee"
        : opts.captionPreset === "minimal"
          ? "#ffffff"
          : "#fde047";
    const style = new TextStyle("Arial", 38).fontWeight("bold");
    vid.overlay(
      source(
        text(cleanText, style)
          .textColor(bannerColor)
          .backgroundColor("#000000b3"),
      ).position(new Position().gravity(compass("south")).offsetY(110)),
    );
  }

  vid.delivery(format("mp4")).delivery(quality(autoQuality()));
  return vid.toURL();
}

function formatSrtTimestamp(seconds: number): string {
  const clamped = Math.max(0, seconds);
  const hrs = Math.floor(clamped / 3600);
  const mins = Math.floor((clamped % 3600) / 60);
  const secs = Math.floor(clamped % 60);
  const ms = Math.round((clamped - Math.floor(clamped)) * 1000);
  return `${String(hrs).padStart(2, "0")}:${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")},${String(ms).padStart(3, "0")}`;
}

/** Convert transcript segments into a clean SRT string offset relative to clip start */
export function segmentsToSrt(
  segments: TranscriptSegment[],
  clipStart = 0,
  clipEnd?: number,
): string {
  const lines: string[] = [];
  let idx = 1;
  for (const seg of segments) {
    const s = Math.max(seg.start, clipStart);
    const e = clipEnd ? Math.min(seg.end, clipEnd) : seg.end;
    if (e <= s + 0.05) continue;
    const textClean = seg.text.trim();
    if (!textClean) continue;
    lines.push(String(idx++));
    lines.push(
      `${formatSrtTimestamp(s - clipStart)} --> ${formatSrtTimestamp(e - clipStart)}`,
    );
    lines.push(textClean);
    lines.push("");
  }
  return lines.join("\n");
}
