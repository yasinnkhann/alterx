import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type {
  AnimateEngineMode,
  BgmPresetId,
  CameraMotionPreset,
  CaptionPosition,
  CaptionPresetId,
  CinematicModelId,
  CloudVideoFilter,
  EditEngine,
  FacelessPlan,
  FacelessScene,
  FacelessVisualStyle,
  HighlightClipSuggestion,
  LocalAiHealth,
  LocalEditJobStatus,
  LocalGalleryItem,
  MotionTab,
  SampleVideoItem,
  SmartCropMode,
  TranscriptResult,
  TranscriptSegment,
  UploadedAudioMeta,
  UploadedVideoMeta,
  VideoAspectPreset,
  YouTubeUploadKit,
} from "../types";
import {
  cancelLocalJob,
  fileToDataUrl,
  notifyRenderComplete,
  playCompletionChime,
} from "../lib/local-ai";
import {
  extractLocalThumbnailFrame,
  generateLocalYouTubeKit,
  importRemoteVideoToLocal,
  planLocalFacelessShort,
  pollLocalVideoJob,
  startLocalBatchClipRender,
  startLocalCameraAnimate,
  startLocalClipRender,
  startLocalDownloadUrl,
  startLocalFacelessRender,
  startLocalPortraitAnimate,
  startLocalTranscribe,
  startLocalVideoGenerate,
  suggestLocalHighlights,
  uploadLocalAudio,
  uploadLocalVideo,
} from "../lib/local-video";
import { buildCloudVideoUrl, segmentsToSrt } from "../lib/cloud-video";
import {
  uploadRawSubtitleToCloudinary,
  uploadVideoToCloudinary,
} from "../cloudinary/upload-direct";

const DEFAULT_TITLE = "Alterx";
const ACTIVE_JOB_STORAGE_KEY = "alterx_motion_active_job";

type MotionJobKind =
  | "animate"
  | "transcribe"
  | "clip"
  | "download"
  | "batch"
  | "faceless";

interface PersistedJobRef {
  jobId: string;
  kind: MotionJobKind;
  label: string;
}

function saveActiveJobRef(ref: PersistedJobRef | null): void {
  try {
    if (!ref) {
      window.sessionStorage.removeItem(ACTIVE_JOB_STORAGE_KEY);
    } else {
      window.sessionStorage.setItem(ACTIVE_JOB_STORAGE_KEY, JSON.stringify(ref));
    }
  } catch {
    // Ignore storage errors
  }
}

function readActiveJobRef(): PersistedJobRef | null {
  try {
    const raw = window.sessionStorage.getItem(ACTIVE_JOB_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as PersistedJobRef;
    if (parsed && parsed.jobId && parsed.kind) return parsed;
    return null;
  } catch {
    return null;
  }
}

interface UseMotionOptions {
  engine: EditEngine;
  localHealth: LocalAiHealth | null;
  soundAlertsEnabled: boolean;
  onGalleryUpdated: (item?: LocalGalleryItem) => void;
}

export function useMotion({
  engine,
  localHealth,
  soundAlertsEnabled,
  onGalleryUpdated,
}: UseMotionOptions) {
  const [motionTab, setMotionTab] = useState<MotionTab>("clipper");

  // =========================================================================
  // WORKFLOW 1: ANIMATE PHOTO (Photo -> Video)
  // =========================================================================
  const [sourcePhotoUrl, setSourcePhotoUrl] = useState<string | null>(null);
  const [sourcePhotoLabel, setSourcePhotoLabel] = useState<string>("");
  const [animateMode, setAnimateMode] =
    useState<AnimateEngineMode>("camera_25d");

  // Fast Portrait (FasterLivePortrait-MLX)
  const [drivingPresetId, setDrivingPresetId] =
    useState<string>("natural-smile");
  const [drivingVideoMeta, setDrivingVideoMeta] =
    useState<UploadedVideoMeta | null>(null);
  const [uploadingDrivingVideo, setUploadingDrivingVideo] =
    useState<boolean>(false);
  const [portraitProfile, setPortraitProfile] = useState<
    "speed" | "quality" | "turbo"
  >("speed");
  const [portraitPasteBack, setPortraitPasteBack] = useState<boolean>(true);

  // Instant 2.5D Camera Motion (FFmpeg)
  const [cameraPreset, setCameraPreset] =
    useState<CameraMotionPreset>("dolly_in");
  const [cameraDuration, setCameraDuration] = useState<number>(4);
  const [cameraAspect, setCameraAspect] = useState<VideoAspectPreset>("9:16");

  // Cinematic AI (mlx-video: Wan2.1 1.3B Q4 & LTX-2 Distilled)
  const [cinematicModel, setCinematicModel] =
    useState<CinematicModelId>("wan2.1-1.3b-q4");
  const [cinematicPrompt, setCinematicPrompt] = useState<string>("");
  const [cinematicNegativePrompt, setCinematicNegativePrompt] =
    useState<string>("");
  const [cinematicWidth, setCinematicWidth] = useState<number>(640);
  const [cinematicHeight, setCinematicHeight] = useState<number>(384);
  const [cinematicFrames, setCinematicFrames] = useState<number>(33);
  const [cinematicSteps, setCinematicSteps] = useState<number>(20);
  const [cinematicSeed, setCinematicSeed] = useState<string>("");
  const [usePhotoConditioning, setUsePhotoConditioning] =
    useState<boolean>(true);

  // Animate result & job
  const [animateJob, setAnimateJob] = useState<LocalEditJobStatus | null>(null);
  const [animateResultUrl, setAnimateResultUrl] = useState<string | null>(null);
  const [animateResultMeta, setAnimateResultMeta] = useState<{
    duration?: number;
    width?: number;
    height?: number;
    label?: string;
  } | null>(null);

  // =========================================================================
  // WORKFLOW 2: SHORTS CLIPPER & CAPTIONS (Videos + YouTube Links -> 9:16)
  // =========================================================================
  const [localVideoMeta, setLocalVideoMeta] =
    useState<UploadedVideoMeta | null>(null);
  const [cloudVideoPublicId, setCloudVideoPublicId] = useState<string | null>(
    null,
  );
  const [cloudVideoUrl, setCloudVideoUrl] = useState<string | null>(null);
  const [cloudVideoDuration, setCloudVideoDuration] = useState<number>(15);
  const [cloudSubtitlePublicId, setCloudSubtitlePublicId] = useState<
    string | null
  >(null);
  const [syncingCloudSubtitles, setSyncingCloudSubtitles] =
    useState<boolean>(false);

  const [uploadingVideo, setUploadingVideo] = useState<boolean>(false);
  const [uploadProgress, setUploadProgress] = useState<number>(0);
  const [videoUploadError, setVideoUploadError] = useState<string | null>(null);
  const [downloadJob, setDownloadJob] = useState<LocalEditJobStatus | null>(
    null,
  );

  // Clipper Controls
  const [clipStart, setClipStart] = useState<number>(0);
  const [clipEnd, setClipEnd] = useState<number>(15);
  const [clipTitle, setClipTitle] = useState<string>("");
  const [clipAspect, setClipAspect] = useState<VideoAspectPreset>("9:16");
  const [cropMode, setCropMode] = useState<SmartCropMode>("smart_face");
  const [trimSilence, setTrimSilence] = useState<boolean>(true);
  const [silenceDb, setSilenceDb] = useState<number>(-34);
  const [minSilenceDuration, setMinSilenceDuration] = useState<number>(0.55);
  const [captionPreset, setCaptionPreset] =
    useState<CaptionPresetId>("hormozi");
  const [captionFontSize, setCaptionFontSize] = useState<number>(1.0);
  const [captionPosition, setCaptionPosition] =
    useState<CaptionPosition>("bottom");

  // Pro Retention Overlays & Audio Polish
  const [hookBanner, setHookBanner] = useState<string>("");
  const [hookDuration, setHookDuration] = useState<number>(3.5);
  const [showProgressBar, setShowProgressBar] = useState<boolean>(true);
  const [watermarkText, setWatermarkText] = useState<string>("");
  const [audioPolish, setAudioPolish] = useState<boolean>(true);
  const [bgmPreset, setBgmPreset] = useState<BgmPresetId>("none");
  const [bgmCustomMeta, setBgmCustomMeta] = useState<UploadedAudioMeta | null>(
    null,
  );
  const [uploadingAudio, setUploadingAudio] = useState<boolean>(false);
  const [bgmVolume, setBgmVolume] = useState<number>(0.18);
  const [bgmAutoDuck, setBgmAutoDuck] = useState<boolean>(true);

  const [cloudFilter, setCloudFilter] = useState<CloudVideoFilter>("none");
  const [cloudCaptionBanner, setCloudCaptionBanner] = useState<string>("");
  const [cloudSpeedPercent, setCloudSpeedPercent] = useState<number>(0);

  // Transcription & Ollama Highlight Suggestions
  const [whisperModel, setWhisperModel] = useState<string>(
    "mlx-community/whisper-large-v3-turbo",
  );
  const [transcript, setTranscript] = useState<TranscriptResult | null>(null);
  const [transcribeJob, setTranscribeJob] =
    useState<LocalEditJobStatus | null>(null);
  const [highlights, setHighlights] = useState<HighlightClipSuggestion[]>([]);
  const [highlightsModel, setHighlightsModel] = useState<string | null>(null);
  const [suggestingHighlights, setSuggestingHighlights] =
    useState<boolean>(false);
  const [highlightsError, setHighlightsError] = useState<string | null>(null);

  // Single & Batch Clip Export Jobs
  const [clipJob, setClipJob] = useState<LocalEditJobStatus | null>(null);
  const [clipResultUrl, setClipResultUrl] = useState<string | null>(null);
  const [clipResultGalleryId, setClipResultGalleryId] = useState<string | null>(
    null,
  );
  const [batchJob, setBatchJob] = useState<LocalEditJobStatus | null>(null);
  const [batchResults, setBatchResults] = useState<LocalGalleryItem[]>([]);

  // YouTube Upload Kit & Thumbnail Extraction
  const [youtubeKit, setYoutubeKit] = useState<YouTubeUploadKit | null>(null);
  const [youtubeKitModel, setYoutubeKitModel] = useState<string | null>(null);
  const [generatingYouTubeKit, setGeneratingYouTubeKit] =
    useState<boolean>(false);
  const [youtubeKitError, setYoutubeKitError] = useState<string | null>(null);
  const [extractingThumbnail, setExtractingThumbnail] =
    useState<boolean>(false);

  // =========================================================================
  // WORKFLOW 3: FACELESS YOUTUBE SHORTS GENERATOR (Idea -> Voice -> Art -> Short)
  // =========================================================================
  const [facelessTopic, setFacelessTopic] = useState<string>("");
  const [facelessStyle, setFacelessStyle] =
    useState<FacelessVisualStyle>("cinematic_noir");
  const [facelessDuration, setFacelessDuration] = useState<number>(35);
  const [facelessVoiceId, setFacelessVoiceId] = useState<string>("am_fenrir");
  const [facelessVoiceSpeed, setFacelessVoiceSpeed] = useState<number>(1.05);
  const [facelessPlan, setFacelessPlan] = useState<FacelessPlan | null>(null);
  const [facelessPlanModel, setFacelessPlanModel] = useState<string | null>(
    null,
  );
  const [planningFaceless, setPlanningFaceless] = useState<boolean>(false);
  const [facelessPlanError, setFacelessPlanError] = useState<string | null>(
    null,
  );
  const [facelessCaptionPreset, setFacelessCaptionPreset] =
    useState<CaptionPresetId>("hormozi");
  const [facelessBgmPreset, setFacelessBgmPreset] =
    useState<BgmPresetId>("dark_suspense");
  const [facelessBgmVolume, setFacelessBgmVolume] = useState<number>(0.16);
  const [facelessWatermark, setFacelessWatermark] = useState<string>("");
  const [facelessShowProgressBar, setFacelessShowProgressBar] =
    useState<boolean>(true);
  const [facelessAudioPolish, setFacelessAudioPolish] = useState<boolean>(true);
  const [facelessJob, setFacelessJob] = useState<LocalEditJobStatus | null>(
    null,
  );
  const [facelessResultUrl, setFacelessResultUrl] = useState<string | null>(
    null,
  );
  const [facelessResultItem, setFacelessResultItem] =
    useState<LocalGalleryItem | null>(null);

  const pollTimersRef = useRef<
    Partial<Record<MotionJobKind, ReturnType<typeof setTimeout>>>
  >({});
  const activeJobsRef = useRef<Partial<Record<MotionJobKind, string>>>({});
  const soundRef = useRef(soundAlertsEnabled);
  const onGalleryRef = useRef(onGalleryUpdated);

  useEffect(() => {
    soundRef.current = soundAlertsEnabled;
  }, [soundAlertsEnabled]);

  useEffect(() => {
    onGalleryRef.current = onGalleryUpdated;
  }, [onGalleryUpdated]);

  const localServerOnline = Boolean(localHealth?.ok);

  const stopPollingKind = useCallback((kind: MotionJobKind) => {
    const t = pollTimersRef.current[kind];
    if (t) {
      clearTimeout(t);
      delete pollTimersRef.current[kind];
    }
    delete activeJobsRef.current[kind];
  }, []);

  const startPollingJob = useCallback(
    (kind: MotionJobKind, jobId: string, label: string) => {
      stopPollingKind(kind);
      activeJobsRef.current[kind] = jobId;
      saveActiveJobRef({ jobId, kind, label });

      const setJobState =
        kind === "animate"
          ? setAnimateJob
          : kind === "transcribe"
            ? setTranscribeJob
            : kind === "clip"
              ? setClipJob
              : kind === "download"
                ? setDownloadJob
                : kind === "batch"
                  ? setBatchJob
                  : setFacelessJob;

      const poll = async () => {
        if (activeJobsRef.current[kind] !== jobId) return;
        try {
          const status = await pollLocalVideoJob(jobId);
          if (activeJobsRef.current[kind] !== jobId) return;
          setJobState(status);

          if (kind === "batch" && status.batchResults?.length) {
            setBatchResults(status.batchResults);
          }

          if (status.status === "done") {
            stopPollingKind(kind);
            saveActiveJobRef(null);

            if (kind === "animate" && status.videoUrl) {
              setAnimateResultUrl(status.videoUrl);
              setAnimateResultMeta({
                duration: status.duration ?? undefined,
                width: status.width ?? undefined,
                height: status.height ?? undefined,
                label,
              });
              onGalleryRef.current(status.galleryItem ?? undefined);
            } else if (kind === "transcribe" && status.transcript) {
              setTranscript(status.transcript);
            } else if (kind === "clip" && status.videoUrl) {
              setClipResultUrl(status.videoUrl);
              setClipResultGalleryId(status.galleryItem?.id ?? null);
              onGalleryRef.current(status.galleryItem ?? undefined);
            } else if (kind === "download" && status.videoMeta) {
              const meta = status.videoMeta;
              setLocalVideoMeta(meta);
              setCloudVideoPublicId(null);
              setCloudVideoUrl(null);
              setClipStart(0);
              setClipEnd(Math.max(1, Math.round(meta.duration * 10) / 10));
              setClipTitle(meta.title || meta.filename.replace(/\.[^.]+$/, ""));
              setTranscript(null);
              setHighlights([]);
              setClipResultUrl(null);
              setBatchResults([]);
              setYoutubeKit(null);
            } else if (kind === "batch") {
              if (status.batchResults) {
                setBatchResults(status.batchResults);
              }
              if (status.videoUrl) {
                setClipResultUrl(status.videoUrl);
                setClipResultGalleryId(status.galleryItem?.id ?? null);
              }
              onGalleryRef.current(status.galleryItem ?? undefined);
            } else if (kind === "faceless" && status.videoUrl) {
              setFacelessResultUrl(status.videoUrl);
              setFacelessResultItem(status.galleryItem ?? null);
              onGalleryRef.current(status.galleryItem ?? undefined);
            }

            if (soundRef.current) {
              playCompletionChime();
              notifyRenderComplete(label);
            }
            return;
          }

          if (status.status === "error" || status.status === "cancelled") {
            stopPollingKind(kind);
            saveActiveJobRef(null);
            return;
          }

          pollTimersRef.current[kind] = setTimeout(poll, 1000);
        } catch (err) {
          stopPollingKind(kind);
          saveActiveJobRef(null);
          setJobState({
            jobId,
            status: "error",
            phase: "error",
            stage: "Connection lost",
            elapsed: 0,
            logs: [],
            error:
              err instanceof Error
                ? err.message
                : "Lost connection to Alterx Local AI server",
          });
        }
      };

      pollTimersRef.current[kind] = setTimeout(poll, 700);
    },
    [stopPollingKind],
  );

  // Resume any running background video job if user refreshed or toggled modes
  useEffect(() => {
    if (!localServerOnline) return;
    const saved = readActiveJobRef();
    if (!saved) return;
    if (activeJobsRef.current[saved.kind]) return;
    pollLocalVideoJob(saved.jobId)
      .then((st) => {
        if (st.status === "queued" || st.status === "running") {
          startPollingJob(saved.kind, saved.jobId, saved.label);
        } else {
          saveActiveJobRef(null);
        }
      })
      .catch(() => {
        saveActiveJobRef(null);
      });
  }, [localServerOnline, startPollingJob]);

  // Update tab title while any Motion job is active
  useEffect(() => {
    const running = [
      animateJob,
      transcribeJob,
      clipJob,
      downloadJob,
      batchJob,
      facelessJob,
    ].find((j) => j && (j.status === "queued" || j.status === "running"));
    if (!running) return;
    const pct =
      typeof running.progress === "number" ? `${running.progress}%` : "...";
    const eta = running.eta ? ` · ~${running.eta}` : "";
    document.title = `(Motion ${pct}${eta}) ${DEFAULT_TITLE}`;
    return () => {
      document.title = DEFAULT_TITLE;
    };
  }, [animateJob, transcribeJob, clipJob, downloadJob, batchJob, facelessJob]);

  useEffect(() => {
    const timers = pollTimersRef.current;
    return () => {
      Object.values(timers).forEach((t) => {
        if (t) clearTimeout(t);
      });
    };
  }, []);

  const cancelMotionJob = useCallback(
    async (kind: MotionJobKind) => {
      const id = activeJobsRef.current[kind];
      stopPollingKind(kind);
      saveActiveJobRef(null);
      if (id) {
        await cancelLocalJob(id);
      }
      if (kind === "animate") setAnimateJob(null);
      else if (kind === "transcribe") setTranscribeJob(null);
      else if (kind === "clip") setClipJob(null);
      else if (kind === "download") setDownloadJob(null);
      else if (kind === "batch") setBatchJob(null);
      else setFacelessJob(null);
    },
    [stopPollingKind],
  );

  // =========================================================================
  // ACTIONS — ANIMATE PHOTO
  // =========================================================================
  const loadPhotoForAnimation = useCallback((url: string, label = "Photo") => {
    setSourcePhotoUrl(url);
    setSourcePhotoLabel(label);
    setAnimateResultUrl(null);
    setAnimateJob(null);
    setMotionTab("animate");
  }, []);

  const uploadPhotoFileForAnimation = useCallback(async (file: File) => {
    const dataUrl = await fileToDataUrl(file);
    setSourcePhotoUrl(dataUrl);
    setSourcePhotoLabel(file.name);
    setAnimateResultUrl(null);
    setAnimateJob(null);
  }, []);

  const uploadDrivingVideoFile = useCallback(async (file: File) => {
    setUploadingDrivingVideo(true);
    try {
      const meta = await uploadLocalVideo(file);
      setDrivingVideoMeta(meta);
    } finally {
      setUploadingDrivingVideo(false);
    }
  }, []);

  const clearDrivingVideo = useCallback(() => {
    setDrivingVideoMeta(null);
  }, []);

  const runPortraitAnimate = useCallback(async () => {
    if (!sourcePhotoUrl) return;
    setAnimateResultUrl(null);
    setAnimateJob({
      jobId: "starting",
      status: "queued",
      phase: "queued",
      progress: 2,
      stage: "Starting FasterLivePortrait-MLX...",
      elapsed: 0,
      logs: [],
    });
    try {
      const isData = sourcePhotoUrl.startsWith("data:");
      const { jobId } = await startLocalPortraitAnimate({
        imageDataUrl: isData ? sourcePhotoUrl : undefined,
        imageUrl: !isData ? sourcePhotoUrl : undefined,
        drivingPresetId: drivingVideoMeta ? undefined : drivingPresetId,
        drivingVideoId: drivingVideoMeta?.videoId,
        profile: portraitProfile,
        pasteBack: portraitPasteBack,
        label: `Portrait Animation · ${sourcePhotoLabel || "Photo"}`,
      });
      startPollingJob("animate", jobId, `Living Portrait (${portraitProfile})`);
    } catch (err) {
      setAnimateJob({
        jobId: "failed",
        status: "error",
        phase: "error",
        stage: "Could not start portrait animation",
        elapsed: 0,
        logs: [],
        error:
          err instanceof Error
            ? err.message
            : "Failed to start FasterLivePortrait-MLX",
      });
    }
  }, [
    sourcePhotoUrl,
    sourcePhotoLabel,
    drivingPresetId,
    drivingVideoMeta,
    portraitProfile,
    portraitPasteBack,
    startPollingJob,
  ]);

  const runCameraAnimate = useCallback(async () => {
    if (!sourcePhotoUrl) return;
    setAnimateResultUrl(null);
    setAnimateJob({
      jobId: "starting",
      status: "queued",
      phase: "queued",
      progress: 5,
      stage: "Rendering smooth 2.5D camera motion...",
      elapsed: 0,
      logs: [],
    });
    try {
      const isData = sourcePhotoUrl.startsWith("data:");
      const { jobId } = await startLocalCameraAnimate({
        imageDataUrl: isData ? sourcePhotoUrl : undefined,
        imageUrl: !isData ? sourcePhotoUrl : undefined,
        motionPreset: cameraPreset,
        durationSeconds: cameraDuration,
        aspectRatio: cameraAspect,
        label: `2.5D ${cameraPreset.replace("_", " ")} · ${sourcePhotoLabel || "Photo"}`,
      });
      startPollingJob("animate", jobId, `Camera Motion (${cameraPreset})`);
    } catch (err) {
      setAnimateJob({
        jobId: "failed",
        status: "error",
        phase: "error",
        stage: "Could not start camera motion",
        elapsed: 0,
        logs: [],
        error:
          err instanceof Error
            ? err.message
            : "Failed to start 2.5D camera motion",
      });
    }
  }, [
    sourcePhotoUrl,
    sourcePhotoLabel,
    cameraPreset,
    cameraDuration,
    cameraAspect,
    startPollingJob,
  ]);

  const runCinematicGenerate = useCallback(async () => {
    const cleanPrompt = cinematicPrompt.trim();
    if (!cleanPrompt) return;
    setAnimateResultUrl(null);
    setAnimateJob({
      jobId: "starting",
      status: "queued",
      phase: "queued",
      progress: 2,
      stage: `Launching ${cinematicModel} on Apple Silicon GPU...`,
      elapsed: 0,
      logs: [],
    });
    try {
      const attachImage =
        cinematicModel === "ltx-2-q4" && usePhotoConditioning && sourcePhotoUrl;
      const isData = attachImage && sourcePhotoUrl.startsWith("data:");
      const parsedSeed =
        cinematicSeed.trim() && /^\d+$/.test(cinematicSeed.trim())
          ? Number(cinematicSeed.trim())
          : undefined;

      const { jobId } = await startLocalVideoGenerate({
        model: cinematicModel,
        prompt: cleanPrompt,
        negativePrompt: cinematicNegativePrompt.trim() || undefined,
        imageDataUrl: isData ? sourcePhotoUrl! : undefined,
        imageUrl: attachImage && !isData ? sourcePhotoUrl! : undefined,
        width: cinematicWidth,
        height: cinematicHeight,
        numFrames: cinematicFrames,
        steps: cinematicSteps,
        seed: parsedSeed,
      });
      startPollingJob(
        "animate",
        jobId,
        `AI Clip: ${cleanPrompt.slice(0, 36)}`,
      );
    } catch (err) {
      setAnimateJob({
        jobId: "failed",
        status: "error",
        phase: "error",
        stage: "Could not start AI video generator",
        elapsed: 0,
        logs: [],
        error:
          err instanceof Error
            ? err.message
            : "Failed to start mlx-video generation",
      });
    }
  }, [
    cinematicModel,
    cinematicPrompt,
    cinematicNegativePrompt,
    cinematicWidth,
    cinematicHeight,
    cinematicFrames,
    cinematicSteps,
    cinematicSeed,
    usePhotoConditioning,
    sourcePhotoUrl,
    startPollingJob,
  ]);

  const selectCinematicModel = useCallback((model: CinematicModelId) => {
    setCinematicModel(model);
    if (model === "wan2.1-1.3b-q4") {
      setCinematicWidth(640);
      setCinematicHeight(384);
      setCinematicFrames(33);
      setCinematicSteps(20);
    } else {
      setCinematicWidth(512);
      setCinematicHeight(320);
      setCinematicFrames(33);
      setCinematicSteps(8);
    }
  }, []);

  // =========================================================================
  // ACTIONS — VIDEO CLIPPER & CAPTIONS
  // =========================================================================
  const resetClipper = useCallback(() => {
    setLocalVideoMeta(null);
    setCloudVideoPublicId(null);
    setCloudVideoUrl(null);
    setCloudSubtitlePublicId(null);
    setTranscript(null);
    setHighlights([]);
    setHighlightsModel(null);
    setHighlightsError(null);
    setClipResultUrl(null);
    setClipResultGalleryId(null);
    setClipJob(null);
    setBatchJob(null);
    setBatchResults([]);
    setTranscribeJob(null);
    setDownloadJob(null);
    setVideoUploadError(null);
    setClipTitle("");
    setHookBanner("");
    setCloudCaptionBanner("");
    setYoutubeKit(null);
    setYoutubeKitError(null);
  }, []);

  const handleVideoFileUpload = useCallback(
    async (file: File) => {
      setUploadingVideo(true);
      setUploadProgress(0);
      setVideoUploadError(null);
      setClipResultUrl(null);
      setClipResultGalleryId(null);
      setBatchResults([]);
      setTranscript(null);
      setHighlights([]);
      setYoutubeKit(null);
      setCloudSubtitlePublicId(null);

      try {
        if (engine === "local" && localServerOnline) {
          const meta = await uploadLocalVideo(file, setUploadProgress);
          setLocalVideoMeta(meta);
          setCloudVideoPublicId(null);
          setCloudVideoUrl(null);
          setClipStart(0);
          setClipEnd(Math.max(1, Math.round(meta.duration * 10) / 10));
          setClipTitle(file.name.replace(/\.[^.]+$/, ""));
        } else {
          const uploaded = await uploadVideoToCloudinary(file, setUploadProgress);
          const dur = Math.max(
            1,
            Math.round((uploaded.duration || 15) * 10) / 10,
          );
          setCloudVideoPublicId(uploaded.public_id);
          setCloudVideoUrl(uploaded.secure_url);
          setCloudVideoDuration(dur);
          setLocalVideoMeta(null);
          setClipStart(0);
          setClipEnd(dur);
          setClipTitle(file.name.replace(/\.[^.]+$/, ""));
        }
      } catch (err) {
        setVideoUploadError(
          err instanceof Error ? err.message : "Video upload failed",
        );
      } finally {
        setUploadingVideo(false);
      }
    },
    [engine, localServerOnline],
  );

  const startDownloadFromUrl = useCallback(
    async (rawUrl: string) => {
      const clean = rawUrl.trim();
      if (!clean) return;
      setVideoUploadError(null);
      setDownloadJob({
        jobId: "starting",
        status: "queued",
        phase: "download",
        progress: 4,
        stage: "Connecting to yt-dlp on your Mac...",
        elapsed: 0,
        logs: [],
      });
      try {
        const { jobId } = await startLocalDownloadUrl(clean);
        startPollingJob("download", jobId, "Link Video Import");
      } catch (err) {
        setDownloadJob({
          jobId: "failed",
          status: "error",
          phase: "error",
          stage: "Link download failed",
          elapsed: 0,
          logs: [],
          error:
            err instanceof Error ? err.message : "Could not download video link",
        });
      }
    },
    [startPollingJob],
  );

  const uploadCustomBgmFile = useCallback(async (file: File) => {
    setUploadingAudio(true);
    try {
      const meta = await uploadLocalAudio(file);
      setBgmCustomMeta(meta);
      setBgmPreset("lofi_chill"); // ensures UI shows music active while custom overrides
    } finally {
      setUploadingAudio(false);
    }
  }, []);

  const clearCustomBgm = useCallback(() => {
    setBgmCustomMeta(null);
  }, []);

  const loadSampleVideo = useCallback(
    async (sample: SampleVideoItem) => {
      setVideoUploadError(null);
      setClipResultUrl(null);
      setClipResultGalleryId(null);
      setHighlights([]);
      setBatchResults([]);
      setYoutubeKit(null);
      setCloudSubtitlePublicId(null);

      const sampleTranscript: TranscriptResult = {
        text: sample.sampleCaptions.map((s) => s.text).join(" "),
        language: "en",
        model: "sample-captions",
        duration: sample.duration,
        segments: sample.sampleCaptions,
      };

      if (engine === "local" && localServerOnline) {
        setUploadingVideo(true);
        setUploadProgress(35);
        try {
          const meta = await importRemoteVideoToLocal(
            sample.secureUrl,
            `${sample.id}.mp4`,
          );
          setLocalVideoMeta(meta);
          setCloudVideoPublicId(sample.publicId);
          setCloudVideoUrl(sample.secureUrl);
          setCloudVideoDuration(meta.duration || sample.duration);
          setClipStart(0);
          setClipEnd(Math.round((meta.duration || sample.duration) * 10) / 10);
          setClipTitle(sample.label);
          setTranscript(sampleTranscript);
        } catch (err) {
          setCloudVideoPublicId(sample.publicId);
          setCloudVideoUrl(sample.secureUrl);
          setCloudVideoDuration(sample.duration);
          setClipStart(0);
          setClipEnd(sample.duration);
          setClipTitle(sample.label);
          setTranscript(sampleTranscript);
          setVideoUploadError(
            err instanceof Error ? err.message : "Loaded sample in Cloud mode",
          );
        } finally {
          setUploadingVideo(false);
          setUploadProgress(100);
        }
      } else {
        setCloudVideoPublicId(sample.publicId);
        setCloudVideoUrl(sample.secureUrl);
        setCloudVideoDuration(sample.duration);
        setLocalVideoMeta(null);
        setClipStart(0);
        setClipEnd(sample.duration);
        setClipTitle(sample.label);
        setTranscript(sampleTranscript);
      }
      setMotionTab("clipper");
    },
    [engine, localServerOnline],
  );

  const sendVideoUrlToClipper = useCallback(
    async (videoUrl: string, label = "Animated Clip") => {
      setMotionTab("clipper");
      if (!localServerOnline) {
        setVideoUploadError(
          "Connect Local Mac AI to edit local MP4 clips in the Clipper.",
        );
        return;
      }
      setUploadingVideo(true);
      setUploadProgress(40);
      setVideoUploadError(null);
      try {
        const meta = await importRemoteVideoToLocal(videoUrl, `${label}.mp4`);
        setLocalVideoMeta(meta);
        setClipStart(0);
        setClipEnd(Math.max(1, Math.round(meta.duration * 10) / 10));
        setClipTitle(label);
        setTranscript(null);
        setClipResultUrl(null);
        setClipResultGalleryId(null);
        setBatchResults([]);
        setYoutubeKit(null);
      } catch (err) {
        setVideoUploadError(
          err instanceof Error
            ? err.message
            : "Could not load video into Clipper",
        );
      } finally {
        setUploadingVideo(false);
        setUploadProgress(100);
      }
    },
    [localServerOnline],
  );

  const runTranscribe = useCallback(async () => {
    if (!localVideoMeta) return;
    setTranscribeJob({
      jobId: "starting",
      status: "queued",
      phase: "transcribing",
      progress: 4,
      stage: "Starting mlx-whisper local transcription...",
      elapsed: 0,
      logs: [],
    });
    try {
      const { jobId } = await startLocalTranscribe({
        videoId: localVideoMeta.videoId,
        model: whisperModel,
      });
      startPollingJob("transcribe", jobId, "Whisper Transcription");
    } catch (err) {
      setTranscribeJob({
        jobId: "failed",
        status: "error",
        phase: "error",
        stage: "Transcription error",
        elapsed: 0,
        logs: [],
        error:
          err instanceof Error ? err.message : "Failed to start mlx-whisper",
      });
    }
  }, [localVideoMeta, whisperModel, startPollingJob]);

  const runSuggestHighlights = useCallback(async () => {
    if (!transcript || transcript.segments.length === 0) return;
    setSuggestingHighlights(true);
    setHighlightsError(null);
    try {
      const dur =
        localVideoMeta?.duration || transcript.duration || cloudVideoDuration;
      const { clips, model } = await suggestLocalHighlights({
        segments: transcript.segments,
        duration: dur,
        maxClips: 4,
      });
      setHighlights(clips);
      setHighlightsModel(model || null);
    } catch (err) {
      setHighlightsError(
        err instanceof Error ? err.message : "Could not suggest highlight clips",
      );
    } finally {
      setSuggestingHighlights(false);
    }
  }, [transcript, localVideoMeta, cloudVideoDuration]);

  const applyHighlightClip = useCallback((clip: HighlightClipSuggestion) => {
    setClipStart(clip.start);
    setClipEnd(clip.end);
    setClipTitle(clip.title);
    setHookBanner(clip.title.toUpperCase());
  }, []);

  const updateSegmentText = useCallback((segId: number, newText: string) => {
    setTranscript((prev) => {
      if (!prev) return prev;
      const nextSegments: TranscriptSegment[] = prev.segments.map((seg) => {
        if (seg.id !== segId) return seg;
        const tokens = newText.trim().split(/\s+/).filter(Boolean);
        const span = Math.max(0.1, seg.end - seg.start);
        const step = tokens.length > 0 ? span / tokens.length : span;
        return {
          ...seg,
          text: newText,
          words: tokens.map((w, idx) => ({
            word: w,
            start: Math.round((seg.start + idx * step) * 1000) / 1000,
            end: Math.round((seg.start + (idx + 1) * step) * 1000) / 1000,
          })),
        };
      });
      return {
        ...prev,
        text: nextSegments.map((s) => s.text).join(" "),
        segments: nextSegments,
      };
    });
  }, []);

  const addManualCaptionSegment = useCallback(
    (start: number, end: number, text: string) => {
      const clean = text.trim();
      if (!clean) return;
      const tokens = clean.split(/\s+/).filter(Boolean);
      const span = Math.max(0.2, end - start);
      const step = span / Math.max(1, tokens.length);
      const newSeg: TranscriptSegment = {
        id: Date.now(),
        start,
        end,
        text: clean,
        words: tokens.map((w, idx) => ({
          word: w,
          start: Math.round((start + idx * step) * 1000) / 1000,
          end: Math.round((start + (idx + 1) * step) * 1000) / 1000,
        })),
      };
      setTranscript((prev) => {
        const nextSegs = [...(prev?.segments || []), newSeg].sort(
          (a, b) => a.start - b.start,
        );
        return {
          text: nextSegs.map((s) => s.text).join(" "),
          language: prev?.language || "en",
          model: prev?.model || "manual",
          duration:
            prev?.duration ||
            localVideoMeta?.duration ||
            cloudVideoDuration ||
            end,
          segments: nextSegs,
        };
      });
    },
    [localVideoMeta, cloudVideoDuration],
  );

  const removeCaptionSegment = useCallback((segId: number) => {
    setTranscript((prev) => {
      if (!prev) return prev;
      const nextSegs = prev.segments.filter((s) => s.id !== segId);
      return {
        ...prev,
        text: nextSegs.map((s) => s.text).join(" "),
        segments: nextSegs,
      };
    });
  }, []);

  const runLocalClipExport = useCallback(async () => {
    if (!localVideoMeta) return;
    setClipResultUrl(null);
    setClipResultGalleryId(null);
    setClipJob({
      jobId: "starting",
      status: "queued",
      phase: "rendering",
      progress: 4,
      stage: "Starting FFmpeg Shorts/Reels pipeline...",
      elapsed: 0,
      logs: [],
    });
    try {
      const { jobId } = await startLocalClipRender({
        videoId: localVideoMeta.videoId,
        startTime: clipStart,
        endTime: clipEnd,
        aspectRatio: clipAspect,
        cropMode,
        trimSilence,
        silenceDb,
        minSilenceDuration,
        captionPreset,
        captionFontSize,
        captionPosition:
          cropMode === "split_screen" ? "center" : captionPosition,
        hookBanner: hookBanner.trim() || undefined,
        hookDuration,
        showProgressBar,
        watermarkText: watermarkText.trim() || undefined,
        audioPolish,
        bgmPreset,
        bgmAudioId: bgmCustomMeta?.audioId,
        bgmVolume,
        bgmAutoDuck,
        segments: transcript?.segments || [],
        title: clipTitle.trim() || `Shorts Clip (${clipAspect})`,
      });
      startPollingJob(
        "clip",
        jobId,
        clipTitle.trim() || `Shorts Clip (${clipAspect})`,
      );
    } catch (err) {
      setClipJob({
        jobId: "failed",
        status: "error",
        phase: "error",
        stage: "Clip render failed",
        elapsed: 0,
        logs: [],
        error:
          err instanceof Error ? err.message : "Failed to render local clip",
      });
    }
  }, [
    localVideoMeta,
    clipStart,
    clipEnd,
    clipAspect,
    cropMode,
    trimSilence,
    silenceDb,
    minSilenceDuration,
    captionPreset,
    captionFontSize,
    captionPosition,
    hookBanner,
    hookDuration,
    showProgressBar,
    watermarkText,
    audioPolish,
    bgmPreset,
    bgmCustomMeta,
    bgmVolume,
    bgmAutoDuck,
    transcript,
    clipTitle,
    startPollingJob,
  ]);

  const runBatchHighlightExport = useCallback(async () => {
    if (!localVideoMeta || highlights.length === 0) return;
    setBatchResults([]);
    setBatchJob({
      jobId: "starting",
      status: "queued",
      phase: "rendering",
      progress: 2,
      stage: `Queuing ${highlights.length} highlight clips...`,
      elapsed: 0,
      logs: [],
    });
    try {
      const { jobId } = await startLocalBatchClipRender({
        videoId: localVideoMeta.videoId,
        clips: highlights.map((h) => ({
          id: h.id,
          title: h.title,
          start: h.start,
          end: h.end,
          hookBanner: h.title.toUpperCase(),
        })),
        aspectRatio: clipAspect,
        cropMode,
        trimSilence,
        silenceDb,
        minSilenceDuration,
        captionPreset,
        captionFontSize,
        captionPosition:
          cropMode === "split_screen" ? "center" : captionPosition,
        autoHookFromTitle: true,
        hookDuration,
        showProgressBar,
        watermarkText: watermarkText.trim() || undefined,
        audioPolish,
        bgmPreset,
        bgmAudioId: bgmCustomMeta?.audioId,
        bgmVolume,
        bgmAutoDuck,
        segments: transcript?.segments || [],
      });
      startPollingJob(
        "batch",
        jobId,
        `Batch Export (${highlights.length} Shorts)`,
      );
    } catch (err) {
      setBatchJob({
        jobId: "failed",
        status: "error",
        phase: "error",
        stage: "Batch render failed",
        elapsed: 0,
        logs: [],
        error:
          err instanceof Error ? err.message : "Failed to start batch render",
      });
    }
  }, [
    localVideoMeta,
    highlights,
    clipAspect,
    cropMode,
    trimSilence,
    silenceDb,
    minSilenceDuration,
    captionPreset,
    captionFontSize,
    captionPosition,
    hookDuration,
    showProgressBar,
    watermarkText,
    audioPolish,
    bgmPreset,
    bgmCustomMeta,
    bgmVolume,
    bgmAutoDuck,
    transcript,
    startPollingJob,
  ]);

  const runGenerateYouTubeKit = useCallback(
    async (overrideTranscript?: string, overrideTitle?: string) => {
      const text =
        overrideTranscript ??
        (transcript?.segments
          .filter((s) => s.end >= clipStart && s.start <= clipEnd)
          .map((s) => s.text)
          .join(" ") ||
          transcript?.text ||
          "");
      const title = overrideTitle ?? clipTitle;
      setGeneratingYouTubeKit(true);
      setYoutubeKitError(null);
      try {
        const { kit, model } = await generateLocalYouTubeKit({
          transcript: text,
          clipTitle: title,
          topic: title,
        });
        setYoutubeKit(kit);
        setYoutubeKitModel(model || null);
      } catch (err) {
        setYoutubeKitError(
          err instanceof Error ? err.message : "Could not generate YouTube Kit",
        );
      } finally {
        setGeneratingYouTubeKit(false);
      }
    },
    [transcript, clipStart, clipEnd, clipTitle],
  );

  const extractFrameForThumbnail = useCallback(
    async (opts?: {
      galleryId?: string;
      videoId?: string;
      timestamp?: number;
      title?: string;
    }): Promise<LocalGalleryItem | null> => {
      const gId = opts?.galleryId || clipResultGalleryId || undefined;
      const vId = opts?.videoId || localVideoMeta?.videoId || undefined;
      if (!gId && !vId) return null;
      setExtractingThumbnail(true);
      try {
        const { galleryItem } = await extractLocalThumbnailFrame({
          galleryId: gId,
          videoId: vId,
          timestamp: opts?.timestamp,
          title: opts?.title || clipTitle || "Shorts Thumbnail",
        });
        onGalleryRef.current(galleryItem);
        return galleryItem;
      } finally {
        setExtractingThumbnail(false);
      }
    },
    [clipResultGalleryId, localVideoMeta, clipTitle],
  );

  // =========================================================================
  // ACTIONS — FACELESS YOUTUBE SHORTS
  // =========================================================================
  const runPlanFacelessShort = useCallback(
    async (overrideTopic?: string) => {
      const cleanTopic = (overrideTopic ?? facelessTopic).trim();
      if (!cleanTopic) return;
      if (overrideTopic) setFacelessTopic(overrideTopic);
      setPlanningFaceless(true);
      setFacelessPlanError(null);
      try {
        const { plan, model } = await planLocalFacelessShort({
          topic: cleanTopic,
          visualStyle: facelessStyle,
          durationSeconds: facelessDuration,
        });
        setFacelessPlan(plan);
        setFacelessPlanModel(model || null);
        setFacelessResultUrl(null);
        setFacelessResultItem(null);
      } catch (err) {
        setFacelessPlanError(
          err instanceof Error ? err.message : "Could not generate storyboard",
        );
      } finally {
        setPlanningFaceless(false);
      }
    },
    [facelessTopic, facelessStyle, facelessDuration],
  );

  const updateFacelessPlanMeta = useCallback(
    (patch: Partial<Pick<FacelessPlan, "title" | "hookBanner">>) => {
      setFacelessPlan((prev) => (prev ? { ...prev, ...patch } : prev));
    },
    [],
  );

  const updateFacelessScene = useCallback(
    (sceneId: string, patch: Partial<FacelessScene>) => {
      setFacelessPlan((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          scenes: prev.scenes.map((sc) =>
            sc.id === sceneId ? { ...sc, ...patch } : sc,
          ),
        };
      });
    },
    [],
  );

  const addFacelessScene = useCallback(() => {
    setFacelessPlan((prev) => {
      if (!prev) return prev;
      const nextIdx = prev.scenes.length + 1;
      return {
        ...prev,
        scenes: [
          ...prev.scenes,
          {
            id: `scene-${Date.now()}`,
            narration: "Add your spoken line for this scene...",
            visualPrompt: "Cinematic dramatic scene matching the narration",
            cameraMotion:
              nextIdx % 2 === 0 ? "pan_right" : ("dolly_in" as CameraMotionPreset),
          },
        ],
      };
    });
  }, []);

  const removeFacelessScene = useCallback((sceneId: string) => {
    setFacelessPlan((prev) => {
      if (!prev || prev.scenes.length <= 1) return prev;
      return {
        ...prev,
        scenes: prev.scenes.filter((s) => s.id !== sceneId),
      };
    });
  }, []);

  const uploadFacelessSceneImage = useCallback(
    async (sceneId: string, file: File) => {
      const dataUrl = await fileToDataUrl(file);
      updateFacelessScene(sceneId, {
        customImageDataUrl: dataUrl,
        customImageName: file.name,
      });
    },
    [updateFacelessScene],
  );

  const runRenderFacelessShort = useCallback(async () => {
    if (!facelessPlan || facelessPlan.scenes.length === 0) return;
    setFacelessResultUrl(null);
    setFacelessResultItem(null);
    setFacelessJob({
      jobId: "starting",
      status: "queued",
      phase: "preparing",
      progress: 2,
      stage: "Launching Kokoro Voice + FLUX.2 Art + Captions pipeline...",
      elapsed: 0,
      logs: [],
    });
    try {
      const { jobId } = await startLocalFacelessRender({
        title: facelessPlan.title || facelessTopic || "Faceless Short",
        hookBanner: facelessPlan.hookBanner,
        hookDuration: 3.5,
        scenes: facelessPlan.scenes,
        voiceId: facelessVoiceId,
        voiceSpeed: facelessVoiceSpeed,
        visualStyle: facelessStyle,
        captionPreset: facelessCaptionPreset,
        captionFontSize: 1.0,
        showProgressBar: facelessShowProgressBar,
        watermarkText: facelessWatermark.trim() || undefined,
        audioPolish: facelessAudioPolish,
        bgmPreset: facelessBgmPreset,
        bgmAudioId: bgmCustomMeta?.audioId,
        bgmVolume: facelessBgmVolume,
        bgmAutoDuck: true,
        whisperModel,
      });
      startPollingJob(
        "faceless",
        jobId,
        facelessPlan.title || "Faceless YouTube Short",
      );
    } catch (err) {
      setFacelessJob({
        jobId: "failed",
        status: "error",
        phase: "error",
        stage: "Faceless Short render failed",
        elapsed: 0,
        logs: [],
        error:
          err instanceof Error
            ? err.message
            : "Failed to start Faceless Short generator",
      });
    }
  }, [
    facelessPlan,
    facelessTopic,
    facelessVoiceId,
    facelessVoiceSpeed,
    facelessStyle,
    facelessCaptionPreset,
    facelessShowProgressBar,
    facelessWatermark,
    facelessAudioPolish,
    facelessBgmPreset,
    bgmCustomMeta,
    facelessBgmVolume,
    whisperModel,
    startPollingJob,
  ]);

  const syncCloudSubtitles = useCallback(async () => {
    if (!transcript || transcript.segments.length === 0) return;
    setSyncingCloudSubtitles(true);
    setVideoUploadError(null);
    try {
      const srt = segmentsToSrt(transcript.segments, clipStart, clipEnd);
      if (!srt.trim()) {
        throw new Error("No captions fall inside the selected trim range.");
      }
      const res = await uploadRawSubtitleToCloudinary(
        srt,
        `alterx-${Date.now()}.srt`,
      );
      setCloudSubtitlePublicId(res.public_id);
    } catch (err) {
      setVideoUploadError(
        err instanceof Error
          ? err.message
          : "Could not upload subtitles to Cloudinary",
      );
    } finally {
      setSyncingCloudSubtitles(false);
    }
  }, [transcript, clipStart, clipEnd]);

  const cloudTransformedVideoUrl = useMemo(() => {
    if (!cloudVideoPublicId) return null;
    return buildCloudVideoUrl({
      publicId: cloudVideoPublicId,
      aspectRatio: clipAspect,
      startOffset: clipStart,
      endOffset: clipEnd < cloudVideoDuration - 0.15 ? clipEnd : undefined,
      filter: cloudFilter,
      subtitlePublicId: cloudSubtitlePublicId,
      captionBannerText: cloudCaptionBanner || hookBanner,
      captionPreset,
      speedPercent: cloudSpeedPercent,
    });
  }, [
    cloudVideoPublicId,
    clipAspect,
    clipStart,
    clipEnd,
    cloudVideoDuration,
    cloudFilter,
    cloudSubtitlePublicId,
    cloudCaptionBanner,
    hookBanner,
    captionPreset,
    cloudSpeedPercent,
  ]);

  const activeClipDuration =
    localVideoMeta?.duration || cloudVideoDuration || 15;
  const hasClipVideo = Boolean(localVideoMeta || cloudVideoPublicId);

  const isAnyMotionJobRunning = Boolean(
    [animateJob, transcribeJob, clipJob, downloadJob, batchJob, facelessJob].some(
      (j) => j && (j.status === "queued" || j.status === "running"),
    ),
  );

  return {
    motionTab,
    setMotionTab,
    isAnyMotionJobRunning,

    // Animate Photo
    sourcePhotoUrl,
    sourcePhotoLabel,
    loadPhotoForAnimation,
    uploadPhotoFileForAnimation,
    clearSourcePhoto: () => {
      setSourcePhotoUrl(null);
      setSourcePhotoLabel("");
      setAnimateResultUrl(null);
      setAnimateJob(null);
    },
    animateMode,
    setAnimateMode,
    drivingPresetId,
    setDrivingPresetId,
    drivingVideoMeta,
    uploadingDrivingVideo,
    uploadDrivingVideoFile,
    clearDrivingVideo,
    portraitProfile,
    setPortraitProfile,
    portraitPasteBack,
    setPortraitPasteBack,
    cameraPreset,
    setCameraPreset,
    cameraDuration,
    setCameraDuration,
    cameraAspect,
    setCameraAspect,
    cinematicModel,
    selectCinematicModel,
    cinematicPrompt,
    setCinematicPrompt,
    cinematicNegativePrompt,
    setCinematicNegativePrompt,
    cinematicWidth,
    setCinematicWidth,
    cinematicHeight,
    setCinematicHeight,
    cinematicFrames,
    setCinematicFrames,
    cinematicSteps,
    setCinematicSteps,
    cinematicSeed,
    setCinematicSeed,
    usePhotoConditioning,
    setUsePhotoConditioning,
    animateJob,
    animateResultUrl,
    animateResultMeta,
    runPortraitAnimate,
    runCameraAnimate,
    runCinematicGenerate,
    cancelAnimateJob: () => cancelMotionJob("animate"),

    // Clipper & Captions
    localVideoMeta,
    cloudVideoPublicId,
    cloudVideoUrl,
    cloudVideoDuration,
    cloudSubtitlePublicId,
    syncingCloudSubtitles,
    cloudTransformedVideoUrl,
    hasClipVideo,
    activeClipDuration,
    uploadingVideo,
    uploadProgress,
    videoUploadError,
    downloadJob,
    startDownloadFromUrl,
    cancelDownloadJob: () => cancelMotionJob("download"),
    handleVideoFileUpload,
    loadSampleVideo,
    sendVideoUrlToClipper,
    resetClipper,
    clipStart,
    setClipStart,
    clipEnd,
    setClipEnd,
    clipTitle,
    setClipTitle,
    clipAspect,
    setClipAspect,
    cropMode,
    setCropMode,
    trimSilence,
    setTrimSilence,
    silenceDb,
    setSilenceDb,
    minSilenceDuration,
    setMinSilenceDuration,
    captionPreset,
    setCaptionPreset,
    captionFontSize,
    setCaptionFontSize,
    captionPosition,
    setCaptionPosition,
    hookBanner,
    setHookBanner,
    hookDuration,
    setHookDuration,
    showProgressBar,
    setShowProgressBar,
    watermarkText,
    setWatermarkText,
    audioPolish,
    setAudioPolish,
    bgmPreset,
    setBgmPreset,
    bgmCustomMeta,
    uploadingAudio,
    uploadCustomBgmFile,
    clearCustomBgm,
    bgmVolume,
    setBgmVolume,
    bgmAutoDuck,
    setBgmAutoDuck,
    cloudFilter,
    setCloudFilter,
    cloudCaptionBanner,
    setCloudCaptionBanner,
    cloudSpeedPercent,
    setCloudSpeedPercent,
    whisperModel,
    setWhisperModel,
    transcript,
    transcribeJob,
    runTranscribe,
    cancelTranscribeJob: () => cancelMotionJob("transcribe"),
    updateSegmentText,
    addManualCaptionSegment,
    removeCaptionSegment,
    highlights,
    highlightsModel,
    suggestingHighlights,
    highlightsError,
    runSuggestHighlights,
    applyHighlightClip,
    clipJob,
    clipResultUrl,
    clipResultGalleryId,
    runLocalClipExport,
    cancelClipJob: () => cancelMotionJob("clip"),
    batchJob,
    batchResults,
    runBatchHighlightExport,
    cancelBatchJob: () => cancelMotionJob("batch"),
    youtubeKit,
    youtubeKitModel,
    generatingYouTubeKit,
    youtubeKitError,
    runGenerateYouTubeKit,
    extractingThumbnail,
    extractFrameForThumbnail,
    syncCloudSubtitles,

    // Faceless Shorts Studio
    facelessTopic,
    setFacelessTopic,
    facelessStyle,
    setFacelessStyle,
    facelessDuration,
    setFacelessDuration,
    facelessVoiceId,
    setFacelessVoiceId,
    facelessVoiceSpeed,
    setFacelessVoiceSpeed,
    facelessPlan,
    setFacelessPlan,
    facelessPlanModel,
    planningFaceless,
    facelessPlanError,
    facelessCaptionPreset,
    setFacelessCaptionPreset,
    facelessBgmPreset,
    setFacelessBgmPreset,
    facelessBgmVolume,
    setFacelessBgmVolume,
    facelessWatermark,
    setFacelessWatermark,
    facelessShowProgressBar,
    setFacelessShowProgressBar,
    facelessAudioPolish,
    setFacelessAudioPolish,
    facelessJob,
    facelessResultUrl,
    facelessResultItem,
    runPlanFacelessShort,
    updateFacelessPlanMeta,
    updateFacelessScene,
    addFacelessScene,
    removeFacelessScene,
    uploadFacelessSceneImage,
    runRenderFacelessShort,
    cancelFacelessJob: () => cancelMotionJob("faceless"),
  };
}
