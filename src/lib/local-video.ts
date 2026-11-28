import { LOCAL_AI_BASE_URL } from "./local-ai";
import type {
  BgmPresetId,
  CameraMotionPreset,
  CaptionPosition,
  CaptionPresetId,
  CinematicModelId,
  FacelessPlan,
  FacelessScene,
  FacelessVisualStyle,
  HighlightClipSuggestion,
  LocalEditJobStatus,
  LocalGalleryItem,
  SmartCropMode,
  TranscriptSegment,
  UploadedAudioMeta,
  UploadedVideoMeta,
  VideoAspectPreset,
  YouTubeUploadKit,
} from "../types";

export function getLocalTempVideoUrl(videoId: string): string {
  return `${LOCAL_AI_BASE_URL}/video/temp/${encodeURIComponent(videoId)}`;
}

export function getLocalTtsPreviewUrl(voiceId: string): string {
  return `${LOCAL_AI_BASE_URL}/video/tts-preview?voice=${encodeURIComponent(voiceId)}`;
}

/** Stream a video file directly to the local Alterx server without base64 bloat */
export async function uploadLocalVideo(
  file: File,
  onProgress?: (percent: number) => void,
): Promise<UploadedVideoMeta> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();

    xhr.upload.addEventListener("progress", (event) => {
      if (event.lengthComputable && onProgress) {
        onProgress(Math.round((event.loaded / event.total) * 100));
      }
    });

    xhr.addEventListener("load", () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        try {
          resolve(JSON.parse(xhr.responseText) as UploadedVideoMeta);
        } catch {
          reject(new Error("Invalid response from local video server"));
        }
        return;
      }
      try {
        const body = JSON.parse(xhr.responseText) as { error?: string };
        reject(
          new Error(
            body.error || `Local video upload failed (${xhr.status})`,
          ),
        );
      } catch {
        reject(new Error(`Local video upload failed (${xhr.status})`));
      }
    });

    xhr.addEventListener("error", () => {
      reject(
        new Error(
          "Could not reach Local Mac AI server on port 8787. Start it with: npm run local-ai",
        ),
      );
    });

    xhr.open("POST", `${LOCAL_AI_BASE_URL}/video/upload`);
    xhr.setRequestHeader("Content-Type", file.type || "video/mp4");
    xhr.setRequestHeader("X-Filename", encodeURIComponent(file.name));
    xhr.send(file);
  });
}

/** Upload a custom background music audio file (MP3/WAV/M4A) to the local daemon */
export async function uploadLocalAudio(file: File): Promise<UploadedAudioMeta> {
  const res = await fetch(`${LOCAL_AI_BASE_URL}/video/upload-audio`, {
    method: "POST",
    headers: {
      "Content-Type": file.type || "audio/mpeg",
      "X-Filename": encodeURIComponent(file.name),
    },
    body: file,
  });
  const data = (await res.json()) as UploadedAudioMeta & { error?: string };
  if (!res.ok || !data.audioId) {
    throw new Error(data.error || `Audio upload failed (${res.status})`);
  }
  return data;
}

export async function importRemoteVideoToLocal(
  videoUrl: string,
  filename = "sample.mp4",
): Promise<UploadedVideoMeta> {
  const res = await fetch(`${LOCAL_AI_BASE_URL}/video/import-url`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ videoUrl, filename }),
  });
  const data = (await res.json()) as UploadedVideoMeta & { error?: string };
  if (!res.ok || !data.videoId) {
    throw new Error(data.error || `Could not import video (${res.status})`);
  }
  return data;
}

/** Download a YouTube / Podcast / X / Vimeo link directly via local yt-dlp */
export async function startLocalDownloadUrl(
  url: string,
): Promise<{ jobId: string }> {
  const res = await fetch(`${LOCAL_AI_BASE_URL}/video/download-url`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ url }),
  });
  const data = (await res.json()) as { jobId?: string; error?: string };
  if (!res.ok || !data.jobId) {
    throw new Error(data.error || `Link download failed (${res.status})`);
  }
  return { jobId: data.jobId };
}

export async function startLocalTranscribe(params: {
  videoId: string;
  model?: string;
}): Promise<{ jobId: string }> {
  const res = await fetch(`${LOCAL_AI_BASE_URL}/video/transcribe`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(params),
  });
  const data = (await res.json()) as { jobId?: string; error?: string };
  if (!res.ok || !data.jobId) {
    throw new Error(data.error || `Transcription failed (${res.status})`);
  }
  return { jobId: data.jobId };
}

export async function suggestLocalHighlights(params: {
  segments: TranscriptSegment[];
  duration: number;
  maxClips?: number;
}): Promise<{ clips: HighlightClipSuggestion[]; model?: string }> {
  const res = await fetch(`${LOCAL_AI_BASE_URL}/video/suggest-clips`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(params),
  });
  const data = (await res.json()) as {
    clips?: HighlightClipSuggestion[];
    model?: string;
    error?: string;
  };
  if (!res.ok) {
    throw new Error(data.error || `Highlight suggestion failed (${res.status})`);
  }
  return { clips: data.clips || [], model: data.model };
}

export interface LocalClipRenderRequest {
  videoId: string;
  startTime: number;
  endTime: number;
  aspectRatio: VideoAspectPreset;
  cropMode: SmartCropMode;
  trimSilence: boolean;
  silenceDb?: number;
  minSilenceDuration?: number;
  captionPreset: CaptionPresetId;
  captionFontSize?: number;
  captionPosition?: CaptionPosition;
  hookBanner?: string;
  hookDuration?: number;
  showProgressBar?: boolean;
  watermarkText?: string;
  audioPolish?: boolean;
  bgmPreset?: BgmPresetId;
  bgmAudioId?: string;
  bgmVolume?: number;
  bgmAutoDuck?: boolean;
  segments: TranscriptSegment[];
  title?: string;
}

export async function startLocalClipRender(
  params: LocalClipRenderRequest,
): Promise<{ jobId: string }> {
  const res = await fetch(`${LOCAL_AI_BASE_URL}/video/render-clip`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(params),
  });
  const data = (await res.json()) as { jobId?: string; error?: string };
  if (!res.ok || !data.jobId) {
    throw new Error(data.error || `Clip render failed (${res.status})`);
  }
  return { jobId: data.jobId };
}

export interface LocalBatchClipRenderRequest {
  videoId: string;
  clips: Array<{
    id: string;
    title: string;
    start: number;
    end: number;
    hookBanner?: string;
  }>;
  aspectRatio: VideoAspectPreset;
  cropMode: SmartCropMode;
  trimSilence: boolean;
  silenceDb?: number;
  minSilenceDuration?: number;
  captionPreset: CaptionPresetId;
  captionFontSize?: number;
  captionPosition?: CaptionPosition;
  hookBanner?: string;
  autoHookFromTitle?: boolean;
  hookDuration?: number;
  showProgressBar?: boolean;
  watermarkText?: string;
  audioPolish?: boolean;
  bgmPreset?: BgmPresetId;
  bgmAudioId?: string;
  bgmVolume?: number;
  bgmAutoDuck?: boolean;
  segments: TranscriptSegment[];
}

export async function startLocalBatchClipRender(
  params: LocalBatchClipRenderRequest,
): Promise<{ jobId: string }> {
  const res = await fetch(`${LOCAL_AI_BASE_URL}/video/render-batch`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(params),
  });
  const data = (await res.json()) as { jobId?: string; error?: string };
  if (!res.ok || !data.jobId) {
    throw new Error(data.error || `Batch render failed (${res.status})`);
  }
  return { jobId: data.jobId };
}

export async function generateLocalYouTubeKit(params: {
  transcript: string;
  clipTitle?: string;
  topic?: string;
}): Promise<{ kit: YouTubeUploadKit; model?: string }> {
  const res = await fetch(`${LOCAL_AI_BASE_URL}/video/youtube-kit`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(params),
  });
  const data = (await res.json()) as {
    kit?: YouTubeUploadKit;
    model?: string;
    error?: string;
  };
  if (!res.ok || !data.kit) {
    throw new Error(data.error || `YouTube Kit generation failed (${res.status})`);
  }
  return { kit: data.kit, model: data.model };
}

export async function extractLocalThumbnailFrame(params: {
  videoId?: string;
  galleryId?: string;
  timestamp?: number;
  title?: string;
}): Promise<{ imageDataUrl: string; galleryItem: LocalGalleryItem }> {
  const res = await fetch(`${LOCAL_AI_BASE_URL}/video/extract-frame`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(params),
  });
  const data = (await res.json()) as {
    imageDataUrl?: string;
    galleryItem?: LocalGalleryItem;
    error?: string;
  };
  if (!res.ok || !data.galleryItem) {
    throw new Error(data.error || `Thumbnail extraction failed (${res.status})`);
  }
  return {
    imageDataUrl: data.imageDataUrl || data.galleryItem.imageUrl,
    galleryItem: data.galleryItem,
  };
}

export async function planLocalFacelessShort(params: {
  topic: string;
  visualStyle: FacelessVisualStyle;
  durationSeconds: number;
}): Promise<{ plan: FacelessPlan; model?: string }> {
  const res = await fetch(`${LOCAL_AI_BASE_URL}/video/faceless/plan`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(params),
  });
  const data = (await res.json()) as {
    plan?: FacelessPlan;
    model?: string;
    error?: string;
  };
  if (!res.ok || !data.plan) {
    throw new Error(data.error || `Storyboard planning failed (${res.status})`);
  }
  return { plan: data.plan, model: data.model };
}

export interface LocalFacelessRenderRequest {
  title: string;
  hookBanner?: string;
  hookDuration?: number;
  scenes: FacelessScene[];
  voiceId: string;
  voiceSpeed?: number;
  visualStyle: FacelessVisualStyle;
  captionPreset: CaptionPresetId;
  captionFontSize?: number;
  showProgressBar?: boolean;
  watermarkText?: string;
  audioPolish?: boolean;
  bgmPreset?: BgmPresetId;
  bgmAudioId?: string;
  bgmVolume?: number;
  bgmAutoDuck?: boolean;
  whisperModel?: string;
  seed?: number;
}

export async function startLocalFacelessRender(
  params: LocalFacelessRenderRequest,
): Promise<{ jobId: string }> {
  const res = await fetch(`${LOCAL_AI_BASE_URL}/video/faceless/render`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(params),
  });
  const data = (await res.json()) as { jobId?: string; error?: string };
  if (!res.ok || !data.jobId) {
    throw new Error(data.error || `Faceless Short render failed (${res.status})`);
  }
  return { jobId: data.jobId };
}

export interface LocalPortraitAnimateRequest {
  imageDataUrl?: string;
  imageUrl?: string;
  drivingPresetId?: string;
  drivingVideoId?: string;
  profile?: "speed" | "quality" | "turbo";
  pasteBack?: boolean;
  label?: string;
}

export async function startLocalPortraitAnimate(
  params: LocalPortraitAnimateRequest,
): Promise<{ jobId: string }> {
  const res = await fetch(`${LOCAL_AI_BASE_URL}/video/animate-portrait`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(params),
  });
  const data = (await res.json()) as { jobId?: string; error?: string };
  if (!res.ok || !data.jobId) {
    throw new Error(data.error || `Portrait animation failed (${res.status})`);
  }
  return { jobId: data.jobId };
}

export interface LocalCameraAnimateRequest {
  imageDataUrl?: string;
  imageUrl?: string;
  motionPreset: CameraMotionPreset;
  durationSeconds?: number;
  aspectRatio?: VideoAspectPreset;
  label?: string;
}

export async function startLocalCameraAnimate(
  params: LocalCameraAnimateRequest,
): Promise<{ jobId: string }> {
  const res = await fetch(`${LOCAL_AI_BASE_URL}/video/animate-camera`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(params),
  });
  const data = (await res.json()) as { jobId?: string; error?: string };
  if (!res.ok || !data.jobId) {
    throw new Error(data.error || `Camera animation failed (${res.status})`);
  }
  return { jobId: data.jobId };
}

export interface LocalVideoGenerateRequest {
  model: CinematicModelId;
  prompt: string;
  negativePrompt?: string;
  imageDataUrl?: string;
  imageUrl?: string;
  width?: number;
  height?: number;
  numFrames?: number;
  steps?: number;
  seed?: number;
}

export async function startLocalVideoGenerate(
  params: LocalVideoGenerateRequest,
): Promise<{ jobId: string }> {
  const res = await fetch(`${LOCAL_AI_BASE_URL}/video/generate`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(params),
  });
  const data = (await res.json()) as { jobId?: string; error?: string };
  if (!res.ok || !data.jobId) {
    throw new Error(data.error || `Video generation failed (${res.status})`);
  }
  return { jobId: data.jobId };
}

export async function pollLocalVideoJob(
  jobId: string,
): Promise<LocalEditJobStatus> {
  const res = await fetch(`${LOCAL_AI_BASE_URL}/jobs/${jobId}`, {
    method: "GET",
    cache: "no-store",
  });
  if (!res.ok) {
    throw new Error(`Failed to fetch job status (${res.status})`);
  }
  return (await res.json()) as LocalEditJobStatus;
}
