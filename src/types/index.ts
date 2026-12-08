import type { CloudinaryImage } from "@cloudinary/url-gen/assets/CloudinaryImage";

export interface CloudinaryUploadResult {
  public_id: string;
  secure_url: string;
  url: string;
  width: number;
  height: number;
  format: string;
  resource_type: string;
  bytes: number;
  created_at: string;
}

export type UploadStatus = "idle" | "uploading" | "success" | "error";

export type StudioMode = "photo" | "motion";

export type EditEngine = "cloud_ai" | "local" | "cloud";

export type CloudAiModelId =
  | "cf-flux-2-dev"
  | "cf-flux-2-klein-9b"
  | "gemini-nano-banana-2.1"
  | "gemini-3-pro-image";

export type CloudImageSize = "1K" | "2K";

export type CloudAiProvider =
  | "cloudflare-byok"
  | "cloudflare-server"
  | "vercel-ai-gateway"
  | "gemini-direct"
  | "gemini-byok";

export interface CloudAiStatus {
  ok: boolean;
  serverConfigured: boolean;
  defaultProvider:
    | "cloudflare-server"
    | "vercel-ai-gateway"
    | "gemini-direct"
    | null;
  hasCloudflareServer?: boolean;
  hasGatewayAuth: boolean;
  hasDirectGeminiKey: boolean;
}

export interface CloudAiJobState {
  status: "running" | "done" | "error";
  stage: string;
  model: CloudAiModelId;
  elapsed: number;
  provider?: CloudAiProvider;
  error?: string | null;
  errorCode?: string | null;
}

export type LocalModelId =
  | "flux3-image-klein"
  | "qwen-2.1"
  | "qwen-2.1-turbo"
  | "flux2-klein-9b"
  | "flux2-klein-4b";

export type LocalOperation =
  | "edit"
  | "upscale"
  | "cutout"
  | "animate_portrait"
  | "animate_camera"
  | "video_generate"
  | "video_clip"
  | "faceless_short";

export type LocalStyleMode =
  | ""
  | "candid"
  | "couple"
  | "identity"
  | "portrait"
  | "cinematic"
  | "storyboard"
  | "illustration";

export type LocalAspectRatio = "auto" | "4:3" | "16:9" | "1:1" | "3:4" | "9:16";

export type LocalComposeMode = "cast" | "refine";

export type LocalCastGrouping = "separate" | "same_couple" | "same_person";

export type ExportFormat = "jpg" | "png" | "webp";

export type AspectRatio = "original" | "4:5" | "1:1" | "16:9" | "9:16" | "3:2";

export type PortraitFilter = "none" | "enhance" | "bw" | "warm";

export type PresetCategory =
  | "headshots"
  | "creative"
  | "product"
  | "fixes";

export type WardrobeId =
  | "original"
  | "charcoal-blazer"
  | "navy-suit"
  | "black-turtleneck"
  | "linen-shirt"
  | "white-coat";

export interface WardrobeOption {
  id: WardrobeId;
  label: string;
  tagline: string;
  category:
    | "Original"
    | "Executive"
    | "Formal"
    | "Tech"
    | "Smart Casual"
    | "Clinical";
  prompt?: string;
}

/** Non-destructive Photoshop-style AI edit layer (Cloud Mode) */
export type PhotoLayer =
  | {
      id: string;
      type: "background_replace";
      label: string;
      prompt: string;
      enabled: boolean;
    }
  | {
      id: string;
      type: "replace";
      label: string;
      from: string;
      to: string;
      enabled: boolean;
    }
  | {
      id: string;
      type: "remove";
      label: string;
      prompt: string;
      enabled: boolean;
    }
  | {
      id: string;
      type: "recolor";
      label: string;
      target: string;
      color: string;
      enabled: boolean;
    }
  | {
      id: string;
      type: "expand";
      label: string;
      aspectRatio: Exclude<AspectRatio, "original">;
      prompt?: string;
      enabled: boolean;
    }
  | {
      id: string;
      type: "restore";
      label: string;
      enabled: boolean;
    }
  | {
      id: string;
      type: "upscale";
      label: string;
      enabled: boolean;
    }
  | {
      id: string;
      type: "cutout";
      label: string;
      enabled: boolean;
    };

export type DistributiveOmit<T, K extends keyof never> = T extends unknown
  ? Omit<T, K>
  : never;

export type PhotoLayerInput = DistributiveOmit<PhotoLayer, "id" | "enabled">;

export interface StudioPreset {
  id: string;
  name: string;
  description: string;
  category: PresetCategory;
  badge: string;
  /** Default layers applied when clicked in Cloud Mode */
  cloudLayers: PhotoLayerInput[];
  /** Natural-language prompt used when clicked in Local AI Mode */
  localPrompt: string;
  /** Optional target object for Qwen Auto-Mask in Local AI Mode */
  localAutoMask?: string;
}

export interface SamplePhoto {
  id: string;
  label: string;
  category: string;
  publicId: string;
  secureUrl: string;
  width: number;
  height: number;
  suggestedPrompts: string[];
}

export interface EditHistoryItem {
  id: string;
  label: string;
  engine: EditEngine;
  url: string;
  aspectRatio: AspectRatio;
  filter: PortraitFilter;
  layers?: PhotoLayer[];
  prompt?: string;
  localModel?: LocalModelId;
  cloudAiModel?: CloudAiModelId;
  seed?: number;
  timestamp: number;
}

export interface LocalReferenceImage {
  id: string;
  name: string;
  /** Editable subject label displayed in the Scene Cast board (e.g. "Person B", "Alex", "Jacket") */
  label: string;
  dataUrl: string;
}

export interface LocalGalleryItem {
  id: string;
  filename: string;
  mediaType?: "image" | "video";
  imageUrl: string;
  videoUrl?: string;
  thumbUrl?: string;
  duration?: number;
  width?: number;
  height?: number;
  fps?: number;
  createdAt: number;
  prompt: string;
  negativePrompt?: string;
  model: string;
  operation: LocalOperation;
  seed?: number;
  strength?: number;
  resolution?: number;
  aspectRatio?: string;
  styleMode?: string;
  loraPath?: string;
  autoMask?: string;
  hadBrushMask?: boolean;
  referenceCount?: number;
  elapsed?: number;
}

export interface LocalModelInfo {
  id: LocalModelId;
  name: string;
  description: string;
  installed: boolean;
  cached?: boolean;
  gated?: boolean;
  hfRepo?: string;
  defaultSteps: number;
  supportsAutoMask: boolean;
  supportsBrushMask?: boolean;
  supportsVerify: boolean;
  supportsStrength?: boolean;
  supportsMultiImage?: boolean;
  supportsNegativePrompt?: boolean;
}

export interface PortraitPresetInfo {
  id: string;
  name: string;
  description: string;
  filename: string;
}

export interface CinematicVideoModelInfo {
  id: CinematicModelId;
  name: string;
  description: string;
  supportsI2V: boolean;
  supportsT2V: boolean;
  ramGbEstimate: string;
  diskGbEstimate: string;
  recommendedFor16Gb: boolean;
  cached: boolean;
}

export interface KokoroVoiceInfo {
  id: string;
  name: string;
  style: string;
}

export interface BgmPresetInfo {
  id: BgmPresetId;
  name: string;
  mood: string;
}

export interface LocalVideoCapabilities {
  ffmpeg: {
    installed: boolean;
    path?: string | null;
    version?: string | null;
    hasLibass: boolean;
    hasDrawtext: boolean;
    hasVideoToolbox: boolean;
  };
  whisper: {
    installed: boolean;
    defaultModel: string;
    cachedModels: string[];
  };
  portrait: {
    installed: boolean;
    weightsCached: boolean;
    presets: PortraitPresetInfo[];
  };
  cinematic: {
    installed: boolean;
    models: CinematicVideoModelInfo[];
  };
  ytDlp?: {
    installed: boolean;
  };
  tts?: {
    installed: boolean;
    engine: string;
    voices: KokoroVoiceInfo[];
  };
  bgmPresets?: BgmPresetInfo[];
  facelessReady?: boolean;
  ramGb?: number;
  diskFreeGb?: number;
}

export interface LocalAiHealth {
  ok: boolean;
  mfluxInstalled: boolean;
  models: LocalModelInfo[];
  upscalerInstalled?: boolean;
  cutoutInstalled?: boolean;
  galleryDir?: string;
  galleryCount?: number;
  autoStartInstalled?: boolean;
  hfLoggedIn?: boolean;
  ollama: {
    connected: boolean;
    models: string[];
  };
  busy: boolean;
  video?: LocalVideoCapabilities;
}

export interface LocalEditJobStatus {
  jobId: string;
  status: "queued" | "running" | "done" | "error" | "cancelled";
  phase?:
    | "queued"
    | "preparing"
    | "download"
    | "enhancing"
    | "generating"
    | "verifying"
    | "decoding"
    | "transcribing"
    | "rendering"
    | "done"
    | "error"
    | "cancelled";
  stage: string;
  progress?: number | null;
  step?: number | null;
  totalSteps?: number | null;
  eta?: string | null;
  seed?: number | null;
  elapsed: number;
  logs: string[];
  imageDataUrl?: string | null;
  videoUrl?: string | null;
  thumbUrl?: string | null;
  duration?: number | null;
  width?: number | null;
  height?: number | null;
  transcript?: TranscriptResult | null;
  videoMeta?: UploadedVideoMeta | null;
  batchResults?: LocalGalleryItem[] | null;
  galleryItem?: LocalGalleryItem | null;
  error?: string | null;
}

export type MotionTab = "clipper" | "faceless" | "animate";

export type AnimateEngineMode = "fast_portrait" | "cinematic_ai" | "camera_25d";

export type CinematicModelId = "wan2.1-1.3b-q4" | "ltx-2-q4";

export type CameraMotionPreset =
  | "dolly_in"
  | "dolly_out"
  | "pan_right"
  | "pan_left"
  | "orbit_breathe";

export type CaptionPresetId =
  | "hormozi"
  | "minimal"
  | "neon"
  | "karaoke"
  | "none";

export type CaptionPosition = "bottom" | "center" | "top";

export type SmartCropMode =
  | "smart_face"
  | "split_screen"
  | "center"
  | "top"
  | "original";

export type BgmPresetId =
  | "none"
  | "lofi_chill"
  | "dark_suspense"
  | "upbeat_pulse"
  | "cinematic_ambient";

export type FacelessVisualStyle =
  | "cinematic_noir"
  | "photoreal_doc"
  | "vibrant_3d"
  | "historical_oil"
  | "cyberpunk_neon"
  | "anime_studio";

export interface UploadedAudioMeta {
  audioId: string;
  filename: string;
  sizeBytes: number;
}

export interface YouTubeUploadKit {
  titles: string[];
  description: string;
  hashtags: string[];
  pinnedComment: string;
}

export interface FacelessScene {
  id: string;
  narration: string;
  visualPrompt: string;
  cameraMotion: CameraMotionPreset;
  customImageDataUrl?: string;
  customImageName?: string;
}

export interface FacelessPlan {
  title: string;
  hookBanner: string;
  scenes: FacelessScene[];
  youtubeKit: YouTubeUploadKit;
}

export type VideoAspectPreset = "9:16" | "1:1" | "4:5" | "16:9" | "original";

export type CloudVideoFilter =
  | "none"
  | "enhance"
  | "vivid"
  | "bw"
  | "warm";

export interface UploadedVideoMeta {
  videoId: string;
  filename: string;
  title?: string;
  uploader?: string;
  duration: number;
  width: number;
  height: number;
  fps: number;
  hasAudio: boolean;
  sizeBytes: number;
  previewUrl: string;
}

export interface TranscriptWord {
  word: string;
  start: number;
  end: number;
}

export interface TranscriptSegment {
  id: number;
  start: number;
  end: number;
  text: string;
  words: TranscriptWord[];
}

export interface TranscriptResult {
  text: string;
  language: string;
  model: string;
  duration: number;
  segments: TranscriptSegment[];
}

export interface HighlightClipSuggestion {
  id: string;
  title: string;
  start: number;
  end: number;
  hookScore: number;
  reason: string;
}

export interface SampleVideoItem {
  id: string;
  label: string;
  category: string;
  publicId: string;
  secureUrl: string;
  duration: number;
  width: number;
  height: number;
  sampleCaptions: TranscriptSegment[];
}

export interface MicroTuningSettings {
  /** 0 to 100: Softens minor blemishes / grain */
  skinSoftening: number;
  /** -50 (Cool Daylight) to +50 (Golden Amber) */
  warmth: number;
  /** -25 to +25: Overall exposure */
  exposure: number;
  /** -20 to +30: Image depth and contrast */
  contrast: number;
  /** -50 (Muted/B&W) to +50 (Vivid) */
  saturation: number;
  /** 0 to 100: Edge falloff darkening to focus on subject */
  vignette: number;
  /** 0 to 100: Detail & eye catchlight clarity */
  eyeClarity: number;
}

export const DEFAULT_MICRO_TUNING: MicroTuningSettings = {
  skinSoftening: 0,
  warmth: 0,
  exposure: 0,
  contrast: 0,
  saturation: 0,
  vignette: 0,
  eyeClarity: 0,
};

/** Legacy types preserved for backwards compatibility */
export interface HeadshotPreset {
  id: string;
  name: string;
  description: string;
  category: "style";
  transformationChain: string;
  build: (
    publicId: string,
    aspectRatio?: AspectRatio,
    filter?: PortraitFilter,
    wardrobe?: WardrobeId,
  ) => CloudinaryImage;
}

export interface GeneratedHeadshotItem {
  id: string;
  presetId: string;
  presetName: string;
  aspectRatio: AspectRatio;
  filter: PortraitFilter;
  wardrobe?: WardrobeId;
  url: string;
  timestamp: number;
}
