import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type {
  AspectRatio,
  CloudAiJobState,
  CloudAiModelId,
  CloudAiProvider,
  CloudAiStatus,
  CloudImageSize,
  CloudinaryUploadResult,
  EditEngine,
  EditHistoryItem,
  LocalAiHealth,
  LocalAspectRatio,
  LocalCastGrouping,
  LocalComposeMode,
  LocalEditJobStatus,
  LocalGalleryItem,
  LocalModelId,
  LocalOperation,
  LocalReferenceImage,
  LocalStyleMode,
  MicroTuningSettings,
  PhotoLayer,
  PhotoLayerInput,
  PortraitFilter,
  SamplePhoto,
  StudioPreset,
  UploadStatus,
} from "../types";
import { DEFAULT_MICRO_TUNING } from "../types";
import {
  dataUrlToFile,
  uploadImageToCloudinary,
} from "../cloudinary/upload-direct";
import {
  buildOriginalStudioPreview,
  buildStudioImage,
  estimateLayerCredits,
  normalizeParsedLayers,
  parsePromptToLayers,
} from "../lib/studio-engine";
import {
  cancelLocalJob,
  checkLocalAiHealth,
  deleteLocalGalleryItem,
  fetchLocalGallery,
  fileToDataUrl,
  notifyRenderComplete,
  openLocalGalleryFolder,
  parsePromptWithLocalOllama,
  playCompletionChime,
  pollLocalJob,
  startLocalEdit,
} from "../lib/local-ai";
import {
  compileMultiPhotoPrompt,
  compileMultiPhotoRefinePrompt,
  defaultSubjectLabel,
  isQwenLocalModel,
  MAX_EXTRA_CAST_PHOTOS,
} from "../lib/multi-photo";
import {
  buildSubjectsList,
  checkCloudComposeStatus,
  clearStoredCloudflareCredentials,
  clearStoredGeminiKey,
  CloudComposeError,
  compileCloudComposePrompt,
  compileCloudRefinePrompt,
  formatCloudModelLabel,
  isCloudflareModel,
  readStoredCloudflareCredentials,
  readStoredGeminiKey,
  runCloudComposeRequest,
  saveStoredCloudflareCredentials,
  saveStoredGeminiKey,
} from "../lib/cloud-compose";

const DEFAULT_PAGE_TITLE = "Alterx";
const LOCAL_KNOWN_STORAGE_KEY = "alterx_local_enabled";

function readLocalKnown(): boolean {
  try {
    return window.localStorage.getItem(LOCAL_KNOWN_STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

function writeLocalKnown(): void {
  try {
    window.localStorage.setItem(LOCAL_KNOWN_STORAGE_KEY, "1");
  } catch {
    // Ignore storage errors in private browsing
  }
}

export function useStudio() {
  // Base source photo state (supports BOTH Cloudinary uploads AND pure local-only files!)
  const [studioSessionId, setStudioSessionId] = useState<number>(1);
  const [uploadStatus, setUploadStatus] = useState<UploadStatus>("idle");
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [publicId, setPublicId] = useState<string | null>(null);
  const [originalUrl, setOriginalUrl] = useState<string | null>(null);
  const [primarySubjectLabel, setPrimarySubjectLabel] =
    useState<string>("Person A");
  const [activeSamplePrompts, setActiveSamplePrompts] = useState<string[]>([]);
  const [promotingToCloud, setPromotingToCloud] = useState<boolean>(false);

  // Engine, Cloud Multi-Photo AI (Cloudflare Free FLUX.2 & Gemini Nano Banana), & Local Mac AI health
  const [engine, setEngine] = useState<EditEngine>("cloud");
  const [cloudAiStatus, setCloudAiStatus] = useState<CloudAiStatus | null>(null);
  const [cloudAiModel, setCloudAiModel] =
    useState<CloudAiModelId>("cf-flux-2-dev");
  const [cloudAiImageSize, setCloudAiImageSize] =
    useState<CloudImageSize>("1K");
  const [cloudAiByokKey, setCloudAiByokKey] = useState<string>(() =>
    readStoredGeminiKey(),
  );
  const [cloudAiCfAccountId, setCloudAiCfAccountId] = useState<string>(
    () => readStoredCloudflareCredentials().accountId,
  );
  const [cloudAiCfApiToken, setCloudAiCfApiToken] = useState<string>(
    () => readStoredCloudflareCredentials().apiToken,
  );
  const [cloudAiJob, setCloudAiJob] = useState<CloudAiJobState | null>(null);
  const [cloudAiLastProvider, setCloudAiLastProvider] =
    useState<CloudAiProvider | null>(null);
  const [localHealth, setLocalHealth] = useState<LocalAiHealth | null>(null);
  const [checkingLocal, setCheckingLocal] = useState<boolean>(false);
  const [localModel, setLocalModel] = useState<LocalModelId>("qwen-2.1-turbo");
  const [localResolution, setLocalResolution] = useState<number>(768);
  const [localAspectRatio, setLocalAspectRatio] =
    useState<LocalAspectRatio>("auto");
  const [localComposeMode, setLocalComposeMode] =
    useState<LocalComposeMode>("cast");
  const [localCastGrouping, setLocalCastGrouping] =
    useState<LocalCastGrouping>("separate");
  const [localStrength, setLocalStrength] = useState<number>(1.0);
  const [localAutoMask, setLocalAutoMask] = useState<string>("");
  const [localMaskDataUrl, setLocalMaskDataUrl] = useState<string | null>(null);
  const [localMaskPreviewUrl, setLocalMaskPreviewUrl] = useState<string | null>(
    null,
  );
  const [localReferenceImages, setLocalReferenceImages] = useState<
    LocalReferenceImage[]
  >([]);
  const [localLastUsedCast, setLocalLastUsedCast] = useState<boolean>(false);
  const [localNegativePrompt, setLocalNegativePrompt] = useState<string>("");
  const [localStyleMode, setLocalStyleMode] = useState<LocalStyleMode>("");
  const [localLoraPath, setLocalLoraPath] = useState<string>("");
  const [localLoraScale, setLocalLoraScale] = useState<number>(1.0);
  const [localSeed, setLocalSeed] = useState<string>("");
  const [localSeedLocked, setLocalSeedLocked] = useState<boolean>(false);
  const [localLastSeed, setLocalLastSeed] = useState<number | null>(null);
  const [localEnhancePrompt, setLocalEnhancePrompt] = useState<boolean>(true);
  const [localVerify, setLocalVerify] = useState<boolean>(false);
  const [soundAlertsEnabled, setSoundAlertsEnabled] = useState<boolean>(true);

  const [localJob, setLocalJob] = useState<LocalEditJobStatus | null>(null);
  const [localResultUrl, setLocalResultUrl] = useState<string | null>(null);
  const [localPreviousResultUrl, setLocalPreviousResultUrl] = useState<
    string | null
  >(null);
  const [localLastSourceUrl, setLocalLastSourceUrl] = useState<string | null>(
    null,
  );
  const [localBaseUrl, setLocalBaseUrl] = useState<string | null>(null);
  const [localLastPrompt, setLocalLastPrompt] = useState<string>("");
  const [localLastOperation, setLocalLastOperation] =
    useState<LocalOperation>("edit");
  const [chainLocalEdits, setChainLocalEdits] = useState<boolean>(true);

  // Auto-saved persistent Local Studio Library (~/Pictures/AI-Photo-Studio)
  const [galleryItems, setGalleryItems] = useState<LocalGalleryItem[]>([]);
  const [galleryDir, setGalleryDir] = useState<string | undefined>(undefined);
  const [galleryLoading, setGalleryLoading] = useState<boolean>(false);

  // Cloud Photoshop layer stack
  const [layers, setLayers] = useState<PhotoLayer[]>([]);
  const [aspectRatio, setAspectRatio] = useState<AspectRatio>("original");
  const [activeFilter, setActiveFilter] = useState<PortraitFilter>("none");
  const [microTuning, setMicroTuning] =
    useState<MicroTuningSettings>(DEFAULT_MICRO_TUNING);

  // Unified version history across both Cloud and Local edits
  const [history, setHistory] = useState<EditHistoryItem[]>([]);

  const pollTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const activeJobIdRef = useRef<string | null>(null);
  const cloudAiAbortRef = useRef<AbortController | null>(null);
  const cloudAiTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const soundAlertsRef = useRef<boolean>(soundAlertsEnabled);

  useEffect(() => {
    soundAlertsRef.current = soundAlertsEnabled;
  }, [soundAlertsEnabled]);

  const refreshGallery = useCallback(async () => {
    setGalleryLoading(true);
    try {
      const data = await fetchLocalGallery();
      if (data) {
        setGalleryItems(data.items);
        setGalleryDir(data.dir);
      }
    } finally {
      setGalleryLoading(false);
    }
  }, []);

  // Lazy + Remember local AI health check:
  // - Never probes 127.0.0.1 for first-time visitors (zero scary PNA prompts / console errors)
  // - Auto-connects on mount only for returning Mac users who previously connected
  // - Never hijacks users back to Local mode on tab focus
  const refreshLocalHealth = useCallback(
    async (opts?: { switchToLocal?: boolean }) => {
      setCheckingLocal(true);
      try {
        const health = await checkLocalAiHealth();
        setLocalHealth(health);
        const hasAnyLocalEngine = Boolean(
          health?.ok &&
            (health.mfluxInstalled || health.video?.ffmpeg?.installed),
        );
        if (hasAnyLocalEngine && health) {
          writeLocalKnown();
          setGalleryDir(health.galleryDir);
          void refreshGallery();
          if (opts?.switchToLocal) {
            setEngine("local");
          }
        }
        return health;
      } finally {
        setCheckingLocal(false);
      }
    },
    [refreshGallery],
  );

  const tryConnectLocal = useCallback(async (): Promise<boolean> => {
    const health = await refreshLocalHealth({ switchToLocal: true });
    return Boolean(
      health?.ok && (health.mfluxInstalled || health.video?.ffmpeg?.installed),
    );
  }, [refreshLocalHealth]);

  useEffect(() => {
    if (!readLocalKnown()) return;
    let active = true;
    checkLocalAiHealth().then((health) => {
      if (!active) return;
      setLocalHealth(health);
      if (
        health?.ok &&
        (health.mfluxInstalled || health.video?.ffmpeg?.installed)
      ) {
        setEngine("local");
        setGalleryDir(health.galleryDir);
        void refreshGallery();
      }
    });
    return () => {
      active = false;
    };
  }, [refreshGallery]);

  const refreshCloudAiStatus = useCallback(async () => {
    const status = await checkCloudComposeStatus();
    setCloudAiStatus(status);
    return status;
  }, []);

  const saveCloudAiByokKey = useCallback((key: string) => {
    const clean = key.trim();
    saveStoredGeminiKey(clean);
    setCloudAiByokKey(clean);
  }, []);

  const clearCloudAiByokKey = useCallback(() => {
    clearStoredGeminiKey();
    setCloudAiByokKey("");
  }, []);

  const saveCloudAiCfCredentials = useCallback(
    (accountId: string, apiToken: string) => {
      const cleanId = accountId.trim();
      const cleanToken = apiToken.trim();
      saveStoredCloudflareCredentials(cleanId, cleanToken);
      setCloudAiCfAccountId(cleanId);
      setCloudAiCfApiToken(cleanToken);
    },
    [],
  );

  const clearCloudAiCfCredentials = useCallback(() => {
    clearStoredCloudflareCredentials();
    setCloudAiCfAccountId("");
    setCloudAiCfApiToken("");
  }, []);

  useEffect(() => {
    let active = true;
    checkCloudComposeStatus().then((status) => {
      if (active) setCloudAiStatus(status);
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    return () => {
      if (pollTimerRef.current) clearTimeout(pollTimerRef.current);
      if (cloudAiTimerRef.current) clearInterval(cloudAiTimerRef.current);
      cloudAiAbortRef.current?.abort();
      document.title = DEFAULT_PAGE_TITLE;
    };
  }, []);

  // Live Chrome Tab Title progress & ETA while rendering (Local or Cloud AI)
  useEffect(() => {
    if (cloudAiJob?.status === "running") {
      document.title = `(${cloudAiJob.elapsed}s · Cloud AI) ${DEFAULT_PAGE_TITLE}`;
    } else if (
      localJob &&
      (localJob.status === "queued" || localJob.status === "running")
    ) {
      const pct =
        typeof localJob.progress === "number" ? `${localJob.progress}%` : "...";
      const etaPart = localJob.eta ? ` · ~${localJob.eta}` : "";
      const prefix =
        localJob.phase === "download" ? `DL ${pct}` : `${pct}${etaPart}`;
      document.title = `(${prefix}) ${DEFAULT_PAGE_TITLE}`;
    } else {
      document.title = DEFAULT_PAGE_TITLE;
    }
  }, [localJob, cloudAiJob]);

  const hasPhoto = Boolean(publicId || originalUrl);

  const resetLocalEditState = () => {
    cloudAiAbortRef.current?.abort();
    cloudAiAbortRef.current = null;
    if (cloudAiTimerRef.current) {
      clearInterval(cloudAiTimerRef.current);
      cloudAiTimerRef.current = null;
    }
    setCloudAiJob(null);
    setLocalResultUrl(null);
    setLocalPreviousResultUrl(null);
    setLocalLastSourceUrl(null);
    setLocalJob(null);
    setLocalMaskDataUrl(null);
    setLocalMaskPreviewUrl(null);
    setLocalReferenceImages([]);
    setPrimarySubjectLabel("Person A");
    setLocalAspectRatio("auto");
    setLocalComposeMode("cast");
    setLocalCastGrouping("separate");
    setLocalLastUsedCast(false);
    setLocalLastSeed(null);
    setLocalLastOperation("edit");
  };

  const handleUploadStart = () => {
    setUploadStatus("uploading");
    setUploadError(null);
  };

  const handleUploadSuccess = (result: CloudinaryUploadResult) => {
    if (result.resource_type !== "image") {
      setUploadStatus("error");
      setUploadError("Please upload an image file (JPG, PNG, or WEBP).");
      return;
    }
    setStudioSessionId((id) => id + 1);
    setPublicId(result.public_id);
    setOriginalUrl(result.secure_url);
    setLocalBaseUrl(result.secure_url);
    setActiveSamplePrompts([]);
    resetLocalEditState();
    setLayers([]);
    setAspectRatio("original");
    setActiveFilter("none");
    setMicroTuning(DEFAULT_MICRO_TUNING);
    setHistory([]);
    setUploadStatus("success");
    setUploadError(null);
  };

  /** Allows uploading a local photo directly into Unlimited Local Mode without even touching Cloudinary */
  const handleLocalOnlyUpload = (dataUrl: string) => {
    setStudioSessionId((id) => id + 1);
    setPublicId(null);
    setOriginalUrl(dataUrl);
    setLocalBaseUrl(dataUrl);
    setActiveSamplePrompts([]);
    resetLocalEditState();
    setLayers([]);
    setAspectRatio("original");
    setActiveFilter("none");
    setMicroTuning(DEFAULT_MICRO_TUNING);
    setHistory([]);
    setEngine("local");
    setUploadStatus("success");
    setUploadError(null);
  };

  /** Opens 2–6 uploaded photos straight into the Multi-Photo Scene Composer (Cloud Nano Banana by default, with 1-click Local Mac AI toggle) */
  const handleMultiPhotoUpload = (
    photos: Array<{ dataUrl: string; name: string }>,
  ) => {
    if (photos.length === 0) return;
    if (photos.length === 1) {
      handleLocalOnlyUpload(photos[0].dataUrl);
      return;
    }
    setStudioSessionId((id) => id + 1);
    setPublicId(null);
    setOriginalUrl(photos[0].dataUrl);
    setLocalBaseUrl(photos[0].dataUrl);
    setActiveSamplePrompts([]);
    resetLocalEditState();
    setPrimarySubjectLabel(defaultSubjectLabel(1));
    setLocalReferenceImages(
      photos.slice(1, MAX_EXTRA_CAST_PHOTOS + 1).map((p, idx) => ({
        id: `ref-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
        name: p.name,
        label: defaultSubjectLabel(idx + 2),
        dataUrl: p.dataUrl,
      })),
    );
    setLocalAspectRatio("4:3");
    setLocalComposeMode("cast");
    setLayers([]);
    setAspectRatio("original");
    setActiveFilter("none");
    setMicroTuning(DEFAULT_MICRO_TUNING);
    setHistory([]);
    // Default multi-photo sessions to Cloud AI if Free Cloudflare or Gemini BYOK is configured,
    // otherwise Local Mac AI ($0) when connected, or Cloud AI for zero-card web visitors.
    const cfReady = Boolean(
      cloudAiStatus?.hasCloudflareServer ||
        (cloudAiCfAccountId.trim() && cloudAiCfApiToken.trim()),
    );
    const cloudReady = cfReady || Boolean(cloudAiByokKey.trim());
    setEngine(cloudReady || !localHealth?.ok ? "cloud_ai" : "local");
    setUploadStatus("success");
    setUploadError(null);
  };

  /** Promote a locally-opened private photo to Cloudinary on-demand when the user wants Cloud Photoshop tools */
  const promoteLocalPhotoToCloud = async () => {
    if (publicId || !originalUrl || promotingToCloud) return;
    setPromotingToCloud(true);
    setUploadError(null);
    try {
      const file = await dataUrlToFile(originalUrl, "alterx-photo");
      const result = await uploadImageToCloudinary(file);
      setPublicId(result.public_id);
      setOriginalUrl(result.secure_url);
      if (!localResultUrl) {
        setLocalBaseUrl(result.secure_url);
      }
      setEngine("cloud");
    } catch (err) {
      setUploadError(
        err instanceof Error
          ? err.message
          : "Could not upload photo to Cloud Photoshop.",
      );
    } finally {
      setPromotingToCloud(false);
    }
  };

  const handleUploadError = (error: Error) => {
    setUploadStatus("error");
    setUploadError(error.message);
  };

  const loadSamplePhoto = (sample: SamplePhoto, preset?: StudioPreset) => {
    setStudioSessionId((id) => id + 1);
    setPublicId(sample.publicId);
    setOriginalUrl(sample.secureUrl);
    setLocalBaseUrl(sample.secureUrl);
    setActiveSamplePrompts(sample.suggestedPrompts || []);
    resetLocalEditState();
    setAspectRatio("original");
    setActiveFilter("none");
    setMicroTuning(DEFAULT_MICRO_TUNING);
    setHistory([]);
    setUploadStatus("success");
    setUploadError(null);

    if (preset) {
      if (engine === "cloud_ai") {
        setLayers([]);
        setTimeout(() => {
          void runCloudAiPrompt(preset.localPrompt, {
            overrideSourceUrl: sample.secureUrl,
          });
        }, 50);
      } else if (
        engine === "local" &&
        localHealth?.ok &&
        localHealth.mfluxInstalled
      ) {
        setLayers([]);
        setTimeout(() => {
          void runLocalAiPrompt(preset.localPrompt, {
            overrideAutoMask: preset.localAutoMask ?? "",
            overrideSourceUrl: sample.secureUrl,
          });
        }, 50);
      } else {
        setEngine("cloud");
        setLayers(
          preset.cloudLayers.map((l, idx) => ({
            ...l,
            id: `preset-${Date.now()}-${idx}`,
            enabled: true,
          })) as PhotoLayer[],
        );
      }
    } else {
      setLayers([]);
    }
  };

  /** Open two sample subjects together in Multi-Photo Scene Composer mode */
  const loadDuoSamplePhotos = (sampleA: SamplePhoto, sampleB: SamplePhoto) => {
    setStudioSessionId((id) => id + 1);
    setPublicId(sampleA.publicId);
    setOriginalUrl(sampleA.secureUrl);
    setLocalBaseUrl(sampleA.secureUrl);
    setActiveSamplePrompts([]);
    resetLocalEditState();
    setPrimarySubjectLabel("Person A");
    setLocalReferenceImages([
      {
        id: `ref-sample-${Date.now()}`,
        name: sampleB.label,
        label: "Person B",
        dataUrl: sampleB.secureUrl,
      },
    ]);
    setLocalAspectRatio("4:3");
    setLocalComposeMode("cast");
    setLayers([]);
    setAspectRatio("original");
    setActiveFilter("none");
    setMicroTuning(DEFAULT_MICRO_TUNING);
    setHistory([]);
    const cfReady = Boolean(
      cloudAiStatus?.hasCloudflareServer ||
        (cloudAiCfAccountId.trim() && cloudAiCfApiToken.trim()),
    );
    const cloudReady = cfReady || Boolean(cloudAiByokKey.trim());
    setEngine(cloudReady || !localHealth?.ok ? "cloud_ai" : "local");
    setUploadStatus("success");
    setUploadError(null);
  };

  const resetStudio = () => {
    if (activeJobIdRef.current) {
      void cancelLocalJob(activeJobIdRef.current);
      activeJobIdRef.current = null;
    }
    if (pollTimerRef.current) clearTimeout(pollTimerRef.current);
    setPublicId(null);
    setOriginalUrl(null);
    setLocalBaseUrl(null);
    setActiveSamplePrompts([]);
    resetLocalEditState();
    setLayers([]);
    setHistory([]);
    setAspectRatio("original");
    setActiveFilter("none");
    setMicroTuning(DEFAULT_MICRO_TUNING);
    setUploadStatus("idle");
    setUploadError(null);
  };

  // --- BRUSH MASK & MULTI-IMAGE REFERENCE ACTIONS ---
  const saveLocalBrushMask = (maskDataUrl: string, previewDataUrl: string) => {
    setLocalMaskDataUrl(maskDataUrl);
    setLocalMaskPreviewUrl(previewDataUrl);
    // Brush masking is supported by Qwen 2.1 Base & Turbo
    if (!isQwenLocalModel(localModel)) {
      setLocalModel("qwen-2.1-turbo");
    }
  };

  const clearLocalBrushMask = () => {
    setLocalMaskDataUrl(null);
    setLocalMaskPreviewUrl(null);
  };

  const addLocalReferenceFiles = async (files: FileList | File[]) => {
    const arr = Array.from(files).slice(0, MAX_EXTRA_CAST_PHOTOS);
    const loaded: Array<{ name: string; dataUrl: string }> = [];
    for (const file of arr) {
      if (!file.type.startsWith("image/")) continue;
      const dataUrl = await fileToDataUrl(file);
      loaded.push({ name: file.name, dataUrl });
    }
    if (loaded.length === 0) return;

    setLocalReferenceImages((prev) => {
      const next = [...prev];
      for (const item of loaded) {
        if (next.length >= MAX_EXTRA_CAST_PHOTOS) break;
        const slotNum = next.length + 2;
        next.push({
          id: `ref-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          name: item.name,
          label: defaultSubjectLabel(slotNum),
          dataUrl: item.dataUrl,
        });
      }
      return next;
    });
    setLocalComposeMode("cast");
    setLocalAspectRatio((prev) => (prev === "auto" ? "4:3" : prev));
    setEngine((prev) => (prev === "cloud" ? "cloud_ai" : prev));
  };

  const addLocalReferenceFromUrl = (
    name: string,
    url: string,
    customLabel?: string,
  ) => {
    setLocalReferenceImages((prev) => {
      if (prev.length >= MAX_EXTRA_CAST_PHOTOS) return prev;
      const slotNum = prev.length + 2;
      return [
        ...prev,
        {
          id: `ref-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          name,
          label: customLabel?.trim() || defaultSubjectLabel(slotNum),
          dataUrl: url,
        },
      ];
    });
    setLocalComposeMode("cast");
    setLocalAspectRatio((prev) => (prev === "auto" ? "4:3" : prev));
    setEngine((prev) => (prev === "cloud" ? "cloud_ai" : prev));
  };

  const renameLocalReferenceImage = (id: string, label: string) => {
    setLocalReferenceImages((prev) =>
      prev.map((r) => (r.id === id ? { ...r, label } : r)),
    );
  };

  /** Swap an extra cast photo into the #1 Primary slot (preserving labels) */
  const promoteReferenceToPrimary = (id: string) => {
    const target = localReferenceImages.find((r) => r.id === id);
    const currentPrimaryUrl = localBaseUrl || originalUrl;
    if (!target || !currentPrimaryUrl) return;

    const oldPrimaryLabel = primarySubjectLabel;
    setPublicId(null);
    setOriginalUrl(target.dataUrl);
    setLocalBaseUrl(target.dataUrl);
    setPrimarySubjectLabel(target.label || defaultSubjectLabel(1));
    setLocalReferenceImages((prev) =>
      prev.map((r) =>
        r.id === id
          ? {
              ...r,
              name: oldPrimaryLabel,
              label: oldPrimaryLabel,
              dataUrl: currentPrimaryUrl,
            }
          : r,
      ),
    );
  };

  /** Remove Photo #1 by promoting Photo #2 into Primary (only when extra photos exist) */
  const removePrimaryCastPhoto = () => {
    if (localReferenceImages.length === 0) return;
    const [nextPrimary, ...rest] = localReferenceImages;
    setPublicId(null);
    setOriginalUrl(nextPrimary.dataUrl);
    setLocalBaseUrl(nextPrimary.dataUrl);
    setPrimarySubjectLabel(nextPrimary.label || defaultSubjectLabel(1));
    setLocalReferenceImages(rest);
    if (rest.length === 0) {
      setLocalAspectRatio("auto");
    }
  };

  const removeLocalReferenceImage = (id: string) => {
    setLocalReferenceImages((prev) => {
      const next = prev.filter((r) => r.id !== id);
      if (next.length === 0) {
        setLocalAspectRatio("auto");
      }
      return next;
    });
  };

  const clearLocalReferenceImages = () => {
    setLocalReferenceImages([]);
    setLocalAspectRatio("auto");
  };

  // --- CLOUD LAYER STACK ACTIONS ---
  const addLayer = (layer: PhotoLayerInput) => {
    const full = {
      ...layer,
      id: `layer-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      enabled: true,
    } as PhotoLayer;

    setLayers((prev) => {
      let next = prev;
      if (full.type === "background_replace" || full.type === "cutout") {
        next = next.map((l) =>
          l.type === "background_replace" || l.type === "cutout"
            ? { ...l, enabled: false }
            : l,
        );
      } else if (full.type === "expand") {
        next = next.map((l) =>
          l.type === "expand" ? { ...l, enabled: false } : l,
        );
      }
      return [...next, full];
    });
    setEngine("cloud");
  };

  const toggleLayer = (id: string) => {
    setLayers((prev) =>
      prev.map((l) => (l.id === id ? { ...l, enabled: !l.enabled } : l)),
    );
  };

  const removeLayer = (id: string) => {
    setLayers((prev) => prev.filter((l) => l.id !== id));
  };

  const clearLayers = () => {
    setLayers([]);
  };

  const applySmartCloudPrompt = async (prompt: string) => {
    if (!prompt.trim()) return;
    setEngine("cloud");

    let parsed: PhotoLayer[] = [];
    if (localHealth?.ollama?.connected) {
      const ollamaLayers = await parsePromptWithLocalOllama(prompt);
      if (ollamaLayers && ollamaLayers.length > 0) {
        parsed = normalizeParsedLayers(ollamaLayers);
      }
    }
    if (parsed.length === 0) {
      parsed = parsePromptToLayers(prompt);
    }

    const cleanParsed = parsed.filter((l) => {
      if (l.type === "replace") {
        const fromLower = l.from.toLowerCase().trim();
        if (
          !fromLower ||
          fromLower === "existing object" ||
          fromLower === "object" ||
          fromLower === "item" ||
          !l.to.trim()
        ) {
          return false;
        }
      }
      return true;
    });

    if (cleanParsed.length > 0) {
      setLayers((prev) => {
        const hasBg = cleanParsed.some(
          (l) => l.type === "background_replace" || l.type === "cutout",
        );
        const hasExpand = cleanParsed.some((l) => l.type === "expand");

        let next = prev;
        if (hasBg) {
          next = next.map((l) =>
            l.type === "background_replace" || l.type === "cutout"
              ? { ...l, enabled: false }
              : l,
          );
        }
        if (hasExpand) {
          next = next.map((l) =>
            l.type === "expand" ? { ...l, enabled: false } : l,
          );
        }
        return [...next, ...cleanParsed];
      });
    }
  };

  // --- LOCAL MAC AI (mflux) ACTIONS ---
  const executeLocalJob = async (opts: {
    operation: LocalOperation;
    prompt: string;
    sourceImage: string;
    useCastReferences?: boolean;
    refineWithCastAnchor?: boolean;
    overrideAutoMask?: string;
    overrideAspectRatio?: LocalAspectRatio;
    forceNewSeed?: boolean;
    upscaleFactor?: string;
  }) => {
    // Cancel any prior job
    if (activeJobIdRef.current) {
      await cancelLocalJob(activeJobIdRef.current);
      activeJobIdRef.current = null;
    }
    if (pollTimerRef.current) clearTimeout(pollTimerRef.current);

    const includeCastRefs = Boolean(
      opts.operation === "edit" &&
        opts.useCastReferences &&
        localReferenceImages.length > 0,
    );
    const primaryAnchorUrl = localBaseUrl || originalUrl;
    const includeRefineAnchor = Boolean(
      opts.operation === "edit" &&
        !includeCastRefs &&
        opts.refineWithCastAnchor &&
        primaryAnchorUrl &&
        primaryAnchorUrl !== opts.sourceImage,
    );
    const hasExtraRefs = includeCastRefs || includeRefineAnchor;

    setEngine("local");
    setLocalLastSourceUrl(opts.sourceImage);
    setLocalLastOperation(opts.operation);
    if (opts.operation === "edit") {
      setLocalLastPrompt(opts.prompt);
      setLocalLastUsedCast(includeCastRefs);
    }

    setLocalJob({
      jobId: "starting",
      status: "queued",
      phase: "queued",
      progress: 0,
      stage: includeCastRefs
        ? `Preparing ${localReferenceImages.length + 1} photos for Apple Silicon GPU...`
        : includeRefineAnchor
          ? "Preparing result + face anchor for Apple Silicon GPU..."
          : "Connecting to your Mac's Apple Silicon GPU...",
      elapsed: 0,
      logs: [],
    });

    try {
      const isDataUrl = opts.sourceImage.startsWith("data:");
      const effectiveAutoMask =
        opts.overrideAutoMask !== undefined
          ? opts.overrideAutoMask
          : localAutoMask;
      const effectiveAspectRatio =
        opts.overrideAspectRatio ?? localAspectRatio;

      let seedToSend: number | undefined;
      if (!opts.forceNewSeed) {
        if (localSeedLocked && localLastSeed) {
          seedToSend = localLastSeed;
        } else if (localSeed.trim() && /^\d+$/.test(localSeed.trim())) {
          seedToSend = Number(localSeed.trim());
        }
      }

      const compiledPrompt =
        includeCastRefs
          ? compileMultiPhotoPrompt(
              opts.prompt,
              [
                { index: 1, label: primarySubjectLabel || defaultSubjectLabel(1) },
                ...localReferenceImages.map((ref, idx) => ({
                  index: idx + 2,
                  label: ref.label || defaultSubjectLabel(idx + 2),
                })),
              ],
              localModel,
              localCastGrouping,
            )
          : includeRefineAnchor
            ? compileMultiPhotoRefinePrompt(opts.prompt, 1, localModel)
            : opts.prompt;

      const qwenSelected = isQwenLocalModel(localModel);
      const resolvedStrength =
        opts.operation === "edit" && qwenSelected
          ? includeCastRefs && !localMaskDataUrl
            ? 1.0
            : includeRefineAnchor && !localMaskDataUrl && localStrength >= 0.99
              ? 0.74
              : localStrength
          : undefined;

      const { jobId } = await startLocalEdit({
        operation: opts.operation,
        imageDataUrl: isDataUrl ? opts.sourceImage : undefined,
        imageUrl: !isDataUrl ? opts.sourceImage : undefined,
        referenceImages: includeCastRefs
          ? localReferenceImages.map((r) => r.dataUrl)
          : includeRefineAnchor && primaryAnchorUrl
            ? [primaryAnchorUrl]
            : undefined,
        maskDataUrl:
          opts.operation === "edit" && qwenSelected && localMaskDataUrl
            ? localMaskDataUrl
            : undefined,
        prompt: compiledPrompt,
        displayPrompt: opts.prompt,
        negativePrompt:
          opts.operation === "edit" && localNegativePrompt.trim()
            ? localNegativePrompt.trim()
            : undefined,
        model: localModel,
        autoMask:
          opts.operation === "edit" &&
          !hasExtraRefs &&
          qwenSelected &&
          !localMaskDataUrl &&
          effectiveAutoMask.trim()
            ? effectiveAutoMask.trim()
            : undefined,
        strength: resolvedStrength,
        resolution: localResolution,
        aspectRatio:
          opts.operation === "edit" ? effectiveAspectRatio : undefined,
        seed: seedToSend,
        styleMode:
          opts.operation === "edit" && localStyleMode
            ? localStyleMode
            : undefined,
        loraPath:
          opts.operation === "edit" && localLoraPath.trim()
            ? localLoraPath.trim()
            : undefined,
        loraScale:
          opts.operation === "edit" && localLoraPath.trim()
            ? localLoraScale
            : undefined,
        // Never run Qwen3-VL prompt rewriter on multi-photo edits (it strips <imageN> tags
        // and locks pose/background back to Photo 1).
        enhancePrompt:
          opts.operation === "edit" &&
          !hasExtraRefs &&
          qwenSelected &&
          localEnhancePrompt,
        verify:
          opts.operation === "edit" &&
          !hasExtraRefs &&
          qwenSelected &&
          localVerify,
        upscaleFactor: opts.upscaleFactor,
      });

      activeJobIdRef.current = jobId;

      const poll = async () => {
        if (activeJobIdRef.current !== jobId) return;
        try {
          const status = await pollLocalJob(jobId);
          if (activeJobIdRef.current !== jobId) return;
          setLocalJob(status);

          if (status.status === "done" && status.imageDataUrl) {
            activeJobIdRef.current = null;
            setLocalPreviousResultUrl(opts.sourceImage);
            setLocalResultUrl(status.imageDataUrl);
            if (typeof status.seed === "number") {
              setLocalLastSeed(status.seed);
            }
            if (opts.operation === "edit" && localMaskDataUrl) {
              // Clear one-shot brush mask so follow-ups don't accidentally reuse an old silhouette
              setLocalMaskDataUrl(null);
              setLocalMaskPreviewUrl(null);
            }

            const historyLabel =
              opts.operation === "upscale"
                ? `Upscale ${opts.upscaleFactor || "2x"}`
                : opts.operation === "cutout"
                  ? "Local PNG Cutout"
                  : opts.prompt.slice(0, 38);

            addToHistory({
              label: historyLabel,
              engine: "local",
              url: status.imageDataUrl,
              aspectRatio,
              filter: activeFilter,
              prompt: opts.prompt,
              localModel,
              seed: typeof status.seed === "number" ? status.seed : undefined,
            });

            if (status.galleryItem) {
              setGalleryItems((prev) => [
                status.galleryItem!,
                ...prev.filter((g) => g.id !== status.galleryItem!.id),
              ]);
            } else {
              void refreshGallery();
            }

            if (soundAlertsRef.current) {
              playCompletionChime();
              notifyRenderComplete(historyLabel);
            }
            return;
          }

          if (status.status === "error" || status.status === "cancelled") {
            activeJobIdRef.current = null;
            return;
          }

          pollTimerRef.current = setTimeout(poll, 1000);
        } catch (err) {
          activeJobIdRef.current = null;
          setLocalJob({
            jobId,
            status: "error",
            phase: "error",
            stage: "Connection lost",
            elapsed: 0,
            logs: [],
            error:
              err instanceof Error
                ? err.message
                : "Lost connection to local mflux server",
          });
        }
      };

      pollTimerRef.current = setTimeout(poll, 700);
    } catch (err) {
      setLocalJob({
        jobId: "failed",
        status: "error",
        phase: "error",
        stage: "Could not start local edit",
        elapsed: 0,
        logs: [],
        error:
          err instanceof Error
            ? err.message
            : "Local AI server is not running. Start it with: npm run local-ai",
      });
    }
  };

  const runLocalAiPrompt = async (
    prompt: string,
    options?: {
      overrideAutoMask?: string;
      overrideSourceUrl?: string;
      overrideAspectRatio?: LocalAspectRatio;
      forceComposeCast?: boolean;
      forceNewSeed?: boolean;
    },
  ) => {
    const cleanPrompt = prompt.trim();
    if (!cleanPrompt) return;

    const hasCast = localReferenceImages.length > 0;
    const useCast =
      hasCast &&
      (options?.forceComposeCast ||
        !localResultUrl ||
        localComposeMode === "cast");

    if (options?.overrideAspectRatio) {
      setLocalAspectRatio(options.overrideAspectRatio);
    }

    const sourceImage =
      options?.overrideSourceUrl ||
      (useCast
        ? localBaseUrl || originalUrl
        : hasCast && localResultUrl
          ? localResultUrl
          : chainLocalEdits && localResultUrl
            ? localResultUrl
            : localBaseUrl || originalUrl);
    if (!sourceImage) return;

    await executeLocalJob({
      operation: "edit",
      prompt: cleanPrompt,
      sourceImage,
      useCastReferences: useCast,
      refineWithCastAnchor: Boolean(hasCast && !useCast && localResultUrl),
      overrideAutoMask: options?.overrideAutoMask,
      overrideAspectRatio: options?.overrideAspectRatio,
      forceNewSeed: options?.forceNewSeed,
    });
  };

  /** Retry the last prompt against the exact same source image using a brand new random seed */
  const regenerateLocalEdit = async () => {
    if (!localLastPrompt.trim()) return;
    const retrySource = localLastSourceUrl || localBaseUrl || originalUrl;
    if (!retrySource) return;
    const retryUseCast = localLastUsedCast && localReferenceImages.length > 0;
    const retryRefineAnchor = Boolean(
      !retryUseCast &&
        localReferenceImages.length > 0 &&
        localLastSourceUrl &&
        localLastSourceUrl !== (localBaseUrl || originalUrl),
    );
    setLocalSeedLocked(false);
    setLocalSeed("");
    await executeLocalJob({
      operation: "edit",
      prompt: localLastPrompt,
      sourceImage: retrySource,
      useCastReferences: retryUseCast,
      refineWithCastAnchor: retryRefineAnchor,
      forceNewSeed: true,
    });
  };

  const runLocalUpscale = async (scale = "2x") => {
    const sourceImage = localResultUrl || localBaseUrl || originalUrl;
    if (!sourceImage) return;
    await executeLocalJob({
      operation: "upscale",
      prompt: `Local AI Super-Upscale (${scale})`,
      sourceImage,
      upscaleFactor: scale,
      forceNewSeed: true,
    });
  };

  const runLocalCutout = async () => {
    const sourceImage = localResultUrl || localBaseUrl || originalUrl;
    if (!sourceImage) return;
    await executeLocalJob({
      operation: "cutout",
      prompt: "Local AI Transparent PNG Cutout",
      sourceImage,
      forceNewSeed: true,
    });
  };

  const cancelActiveLocalJob = async () => {
    const id = activeJobIdRef.current;
    activeJobIdRef.current = null;
    if (pollTimerRef.current) clearTimeout(pollTimerRef.current);
    if (id) {
      await cancelLocalJob(id);
    }
    setLocalJob(null);
  };

  // --- CLOUD MULTI-PHOTO AI (GEMINI NANO BANANA 2.1 / PRO) ---
  const cancelCloudAiJob = useCallback(() => {
    cloudAiAbortRef.current?.abort();
    cloudAiAbortRef.current = null;
    if (cloudAiTimerRef.current) {
      clearInterval(cloudAiTimerRef.current);
      cloudAiTimerRef.current = null;
    }
    setCloudAiJob(null);
  }, []);

  const executeCloudAiJob = async (opts: {
    prompt: string;
    sourceImage: string;
    useCastReferences: boolean;
    refineWithCastAnchor: boolean;
    overrideAspectRatio?: LocalAspectRatio;
  }) => {
    cloudAiAbortRef.current?.abort();
    if (cloudAiTimerRef.current) clearInterval(cloudAiTimerRef.current);

    const controller = new AbortController();
    cloudAiAbortRef.current = controller;

    const primaryAnchorUrl = localBaseUrl || originalUrl;
    const imageSources: string[] = [opts.sourceImage];

    if (opts.useCastReferences && localReferenceImages.length > 0) {
      for (const ref of localReferenceImages) {
        imageSources.push(ref.dataUrl);
      }
    } else if (opts.refineWithCastAnchor && primaryAnchorUrl) {
      if (primaryAnchorUrl !== opts.sourceImage) {
        imageSources.push(primaryAnchorUrl);
      }
      // Include up to 2 extra original cast angles as identity anchors (max 4 total)
      for (const ref of localReferenceImages.slice(0, 2)) {
        if (ref.dataUrl !== opts.sourceImage) {
          imageSources.push(ref.dataUrl);
        }
      }
    }

    const effectiveAspectRatio = opts.overrideAspectRatio ?? localAspectRatio;
    const isCf = isCloudflareModel(cloudAiModel);
    const boundedSources = isCf ? imageSources.slice(0, 4) : imageSources;
    const isMultiPhoto = opts.useCastReferences && boundedSources.length > 1;
    const anchorCount = opts.refineWithCastAnchor
      ? Math.max(0, boundedSources.length - 1)
      : 0;

    const compiledPrompt = opts.refineWithCastAnchor
      ? compileCloudRefinePrompt({
          rawPrompt: opts.prompt,
          anchorCount,
          styleMode: localStyleMode,
          zeroIndexed: isCf,
        })
      : compileCloudComposePrompt({
          rawPrompt: opts.prompt,
          subjects: buildSubjectsList(
            primarySubjectLabel,
            localReferenceImages.map((r) => r.label),
          ),
          grouping: localCastGrouping,
          styleMode: localStyleMode,
          isMultiPhoto,
          zeroIndexed: isCf,
        });

    setEngine("cloud_ai");
    setLocalLastSourceUrl(opts.sourceImage);
    setLocalLastOperation("edit");
    setLocalLastPrompt(opts.prompt);
    setLocalLastUsedCast(opts.useCastReferences);

    const modelLabel = formatCloudModelLabel(cloudAiModel);
    let elapsedSec = 0;

    setCloudAiJob({
      status: "running",
      model: cloudAiModel,
      elapsed: 0,
      stage:
        imageSources.length > 1
          ? `Sending ${imageSources.length} photos to ${modelLabel}...`
          : `Generating with ${modelLabel}...`,
    });

    cloudAiTimerRef.current = setInterval(() => {
      elapsedSec += 1;
      setCloudAiJob((prev) =>
        prev && prev.status === "running"
          ? {
              ...prev,
              elapsed: elapsedSec,
              stage:
                elapsedSec < 2
                  ? imageSources.length > 1
                    ? `Preparing ${imageSources.length} reference photos...`
                    : `Sending photo to ${modelLabel}...`
                  : `${modelLabel} is rendering natural lighting, anatomy & likeness...`,
            }
          : prev,
      );
    }, 1000);

    try {
      const result = await runCloudComposeRequest({
        prompt: compiledPrompt,
        model: cloudAiModel,
        aspectRatio: effectiveAspectRatio,
        imageSize: cloudAiImageSize,
        imageSources: boundedSources,
        byokApiKey: cloudAiByokKey || undefined,
        cfAccountId: cloudAiCfAccountId || undefined,
        cfApiToken: cloudAiCfApiToken || undefined,
        signal: controller.signal,
      });

      if (cloudAiAbortRef.current !== controller) return;
      if (cloudAiTimerRef.current) {
        clearInterval(cloudAiTimerRef.current);
        cloudAiTimerRef.current = null;
      }
      cloudAiAbortRef.current = null;

      setLocalPreviousResultUrl(opts.sourceImage);
      setLocalResultUrl(result.imageDataUrl);
      setCloudAiLastProvider(result.provider);

      const elapsedSec = Math.max(1, Math.round(result.elapsedMs / 1000));
      setCloudAiJob({
        status: "done",
        model: result.model,
        provider: result.provider,
        elapsed: elapsedSec,
        stage: `Completed in ${elapsedSec}s`,
      });

      const historyLabel = opts.prompt.slice(0, 38);
      addToHistory({
        label: historyLabel,
        engine: "cloud_ai",
        url: result.imageDataUrl,
        aspectRatio,
        filter: activeFilter,
        prompt: opts.prompt,
        cloudAiModel: result.model,
      });

      if (soundAlertsRef.current) {
        playCompletionChime();
        notifyRenderComplete(historyLabel);
      }
    } catch (err) {
      if (cloudAiTimerRef.current) {
        clearInterval(cloudAiTimerRef.current);
        cloudAiTimerRef.current = null;
      }
      if (controller.signal.aborted) {
        setCloudAiJob(null);
        return;
      }
      cloudAiAbortRef.current = null;
      const isCloudErr = err instanceof CloudComposeError;
      setCloudAiJob({
        status: "error",
        model: cloudAiModel,
        elapsed: elapsedSec,
        stage: "Cloud AI generation failed",
        error:
          err instanceof Error
            ? err.message
            : "Could not complete Cloud AI generation.",
        errorCode: isCloudErr ? err.code || null : null,
      });
    }
  };

  const runCloudAiPrompt = async (
    prompt: string,
    options?: {
      overrideSourceUrl?: string;
      overrideAspectRatio?: LocalAspectRatio;
      forceComposeCast?: boolean;
    },
  ) => {
    const cleanPrompt = prompt.trim();
    if (!cleanPrompt) return;

    const hasCast = localReferenceImages.length > 0;
    const useCast =
      hasCast &&
      (options?.forceComposeCast ||
        !localResultUrl ||
        localComposeMode === "cast");

    if (options?.overrideAspectRatio) {
      setLocalAspectRatio(options.overrideAspectRatio);
    }

    const sourceImage =
      options?.overrideSourceUrl ||
      (useCast
        ? localBaseUrl || originalUrl
        : hasCast && localResultUrl
          ? localResultUrl
          : chainLocalEdits && localResultUrl
            ? localResultUrl
            : localBaseUrl || originalUrl);
    if (!sourceImage) return;

    const refineAnchor = Boolean(
      !useCast &&
        localResultUrl &&
        (hasCast || (chainLocalEdits && sourceImage !== (localBaseUrl || originalUrl))),
    );

    await executeCloudAiJob({
      prompt: cleanPrompt,
      sourceImage,
      useCastReferences: useCast,
      refineWithCastAnchor: refineAnchor,
      overrideAspectRatio: options?.overrideAspectRatio,
    });
  };

  const regenerateCloudAiEdit = async () => {
    if (!localLastPrompt.trim()) return;
    const retrySource = localLastSourceUrl || localBaseUrl || originalUrl;
    if (!retrySource) return;
    const retryUseCast = localLastUsedCast && localReferenceImages.length > 0;
    const retryRefineAnchor = Boolean(
      !retryUseCast &&
        localLastSourceUrl &&
        localLastSourceUrl !== (localBaseUrl || originalUrl),
    );
    await executeCloudAiJob({
      prompt: localLastPrompt,
      sourceImage: retrySource,
      useCastReferences: retryUseCast,
      refineWithCastAnchor: retryRefineAnchor,
    });
  };

  // --- LOCAL GALLERY ACTIONS ---
  const loadGalleryItemIntoStudio = (item: LocalGalleryItem) => {
    setStudioSessionId((id) => id + 1);
    setPublicId(null);
    setOriginalUrl(item.imageUrl);
    setLocalBaseUrl(item.imageUrl);
    setLocalResultUrl(item.imageUrl);
    setLocalPreviousResultUrl(null);
    setLocalLastSourceUrl(item.imageUrl);
    setLocalLastPrompt(item.prompt || "");
    setLocalLastOperation(item.operation || "edit");
    if (
      item.model === "flux3-image-klein" ||
      item.model === "qwen-2.1" ||
      item.model === "qwen-2.1-turbo" ||
      item.model === "flux2-klein-9b" ||
      item.model === "flux2-klein-4b"
    ) {
      setLocalModel(item.model);
    }
    if (typeof item.seed === "number") {
      setLocalLastSeed(item.seed);
    }
    if (item.negativePrompt) {
      setLocalNegativePrompt(item.negativePrompt);
    }
    setLocalMaskDataUrl(null);
    setLocalMaskPreviewUrl(null);
    setLayers([]);
    setEngine("local");
    setUploadStatus("success");
    setUploadError(null);
  };

  const deleteGalleryEntry = async (itemId: string) => {
    const ok = await deleteLocalGalleryItem(itemId);
    if (ok) {
      setGalleryItems((prev) => prev.filter((item) => item.id !== itemId));
    }
  };

  const openGalleryInFinder = async () => {
    await openLocalGalleryFolder();
  };

  const requestDesktopNotifications = async () => {
    if (typeof Notification === "undefined") return;
    if (Notification.permission === "default") {
      try {
        await Notification.requestPermission();
      } catch {
        // Ignore
      }
    }
  };

  const applyPreset = (preset: StudioPreset) => {
    if (engine === "cloud_ai") {
      void runCloudAiPrompt(preset.localPrompt);
    } else if (
      engine === "local" &&
      localHealth?.ok &&
      localHealth.mfluxInstalled
    ) {
      void runLocalAiPrompt(preset.localPrompt, {
        overrideAutoMask: preset.localAutoMask ?? "",
      });
    } else {
      const nextLayers = preset.cloudLayers.map((l, idx) => ({
        ...l,
        id: `preset-${Date.now()}-${idx}`,
        enabled: true,
      })) as PhotoLayer[];
      const setsBackdrop = nextLayers.some(
        (l) => l.type === "background_replace" || l.type === "cutout",
      );
      setLayers((prev) =>
        setsBackdrop
          ? [
              ...prev.filter(
                (l) => l.type !== "background_replace" && l.type !== "cutout",
              ),
              ...nextLayers,
            ]
          : [...prev, ...nextLayers],
      );
      setEngine("cloud");
    }
  };

  // --- HISTORY MANAGEMENT ---
  const addToHistory = useCallback(
    (item: Omit<EditHistoryItem, "id" | "timestamp">) => {
      setHistory((prev) => {
        if (prev.some((h) => h.url === item.url)) return prev;
        const entry: EditHistoryItem = {
          ...item,
          id: `edit-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          timestamp: Date.now(),
        };
        return [entry, ...prev].slice(0, 24);
      });
    },
    [],
  );

  const restoreHistoryItem = (item: EditHistoryItem) => {
    setAspectRatio(item.aspectRatio);
    setActiveFilter(item.filter);
    if (item.engine === "cloud_ai") {
      setEngine("cloud_ai");
      setLocalResultUrl(item.url);
      if (item.prompt) setLocalLastPrompt(item.prompt);
      if (item.cloudAiModel) setCloudAiModel(item.cloudAiModel);
    } else if (item.engine === "local") {
      setEngine("local");
      setLocalResultUrl(item.url);
      if (item.prompt) setLocalLastPrompt(item.prompt);
      if (item.localModel) setLocalModel(item.localModel);
      if (typeof item.seed === "number") setLocalLastSeed(item.seed);
    } else {
      setEngine("cloud");
      if (item.layers) setLayers(item.layers);
    }
  };

  const removeHistoryItem = (id: string) => {
    setHistory((prev) => prev.filter((h) => h.id !== id));
  };

  // --- DERIVED IMAGE URLS ---
  const originalPreviewUrl = useMemo(() => {
    if (publicId) {
      return buildOriginalStudioPreview(publicId, aspectRatio).toURL();
    }
    return originalUrl;
  }, [publicId, originalUrl, aspectRatio]);

  const cloudResultUrl = useMemo(() => {
    if (!publicId) return null;
    const activeLayers = layers.filter((l) => l.enabled);
    if (
      activeLayers.length === 0 &&
      activeFilter === "none" &&
      aspectRatio === "original"
    ) {
      return originalUrl;
    }
    return buildStudioImage(
      publicId,
      layers,
      aspectRatio,
      activeFilter,
    ).toURL();
  }, [publicId, layers, aspectRatio, activeFilter, originalUrl]);

  const activeResultUrl =
    engine === "cloud"
      ? cloudResultUrl || originalPreviewUrl
      : localResultUrl || originalPreviewUrl;

  const hasCloudEdits = useMemo(
    () =>
      layers.some((l) => l.enabled) ||
      activeFilter !== "none" ||
      aspectRatio !== "original",
    [layers, activeFilter, aspectRatio],
  );

  const estimatedCredits = useMemo(
    () => estimateLayerCredits(layers),
    [layers],
  );

  const isLocalGenerating =
    localJob?.status === "queued" || localJob?.status === "running";

  const isCloudAiGenerating = cloudAiJob?.status === "running";

  return {
    // Source & upload
    studioSessionId,
    uploadStatus,
    uploadError,
    publicId,
    originalUrl,
    originalPreviewUrl,
    primarySubjectLabel,
    setPrimarySubjectLabel,
    hasPhoto,
    activeSamplePrompts,
    promotingToCloud,
    promoteLocalPhotoToCloud,
    handleUploadStart,
    handleUploadSuccess,
    handleLocalOnlyUpload,
    handleMultiPhotoUpload,
    handleUploadError,
    loadSamplePhoto,
    loadDuoSamplePhotos,
    resetStudio,

    // Engine, Cloud Multi-Photo AI & Local Mac AI
    engine,
    setEngine,
    cloudAiStatus,
    refreshCloudAiStatus,
    cloudAiModel,
    setCloudAiModel,
    cloudAiImageSize,
    setCloudAiImageSize,
    cloudAiByokKey,
    saveCloudAiByokKey,
    clearCloudAiByokKey,
    cloudAiCfAccountId,
    cloudAiCfApiToken,
    saveCloudAiCfCredentials,
    clearCloudAiCfCredentials,
    cloudAiJob,
    cloudAiLastProvider,
    isCloudAiGenerating,
    runCloudAiPrompt,
    regenerateCloudAiEdit,
    cancelCloudAiJob,
    localHealth,
    checkingLocal,
    isLocalGenerating,
    refreshLocalHealth,
    tryConnectLocal,
    localModel,
    setLocalModel,
    localResolution,
    setLocalResolution,
    localAspectRatio,
    setLocalAspectRatio,
    localComposeMode,
    setLocalComposeMode,
    localCastGrouping,
    setLocalCastGrouping,
    localStrength,
    setLocalStrength,
    localAutoMask,
    setLocalAutoMask,
    localMaskDataUrl,
    localMaskPreviewUrl,
    saveLocalBrushMask,
    clearLocalBrushMask,
    localReferenceImages,
    addLocalReferenceFiles,
    addLocalReferenceFromUrl,
    renameLocalReferenceImage,
    promoteReferenceToPrimary,
    removePrimaryCastPhoto,
    removeLocalReferenceImage,
    clearLocalReferenceImages,
    localNegativePrompt,
    setLocalNegativePrompt,
    localStyleMode,
    setLocalStyleMode,
    localLoraPath,
    setLocalLoraPath,
    localLoraScale,
    setLocalLoraScale,
    localSeed,
    setLocalSeed,
    localSeedLocked,
    setLocalSeedLocked,
    localLastSeed,
    localEnhancePrompt,
    setLocalEnhancePrompt,
    localVerify,
    setLocalVerify,
    soundAlertsEnabled,
    setSoundAlertsEnabled,
    requestDesktopNotifications,
    localJob,
    localResultUrl,
    localPreviousResultUrl,
    localLastPrompt,
    localLastOperation,
    chainLocalEdits,
    setChainLocalEdits,
    runLocalAiPrompt,
    regenerateLocalEdit,
    runLocalUpscale,
    runLocalCutout,
    cancelActiveLocalJob,

    // Auto-saved Local Gallery
    galleryItems,
    galleryDir,
    galleryLoading,
    refreshGallery,
    loadGalleryItemIntoStudio,
    deleteGalleryEntry,
    openGalleryInFinder,

    // Cloud Layers & Settings
    layers,
    addLayer,
    toggleLayer,
    removeLayer,
    clearLayers,
    applySmartCloudPrompt,
    applyPreset,
    hasCloudEdits,
    estimatedCredits,
    cloudResultUrl,
    activeResultUrl,

    // Styling & Micro-Tuning
    aspectRatio,
    setAspectRatio,
    activeFilter,
    setActiveFilter,
    microTuning,
    setMicroTuning,

    // History
    history,
    addToHistory,
    restoreHistoryItem,
    removeHistoryItem,
  };
}
