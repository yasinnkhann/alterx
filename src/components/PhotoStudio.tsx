import { Suspense, lazy, useEffect, useRef, useState } from "react";
import type {
  AspectRatio,
  CloudAiJobState,
  CloudAiModelId,
  CloudAiProvider,
  CloudAiStatus,
  CloudImageSize,
  EditEngine,
  EditHistoryItem,
  LocalAiHealth,
  LocalAspectRatio,
  LocalCastGrouping,
  LocalComposeMode,
  LocalEditJobStatus,
  LocalModelId,
  LocalOperation,
  LocalReferenceImage,
  LocalStyleMode,
  MicroTuningSettings,
  PhotoLayer,
  PhotoLayerInput,
  PortraitFilter,
  PresetCategory,
  SamplePhoto,
  StudioPreset,
} from "../types";
import { AsyncHeadshotImage } from "./AsyncHeadshotImage";
import { BeforeAfterSlider } from "./BeforeAfterSlider";
import { LinkedInSimulator } from "./LinkedInSimulator";
import { MicroTuningPanel } from "./MicroTuningPanel";
import { MultiPhotoTray } from "./MultiPhotoTray";
import { PortraitFilterBar } from "./PortraitFilterBar";
import { StudioExportPanel } from "./StudioExportPanel";

const BrushMaskEditor = lazy(() =>
  import("./BrushMaskEditor").then((m) => ({ default: m.BrushMaskEditor })),
);
import { CURATED_STUDIO_PRESETS, isCreativeScenePrompt } from "../lib/studio-engine";
import {
  buildQuickMultiPhotoIdeas,
  defaultSubjectLabel,
  getPresetsForGrouping,
  groupCastSubjects,
  isQwenLocalModel,
  labelToTag,
  LOCAL_ASPECT_RATIO_OPTIONS,
  looksLikeRefinementPrompt,
  MAX_EXTRA_CAST_PHOTOS,
} from "../lib/multi-photo";
import {
  getMicroTuningCssFilter,
  getVignetteOverlayStyle,
} from "../lib/micro-tuning";
import {
  formatCloudModelLabel,
  formatCloudProviderLabel,
  isCloudflareModel,
} from "../lib/cloud-compose";
import { cn } from "../lib/utils";
import {
  AlertCircle,
  Bell,
  BellOff,
  Brush,
  Check,
  ChevronDown,
  ChevronUp,
  ChevronsLeftRight,
  Clock,
  Cloud,
  Columns2,
  Copy,
  Cpu,
  Dices,
  Download,
  Eraser,
  Expand,
  ExternalLink,
  Eye,
  EyeOff,
  Film,
  HelpCircle,
  Image as ImageIcon,
  ImagePlus,
  Images,
  Infinity as InfinityIcon,
  KeyRound,
  Layers,
  Loader2,
  Lock,
  Palette,
  RefreshCw,
  Replace,
  RotateCcw,
  Scissors,
  SlidersHorizontal,
  Sparkles,
  Square,
  Terminal,
  Trash2,
  Unlock,
  Users,
  Wand2,
  X,
  Zap,
  ZoomIn,
} from "lucide-react";

type CloudToolMode =
  | "smart"
  | "replace"
  | "remove"
  | "recolor"
  | "backdrop"
  | "expand"
  | "fixes";

type InspectorTab = "layers" | "color" | "export";

interface PhotoStudioProps {
  // Source & URLs
  publicId: string | null;
  originalPreviewUrl: string | null;
  primarySubjectLabel: string;
  onPrimarySubjectLabelChange: (label: string) => void;
  activeResultUrl: string | null;
  cloudResultUrl: string | null;
  localResultUrl: string | null;
  localPreviousResultUrl: string | null;
  hasCloudEdits: boolean;

  // Engine, Cloud Multi-Photo AI & Local Mac AI
  activeSamplePrompts?: string[];
  promotingToCloud?: boolean;
  onPromoteLocalToCloud?: () => Promise<void>;
  engine: EditEngine;
  onEngineChange: (engine: EditEngine) => void;
  cloudAiStatus: CloudAiStatus | null;
  cloudAiModel: CloudAiModelId;
  onCloudAiModelChange: (model: CloudAiModelId) => void;
  cloudAiImageSize: CloudImageSize;
  onCloudAiImageSizeChange: (size: CloudImageSize) => void;
  cloudAiByokKey: string;
  onSaveCloudAiByokKey: (key: string) => void;
  onClearCloudAiByokKey: () => void;
  cloudAiCfAccountId: string;
  cloudAiCfApiToken: string;
  onSaveCloudAiCfCredentials: (accountId: string, apiToken: string) => void;
  onClearCloudAiCfCredentials: () => void;
  cloudAiJob: CloudAiJobState | null;
  cloudAiLastProvider: CloudAiProvider | null;
  onRunCloudAiPrompt: (
    prompt: string,
    options?: {
      overrideSourceUrl?: string;
      overrideAspectRatio?: LocalAspectRatio;
      forceComposeCast?: boolean;
    },
  ) => void;
  onRegenerateCloudAiEdit: () => void;
  onCancelCloudAiJob: () => void;
  localHealth: LocalAiHealth | null;
  checkingLocal?: boolean;
  onRefreshLocalHealth: () => Promise<LocalAiHealth | null>;
  onTryConnectLocal?: () => Promise<void>;
  onOpenSetupModal?: () => void;
  localModel: LocalModelId;
  onLocalModelChange: (model: LocalModelId) => void;
  localResolution: number;
  onLocalResolutionChange: (res: number) => void;
  localAspectRatio: LocalAspectRatio;
  onLocalAspectRatioChange: (ratio: LocalAspectRatio) => void;
  localComposeMode: LocalComposeMode;
  onLocalComposeModeChange: (mode: LocalComposeMode) => void;
  localCastGrouping: LocalCastGrouping;
  onLocalCastGroupingChange: (grouping: LocalCastGrouping) => void;
  localStrength: number;
  onLocalStrengthChange: (strength: number) => void;
  localAutoMask: string;
  onLocalAutoMaskChange: (mask: string) => void;
  localMaskDataUrl: string | null;
  localMaskPreviewUrl: string | null;
  onSaveBrushMask: (maskDataUrl: string, previewDataUrl: string) => void;
  onClearBrushMask: () => void;
  localReferenceImages: LocalReferenceImage[];
  onAddReferenceFiles: (files: FileList | File[]) => Promise<void>;
  onAddReferenceFromUrl: (name: string, url: string, customLabel?: string) => void;
  onRenameReferenceImage: (id: string, label: string) => void;
  onPromoteReferenceToPrimary: (id: string) => void;
  onRemovePrimaryCastPhoto: () => void;
  onRemoveReferenceImage: (id: string) => void;
  onClearReferenceImages: () => void;
  localNegativePrompt: string;
  onLocalNegativePromptChange: (v: string) => void;
  localStyleMode: LocalStyleMode;
  onLocalStyleModeChange: (style: LocalStyleMode) => void;
  localLoraPath: string;
  onLocalLoraPathChange: (v: string) => void;
  localLoraScale: number;
  onLocalLoraScaleChange: (v: number) => void;
  localSeed: string;
  onLocalSeedChange: (v: string) => void;
  localSeedLocked: boolean;
  onLocalSeedLockedChange: (v: boolean) => void;
  localLastSeed: number | null;
  localEnhancePrompt: boolean;
  onLocalEnhancePromptChange: (v: boolean) => void;
  localVerify: boolean;
  onLocalVerifyChange: (v: boolean) => void;
  soundAlertsEnabled: boolean;
  onSoundAlertsEnabledChange: (v: boolean) => void;
  onRequestDesktopNotifications: () => Promise<void>;
  localJob: LocalEditJobStatus | null;
  localLastPrompt: string;
  localLastOperation: LocalOperation;
  chainLocalEdits: boolean;
  onChainLocalEditsChange: (v: boolean) => void;
  onRunLocalPrompt: (
    prompt: string,
    options?: {
      overrideAutoMask?: string;
      overrideSourceUrl?: string;
      overrideAspectRatio?: LocalAspectRatio;
      forceComposeCast?: boolean;
      forceNewSeed?: boolean;
    },
  ) => void;
  onRegenerateLocalEdit: () => void;
  onRunLocalUpscale: (scale?: string) => void;
  onRunLocalCutout: () => void;
  onCancelLocalJob: () => void;
  onOpenGallery: () => void;
  galleryCount: number;

  // Cloud layers & presets
  layers: PhotoLayer[];
  estimatedCredits: number;
  onAddLayer: (layer: PhotoLayerInput) => void;
  onToggleLayer: (id: string) => void;
  onRemoveLayer: (id: string) => void;
  onClearLayers: () => void;
  onApplySmartCloudPrompt: (prompt: string) => Promise<void>;
  onApplyPreset: (preset: StudioPreset) => void;

  // Styling
  aspectRatio: AspectRatio;
  onAspectRatioChange: (ratio: AspectRatio) => void;
  activeFilter: PortraitFilter;
  onFilterChange: (filter: PortraitFilter) => void;
  microTuning: MicroTuningSettings;
  onMicroTuningChange: (settings: MicroTuningSettings) => void;

  // History
  history: EditHistoryItem[];
  onAddToHistory: (item: Omit<EditHistoryItem, "id" | "timestamp">) => void;
  onRestoreHistory: (item: EditHistoryItem) => void;
  onRemoveHistory: (id: string) => void;

  // Cross-mode Motion handoff
  onSendToMotion?: (imageUrl: string, label?: string) => void;
}

const LOCAL_STYLE_OPTIONS: Array<{ id: LocalStyleMode; label: string }> = [
  { id: "", label: "Natural" },
  { id: "candid", label: "Raw Camera" },
  { id: "couple", label: "Couple Realism" },
  { id: "identity", label: "Identity Lock" },
  { id: "portrait", label: "Portrait Pro" },
  { id: "cinematic", label: "Cinematic 35mm" },
  { id: "storyboard", label: "Storyboard" },
  { id: "illustration", label: "Illustration" },
];

const LOCAL_MODEL_LABELS: Record<LocalModelId, string> = {
  "flux3-image-klein": "FLUX.3 Klein",
  "qwen-2.1": "Qwen 2.1 Base",
  "qwen-2.1-turbo": "Qwen 2.1 Turbo",
  "flux2-klein-9b": "FLUX.2 Klein 9B",
  "flux2-klein-4b": "FLUX.2 Klein 4B",
};

const QUICK_NEGATIVE_PRESETS = [
  "distorted hands, extra fingers, blurry face, plastic skin, watermark",
  "low quality, artifacts, deformed anatomy, oversaturated",
];

const QUICK_COLOR_SWATCHES = [
  { name: "Crimson", value: "crimson", hex: "#dc2626" },
  { name: "Navy", value: "navy", hex: "#1e3a8a" },
  { name: "Emerald", value: "emerald", hex: "#059669" },
  { name: "Charcoal", value: "charcoal", hex: "#27272a" },
  { name: "Gold", value: "gold", hex: "#d97706" },
  { name: "Ivory", value: "ivory", hex: "#f5f5f4" },
  { name: "Cobalt", value: "blue", hex: "#2563eb" },
  { name: "Plum", value: "purple", hex: "#7e22ce" },
];

const LOCAL_PROMPT_IDEAS = [
  "Make it look like a crisp 35mm Leica portrait at golden hour, keep exact face",
  "Turn my outfit into a tailored dark charcoal blazer and crisp white shirt",
  "Change the scene to a rainy Tokyo alley at night with cinematic neon reflections",
  "Remove everyone in the background and make the lighting soft editorial studio",
  "Transform into a warm minimalist Scandinavian interior design photo",
];

export function PhotoStudio({
  publicId,
  originalPreviewUrl,
  primarySubjectLabel,
  onPrimarySubjectLabelChange,
  activeResultUrl,
  cloudResultUrl,
  localResultUrl,
  localPreviousResultUrl,
  hasCloudEdits,
  activeSamplePrompts = [],
  promotingToCloud = false,
  onPromoteLocalToCloud,
  engine,
  onEngineChange,
  cloudAiStatus,
  cloudAiModel,
  onCloudAiModelChange,
  cloudAiImageSize,
  onCloudAiImageSizeChange,
  cloudAiByokKey,
  onSaveCloudAiByokKey,
  onClearCloudAiByokKey,
  cloudAiCfAccountId,
  cloudAiCfApiToken,
  onSaveCloudAiCfCredentials,
  onClearCloudAiCfCredentials,
  cloudAiJob,
  cloudAiLastProvider,
  onRunCloudAiPrompt,
  onRegenerateCloudAiEdit,
  onCancelCloudAiJob,
  localHealth,
  checkingLocal = false,
  onRefreshLocalHealth,
  onTryConnectLocal,
  onOpenSetupModal,
  localModel,
  onLocalModelChange,
  localResolution,
  onLocalResolutionChange,
  localAspectRatio,
  onLocalAspectRatioChange,
  localComposeMode,
  onLocalComposeModeChange,
  localCastGrouping,
  onLocalCastGroupingChange,
  localStrength,
  onLocalStrengthChange,
  localAutoMask,
  onLocalAutoMaskChange,
  localMaskDataUrl,
  localMaskPreviewUrl,
  onSaveBrushMask,
  onClearBrushMask,
  localReferenceImages,
  onAddReferenceFiles,
  onAddReferenceFromUrl,
  onRenameReferenceImage,
  onPromoteReferenceToPrimary,
  onRemovePrimaryCastPhoto,
  onRemoveReferenceImage,
  onClearReferenceImages,
  localNegativePrompt,
  onLocalNegativePromptChange,
  localStyleMode,
  onLocalStyleModeChange,
  localLoraPath,
  onLocalLoraPathChange,
  localLoraScale,
  onLocalLoraScaleChange,
  localSeed,
  onLocalSeedChange,
  localSeedLocked,
  onLocalSeedLockedChange,
  localLastSeed,
  localEnhancePrompt,
  onLocalEnhancePromptChange,
  localVerify,
  onLocalVerifyChange,
  soundAlertsEnabled,
  onSoundAlertsEnabledChange,
  onRequestDesktopNotifications,
  localJob,
  localLastPrompt,
  localLastOperation,
  chainLocalEdits,
  onChainLocalEditsChange,
  onRunLocalPrompt,
  onRegenerateLocalEdit,
  onRunLocalUpscale,
  onRunLocalCutout,
  onCancelLocalJob,
  onOpenGallery,
  galleryCount,
  layers,
  estimatedCredits,
  onAddLayer,
  onToggleLayer,
  onRemoveLayer,
  onClearLayers,
  onApplySmartCloudPrompt,
  onApplyPreset,
  aspectRatio,
  onAspectRatioChange,
  activeFilter,
  onFilterChange,
  microTuning,
  onMicroTuningChange,
  history,
  onAddToHistory,
  onRestoreHistory,
  onRemoveHistory,
  onSendToMotion,
}: PhotoStudioProps) {
  const [viewMode, setViewMode] = useState<
    "slider" | "result" | "side" | "linkedin"
  >("result");

  const handleSetViewMode = (
    mode: "slider" | "result" | "side" | "linkedin",
  ) => {
    setViewMode(mode);
    try {
      localStorage.setItem("alterx_preferred_view_mode", mode);
    } catch {
      // ignore
    }
  };
  const [compareTarget, setCompareTarget] = useState<"original" | "previous">(
    "original",
  );
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>("layers");
  const [presetCategory, setPresetCategory] = useState<"all" | PresetCategory>(
    "all",
  );
  const [readyCloudUrls, setReadyCloudUrls] = useState<Set<string>>(
    () => new Set(),
  );

  // Prompt bar & modal states
  const [localPrompt, setLocalPrompt] = useState("");
  const [brushMaskOpen, setBrushMaskOpen] = useState(false);
  const [showProControls, setShowProControls] = useState(false);
  const [showCloudKeyPanel, setShowCloudKeyPanel] = useState(false);
  const [draftGeminiKey, setDraftGeminiKey] = useState("");
  const [draftCfAccountId, setDraftCfAccountId] = useState(cloudAiCfAccountId);
  const [draftCfApiToken, setDraftCfApiToken] = useState("");
  const [copiedHfCmd, setCopiedHfCmd] = useState(false);
  const refFileInputRef = useRef<HTMLInputElement | null>(null);
  const localPromptInputRef = useRef<HTMLInputElement | null>(null);
  const [cloudTool, setCloudTool] = useState<CloudToolMode>("smart");
  const [smartPrompt, setSmartPrompt] = useState("");
  const [parsingSmart, setParsingSmart] = useState(false);
  const [replaceFrom, setReplaceFrom] = useState("");
  const [replaceTo, setReplaceTo] = useState("");
  const [removeTarget, setRemoveTarget] = useState("");
  const [recolorTarget, setRecolorTarget] = useState("");
  const [recolorColor, setRecolorColor] = useState("crimson");
  const [backdropPrompt, setBackdropPrompt] = useState("");
  const [copiedCmd, setCopiedCmd] = useState(false);
  const [checkingServer, setCheckingServer] = useState(false);
  const [peekingOriginal, setPeekingOriginal] = useState(false);

  const localConnected = Boolean(localHealth?.ok && localHealth.mfluxInstalled);
  const isLocalGenerating =
    localJob?.status === "queued" || localJob?.status === "running";
  const isCloudAiGenerating = cloudAiJob?.status === "running";
  const isAnyGenerativeRunning = isLocalGenerating || isCloudAiGenerating;
  const isGenerativeEngine = engine === "local" || engine === "cloud_ai";
  const isSelectedCfModel = isCloudflareModel(cloudAiModel);
  const hasCfCreds = Boolean(
    cloudAiStatus?.hasCloudflareServer ||
      (cloudAiCfAccountId.trim() && cloudAiCfApiToken.trim()),
  );
  const hasGeminiCreds = Boolean(
    cloudAiByokKey.trim() ||
      cloudAiStatus?.hasDirectGeminiKey ||
      cloudAiStatus?.hasGatewayAuth,
  );
  const cloudAiReady = isSelectedCfModel ? hasCfCreds : hasGeminiCreds;
  const activeCloudProviderLabel = isSelectedCfModel
    ? cloudAiCfAccountId.trim() && cloudAiCfApiToken.trim()
      ? "Cloudflare Free · Ready"
      : cloudAiStatus?.hasCloudflareServer
        ? "Cloudflare Free · Server"
        : "Free CF Token Needed (No Card)"
    : cloudAiByokKey.trim()
      ? "Direct Gemini (Your Key)"
      : cloudAiStatus?.defaultProvider === "gemini-direct"
        ? "Direct Gemini API"
        : cloudAiStatus?.defaultProvider === "vercel-ai-gateway"
          ? "Vercel AI Gateway"
          : "API Key Needed";
  const qwenLocalSelected = isQwenLocalModel(localModel);
  const selectedLocalModelInfo = localHealth?.models?.find(
    (m) => m.id === localModel,
  );
  const selectedLocalNeedsHfUnlock = Boolean(
    selectedLocalModelInfo?.gated &&
      !selectedLocalModelInfo?.cached &&
      !localHealth?.hfLoggedIn,
  );
  const isMultiPhotoMode = localReferenceImages.length > 0;
  const isMultiAnglePack =
    localCastGrouping === "same_couple" || localCastGrouping === "same_person";
  const castTags = [
    labelToTag(primarySubjectLabel || defaultSubjectLabel(1), 1),
    ...localReferenceImages.map((ref, idx) =>
      labelToTag(ref.label || defaultSubjectLabel(idx + 2), idx + 2),
    ),
  ];
  const uniqueGroupedTags = groupCastSubjects([
    { index: 1, label: primarySubjectLabel || defaultSubjectLabel(1) },
    ...localReferenceImages.map((ref, idx) => ({
      index: idx + 2,
      label: ref.label || defaultSubjectLabel(idx + 2),
    })),
  ]).map((g) => g.tag);
  const activeMultiPhotoPresets = getPresetsForGrouping(localCastGrouping);

  const handleInsertCastTag = (tag: string) => {
    const input = localPromptInputRef.current;
    if (!input) {
      setLocalPrompt((prev) =>
        prev.trim() ? `${prev.trim()} ${tag} ` : `${tag} `,
      );
      return;
    }
    const start = input.selectionStart ?? localPrompt.length;
    const end = input.selectionEnd ?? localPrompt.length;
    const before = localPrompt.slice(0, start);
    const after = localPrompt.slice(end);
    const needsSpaceBefore = before.length > 0 && !/\s$/.test(before);
    const needsSpaceAfter = after.length === 0 || !/^\s/.test(after);
    const insertion = `${needsSpaceBefore ? " " : ""}${tag}${needsSpaceAfter ? " " : ""}`;
    const nextValue = `${before}${insertion}${after}`;
    setLocalPrompt(nextValue);
    const nextCursor = before.length + insertion.length;
    requestAnimationFrame(() => {
      input.focus();
      input.setSelectionRange(nextCursor, nextCursor);
    });
  };

  const handleAddSampleToCast = (sample: SamplePhoto) => {
    onAddReferenceFromUrl(sample.label, sample.secureUrl);
  };

  // Ensure user always starts at the top of Photo Studio on initial mount
  useEffect(() => {
    window.scrollTo({ top: 0, left: 0, behavior: "instant" });
  }, []);

  // Photoshop-style keyboard shortcut: hold Space to peek at Original photo
  useEffect(() => {
    const isTypingTarget = (el: EventTarget | null) => {
      if (!(el instanceof HTMLElement)) return false;
      const tag = el.tagName;
      return (
        tag === "INPUT" ||
        tag === "TEXTAREA" ||
        tag === "SELECT" ||
        el.isContentEditable
      );
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === "Space" && !e.repeat && !isTypingTarget(e.target) && !brushMaskOpen) {
        if (activeResultUrl && originalPreviewUrl && activeResultUrl !== originalPreviewUrl) {
          e.preventDefault();
          setPeekingOriginal(true);
        }
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === "Space") setPeekingOriginal(false);
    };
    const onBlur = () => setPeekingOriginal(false);
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", onBlur);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", onBlur);
    };
  }, [activeResultUrl, originalPreviewUrl, brushMaskOpen]);

  const displayedResultUrl =
    peekingOriginal && originalPreviewUrl ? originalPreviewUrl : activeResultUrl;

  const cssFilter = getMicroTuningCssFilter(microTuning);
  const vignetteStyle = getVignetteOverlayStyle(microTuning);

  // Determine whether the active image is immediately ready to display in Slider/LinkedIn
  const isCloudUrlReady =
    !hasCloudEdits ||
    !cloudResultUrl ||
    cloudResultUrl === originalPreviewUrl ||
    readyCloudUrls.has(cloudResultUrl);

  const isResultReady =
    engine === "local"
      ? !isLocalGenerating
      : engine === "cloud_ai"
        ? !isCloudAiGenerating
        : isCloudUrlReady;

  const handleCloudReady = () => {
    if (!cloudResultUrl) return;
    setReadyCloudUrls((prev) => new Set(prev).add(cloudResultUrl));
    if (hasCloudEdits) {
      const enabledLabels = layers
        .filter((l) => l.enabled)
        .map((l) => l.label);
      onAddToHistory({
        label: enabledLabels[enabledLabels.length - 1] || "Cloud Edit",
        engine: "cloud",
        url: cloudResultUrl,
        aspectRatio,
        filter: activeFilter,
        layers: layers.map((l) => ({ ...l })),
      });
    }
  };

  const handleSmartCloudSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!smartPrompt.trim()) return;
    setParsingSmart(true);
    try {
      await onApplySmartCloudPrompt(smartPrompt.trim());
      setSmartPrompt("");
    } finally {
      setParsingSmart(false);
    }
  };

  const handleLocalSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!localPrompt.trim() || isLocalGenerating) return;
    onRunLocalPrompt(localPrompt.trim());
  };

  const handleCloudAiSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!localPrompt.trim() || isCloudAiGenerating) return;
    onRunCloudAiPrompt(localPrompt.trim());
  };

  const handleSaveByokKey = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = draftGeminiKey.trim();
    if (!trimmed) return;
    onSaveCloudAiByokKey(trimmed);
    setDraftGeminiKey("");
    setShowCloudKeyPanel(false);
  };

  const handleSaveCfCreds = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanId = (draftCfAccountId || cloudAiCfAccountId).trim();
    const cleanToken = (draftCfApiToken || cloudAiCfApiToken).trim();
    if (!cleanId || !cleanToken) return;
    onSaveCloudAiCfCredentials(cleanId, cleanToken);
    setDraftCfAccountId(cleanId);
    setDraftCfApiToken("");
    setShowCloudKeyPanel(false);
  };

  const handleCopyHfLoginCmd = async () => {
    await navigator.clipboard.writeText("hf auth login");
    setCopiedHfCmd(true);
    setTimeout(() => setCopiedHfCmd(false), 2000);
  };

  const handleCopyLocalCmd = async () => {
    await navigator.clipboard.writeText("git clone https://github.com/yasinnkhann/alterx.git && cd alterx && npm run local-ai");
    setCopiedCmd(true);
    setTimeout(() => setCopiedCmd(false), 2000);
  };

  const handleRecheckServer = async () => {
    setCheckingServer(true);
    await onRefreshLocalHealth();
    setCheckingServer(false);
  };

  const filteredPresets =
    presetCategory === "all"
      ? CURATED_STUDIO_PRESETS
      : CURATED_STUDIO_PRESETS.filter((p) => p.category === presetCategory);

  const aspectClass =
    aspectRatio === "1:1"
      ? "aspect-square"
      : aspectRatio === "16:9"
        ? "aspect-video"
        : aspectRatio === "9:16"
          ? "aspect-[9/16] max-h-[620px]"
          : aspectRatio === "3:2"
            ? "aspect-[3/2]"
            : aspectRatio === "4:5"
              ? "aspect-[4/5]"
              : "";

  const hasTransparentCutout =
    (engine === "cloud" && layers.some((l) => l.enabled && l.type === "cutout")) ||
    (engine === "local" && localLastOperation === "cutout" && Boolean(localResultUrl));

  const canComparePrevious =
    isGenerativeEngine &&
    Boolean(localPreviousResultUrl) &&
    localPreviousResultUrl !== originalPreviewUrl &&
    localPreviousResultUrl !== activeResultUrl;

  const effectiveBeforeUrl =
    canComparePrevious && compareTarget === "previous" && localPreviousResultUrl
      ? localPreviousResultUrl
      : originalPreviewUrl;

  const effectiveBeforeLabel =
    canComparePrevious && compareTarget === "previous"
      ? "Previous Step"
      : "Original";

  const maskSourceImageUrl =
    chainLocalEdits && localResultUrl ? localResultUrl : originalPreviewUrl;

  const activeProCount =
    (qwenLocalSelected && localStrength < 0.99 ? 1 : 0) +
    (localSeedLocked || localSeed.trim() ? 1 : 0) +
    (localNegativePrompt.trim() ? 1 : 0) +
    (localLoraPath.trim() ? 1 : 0) +
    (qwenLocalSelected && localAutoMask.trim() && !localMaskDataUrl ? 1 : 0) +
    (qwenLocalSelected && localVerify ? 1 : 0);

  return (
    <main className="mx-auto max-w-7xl px-4 py-6 pb-16 animate-studio-enter">
      {/* Shared hidden file picker for adding cast photos from either Cloud AI or Local AI */}
      <input
        ref={refFileInputRef}
        type="file"
        accept="image/*"
        multiple
        className="hidden"
        onChange={(e) => {
          if (e.target.files && e.target.files.length > 0) {
            void onAddReferenceFiles(e.target.files);
            e.target.value = "";
          }
        }}
      />

      {/* TOP STUDIO TOOLBAR */}
      <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        {/* ENGINE SWITCHER */}
        <div className="inline-flex flex-wrap items-center gap-1 rounded-xl border border-white/10 bg-white/[0.04] p-1 self-start">
          <button
            type="button"
            onClick={() => onEngineChange("cloud_ai")}
            className={cn(
              "inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-semibold transition cursor-pointer",
              engine === "cloud_ai"
                ? "bg-gradient-to-r from-violet-600 to-indigo-600 text-white shadow-md shadow-indigo-600/30"
                : "text-white/70 hover:text-white hover:bg-white/5",
            )}
            title="Cloud multi-photo AI: Free Cloudflare FLUX.2 (32B & 9B, no card) + Gemini Nano Banana"
          >
            <Cloud className="h-3.5 w-3.5" />
            <span>Cloud AI</span>
            {cloudAiReady && (
              <span
                className="h-2 w-2 rounded-full bg-emerald-300"
                title={activeCloudProviderLabel}
              />
            )}
          </button>

          <button
            type="button"
            disabled={checkingLocal}
            onClick={() => {
              if (localConnected) {
                onEngineChange("local");
              } else if (onTryConnectLocal) {
                void onTryConnectLocal();
              } else {
                onEngineChange("local");
              }
            }}
            className={cn(
              "inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-semibold transition cursor-pointer",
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
            <span>
              {checkingLocal ? "Checking Mac..." : "Local Mac AI ($0)"}
            </span>
            {localConnected && (
              <span
                className="h-2 w-2 rounded-full bg-emerald-300 animate-pulse"
                title="Connected to local Apple Silicon mflux server"
              />
            )}
          </button>

          <button
            type="button"
            onClick={() => onEngineChange("cloud")}
            className={cn(
              "inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-semibold transition cursor-pointer",
              engine === "cloud"
                ? "bg-indigo-600 text-white shadow-md shadow-indigo-600/25"
                : "text-white/70 hover:text-white hover:bg-white/5",
            )}
          >
            <Zap className="h-3.5 w-3.5" />
            <span>Cloud Layers</span>
            {layers.filter((l) => l.enabled).length > 0 && (
              <span className="rounded-full bg-black/30 px-1.5 py-0.5 text-[10px]">
                {layers.filter((l) => l.enabled).length}
              </span>
            )}
          </button>
        </div>

        {/* VIEW MODE SWITCHER */}
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => handleSetViewMode("result")}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition cursor-pointer border",
              viewMode === "result"
                ? "border-indigo-500 bg-indigo-600/30 text-indigo-200"
                : "border-white/10 bg-white/5 text-white/60 hover:text-white",
            )}
          >
            <Square className="h-3.5 w-3.5" />
            Result
          </button>
          <button
            type="button"
            onClick={() => handleSetViewMode("slider")}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition cursor-pointer border",
              viewMode === "slider"
                ? "border-indigo-500 bg-indigo-600/30 text-indigo-200"
                : "border-white/10 bg-white/5 text-white/60 hover:text-white",
            )}
          >
            <ChevronsLeftRight className="h-3.5 w-3.5" />
            Split Slider
          </button>
          <button
            type="button"
            onClick={() => handleSetViewMode("side")}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition cursor-pointer border",
              viewMode === "side"
                ? "border-indigo-500 bg-indigo-600/30 text-indigo-200"
                : "border-white/10 bg-white/5 text-white/60 hover:text-white",
            )}
          >
            <Columns2 className="h-3.5 w-3.5" />
            Side by Side
          </button>
          <button
            type="button"
            onClick={() => handleSetViewMode("linkedin")}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition cursor-pointer border",
              viewMode === "linkedin"
                ? "border-[#0a66c2] bg-[#0a66c2] text-white"
                : "border-white/10 bg-white/5 text-white/60 hover:text-white",
            )}
          >
            <span className="font-bold text-[#70b5f9] text-[11px] leading-none">
              in
            </span>
            Profile Mockup
          </button>

          {onSendToMotion && activeResultUrl && (
            <button
              type="button"
              onClick={() =>
                onSendToMotion(
                  activeResultUrl,
                  localLastPrompt
                    ? localLastPrompt.slice(0, 32)
                    : "Photo Studio Edit",
                )
              }
              className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition cursor-pointer border border-purple-500/40 bg-gradient-to-r from-indigo-600/30 to-purple-600/30 text-purple-100 hover:from-indigo-600/50 hover:to-purple-600/50"
              title="Send this photo directly to Motion mode to animate it"
            >
              <Film className="h-3.5 w-3.5 text-purple-300" />
              Animate →
            </button>
          )}
        </div>
      </div>

      {/* MAIN 2-PANE STUDIO GRID */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 items-start">
        {/* LEFT/CENTER CANVAS + COMMAND BAR (8 COLS) */}
        <div className="lg:col-span-8 space-y-5">
          {/* LIVE CANVAS VIEWPORT */}
          <div className="glass-card relative overflow-hidden border border-white/10 p-4 sm:p-5">
            {/* Local AI Live Processing Overlay */}
            {engine === "local" && isLocalGenerating && localJob && (
              <div className="flex min-h-[420px] flex-col items-center justify-center rounded-xl bg-black/50 p-6 text-center border border-emerald-500/25">
                <div className="relative mb-4 flex h-16 w-16 items-center justify-center rounded-2xl bg-emerald-500/15 border border-emerald-500/30">
                  <Loader2 className="h-8 w-8 animate-spin text-emerald-400" />
                  <Cpu className="absolute -bottom-1 -right-1 h-5 w-5 text-indigo-300" />
                </div>

                <h3 className="text-base font-semibold text-white">
                  {localJob.phase === "download"
                    ? "Downloading Model Weights (One-Time Cache)"
                    : "Rendering Locally on Your Apple Silicon GPU"}
                </h3>
                <p className="mt-1.5 max-w-md text-xs text-emerald-300/90">
                  {localJob.stage || "Processing with MLX..."}
                </p>

                {/* Real Visual Progress Bar + ETA */}
                <div className="mt-4 w-full max-w-md space-y-2">
                  <div className="flex items-center justify-between text-[11px] font-medium">
                    <span className="text-white/75">
                      {localJob.step && localJob.totalSteps
                        ? localJob.phase === "download"
                          ? `File ${localJob.step} / ${localJob.totalSteps}`
                          : `Step ${localJob.step} / ${localJob.totalSteps}`
                        : localJob.phase === "decoding"
                          ? "Decoding high-res output"
                          : "Initializing MLX graph..."}
                    </span>
                    <span className="font-mono text-emerald-300">
                      {typeof localJob.progress === "number"
                        ? `${localJob.progress}%`
                        : "Starting..."}
                      {localJob.eta ? ` · ~${localJob.eta} left` : ""}
                    </span>
                  </div>
                  <div className="h-2.5 w-full overflow-hidden rounded-full bg-white/10 border border-white/10">
                    <div
                      className={cn(
                        "h-full rounded-full transition-all duration-500",
                        localJob.phase === "download"
                          ? "bg-gradient-to-r from-indigo-500 to-cyan-400"
                          : "bg-gradient-to-r from-emerald-500 via-teal-400 to-indigo-400",
                        typeof localJob.progress !== "number" && "animate-pulse",
                      )}
                      style={{
                        width: `${Math.max(4, localJob.progress ?? 12)}%`,
                      }}
                    />
                  </div>
                </div>

                <div className="mt-3.5 flex flex-wrap items-center justify-center gap-2 text-[11px]">
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-white/5 px-3 py-1 text-white/75 border border-white/10">
                    <Clock className="h-3.5 w-3.5 text-emerald-400" />
                    <span>{localJob.elapsed}s elapsed · $0 unlimited</span>
                  </span>
                  {typeof localJob.seed === "number" && (
                    <span className="rounded-full bg-white/5 px-2.5 py-1 font-mono text-white/60 border border-white/10">
                      Seed #{localJob.seed}
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      const next = !soundAlertsEnabled;
                      onSoundAlertsEnabledChange(next);
                      if (next) void onRequestDesktopNotifications();
                    }}
                    className={cn(
                      "inline-flex items-center gap-1 rounded-full px-2.5 py-1 border transition cursor-pointer",
                      soundAlertsEnabled
                        ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
                        : "border-white/10 bg-white/5 text-white/45",
                    )}
                    title="Chime + browser notification when render finishes"
                  >
                    {soundAlertsEnabled ? (
                      <Bell className="h-3 w-3" />
                    ) : (
                      <BellOff className="h-3 w-3" />
                    )}
                    {soundAlertsEnabled ? "Done Alert ON" : "Alerts Muted"}
                  </button>
                </div>

                {localJob.logs.length > 0 && (
                  <div className="mt-4 w-full max-w-lg rounded-lg bg-black/70 p-3 text-left font-mono text-[10px] text-white/60 border border-white/10 max-h-24 overflow-y-auto">
                    {localJob.logs.slice(-4).map((line, i) => (
                      <div key={i} className="truncate">
                        {line}
                      </div>
                    ))}
                  </div>
                )}

                <button
                  type="button"
                  onClick={onCancelLocalJob}
                  className="mt-4 inline-flex items-center gap-1.5 rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-1.5 text-xs font-medium text-red-300 hover:bg-red-500/20 transition cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" />
                  Cancel Edit
                </button>
              </div>
            )}

            {/* Cloud AI (Nano Banana) Live Processing Overlay */}
            {engine === "cloud_ai" && isCloudAiGenerating && cloudAiJob && (
              <div className="flex min-h-[420px] flex-col items-center justify-center rounded-xl bg-black/55 p-6 text-center border border-violet-500/30">
                <div className="relative mb-4 flex h-16 w-16 items-center justify-center rounded-2xl bg-gradient-to-br from-violet-500/20 to-indigo-500/20 border border-violet-400/35">
                  <Loader2 className="h-8 w-8 animate-spin text-violet-300" />
                  <Sparkles className="absolute -bottom-1 -right-1 h-5 w-5 text-amber-300" />
                </div>

                <h3 className="text-base font-semibold text-white">
                  Generating with {formatCloudModelLabel(cloudAiJob.model)}
                </h3>
                <p className="mt-1.5 max-w-md text-xs text-violet-200/90">
                  {cloudAiJob.stage}
                </p>

                <div className="mt-4 w-full max-w-sm">
                  <div className="h-2 w-full overflow-hidden rounded-full bg-white/10 border border-white/10">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-violet-500 via-indigo-400 to-amber-300 animate-pulse transition-all duration-500"
                      style={{
                        width: `${Math.min(92, Math.max(18, cloudAiJob.elapsed * 9))}%`,
                      }}
                    />
                  </div>
                </div>

                <div className="mt-3.5 flex flex-wrap items-center justify-center gap-2 text-[11px]">
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-white/5 px-3 py-1 text-white/75 border border-white/10">
                    <Clock className="h-3.5 w-3.5 text-violet-300" />
                    <span>
                      {cloudAiJob.elapsed}s elapsed · {activeCloudProviderLabel}
                    </span>
                  </span>
                  <span className="rounded-full bg-violet-500/15 px-2.5 py-1 text-violet-200 border border-violet-400/25">
                    {cloudAiImageSize} ·{" "}
                    {localAspectRatio === "auto" ? "Auto" : localAspectRatio}
                  </span>
                </div>

                <button
                  type="button"
                  onClick={onCancelCloudAiJob}
                  className="mt-4 inline-flex items-center gap-1.5 rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-1.5 text-xs font-medium text-red-300 hover:bg-red-500/20 transition cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" />
                  Cancel Generation
                </button>
              </div>
            )}

            {/* Cloud AI Error Banner */}
            {engine === "cloud_ai" && cloudAiJob?.status === "error" && (
              <div className="mb-4 flex flex-wrap items-start justify-between gap-3 rounded-xl border border-red-500/30 bg-red-500/10 p-3.5 text-xs text-red-200">
                <div className="flex items-start gap-2.5 min-w-0 flex-1">
                  <AlertCircle className="h-4 w-4 shrink-0 text-red-400 mt-0.5" />
                  <div className="min-w-0">
                    <p className="font-semibold text-red-200">
                      Cloud AI Generation Error
                    </p>
                    <p className="mt-0.5 text-red-200/85 break-words">
                      {cloudAiJob.error}
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {(cloudAiJob.errorCode === "FREE_TIER_NO_IMAGE_QUOTA" ||
                    cloudAiJob.errorCode === "INSUFFICIENT_CREDITS" ||
                    cloudAiJob.errorCode === "VERIFICATION_REQUIRED") &&
                    !isSelectedCfModel && (
                      <button
                        type="button"
                        onClick={() => {
                          onCloudAiModelChange("cf-flux-2-dev");
                          if (!hasCfCreds) setShowCloudKeyPanel(true);
                        }}
                        className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-500 cursor-pointer"
                      >
                        Switch to Free Cloudflare 32B
                      </button>
                    )}
                  {(cloudAiJob.errorCode === "MISSING_CF_CREDENTIALS" ||
                    cloudAiJob.errorCode === "MISSING_API_KEY" ||
                    cloudAiJob.errorCode === "INVALID_API_KEY") && (
                    <button
                      type="button"
                      onClick={() => setShowCloudKeyPanel(true)}
                      className="inline-flex items-center gap-1 rounded-lg bg-violet-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-violet-500 cursor-pointer"
                    >
                      <KeyRound className="h-3 w-3" />
                      {isSelectedCfModel
                        ? "Set Free Cloudflare Key"
                        : "Set Gemini API Key"}
                    </button>
                  )}
                  {cloudAiJob.errorCode === "FREE_TIER_NO_IMAGE_QUOTA" && (
                    <a
                      href="https://aistudio.google.com/api-keys"
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 rounded-lg border border-amber-400/45 bg-amber-500/20 px-2.5 py-1 text-[11px] font-semibold text-amber-100 hover:bg-amber-500/30 transition"
                    >
                      AI Studio Billing
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  )}
                  <button
                    type="button"
                    onClick={() => onEngineChange("local")}
                    className="rounded-lg bg-white/10 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-white/20 cursor-pointer"
                  >
                    Use Local Mac AI ($0)
                  </button>
                </div>
              </div>
            )}

            {/* Local AI Error Banner */}
            {engine === "local" && localJob?.status === "error" && (
              <div className="mb-4 flex items-start justify-between gap-3 rounded-xl border border-red-500/30 bg-red-500/10 p-3.5 text-xs text-red-200">
                <div className="flex items-start gap-2.5">
                  <AlertCircle className="h-4 w-4 shrink-0 text-red-400 mt-0.5" />
                  <div>
                    <p className="font-semibold text-red-200">Local AI Edit Error</p>
                    <p className="mt-0.5 text-red-200/80 break-words">
                      {localJob.error}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onEngineChange("cloud_ai")}
                  className="shrink-0 rounded-lg bg-white/10 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-white/20 cursor-pointer"
                >
                  Try Cloud AI
                </button>
              </div>
            )}

            {/* Active Image Canvas */}
            {!(engine === "local" && isLocalGenerating) &&
              !(engine === "cloud_ai" && isCloudAiGenerating) &&
              originalPreviewUrl &&
              activeResultUrl && (
                <>
                  {!isResultReady && engine === "cloud" && cloudResultUrl ? (
                    /* Cloud async polling view */
                    <div className="grid gap-5 md:grid-cols-2">
                      <div>
                        <p className="mb-2 text-xs font-medium text-white/50">
                          Original
                        </p>
                        <div
                          className={cn(
                            "overflow-hidden rounded-xl bg-black/40 border border-white/10",
                            aspectClass,
                          )}
                        >
                          <img
                            src={originalPreviewUrl}
                            alt="Original photo"
                            className="h-full w-full object-contain"
                          />
                        </div>
                      </div>
                      <div>
                        <p className="mb-2 text-xs font-medium text-indigo-400">
                          Rendering AI Layers...
                        </p>
                        <div
                          className={cn(
                            "relative overflow-hidden rounded-xl bg-black/40 border border-indigo-500/20",
                            aspectClass,
                          )}
                        >
                          <AsyncHeadshotImage
                            key={cloudResultUrl}
                            imageUrl={cloudResultUrl}
                            alt="Edited result"
                            onReady={handleCloudReady}
                            onClearLayers={onClearLayers}
                            onSwitchToLocal={() => onEngineChange("local")}
                            layerCount={layers.filter((l) => l.enabled).length}
                            className="h-full w-full object-contain rounded-xl"
                            style={{ filter: cssFilter }}
                          />
                          <div style={vignetteStyle} />
                        </div>
                      </div>
                    </div>
                  ) : viewMode === "linkedin" ? (
                    <div className="flex flex-col items-center py-2">
                      <LinkedInSimulator
                        headshotUrl={activeResultUrl}
                        headshotStyle={{ filter: cssFilter }}
                      />
                    </div>
                  ) : viewMode === "result" ? (
                    isGenerativeEngine && isMultiPhotoMode && !localResultUrl ? (
                      /* Multi-Photo Scene Cast Stage (before first generation) */
                      <div className="space-y-4">
                        <div className="flex flex-wrap items-center justify-between gap-2 px-1">
                          <div
                            className={cn(
                              "inline-flex items-center gap-2 text-xs font-semibold",
                              isMultiAnglePack ? "text-pink-200" : "text-cyan-200",
                            )}
                          >
                            <Users
                              className={cn(
                                "h-4 w-4",
                                isMultiAnglePack ? "text-pink-400" : "text-cyan-400",
                              )}
                            />
                            <span>
                              {localCastGrouping === "same_couple"
                                ? `Same Couple · ${1 + localReferenceImages.length} Reference Angles`
                                : localCastGrouping === "same_person"
                                  ? `Same Person · ${1 + localReferenceImages.length} Reference Angles`
                                  : `Ready to Combine ${1 + localReferenceImages.length} Photos`}
                            </span>
                          </div>
                          <span className="text-[11px] text-white/50">
                            Output frame:{" "}
                            <strong className="text-white/80">
                              {localAspectRatio === "auto"
                                ? "Auto"
                                : localAspectRatio}
                            </strong>
                          </span>
                        </div>

                        <div
                          className={cn(
                            "grid gap-3 mx-auto",
                            localReferenceImages.length === 1
                              ? "grid-cols-2 max-w-2xl"
                              : localReferenceImages.length === 2
                                ? "grid-cols-3 max-w-3xl"
                                : "grid-cols-2 sm:grid-cols-4 max-w-3xl",
                          )}
                        >
                          {/* Primary Subject Card */}
                          <div
                            className={cn(
                              "relative overflow-hidden rounded-xl border bg-black/50",
                              isMultiAnglePack
                                ? "border-pink-500/35"
                                : "border-emerald-500/35",
                            )}
                          >
                            <img
                              src={originalPreviewUrl}
                              alt={
                                isMultiAnglePack
                                  ? "Reference Angle 1"
                                  : primarySubjectLabel || "Person A"
                              }
                              className="h-56 sm:h-72 w-full object-cover"
                            />
                            <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 via-black/45 to-transparent px-3 pt-6 pb-2.5 flex items-center justify-between gap-2">
                              <span className="text-xs font-semibold text-white truncate">
                                {isMultiAnglePack
                                  ? "Angle 1"
                                  : primarySubjectLabel || "Person A"}
                              </span>
                              <span
                                className={cn(
                                  "rounded-md border px-1.5 py-0.5 text-[10px] font-mono shrink-0",
                                  isMultiAnglePack
                                    ? "bg-pink-500/25 border-pink-400/40 text-pink-200"
                                    : "bg-emerald-500/25 border-emerald-400/40 text-emerald-200",
                                )}
                              >
                                {isMultiAnglePack ? "#1 Ref" : castTags[0]}
                              </span>
                            </div>
                          </div>

                          {/* Extra Subjects */}
                          {localReferenceImages.map((ref, idx) => {
                            const label =
                              ref.label || defaultSubjectLabel(idx + 2);
                            const tag = castTags[idx + 1];
                            return (
                              <div
                                key={ref.id}
                                className={cn(
                                  "relative overflow-hidden rounded-xl border bg-black/50",
                                  isMultiAnglePack
                                    ? "border-pink-500/30"
                                    : "border-cyan-500/35",
                                )}
                              >
                                <img
                                  src={ref.dataUrl}
                                  alt={
                                    isMultiAnglePack
                                      ? `Reference Angle ${idx + 2}`
                                      : label
                                  }
                                  className="h-56 sm:h-72 w-full object-cover"
                                />
                                <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 via-black/45 to-transparent px-3 pt-6 pb-2.5 flex items-center justify-between gap-2">
                                  <span className="text-xs font-semibold text-white truncate">
                                    {isMultiAnglePack
                                      ? `Angle ${idx + 2}`
                                      : label}
                                  </span>
                                  <span
                                    className={cn(
                                      "rounded-md border px-1.5 py-0.5 text-[10px] font-mono shrink-0",
                                      isMultiAnglePack
                                        ? "bg-pink-500/25 border-pink-400/40 text-pink-200"
                                        : "bg-cyan-500/25 border-cyan-400/40 text-cyan-200",
                                    )}
                                  >
                                    {isMultiAnglePack ? `#${idx + 2} Ref` : tag}
                                  </span>
                                </div>
                              </div>
                            );
                          })}
                        </div>

                        <p className="text-center text-xs text-white/55">
                          {localCastGrouping === "same_couple" ? (
                            <>
                              ✨ All{" "}
                              <strong className="text-pink-200">
                                {1 + localReferenceImages.length} angles
                              </strong>{" "}
                              will lock both of your faces &amp; proportions — describe any scene for the two of you below or click a Couple Scene preset on the right.
                            </>
                          ) : localCastGrouping === "same_person" ? (
                            <>
                              ✨ All{" "}
                              <strong className="text-pink-200">
                                {1 + localReferenceImages.length} angles
                              </strong>{" "}
                              will lock your likeness — describe any scene below or click a Multi-Angle preset on the right.
                            </>
                          ) : (
                            <>
                              ✨ Tell AI what{" "}
                              <span className="font-mono text-emerald-300">
                                {uniqueGroupedTags[0] || castTags[0]}
                              </span>
                              {uniqueGroupedTags[1] ? (
                                <>
                                  {" "}
                                  and{" "}
                                  <span className="font-mono text-cyan-300">
                                    {uniqueGroupedTags[1]}
                                  </span>{" "}
                                  should do together
                                </>
                              ) : (
                                " should do"
                              )}{" "}
                              below — or switch to{" "}
                              <button
                                type="button"
                                onClick={() => onLocalCastGroupingChange("same_couple")}
                                className="text-pink-300 underline decoration-pink-400/50 hover:text-pink-200 cursor-pointer"
                              >
                                Same Couple
                              </button>{" "}
                              if these are all photos of the same 2 people.
                            </>
                          )}
                        </p>
                      </div>
                    ) : (
                      <div
                        className={cn(
                          "relative mx-auto max-w-2xl overflow-hidden rounded-xl border border-white/10",
                          hasTransparentCutout
                            ? "bg-[repeating-conic-gradient(#1f2937_0%_25%,#111827_0%_50%)] bg-[length:20px_20px]"
                            : "bg-black/40",
                        )}
                      >
                        {peekingOriginal && (
                          <div className="pointer-events-none absolute top-3 left-3 z-10 rounded-full bg-black/75 border border-white/20 px-3 py-1 text-[11px] font-semibold text-white backdrop-blur-md">
                            Showing Original · Release Space
                          </div>
                        )}
                        <img
                          src={displayedResultUrl || activeResultUrl}
                          alt={peekingOriginal ? "Original photo" : "Edited result"}
                          className="mx-auto max-h-[600px] w-full object-contain"
                          style={{ filter: peekingOriginal ? "none" : cssFilter }}
                        />
                        {!peekingOriginal && <div style={vignetteStyle} />}
                      </div>
                    )
                  ) : viewMode === "side" ? (
                    <div className="space-y-3">
                      {canComparePrevious && (
                        <div className="flex items-center justify-between">
                          <span className="text-[11px] text-white/50">
                            Comparing against:
                          </span>
                          <div className="inline-flex rounded-lg border border-white/10 bg-black/40 p-0.5 text-[11px]">
                            <button
                              type="button"
                              onClick={() => setCompareTarget("original")}
                              className={cn(
                                "rounded-md px-2.5 py-1 transition cursor-pointer",
                                compareTarget === "original"
                                  ? "bg-indigo-600 text-white"
                                  : "text-white/60 hover:text-white",
                              )}
                            >
                              {isMultiPhotoMode ? "Source Cast" : "Original Photo"}
                            </button>
                            <button
                              type="button"
                              onClick={() => setCompareTarget("previous")}
                              className={cn(
                                "rounded-md px-2.5 py-1 transition cursor-pointer",
                                compareTarget === "previous"
                                  ? "bg-emerald-600 text-white"
                                  : "text-white/60 hover:text-white",
                              )}
                            >
                              Previous Step
                            </button>
                          </div>
                        </div>
                      )}
                      <div className="grid gap-5 md:grid-cols-2">
                        <div>
                          <p className="mb-2 text-xs font-medium text-white/50">
                            {isGenerativeEngine &&
                            isMultiPhotoMode &&
                            compareTarget === "original"
                              ? `Source Cast (${1 + localReferenceImages.length} photos)`
                              : `Before (${effectiveBeforeLabel})`}
                          </p>
                          {isGenerativeEngine &&
                          isMultiPhotoMode &&
                          compareTarget === "original" ? (
                            <div className="grid grid-cols-2 gap-2 rounded-xl bg-black/40 border border-white/10 p-2">
                              <div className="relative overflow-hidden rounded-lg border border-emerald-500/30">
                                <img
                                  src={originalPreviewUrl}
                                  alt={primarySubjectLabel}
                                  className="h-44 w-full object-cover"
                                />
                                <span className="absolute bottom-1 left-1 rounded bg-black/75 px-1.5 py-0.5 text-[10px] font-mono text-emerald-200">
                                  {isMultiAnglePack ? "Angle 1" : castTags[0]}
                                </span>
                              </div>
                              {localReferenceImages.map((ref, idx) => (
                                <div
                                  key={ref.id}
                                  className="relative overflow-hidden rounded-lg border border-cyan-500/30"
                                >
                                  <img
                                    src={ref.dataUrl}
                                    alt={ref.label}
                                    className="h-44 w-full object-cover"
                                  />
                                  <span className="absolute bottom-1 left-1 rounded bg-black/75 px-1.5 py-0.5 text-[10px] font-mono text-cyan-200">
                                    {isMultiAnglePack
                                      ? `Angle ${idx + 2}`
                                      : castTags[idx + 1]}
                                  </span>
                                </div>
                              ))}
                            </div>
                          ) : (
                            <div className="overflow-hidden rounded-xl bg-black/40 border border-white/10">
                              <img
                                src={effectiveBeforeUrl || originalPreviewUrl}
                                alt={effectiveBeforeLabel}
                                className="max-h-[520px] w-full object-contain"
                              />
                            </div>
                          )}
                        </div>
                        <div>
                          <p className="mb-2 text-xs font-medium text-indigo-400">
                            After (
                            {engine === "local"
                              ? "Local MLX AI"
                              : engine === "cloud_ai"
                                ? formatCloudModelLabel(cloudAiModel)
                                : "Cloud Layers"}
                            )
                          </p>
                          <div
                            className={cn(
                              "relative overflow-hidden rounded-xl border border-indigo-500/25",
                              hasTransparentCutout
                                ? "bg-[repeating-conic-gradient(#1f2937_0%_25%,#111827_0%_50%)] bg-[length:20px_20px]"
                                : "bg-black/40",
                            )}
                          >
                            <img
                              src={activeResultUrl}
                              alt="Edited"
                              className="max-h-[520px] w-full object-contain"
                              style={{ filter: cssFilter }}
                            />
                            <div style={vignetteStyle} />
                          </div>
                        </div>
                      </div>
                    </div>
                  ) : (
                    /* Interactive Split Slider */
                    <div className="flex flex-col items-center">
                      {canComparePrevious && (
                        <div className="mb-3 inline-flex items-center gap-1 rounded-lg border border-white/10 bg-black/40 p-0.5 text-[11px]">
                          <button
                            type="button"
                            onClick={() => setCompareTarget("original")}
                            className={cn(
                              "rounded-md px-2.5 py-1 transition cursor-pointer",
                              compareTarget === "original"
                                ? "bg-indigo-600 text-white"
                                : "text-white/60 hover:text-white",
                            )}
                          >
                            vs. Original
                          </button>
                          <button
                            type="button"
                            onClick={() => setCompareTarget("previous")}
                            className={cn(
                              "rounded-md px-2.5 py-1 transition cursor-pointer",
                              compareTarget === "previous"
                                ? "bg-emerald-600 text-white"
                                : "text-white/60 hover:text-white",
                            )}
                          >
                            vs. Previous Step
                          </button>
                        </div>
                      )}
                      {peekingOriginal ? (
                        <div className="relative overflow-hidden rounded-xl border border-white/20 bg-black/40 max-w-xl w-full">
                          <div className="pointer-events-none absolute top-3 left-3 z-10 rounded-full bg-black/75 border border-white/20 px-3 py-1 text-[11px] font-semibold text-white backdrop-blur-md">
                            Showing Original · Release Space
                          </div>
                          <img
                            src={originalPreviewUrl}
                            alt="Original photo"
                            className="mx-auto max-h-[600px] w-full object-contain"
                          />
                        </div>
                      ) : (
                        <BeforeAfterSlider
                          beforeImageUrl={effectiveBeforeUrl || originalPreviewUrl}
                          afterImageUrl={activeResultUrl}
                          beforeAlt={effectiveBeforeLabel}
                          afterAlt="AI edited photo"
                          beforeLabel={effectiveBeforeLabel}
                          className={cn(aspectClass)}
                          afterStyle={{ filter: cssFilter }}
                          afterOverlay={<div style={vignetteStyle} />}
                          fit={aspectRatio === "original" ? "contain" : "cover"}
                        />
                      )}
                      {activeResultUrl === originalPreviewUrl ? (
                        <p className="mt-3 text-xs text-white/50">
                          ✨ Describe an edit below or click a preset on the right to
                          transform this photo.
                        </p>
                      ) : (
                        <p className="mt-2 text-[11px] text-white/40 hidden sm:block">
                          Tip: Hold <kbd className="rounded border border-white/15 bg-white/5 px-1.5 py-0.5 font-mono text-[10px] text-white/65">Space</kbd> anytime to peek at the original
                        </p>
                      )}
                    </div>
                  )}
                </>
              )}
          </div>

          {/* FLOATING PROMPT COMMAND BAR */}
          <div className="glass-card border border-indigo-500/25 bg-white/[0.04] p-4 sm:p-5">
            {engine === "cloud_ai" ? (
              /* === CLOUD MULTI-PHOTO AI PROMPT BAR (FREE CLOUDFLARE FLUX.2 & GEMINI NANO BANANA) === */
              <form onSubmit={handleCloudAiSubmit} className="space-y-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <Cloud className="h-4 w-4 text-violet-400" />
                    <span className="text-xs font-semibold text-white">
                      Cloud Multi-Photo AI
                    </span>
                    <span
                      className={cn(
                        "rounded-full px-2 py-0.5 text-[10px] font-medium border",
                        cloudAiReady
                          ? isSelectedCfModel
                            ? "bg-emerald-500/15 text-emerald-200 border-emerald-400/30"
                            : "bg-violet-500/15 text-violet-200 border-violet-400/30"
                          : "bg-amber-500/15 text-amber-200 border-amber-400/30",
                      )}
                    >
                      {activeCloudProviderLabel}
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowCloudKeyPanel((v) => !v)}
                      className={cn(
                        "inline-flex items-center gap-1 rounded-lg px-2 py-0.5 text-[10px] font-medium border transition cursor-pointer",
                        showCloudKeyPanel ||
                          (isSelectedCfModel ? hasCfCreds : Boolean(cloudAiByokKey))
                          ? "border-amber-400/40 bg-amber-500/15 text-amber-200"
                          : "border-white/10 bg-white/5 text-white/60 hover:text-white",
                      )}
                      title={
                        isSelectedCfModel
                          ? "Configure your free Cloudflare Account ID & Workers AI token (no credit card)"
                          : "Optionally use your own Google AI Studio Gemini API key"
                      }
                    >
                      <KeyRound className="h-3 w-3" />
                      {isSelectedCfModel
                        ? hasCfCreds
                          ? "CF Token Saved"
                          : "Free CF Setup"
                        : cloudAiByokKey
                          ? "Gemini Key Saved"
                          : "Gemini Key"}
                    </button>
                  </div>

                  {/* Cloud Model Selector: Free Cloudflare (No Card) + Paid Nano Banana */}
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => onCloudAiModelChange("cf-flux-2-dev")}
                      className={cn(
                        "rounded-lg px-2.5 py-1 text-[11px] font-medium transition cursor-pointer border",
                        cloudAiModel === "cf-flux-2-dev"
                          ? "border-emerald-400 bg-emerald-600/30 text-emerald-100"
                          : "border-white/10 bg-white/5 text-white/65 hover:text-white",
                      )}
                      title="Full 32B FLUX.2 [dev] via Cloudflare Workers AI — FREE 10,000 Neurons/day, NO credit card required (up to 4 photos)"
                    >
                      🆓 FLUX.2 32B (Free CF)
                    </button>
                    <button
                      type="button"
                      onClick={() => onCloudAiModelChange("cf-flux-2-klein-9b")}
                      className={cn(
                        "rounded-lg px-2.5 py-1 text-[11px] font-medium transition cursor-pointer border",
                        cloudAiModel === "cf-flux-2-klein-9b"
                          ? "border-teal-400 bg-teal-600/30 text-teal-100"
                          : "border-white/10 bg-white/5 text-white/65 hover:text-white",
                      )}
                      title="Fast 9B FLUX.2 Klein via Cloudflare Workers AI — FREE 10,000 Neurons/day, NO credit card required (~5-6 scenes/day, up to 4 photos)"
                    >
                      🆓 FLUX.2 9B (CF Fast)
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        onCloudAiModelChange("gemini-nano-banana-2.1")
                      }
                      className={cn(
                        "rounded-lg px-2.5 py-1 text-[11px] font-medium transition cursor-pointer border",
                        cloudAiModel === "gemini-nano-banana-2.1"
                          ? "border-violet-400 bg-violet-600/30 text-violet-100"
                          : "border-white/10 bg-white/5 text-white/60 hover:text-white",
                      )}
                      title="Gemini Nano Banana 2.1 (~6s, requires paid Google AI Studio key or Vercel AI Gateway credits)"
                    >
                      🍌 Nano Banana 2.1
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        onCloudAiModelChange("gemini-3-pro-image")
                      }
                      className={cn(
                        "rounded-lg px-2.5 py-1 text-[11px] font-medium transition cursor-pointer border",
                        cloudAiModel === "gemini-3-pro-image"
                          ? "border-amber-400 bg-amber-500/25 text-amber-100"
                          : "border-white/10 bg-white/5 text-white/60 hover:text-white",
                      )}
                      title="Gemini Nano Banana Pro (max realism, requires paid Google AI Studio key or Vercel AI Gateway credits)"
                    >
                      ✨ Nano Banana Pro
                    </button>
                  </div>
                </div>

                {/* Credentials Panel: Free Cloudflare Setup (No Card) OR Gemini BYOK */}
                {isSelectedCfModel
                  ? (showCloudKeyPanel || !hasCfCreds) && (
                      <div className="rounded-xl border border-emerald-500/30 bg-black/45 p-3 space-y-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5 text-xs font-semibold text-white">
                            <KeyRound className="h-3.5 w-3.5 text-emerald-300" />
                            <span>
                              Free Cloudflare Workers AI (No Credit Card · 10,000 Neurons/day)
                            </span>
                          </div>
                          <div className="flex items-center gap-3">
                            <a
                              href="https://dash.cloudflare.com/"
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1 text-[11px] text-emerald-300 hover:text-emerald-200 underline"
                            >
                              1. Account ID
                              <ExternalLink className="h-3 w-3" />
                            </a>
                            <a
                              href="https://dash.cloudflare.com/profile/api-tokens"
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1 text-[11px] text-emerald-300 hover:text-emerald-200 underline"
                            >
                              2. Create Workers AI Token
                              <ExternalLink className="h-3 w-3" />
                            </a>
                          </div>
                        </div>
                        <p className="text-[11px] text-white/65 leading-relaxed">
                          Sign up free with email only (no card). Copy your 32-char{" "}
                          <strong className="text-white/90">Account ID</strong> from the dashboard sidebar, then click{" "}
                          <strong className="text-white/90">Create Token → Workers AI</strong>. Stored only in your browser. Supports up to 4 reference photos (auto-sized to 512px).
                        </p>
                        <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                          <input
                            type="text"
                            value={draftCfAccountId}
                            onChange={(e) => setDraftCfAccountId(e.target.value)}
                            placeholder="Cloudflare Account ID (32-char hex)"
                            autoComplete="off"
                            className="sm:col-span-5 rounded-lg border border-white/15 bg-black/60 px-3 py-1.5 text-xs text-white placeholder-white/35 focus:border-emerald-400 focus:outline-none font-mono"
                          />
                          <input
                            type="password"
                            value={draftCfApiToken}
                            onChange={(e) => setDraftCfApiToken(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === "Enter") {
                                e.preventDefault();
                                handleSaveCfCreds(e);
                              }
                            }}
                            placeholder={
                              cloudAiCfApiToken
                                ? "Token saved (paste new token to replace)"
                                : "Workers AI API Token"
                            }
                            autoComplete="off"
                            className="sm:col-span-4 rounded-lg border border-white/15 bg-black/60 px-3 py-1.5 text-xs text-white placeholder-white/35 focus:border-emerald-400 focus:outline-none font-mono"
                          />
                          <div className="sm:col-span-3 flex items-center gap-1.5">
                            <button
                              type="button"
                              disabled={
                                !(draftCfAccountId || cloudAiCfAccountId).trim() ||
                                !(draftCfApiToken || cloudAiCfApiToken).trim()
                              }
                              onClick={handleSaveCfCreds}
                              className="flex-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 px-3 py-1.5 text-xs font-semibold text-white transition cursor-pointer"
                            >
                              Save Free Key
                            </button>
                            {(cloudAiCfAccountId || cloudAiCfApiToken) && (
                              <button
                                type="button"
                                onClick={() => {
                                  onClearCloudAiCfCredentials();
                                  setDraftCfAccountId("");
                                  setDraftCfApiToken("");
                                }}
                                className="rounded-lg border border-red-500/35 bg-red-500/15 hover:bg-red-500/25 px-2.5 py-1.5 text-xs font-medium text-red-200 transition cursor-pointer"
                              >
                                Clear
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    )
                  : (showCloudKeyPanel || (!cloudAiReady && cloudAiStatus !== null)) && (
                      <div className="rounded-xl border border-violet-500/30 bg-black/45 p-3 space-y-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5 text-xs font-semibold text-white">
                            <KeyRound className="h-3.5 w-3.5 text-amber-300" />
                            <span>
                              Google Gemini API Key (Paid Tier · ~$0.03/img)
                            </span>
                          </div>
                          <a
                            href="https://aistudio.google.com/apikey"
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 text-[11px] text-violet-300 hover:text-violet-200 underline"
                          >
                            Google AI Studio Keys
                            <ExternalLink className="h-3 w-3" />
                          </a>
                        </div>
                        <p className="text-[11px] text-white/60 leading-relaxed">
                          Nano Banana requires Pay-as-you-go billing on Google AI Studio or Vercel AI Gateway credits. Want 100% free with no card? Click{" "}
                          <button
                            type="button"
                            onClick={() => onCloudAiModelChange("cf-flux-2-dev")}
                            className="text-emerald-300 underline hover:text-emerald-200 cursor-pointer"
                          >
                            🆓 FLUX.2 32B (Free CF)
                          </button>{" "}
                          above.
                        </p>
                        <div className="flex flex-col sm:flex-row gap-2">
                          <input
                            type="password"
                            value={draftGeminiKey}
                            onChange={(e) => setDraftGeminiKey(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === "Enter") {
                                e.preventDefault();
                                handleSaveByokKey(e);
                              }
                            }}
                            placeholder={
                              cloudAiByokKey
                                ? "Custom key saved (paste a new key to replace)"
                                : "Paste your billed Google AI Studio API key..."
                            }
                            autoComplete="off"
                            className="flex-1 rounded-lg border border-white/15 bg-black/60 px-3 py-1.5 text-xs text-white placeholder-white/35 focus:border-violet-400 focus:outline-none font-mono"
                          />
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              disabled={!draftGeminiKey.trim()}
                              onClick={handleSaveByokKey}
                              className="rounded-lg bg-violet-600 hover:bg-violet-500 disabled:opacity-40 px-3 py-1.5 text-xs font-semibold text-white transition cursor-pointer"
                            >
                              Save Key
                            </button>
                            {cloudAiByokKey && (
                              <button
                                type="button"
                                onClick={() => {
                                  onClearCloudAiByokKey();
                                  setDraftGeminiKey("");
                                }}
                                className="rounded-lg border border-red-500/35 bg-red-500/15 hover:bg-red-500/25 px-2.5 py-1.5 text-xs font-medium text-red-200 transition cursor-pointer"
                              >
                                Clear
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    )}

                {/* Quick Multi-Photo & Engine Action Strip */}
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={
                      isCloudAiGenerating ||
                      localReferenceImages.length >= MAX_EXTRA_CAST_PHOTOS
                    }
                    onClick={() => refFileInputRef.current?.click()}
                    className={cn(
                      "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[11px] font-medium transition cursor-pointer border",
                      isMultiPhotoMode
                        ? "border-cyan-500/50 bg-cyan-500/15 text-cyan-200"
                        : "border-cyan-500/30 bg-cyan-500/[0.08] text-cyan-200 hover:bg-cyan-500/20 hover:border-cyan-400/50",
                    )}
                    title="Combine up to 6 photos (e.g. multiple angles of a couple or separate people) into one photorealistic scene"
                  >
                    {isMultiPhotoMode ? (
                      <Users className="h-3.5 w-3.5 text-cyan-300" />
                    ) : (
                      <ImagePlus className="h-3.5 w-3.5 text-cyan-400" />
                    )}
                    {isMultiPhotoMode
                      ? `Scene Cast (${1 + localReferenceImages.length}/${1 + MAX_EXTRA_CAST_PHOTOS})`
                      : "+ Combine Photos"}
                  </button>

                  {localConnected && (
                    <button
                      type="button"
                      onClick={() => onEngineChange("local")}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-1.5 text-[11px] font-medium text-emerald-200 hover:bg-emerald-500/20 transition cursor-pointer"
                      title="Keep your exact cast photos & prompt and run unlimited $0 renders on your Mac GPU"
                    >
                      <InfinityIcon className="h-3.5 w-3.5 text-emerald-300" />
                      Switch to Local Mac AI ($0)
                    </button>
                  )}
                </div>

                {/* Active Multi-Photo Scene Cast Board */}
                {isMultiPhotoMode && originalPreviewUrl && (
                  <MultiPhotoTray
                    primaryImageUrl={originalPreviewUrl}
                    primaryLabel={primarySubjectLabel}
                    onPrimaryLabelChange={onPrimarySubjectLabelChange}
                    onRemovePrimary={onRemovePrimaryCastPhoto}
                    referenceImages={localReferenceImages}
                    onAddFiles={onAddReferenceFiles}
                    onAddSamplePhoto={handleAddSampleToCast}
                    onRenameReference={onRenameReferenceImage}
                    onPromoteToPrimary={onPromoteReferenceToPrimary}
                    onRemoveReference={onRemoveReferenceImage}
                    onClearAllReferences={onClearReferenceImages}
                    onInsertTag={handleInsertCastTag}
                    onTriggerFilePicker={() => refFileInputRef.current?.click()}
                    composeMode={localComposeMode}
                    onComposeModeChange={onLocalComposeModeChange}
                    castGrouping={localCastGrouping}
                    onCastGroupingChange={onLocalCastGroupingChange}
                    hasGeneratedResult={Boolean(localResultUrl)}
                    disabled={isCloudAiGenerating}
                  />
                )}

                {/* Accident Guard when a generated scene exists and prompt looks like a refinement tweak */}
                {isMultiPhotoMode &&
                  localResultUrl &&
                  localComposeMode === "cast" &&
                  looksLikeRefinementPrompt(localPrompt) && (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-500/35 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-100">
                      <span>
                        Looks like you want to tweak the current result — switch to{" "}
                        <strong>Tweak Current Result</strong> so your scene isn&apos;t replaced by the original photos.
                      </span>
                      <button
                        type="button"
                        onClick={() => onLocalComposeModeChange("refine")}
                        className="shrink-0 rounded-lg bg-amber-500/25 border border-amber-400/40 px-2.5 py-1 font-semibold text-amber-100 hover:bg-amber-500/35 cursor-pointer"
                      >
                        Switch to Tweak Result
                      </button>
                    </div>
                  )}

                {/* Main Prompt Input + Generate + New Take */}
                <div className="flex flex-col sm:flex-row gap-2">
                  <div className="relative flex-1">
                    <input
                      ref={localPromptInputRef}
                      type="text"
                      value={localPrompt}
                      onChange={(e) => setLocalPrompt(e.target.value)}
                      onKeyDown={(e) => {
                        if (
                          (e.metaKey || e.ctrlKey) &&
                          e.key === "Enter" &&
                          localPrompt.trim() &&
                          !isCloudAiGenerating
                        ) {
                          e.preventDefault();
                          onRunCloudAiPrompt(localPrompt.trim());
                        }
                      }}
                      placeholder={
                        isMultiPhotoMode
                          ? localComposeMode === "refine" && localResultUrl
                            ? "Tweak the current result... e.g. 'Make expressions focused and natural, warm gym lighting'"
                            : localCastGrouping === "same_couple"
                              ? "Describe where the two of you should be... e.g. 'Doing Brazilian jiu-jitsu sparring on blue mats, intense focused expressions'"
                              : localCastGrouping === "same_person"
                                ? "Describe any scene or outfit... e.g. 'Editorial portrait in a sunlit loft wearing a charcoal coat'"
                                : `Describe what ${uniqueGroupedTags[0] || castTags[0]} and ${uniqueGroupedTags[1] || castTags[1]} should do together...`
                          : localResultUrl && chainLocalEdits
                            ? "Describe a follow-up edit... e.g. 'Make lighting warmer golden hour' or 'Change outfit to tailored charcoal blazer'"
                            : "Describe any scene or edit... e.g. 'Candid 35mm café photo in Paris at golden hour, keep exact face'"
                      }
                      className="w-full rounded-xl border border-white/15 bg-black/50 px-4 py-3 text-sm text-white placeholder-white/40 focus:border-violet-400 focus:outline-none focus:ring-1 focus:ring-violet-400 pr-9"
                    />
                    {localPrompt && (
                      <button
                        type="button"
                        onClick={() => setLocalPrompt("")}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-white/40 hover:text-white cursor-pointer"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    )}
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="submit"
                      disabled={!localPrompt.trim() || isCloudAiGenerating}
                      className={cn(
                        "inline-flex flex-1 sm:flex-initial items-center justify-center gap-2 rounded-xl px-5 py-3 text-sm font-semibold text-white transition cursor-pointer shadow-lg",
                        localPrompt.trim() && !isCloudAiGenerating
                          ? isMultiPhotoMode &&
                            (localComposeMode === "cast" || !localResultUrl)
                            ? isMultiAnglePack
                              ? "bg-gradient-to-r from-pink-600 via-violet-600 to-indigo-600 hover:from-pink-500 hover:to-indigo-500 shadow-violet-600/30"
                              : "bg-gradient-to-r from-violet-600 to-cyan-600 hover:from-violet-500 hover:to-cyan-500 shadow-violet-600/30"
                            : "bg-gradient-to-r from-violet-600 to-indigo-600 hover:from-violet-500 hover:to-indigo-500 shadow-indigo-600/30"
                          : "bg-white/10 text-white/40 cursor-not-allowed",
                      )}
                    >
                      <Sparkles className="h-4 w-4" />
                      {isMultiPhotoMode &&
                      localResultUrl &&
                      localComposeMode === "refine"
                        ? "Tweak This Result"
                        : isMultiPhotoMode
                          ? localCastGrouping === "same_couple"
                            ? "Generate Couple Scene"
                            : localCastGrouping === "same_person"
                              ? "Generate Multi-Angle"
                              : "Combine Scene"
                          : "Generate with Cloud AI"}
                    </button>

                    {localResultUrl && localLastPrompt && !isCloudAiGenerating && (
                      <button
                        type="button"
                        onClick={onRegenerateCloudAiEdit}
                        title={`Generate a fresh take of "${localLastPrompt}"`}
                        className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3.5 py-3 text-xs font-semibold text-white/85 hover:bg-white/10 hover:text-white transition cursor-pointer"
                      >
                        <Dices className="h-4 w-4 text-violet-300" />
                        <span className="hidden md:inline">New Take</span>
                      </button>
                    )}
                  </div>
                </div>

                {/* Quick Suggestions Row */}
                {!localPrompt.trim() && (
                  <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                    <span className="text-[10px] text-white/40 uppercase font-semibold tracking-wider">
                      Try:
                    </span>
                    {(isMultiPhotoMode
                      ? buildQuickMultiPhotoIdeas(
                          uniqueGroupedTags,
                          localCastGrouping,
                        )
                      : activeSamplePrompts.length > 0
                        ? activeSamplePrompts
                        : LOCAL_PROMPT_IDEAS.slice(0, 4)
                    ).map((idea) => (
                      <button
                        key={idea}
                        type="button"
                        onClick={() => setLocalPrompt(idea)}
                        className="rounded-full border border-violet-500/25 bg-violet-500/[0.07] px-2.5 py-0.5 text-[10px] text-violet-100/85 hover:border-violet-400/50 hover:bg-violet-500/15 hover:text-white transition cursor-pointer truncate max-w-[290px]"
                      >
                        {idea}
                      </button>
                    ))}
                  </div>
                )}

                {/* Primary Controls Row: Resolution + Aspect Ratio + Alerts */}
                <div className="flex flex-wrap items-center gap-x-3.5 gap-y-2 text-[11px] text-white/75 pt-0.5">
                  {/* Cloud Output Size */}
                  {isSelectedCfModel ? (
                    <div className="flex items-center gap-1.5">
                      <span className="text-white/45">Output:</span>
                      <span className="rounded px-2 py-0.5 border border-emerald-500/35 bg-emerald-500/15 text-emerald-200">
                        1024px · Free Tier (max 4 refs)
                      </span>
                    </div>
                  ) : (
                    <div className="flex items-center gap-1">
                      <span className="text-white/45">Quality:</span>
                      {(
                        [
                          { id: "1K", label: "1K (Fast)" },
                          { id: "2K", label: "2K (Ultra)" },
                        ] as const
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => onCloudAiImageSizeChange(opt.id)}
                          className={cn(
                            "rounded px-2 py-0.5 transition cursor-pointer border",
                            cloudAiImageSize === opt.id
                              ? "border-violet-400 bg-violet-600/30 text-violet-100"
                              : "border-white/10 bg-white/5 text-white/50 hover:text-white",
                          )}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  )}

                  {/* Output Aspect Ratio / Framing */}
                  <div className="flex items-center gap-1">
                    <span className="text-white/45">Frame:</span>
                    {LOCAL_ASPECT_RATIO_OPTIONS.map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        title={opt.hint}
                        onClick={() => onLocalAspectRatioChange(opt.id)}
                        className={cn(
                          "rounded px-1.5 py-0.5 transition cursor-pointer border",
                          localAspectRatio === opt.id
                            ? "border-cyan-500 bg-cyan-600/30 text-cyan-100"
                            : "border-white/10 bg-white/5 text-white/50 hover:text-white",
                        )}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>

                  {/* Single-photo chaining toggle */}
                  {localResultUrl && !isMultiPhotoMode && (
                    <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={chainLocalEdits}
                        onChange={(e) =>
                          onChainLocalEditsChange(e.target.checked)
                        }
                        className="accent-violet-500 rounded"
                      />
                      <span>Continue from latest</span>
                    </label>
                  )}

                  {/* Sound / Desktop Alert Bell */}
                  <button
                    type="button"
                    onClick={() => {
                      const next = !soundAlertsEnabled;
                      onSoundAlertsEnabledChange(next);
                      if (next) void onRequestDesktopNotifications();
                    }}
                    className={cn(
                      "ml-auto inline-flex items-center gap-1 rounded-md px-2 py-0.5 border transition cursor-pointer",
                      soundAlertsEnabled
                        ? "border-violet-500/30 bg-violet-500/10 text-violet-200"
                        : "border-white/10 bg-white/5 text-white/45",
                    )}
                    title="Play chime & notify when generation completes"
                  >
                    {soundAlertsEnabled ? (
                      <Bell className="h-3 w-3" />
                    ) : (
                      <BellOff className="h-3 w-3" />
                    )}
                    <span>{soundAlertsEnabled ? "Alerts" : "Muted"}</span>
                  </button>
                </div>

                {/* Style Directives Row */}
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[10px] text-white/45 mr-0.5">
                    Style:
                  </span>
                  {LOCAL_STYLE_OPTIONS.map((opt) => (
                    <button
                      key={opt.id || "default"}
                      type="button"
                      onClick={() => onLocalStyleModeChange(opt.id)}
                      className={cn(
                        "rounded-full px-2.5 py-0.5 text-[10px] font-medium transition cursor-pointer border",
                        localStyleMode === opt.id
                          ? "border-violet-400 bg-violet-600/30 text-violet-100"
                          : "border-white/10 bg-white/[0.03] text-white/55 hover:text-white hover:bg-white/10",
                      )}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </form>
            ) : engine === "local" ? (
              /* === LOCAL MAC AI PROMPT BAR (UNLIMITED $0) === */
              !localConnected ? (
                <div className="space-y-4">
                  <div className="flex items-start gap-3">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-500/20 to-emerald-500/20 text-emerald-400 border border-emerald-500/30">
                      <Terminal className="h-5 w-5" />
                    </div>
                    <div>
                      <div className="flex items-center gap-2">
                        <h3 className="text-sm font-semibold text-white">
                          Local Mac AI Engine is Offline
                        </h3>
                        <span className="rounded-full bg-amber-500/15 border border-amber-500/30 px-2 py-0.5 text-[10px] font-semibold text-amber-300">
                          Setup Needed
                        </span>
                      </div>
                      <p className="mt-1 text-xs text-white/65 leading-relaxed">
                        To unlock unlimited $0 FLUX.2 &amp; Qwen 2.1 edits running on your Apple Silicon Mac GPU, run this quickstart command. Or switch to Cloud Photoshop for instant, zero-setup browser editing on any device.
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center justify-between rounded-xl bg-black/60 px-4 py-3 border border-white/10 font-mono text-xs text-emerald-300 gap-3">
                    <span className="truncate">git clone https://github.com/yasinnkhann/alterx.git &amp;&amp; cd alterx &amp;&amp; npm run local-ai</span>
                    <button
                      type="button"
                      onClick={handleCopyLocalCmd}
                      className="inline-flex items-center gap-1 rounded-md bg-white/10 px-2.5 py-1 text-[11px] font-sans font-medium text-white hover:bg-white/20 transition cursor-pointer shrink-0"
                    >
                      {copiedCmd ? (
                        <>
                          <Check className="h-3 w-3 text-emerald-400" />
                          Copied
                        </>
                      ) : (
                        <>
                          <Copy className="h-3 w-3" />
                          Copy
                        </>
                      )}
                    </button>
                  </div>

                  <div className="flex flex-wrap items-center gap-2.5">
                    {onOpenSetupModal && (
                      <button
                        type="button"
                        onClick={onOpenSetupModal}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-500 transition cursor-pointer shadow-md shadow-emerald-600/25"
                      >
                        <HelpCircle className="h-3.5 w-3.5" />
                        Open Mac Setup Guide
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={handleRecheckServer}
                      disabled={checkingServer}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-4 py-2 text-xs font-medium text-white/80 hover:bg-white/10 transition cursor-pointer"
                    >
                      <RefreshCw
                        className={cn(
                          "h-3.5 w-3.5",
                          checkingServer && "animate-spin text-emerald-400",
                        )}
                      />
                      Recheck Connection
                    </button>

                    <button
                      type="button"
                      onClick={() => onEngineChange("cloud")}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-500/30 bg-indigo-500/10 px-4 py-2 text-xs font-semibold text-indigo-300 hover:bg-indigo-500/20 transition cursor-pointer"
                    >
                      <Zap className="h-3.5 w-3.5 text-indigo-400" />
                      Switch to Cloud Photoshop (Zero Setup)
                    </button>
                  </div>
                </div>
              ) : (
                <form onSubmit={handleLocalSubmit} className="space-y-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Cpu className="h-4 w-4 text-emerald-400" />
                      <span className="text-xs font-semibold text-white">
                        Tell AI to Make It Anything
                      </span>
                      <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-medium text-emerald-300 border border-emerald-500/25">
                        Unlimited · Local MLX
                      </span>
                    </div>

                    {/* Model Selector (5 Local Apple Silicon MLX Models — All $0 Unlimited) */}
                    <div className="flex flex-wrap items-center gap-1.5">
                      {(
                        [
                          {
                            id: "flux3-image-klein",
                            label: "✨ FLUX.3 Klein (New)",
                            activeClass:
                              "border-amber-400 bg-amber-500/25 text-amber-100",
                            hint: "Latest FLUX 3 (16 steps, 1-10 ref photos, ~5.3GB 4-bit — free HF license accept once)",
                          },
                          {
                            id: "qwen-2.1",
                            label: "🎯 Qwen 2.1 Base (Full CFG)",
                            activeClass:
                              "border-violet-400 bg-violet-600/30 text-violet-100",
                            hint: "Undistilled 20-step Qwen 2.1 with real CFG & anti-plastic negative prompts — zero login needed",
                          },
                          {
                            id: "qwen-2.1-turbo",
                            label: "⚡ Qwen 2.1 Turbo",
                            activeClass:
                              "border-indigo-500 bg-indigo-600/25 text-indigo-200",
                            hint: "Fast 8-step Qwen 2.1 Turbo (already cached)",
                          },
                          {
                            id: "flux2-klein-9b",
                            label: "🔥 FLUX.2 9B",
                            activeClass:
                              "border-cyan-400 bg-cyan-600/25 text-cyan-100",
                            hint: "Larger 9B 4-step FLUX.2 (~7GB 4-bit — free HF license accept once)",
                          },
                          {
                            id: "flux2-klein-4b",
                            label: "⚡ FLUX.2 4B (Fastest)",
                            activeClass:
                              "border-emerald-500 bg-emerald-600/25 text-emerald-200",
                            hint: "Fastest 4-step drafts (already cached)",
                          },
                        ] as const
                      ).map((opt) => {
                        const info = localHealth?.models?.find(
                          (m) => m.id === opt.id,
                        );
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            title={info?.description || opt.hint}
                            onClick={() => onLocalModelChange(opt.id)}
                            className={cn(
                              "inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-medium transition cursor-pointer border",
                              localModel === opt.id
                                ? opt.activeClass
                                : "border-white/10 bg-white/5 text-white/60 hover:text-white",
                            )}
                          >
                            <span>{opt.label}</span>
                            {info?.cached && (
                              <span
                                className="h-1.5 w-1.5 rounded-full bg-emerald-400"
                                title="Already downloaded on your Mac"
                              />
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Friendly 1-time Free Hugging Face License Hint for Gated Local Models */}
                  {selectedLocalNeedsHfUnlock && selectedLocalModelInfo?.hfRepo && (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-100">
                      <span className="leading-relaxed">
                        <strong>{LOCAL_MODEL_LABELS[localModel]}</strong> is{" "}
                        <strong>$0 free (no card)</strong>, but needs a 1-time Hugging Face license click:{" "}
                        <a
                          href={`https://huggingface.co/${selectedLocalModelInfo.hfRepo}`}
                          target="_blank"
                          rel="noreferrer"
                          className="underline text-amber-200 hover:text-white font-semibold"
                        >
                          1) Click Agree ↗
                        </a>{" "}
                        then run <code className="rounded bg-black/40 px-1.5 py-0.5 font-mono text-emerald-200">hf auth login</code> once. Or use{" "}
                        <button
                          type="button"
                          onClick={() => onLocalModelChange("qwen-2.1")}
                          className="underline text-violet-200 hover:text-white font-semibold cursor-pointer"
                        >
                          Qwen 2.1 Base (zero login)
                        </button>
                        .
                      </span>
                      <button
                        type="button"
                        onClick={handleCopyHfLoginCmd}
                        className="shrink-0 inline-flex items-center gap-1 rounded-lg border border-amber-400/35 bg-black/40 px-2.5 py-1 text-[10px] font-semibold text-amber-100 hover:bg-black/60 cursor-pointer"
                      >
                        {copiedHfCmd ? (
                          <>
                            <Check className="h-3 w-3 text-emerald-400" />
                            Copied
                          </>
                        ) : (
                          <>
                            <Copy className="h-3 w-3" />
                            Copy hf auth login
                          </>
                        )}
                      </button>
                    </div>
                  )}

                  {/* Photoshop-Level Tools Strip: Brush Mask + Multi-Photo Reference + Local Upscale/Cutout */}
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={isLocalGenerating || !maskSourceImageUrl}
                      onClick={() => setBrushMaskOpen(true)}
                      className={cn(
                        "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[11px] font-medium transition cursor-pointer border",
                        localMaskDataUrl
                          ? "border-purple-500 bg-purple-600/25 text-purple-200"
                          : "border-white/10 bg-white/[0.04] text-white/75 hover:bg-white/10 hover:text-white",
                      )}
                      title="Paint directly on your photo to lock your face and repaint only the painted pixels (Qwen 2.1)"
                    >
                      <Brush className="h-3.5 w-3.5 text-purple-400" />
                      {localMaskDataUrl ? "Edit Brush Mask" : "Paint Mask"}
                    </button>

                    <button
                      type="button"
                      disabled={
                        isLocalGenerating ||
                        localReferenceImages.length >= MAX_EXTRA_CAST_PHOTOS
                      }
                      onClick={() => refFileInputRef.current?.click()}
                      className={cn(
                        "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[11px] font-medium transition cursor-pointer border",
                        isMultiPhotoMode
                          ? "border-cyan-500/50 bg-cyan-500/15 text-cyan-200"
                          : "border-cyan-500/30 bg-cyan-500/[0.08] text-cyan-200 hover:bg-cyan-500/20 hover:border-cyan-400/50",
                      )}
                      title="Combine up to 6 photos (e.g. Person A + Person B, an outfit, pet, or background) into one AI scene"
                    >
                      {isMultiPhotoMode ? (
                        <Users className="h-3.5 w-3.5 text-cyan-300" />
                      ) : (
                        <ImagePlus className="h-3.5 w-3.5 text-cyan-400" />
                      )}
                      {isMultiPhotoMode
                        ? `Scene Cast (${1 + localReferenceImages.length}/${1 + MAX_EXTRA_CAST_PHOTOS})`
                        : "+ Combine Photos"}
                    </button>

                    {isMultiPhotoMode && (
                      <button
                        type="button"
                        onClick={() => onEngineChange("cloud_ai")}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-violet-400/35 bg-violet-500/15 px-3 py-1.5 text-[11px] font-semibold text-violet-100 hover:bg-violet-500/25 transition cursor-pointer"
                        title="Keep your exact cast photos & prompt and try Free Cloudflare FLUX.2 32B or Gemini Nano Banana in the cloud"
                      >
                        <Cloud className="h-3.5 w-3.5 text-violet-300" />
                        ☁️ Try Free Cloud 32B
                      </button>
                    )}

                    <button
                      type="button"
                      disabled={isLocalGenerating}
                      onClick={() => onRunLocalUpscale("2x")}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.04] px-3 py-1.5 text-[11px] font-medium text-white/75 hover:bg-white/10 hover:text-white transition cursor-pointer disabled:opacity-40"
                      title="Super-resolution 2× upscale locally on Apple Silicon using SeedVR2 ($0)"
                    >
                      <ZoomIn className="h-3.5 w-3.5 text-amber-400" />
                      2× AI Upscale
                    </button>

                    <button
                      type="button"
                      disabled={isLocalGenerating}
                      onClick={onRunLocalCutout}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.04] px-3 py-1.5 text-[11px] font-medium text-white/75 hover:bg-white/10 hover:text-white transition cursor-pointer disabled:opacity-40"
                      title="Create a crisp transparent PNG cutout locally using FIBO RMBG ($0, zero Cloudinary credits)"
                    >
                      <Scissors className="h-3.5 w-3.5 text-pink-400" />
                      PNG Cutout
                    </button>
                  </div>

                  {/* Active Brush Mask Badge */}
                  {localMaskDataUrl && (
                    <div className="flex items-center justify-between gap-3 rounded-xl border border-purple-500/35 bg-purple-500/10 px-3 py-2">
                      <div className="flex items-center gap-2.5 min-w-0">
                        {localMaskPreviewUrl && (
                          <img
                            src={localMaskPreviewUrl}
                            alt="Active brush mask"
                            className="h-10 w-10 rounded-lg border border-purple-400/40 object-cover shrink-0 bg-black"
                          />
                        )}
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-purple-200">
                            Brush Mask Active (Qwen 2.1 Pixel-Lock)
                          </p>
                          <p className="text-[11px] text-purple-200/70 truncate">
                            Only painted purple pixels will change; everything else stays locked.
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => setBrushMaskOpen(true)}
                          className="rounded-lg bg-purple-600/40 hover:bg-purple-600/60 px-2.5 py-1 text-[11px] font-medium text-white cursor-pointer"
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={onClearBrushMask}
                          className="rounded-lg bg-white/10 hover:bg-red-500/30 px-2.5 py-1 text-[11px] font-medium text-white/80 cursor-pointer"
                        >
                          Clear
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Active Multi-Photo Scene Cast Board */}
                  {isMultiPhotoMode && originalPreviewUrl && (
                    <MultiPhotoTray
                      primaryImageUrl={originalPreviewUrl}
                      primaryLabel={primarySubjectLabel}
                      onPrimaryLabelChange={onPrimarySubjectLabelChange}
                      onRemovePrimary={onRemovePrimaryCastPhoto}
                      referenceImages={localReferenceImages}
                      onAddFiles={onAddReferenceFiles}
                      onAddSamplePhoto={handleAddSampleToCast}
                      onRenameReference={onRenameReferenceImage}
                      onPromoteToPrimary={onPromoteReferenceToPrimary}
                      onRemoveReference={onRemoveReferenceImage}
                      onClearAllReferences={onClearReferenceImages}
                      onInsertTag={handleInsertCastTag}
                      onTriggerFilePicker={() => refFileInputRef.current?.click()}
                      composeMode={localComposeMode}
                      onComposeModeChange={onLocalComposeModeChange}
                      castGrouping={localCastGrouping}
                      onCastGroupingChange={onLocalCastGroupingChange}
                      hasGeneratedResult={Boolean(localResultUrl)}
                      disabled={isLocalGenerating}
                    />
                  )}

                  {/* Accident Guard when a generated scene exists and prompt looks like a refinement tweak */}
                  {isMultiPhotoMode &&
                    localResultUrl &&
                    localComposeMode === "cast" &&
                    looksLikeRefinementPrompt(localPrompt) && (
                      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-500/35 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-100">
                        <span>
                          Looks like you want to tweak the current result — switch to{" "}
                          <strong>Tweak Current Result</strong> so your scene isn&apos;t replaced by the original photos.
                        </span>
                        <button
                          type="button"
                          onClick={() => onLocalComposeModeChange("refine")}
                          className="shrink-0 rounded-lg bg-amber-500/25 border border-amber-400/40 px-2.5 py-1 font-semibold text-amber-100 hover:bg-amber-500/35 cursor-pointer"
                        >
                          Switch to Tweak Result
                        </button>
                      </div>
                    )}

                  {/* Main Prompt Input + Generate + Retry New Seed */}
                  <div className="flex flex-col sm:flex-row gap-2">
                    <div className="relative flex-1">
                      <input
                        ref={localPromptInputRef}
                        type="text"
                        value={localPrompt}
                        onChange={(e) => setLocalPrompt(e.target.value)}
                        onKeyDown={(e) => {
                          if ((e.metaKey || e.ctrlKey) && e.key === "Enter" && localPrompt.trim() && !isLocalGenerating) {
                            e.preventDefault();
                            onRunLocalPrompt(localPrompt.trim());
                          }
                        }}
                        placeholder={
                          isMultiPhotoMode
                            ? localComposeMode === "refine" && localResultUrl
                              ? "Tweak the current result... e.g. 'Remove both smiles, make expressions intense, fix man's face'"
                              : localCastGrouping === "same_couple"
                                ? "Describe where the two of you should be... e.g. 'Sitting together at a cozy Parisian café at sunset'"
                                : localCastGrouping === "same_person"
                                  ? "Describe any scene or outfit... e.g. 'Editorial portrait in a sunlit loft wearing a charcoal coat'"
                                  : `Describe what ${uniqueGroupedTags[0] || castTags[0]} and ${uniqueGroupedTags[1] || castTags[1]} should do together...`
                            : localResultUrl && chainLocalEdits
                              ? "Describe a follow-up edit... e.g. 'Change the lightsaber to purple' or 'Place me on Tatooine'"
                              : "Describe any edit... e.g. 'Change my jacket to black leather, put me in Paris at golden hour'"
                        }
                        className="w-full rounded-xl border border-white/15 bg-black/50 px-4 py-3 text-sm text-white placeholder-white/40 focus:border-emerald-500 focus:outline-none focus:ring-1 focus:ring-emerald-500 pr-9"
                      />
                      {localPrompt && (
                        <button
                          type="button"
                          onClick={() => setLocalPrompt("")}
                          className="absolute right-3 top-1/2 -translate-y-1/2 text-white/40 hover:text-white cursor-pointer"
                        >
                          <X className="h-4 w-4" />
                        </button>
                      )}
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="submit"
                        disabled={!localPrompt.trim() || isLocalGenerating}
                        className={cn(
                          "inline-flex flex-1 sm:flex-initial items-center justify-center gap-2 rounded-xl px-5 py-3 text-sm font-semibold text-white transition cursor-pointer shadow-lg",
                          localPrompt.trim() && !isLocalGenerating
                            ? isMultiPhotoMode &&
                              (localComposeMode === "cast" || !localResultUrl)
                              ? isMultiAnglePack
                                ? "bg-gradient-to-r from-pink-600 to-indigo-600 hover:from-pink-500 hover:to-indigo-500 shadow-pink-600/25"
                                : "bg-gradient-to-r from-cyan-600 to-indigo-600 hover:from-cyan-500 hover:to-indigo-500 shadow-cyan-600/25"
                              : "bg-emerald-600 hover:bg-emerald-500 shadow-emerald-600/25"
                            : "bg-white/10 text-white/40 cursor-not-allowed",
                        )}
                      >
                        <Sparkles className="h-4 w-4" />
                        {isMultiPhotoMode && localResultUrl && localComposeMode === "refine"
                          ? "Tweak This Result"
                          : isMultiPhotoMode
                            ? localCastGrouping === "same_couple"
                              ? "Generate Couple Scene"
                              : localCastGrouping === "same_person"
                                ? "Generate Multi-Angle"
                                : "Combine Scene"
                            : "Generate Edit"}
                      </button>

                      {localResultUrl && localLastPrompt && !isLocalGenerating && (
                        <button
                          type="button"
                          onClick={onRegenerateLocalEdit}
                          title={`Re-run "${localLastPrompt}" on the same source image with a fresh random seed`}
                          className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3.5 py-3 text-xs font-semibold text-white/85 hover:bg-white/10 hover:text-white transition cursor-pointer"
                        >
                          <Dices className="h-4 w-4 text-indigo-400" />
                          <span className="hidden md:inline">Retry Seed</span>
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Single Context-Aware Prompt Suggestions Row (hides while typing to stay clean) */}
                  {!localPrompt.trim() && (
                    <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                      <span className="text-[10px] text-white/40 uppercase font-semibold tracking-wider">
                        Try:
                      </span>
                      {(isMultiPhotoMode
                        ? buildQuickMultiPhotoIdeas(
                            uniqueGroupedTags,
                            localCastGrouping,
                          )
                        : activeSamplePrompts.length > 0
                          ? activeSamplePrompts
                          : LOCAL_PROMPT_IDEAS.slice(0, 4)
                      ).map((idea) => (
                        <button
                          key={idea}
                          type="button"
                          onClick={() => setLocalPrompt(idea)}
                          className={cn(
                            "rounded-full border px-2.5 py-0.5 text-[10px] transition cursor-pointer truncate max-w-[290px]",
                            isMultiPhotoMode
                              ? "border-cyan-500/25 bg-cyan-500/[0.06] text-cyan-200/85 hover:border-cyan-400/50 hover:bg-cyan-500/15 hover:text-cyan-100"
                              : "border-white/10 bg-white/[0.04] text-white/70 hover:border-emerald-500/40 hover:bg-emerald-500/10 hover:text-emerald-200",
                          )}
                        >
                          {idea}
                        </button>
                      ))}
                    </div>
                  )}

                  {/* Primary Controls Row (Decluttered — advanced options live in Pro Controls) */}
                  <div className="flex flex-wrap items-center gap-x-3.5 gap-y-2 text-[11px] text-white/75 pt-0.5">
                    {/* Resolution */}
                    <div className="flex items-center gap-1">
                      <span className="text-white/45">Size:</span>
                      {[512, 768, 1024].map((res) => (
                        <button
                          key={res}
                          type="button"
                          onClick={() => onLocalResolutionChange(res)}
                          className={cn(
                            "rounded px-2 py-0.5 transition cursor-pointer border",
                            localResolution === res
                              ? "border-indigo-500 bg-indigo-600/30 text-indigo-200"
                              : "border-white/10 bg-white/5 text-white/50 hover:text-white",
                          )}
                        >
                          {res}px
                        </button>
                      ))}
                    </div>

                    {/* Output Aspect Ratio / Framing */}
                    <div className="flex items-center gap-1">
                      <span className="text-white/45">Frame:</span>
                      {LOCAL_ASPECT_RATIO_OPTIONS.map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          title={opt.hint}
                          onClick={() => onLocalAspectRatioChange(opt.id)}
                          className={cn(
                            "rounded px-1.5 py-0.5 transition cursor-pointer border",
                            localAspectRatio === opt.id
                              ? "border-cyan-500 bg-cyan-600/30 text-cyan-100"
                              : "border-white/10 bg-white/5 text-white/50 hover:text-white",
                          )}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>

                    {/* Multi-turn Chaining Toggle (single-photo mode only; multi-photo uses Cast vs Refine switch) */}
                    {localResultUrl && !isMultiPhotoMode && (
                      <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={chainLocalEdits}
                          onChange={(e) =>
                            onChainLocalEditsChange(e.target.checked)
                          }
                          className="accent-emerald-500 rounded"
                        />
                        <span>Continue from latest</span>
                      </label>
                    )}

                    {/* Sound / Desktop Alert Bell */}
                    <button
                      type="button"
                      onClick={() => {
                        const next = !soundAlertsEnabled;
                        onSoundAlertsEnabledChange(next);
                        if (next) void onRequestDesktopNotifications();
                      }}
                      className={cn(
                        "ml-auto inline-flex items-center gap-1 rounded-md px-2 py-0.5 border transition cursor-pointer",
                        soundAlertsEnabled
                          ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
                          : "border-white/10 bg-white/5 text-white/45",
                      )}
                      title="Play chime & notify when GPU render completes"
                    >
                      {soundAlertsEnabled ? (
                        <Bell className="h-3 w-3" />
                      ) : (
                        <BellOff className="h-3 w-3" />
                      )}
                      <span>{soundAlertsEnabled ? "Alerts" : "Muted"}</span>
                    </button>
                  </div>

                  {/* Style Directives Row */}
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[10px] text-white/45 mr-0.5">
                      Style:
                    </span>
                    {LOCAL_STYLE_OPTIONS.map((opt) => (
                      <button
                        key={opt.id || "default"}
                        type="button"
                        onClick={() => onLocalStyleModeChange(opt.id)}
                        className={cn(
                          "rounded-full px-2.5 py-0.5 text-[10px] font-medium transition cursor-pointer border",
                          localStyleMode === opt.id
                            ? "border-indigo-500 bg-indigo-600/30 text-indigo-100"
                            : "border-white/10 bg-white/[0.03] text-white/55 hover:text-white hover:bg-white/10",
                        )}
                      >
                        {opt.label}
                      </button>
                    ))}

                    <button
                      type="button"
                      onClick={() => setShowProControls((v) => !v)}
                      className={cn(
                        "ml-auto inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-medium transition cursor-pointer border",
                        showProControls || activeProCount > 0
                          ? "border-indigo-500/40 bg-indigo-500/15 text-indigo-200"
                          : "border-white/10 bg-white/[0.03] text-white/60 hover:text-white",
                      )}
                    >
                      <SlidersHorizontal className="h-3 w-3" />
                      Pro Controls
                      {activeProCount > 0 && (
                        <span className="rounded-full bg-indigo-500/40 px-1.5 text-[9px] text-white">
                          {activeProCount}
                        </span>
                      )}
                      {showProControls ? (
                        <ChevronUp className="h-3 w-3" />
                      ) : (
                        <ChevronDown className="h-3 w-3" />
                      )}
                    </button>
                  </div>

                  {/* Collapsible Pro Controls: Strength, Seed Lock, Negative Prompt, Auto-Mask, Custom LoRA */}
                  {showProControls && (
                    <div className="rounded-xl border border-white/10 bg-black/35 p-3.5 space-y-3.5">
                      {/* Edit Strength Slider (Qwen 2.1 Base & Turbo) */}
                      {qwenLocalSelected && (
                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between text-[11px]">
                            <span className="font-medium text-white/80">
                              Edit Strength (Subtle Touch-up ↔ Full Reimagine)
                            </span>
                            <div className="flex items-center gap-1.5">
                              {[
                                { label: "Subtle", val: 0.55 },
                                { label: "Balanced", val: 0.8 },
                                { label: "Full", val: 1.0 },
                              ].map((p) => (
                                <button
                                  key={p.label}
                                  type="button"
                                  onClick={() => onLocalStrengthChange(p.val)}
                                  className={cn(
                                    "rounded px-1.5 py-0.5 text-[10px] border cursor-pointer",
                                    Math.abs(localStrength - p.val) < 0.03
                                      ? "border-emerald-500 bg-emerald-500/20 text-emerald-200"
                                      : "border-white/10 bg-white/5 text-white/55 hover:text-white",
                                  )}
                                >
                                  {p.label}
                                </button>
                              ))}
                              <span className="w-9 text-right font-mono text-emerald-300">
                                {localStrength.toFixed(2)}
                              </span>
                            </div>
                          </div>
                          <input
                            type="range"
                            min={0.15}
                            max={1.0}
                            step={0.05}
                            value={localStrength}
                            onChange={(e) =>
                              onLocalStrengthChange(Number(e.target.value))
                            }
                            className="w-full accent-emerald-500 cursor-pointer"
                          />
                        </div>
                      )}

                      {/* Seed Lock + Custom Seed */}
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div className="space-y-1">
                          <label className="text-[11px] font-medium text-white/75 flex items-center justify-between">
                            <span>Seed Control</span>
                            {localLastSeed && (
                              <button
                                type="button"
                                onClick={() => {
                                  const nextLock = !localSeedLocked;
                                  onLocalSeedLockedChange(nextLock);
                                  if (nextLock) {
                                    onLocalSeedChange(String(localLastSeed));
                                  }
                                }}
                                className={cn(
                                  "inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] cursor-pointer",
                                  localSeedLocked
                                    ? "bg-amber-500/20 text-amber-300 border border-amber-500/40"
                                    : "bg-white/5 text-white/55 hover:text-white",
                                )}
                              >
                                {localSeedLocked ? (
                                  <Lock className="h-2.5 w-2.5" />
                                ) : (
                                  <Unlock className="h-2.5 w-2.5" />
                                )}
                                {localSeedLocked
                                  ? `Locked #${localLastSeed}`
                                  : `Lock Last #${localLastSeed}`}
                              </button>
                            )}
                          </label>
                          <div className="flex items-center gap-1.5">
                            <input
                              type="text"
                              inputMode="numeric"
                              value={localSeed}
                              onChange={(e) => {
                                onLocalSeedLockedChange(false);
                                onLocalSeedChange(
                                  e.target.value.replace(/[^\d]/g, ""),
                                );
                              }}
                              placeholder="Random every run (or enter seed #)"
                              className="flex-1 rounded-lg border border-white/10 bg-black/50 px-2.5 py-1.5 text-xs text-white placeholder-white/35 focus:border-indigo-500 focus:outline-none font-mono"
                            />
                            {localSeed && (
                              <button
                                type="button"
                                onClick={() => {
                                  onLocalSeedLockedChange(false);
                                  onLocalSeedChange("");
                                }}
                                title="Reset to random seed"
                                className="rounded-lg border border-white/10 bg-white/5 p-1.5 text-white/60 hover:text-white cursor-pointer"
                              >
                                <Dices className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </div>
                        </div>

                        {/* Custom LoRA Adapter */}
                        <div className="space-y-1">
                          <label className="text-[11px] font-medium text-white/75 flex items-center justify-between">
                            <span>Custom LoRA (optional)</span>
                            <span className="font-mono text-[10px] text-white/50">
                              Scale: {localLoraScale.toFixed(1)}
                            </span>
                          </label>
                          <div className="flex items-center gap-1.5">
                            <input
                              type="text"
                              value={localLoraPath}
                              onChange={(e) =>
                                onLocalLoraPathChange(e.target.value)
                              }
                              placeholder="Local .safetensors path or HF repo"
                              className="flex-1 rounded-lg border border-white/10 bg-black/50 px-2.5 py-1.5 text-xs text-white placeholder-white/35 focus:border-indigo-500 focus:outline-none"
                            />
                            <input
                              type="range"
                              min={0.2}
                              max={1.5}
                              step={0.1}
                              value={localLoraScale}
                              onChange={(e) =>
                                onLocalLoraScaleChange(Number(e.target.value))
                              }
                              className="w-16 accent-indigo-500 cursor-pointer"
                            />
                          </div>
                        </div>
                      </div>

                      {/* Negative Prompt */}
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between">
                          <span className="text-[11px] font-medium text-white/75">
                            Negative Prompt{" "}
                            <span className="text-[10px] text-white/40 font-normal">
                              (Active on Qwen 2.1 Base — auto anti-plastic preset used if blank; ignored by distilled FLUX &amp; Turbo)
                            </span>
                          </span>
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() =>
                                onLocalNegativePromptChange(
                                  QUICK_NEGATIVE_PRESETS[0],
                                )
                              }
                              className="rounded border border-white/10 bg-white/5 px-2 py-0.5 text-[10px] text-white/60 hover:text-white cursor-pointer"
                            >
                              + Anti-Glitch Preset
                            </button>
                          </div>
                        </div>
                        <input
                          type="text"
                          value={localNegativePrompt}
                          onChange={(e) =>
                            onLocalNegativePromptChange(e.target.value)
                          }
                          placeholder="e.g. 'extra fingers, distorted hands, blurry face, plastic skin, watermark'"
                          className="w-full rounded-lg border border-white/10 bg-black/50 px-3 py-1.5 text-xs text-white placeholder-white/35 focus:border-indigo-500 focus:outline-none"
                        />
                      </div>

                      {/* Qwen 2.1 Quality & Verification Toggles */}
                      {qwenLocalSelected && (
                        <div className="flex flex-wrap items-center gap-4 rounded-lg border border-white/10 bg-white/[0.03] px-3 py-2 text-[11px] text-white/80">
                          <label
                            className="inline-flex items-center gap-1.5 cursor-pointer select-none"
                            title="Rewrites short prompts into richer studio photography instructions"
                          >
                            <input
                              type="checkbox"
                              checked={localEnhancePrompt}
                              onChange={(e) =>
                                onLocalEnhancePromptChange(e.target.checked)
                              }
                              className="accent-indigo-500 rounded"
                            />
                            <span>
                              Auto-Enhance Prompt{" "}
                              {isMultiPhotoMode && (
                                <span className="text-[10px] text-white/40">
                                  (auto-off for multi-photo)
                                </span>
                              )}
                            </span>
                          </label>
                          <label
                            className="inline-flex items-center gap-1.5 cursor-pointer select-none"
                            title="Runs an extra vision check after generation to verify accuracy (adds ~20s)"
                          >
                            <input
                              type="checkbox"
                              checked={localVerify}
                              onChange={(e) =>
                                onLocalVerifyChange(e.target.checked)
                              }
                              className="accent-indigo-500 rounded"
                            />
                            <span>AI Self-Verify</span>
                          </label>
                        </div>
                      )}

                      {/* Qwen Text Auto-Mask Input (when Brush Mask is not set) */}
                      {qwenLocalSelected && !localMaskDataUrl && (
                        <div className="flex flex-col sm:flex-row sm:items-center gap-2 rounded-lg bg-indigo-500/10 border border-indigo-500/20 px-3 py-2">
                          <span className="text-[11px] font-medium text-indigo-300 shrink-0">
                            🎯 Text Auto-Mask:
                          </span>
                          <input
                            type="text"
                            value={localAutoMask}
                            onChange={(e) =>
                              onLocalAutoMaskChange(e.target.value)
                            }
                            placeholder="e.g. 'the shirt' or 'the background' — repaints ONLY this object"
                            className="flex-1 bg-transparent text-xs text-white placeholder-white/40 focus:outline-none"
                          />
                        </div>
                      )}
                    </div>
                  )}
                </form>
              )
            ) : !publicId ? (
              /* Local-only uploaded image can be promoted to Cloud Photoshop in 1 click */
              <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-white/75">
                <span>
                  This photo stayed <strong className="text-emerald-300">100% private on your Mac</strong>. Upload it to Cloudinary if you&apos;d like to run Cloud Photoshop layers on it.
                </span>
                <div className="flex items-center gap-2">
                  {onPromoteLocalToCloud && (
                    <button
                      type="button"
                      disabled={promotingToCloud}
                      onClick={() => void onPromoteLocalToCloud()}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 px-3.5 py-1.5 text-xs font-semibold text-white transition cursor-pointer disabled:opacity-60"
                    >
                      {promotingToCloud ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Zap className="h-3.5 w-3.5" />
                      )}
                      {promotingToCloud ? "Uploading..." : "Upload to Cloud Tools"}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => onEngineChange("local")}
                    className="rounded-lg border border-emerald-500/30 bg-emerald-500/15 hover:bg-emerald-500/25 px-3.5 py-1.5 text-xs font-semibold text-emerald-200 transition cursor-pointer"
                  >
                    Back to Local AI
                  </button>
                </div>
              </div>
            ) : (
              /* === CLOUD PHOTOSHOP TOOL BAR (7 GENERATIVE TOOLS) === */
              <div className="space-y-4">
                {/* Tool Mode Tabs */}
                <div className="flex flex-wrap items-center gap-1.5">
                  {(
                    [
                      { id: "smart", label: "Smart Prompt", icon: Sparkles },
                      { id: "replace", label: "Replace", icon: Replace },
                      { id: "remove", label: "Magic Eraser", icon: Eraser },
                      { id: "recolor", label: "Recolor", icon: Palette },
                      { id: "backdrop", label: "Backdrop", icon: ImageIcon },
                      { id: "expand", label: "Magic Expand", icon: Expand },
                      { id: "fixes", label: "Cutout & Fix", icon: Scissors },
                    ] as const
                  ).map((tool) => {
                    const Icon = tool.icon;
                    return (
                      <button
                        key={tool.id}
                        type="button"
                        onClick={() => setCloudTool(tool.id)}
                        className={cn(
                          "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition cursor-pointer border",
                          cloudTool === tool.id
                            ? "border-indigo-500 bg-indigo-600 text-white shadow-sm shadow-indigo-600/30"
                            : "border-white/10 bg-white/[0.03] text-white/65 hover:bg-white/10 hover:text-white",
                        )}
                      >
                        <Icon className="h-3.5 w-3.5" />
                        {tool.label}
                      </button>
                    );
                  })}
                </div>

                {/* Active Tool Input Area */}
                {cloudTool === "smart" && (
                  <form
                    onSubmit={handleSmartCloudSubmit}
                    className="space-y-2.5"
                  >
                    <div className="flex flex-col sm:flex-row gap-2.5">
                      <input
                        type="text"
                        value={smartPrompt}
                        onChange={(e) => setSmartPrompt(e.target.value)}
                        placeholder="Type anything... e.g. 'remove the person behind me, replace shirt with black leather jacket, and put me in Tokyo'"
                        className="flex-1 rounded-xl border border-white/15 bg-black/50 px-4 py-3 text-sm text-white placeholder-white/40 focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
                      />
                      <button
                        type="submit"
                        disabled={!smartPrompt.trim() || parsingSmart}
                        className={cn(
                          "inline-flex items-center justify-center gap-2 rounded-xl px-5 py-3 text-sm font-semibold text-white transition cursor-pointer shrink-0",
                          smartPrompt.trim() && !parsingSmart
                            ? "bg-indigo-600 hover:bg-indigo-500 shadow-lg shadow-indigo-600/25"
                            : "bg-white/10 text-white/40 cursor-not-allowed",
                        )}
                      >
                        {parsingSmart ? (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        ) : (
                          <Wand2 className="h-4 w-4" />
                        )}
                        Add Edit Layer
                      </button>
                    </div>
                    <p className="text-[11px] text-white/45">
                      Supports chained natural commands (erase, replace, recolor, expand,
                      cutout, backdrop)
                      {localHealth?.ollama?.connected
                        ? " · Enhanced by local Ollama"
                        : ""}
                      .
                    </p>

                    {isCreativeScenePrompt(smartPrompt) && (
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 text-xs text-emerald-200">
                        <div className="flex items-center gap-2">
                          <Cpu className="h-4 w-4 shrink-0 text-emerald-400" />
                          <span>
                            💡 Creative fantasy transformation detected. For best results (robes, lightsabers, full-scene art), use <strong>Local Mac AI (Unlimited)</strong>.
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            onEngineChange("local");
                            setLocalPrompt(smartPrompt);
                          }}
                          className="shrink-0 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500 transition cursor-pointer"
                        >
                          Switch to Local AI
                        </button>
                      </div>
                    )}
                  </form>
                )}

                {cloudTool === "replace" && (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (!replaceFrom.trim() || !replaceTo.trim()) return;
                      onAddLayer({
                        type: "replace",
                        label: `Replace ${replaceFrom.trim()} → ${replaceTo.trim().slice(0, 26)}`,
                        from: replaceFrom.trim(),
                        to: replaceTo.trim(),
                      });
                      setReplaceFrom("");
                      setReplaceTo("");
                    }}
                    className="grid grid-cols-1 sm:grid-cols-12 gap-2.5"
                  >
                    <input
                      type="text"
                      value={replaceFrom}
                      onChange={(e) => setReplaceFrom(e.target.value)}
                      placeholder="Object to replace (e.g. shirt, mug, sofa)"
                      className="sm:col-span-4 rounded-xl border border-white/15 bg-black/50 px-3.5 py-2.5 text-sm text-white placeholder-white/40 focus:border-indigo-500 focus:outline-none"
                    />
                    <input
                      type="text"
                      value={replaceTo}
                      onChange={(e) => setReplaceTo(e.target.value)}
                      placeholder="Replace with (e.g. tailored navy wool blazer)"
                      className="sm:col-span-5 rounded-xl border border-white/15 bg-black/50 px-3.5 py-2.5 text-sm text-white placeholder-white/40 focus:border-indigo-500 focus:outline-none"
                    />
                    <button
                      type="submit"
                      disabled={!replaceFrom.trim() || !replaceTo.trim()}
                      className="sm:col-span-3 rounded-xl bg-indigo-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-indigo-500 disabled:opacity-40 cursor-pointer transition"
                    >
                      Apply Replace
                    </button>
                  </form>
                )}

                {cloudTool === "remove" && (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (!removeTarget.trim()) return;
                      onAddLayer({
                        type: "remove",
                        label: `Erase: ${removeTarget.trim()}`,
                        prompt: removeTarget.trim(),
                      });
                      setRemoveTarget("");
                    }}
                    className="flex flex-col sm:flex-row gap-2.5"
                  >
                    <input
                      type="text"
                      value={removeTarget}
                      onChange={(e) => setRemoveTarget(e.target.value)}
                      placeholder="What should Magic Eraser remove? (e.g. person on left, power lines, logo)"
                      className="flex-1 rounded-xl border border-white/15 bg-black/50 px-4 py-2.5 text-sm text-white placeholder-white/40 focus:border-indigo-500 focus:outline-none"
                    />
                    <button
                      type="submit"
                      disabled={!removeTarget.trim()}
                      className="rounded-xl bg-indigo-600 px-5 py-2.5 text-xs font-semibold text-white hover:bg-indigo-500 disabled:opacity-40 cursor-pointer transition shrink-0"
                    >
                      Erase Object (~0.05 cr)
                    </button>
                  </form>
                )}

                {cloudTool === "recolor" && (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (!recolorTarget.trim() || !recolorColor.trim()) return;
                      onAddLayer({
                        type: "recolor",
                        label: `Recolor ${recolorTarget.trim()} → ${recolorColor.trim()}`,
                        target: recolorTarget.trim(),
                        color: recolorColor.trim(),
                      });
                      setRecolorTarget("");
                    }}
                    className="space-y-3"
                  >
                    <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
                      <input
                        type="text"
                        value={recolorTarget}
                        onChange={(e) => setRecolorTarget(e.target.value)}
                        placeholder="Object to recolor (e.g. jacket, sneaker, bicycle, hair)"
                        className="sm:col-span-6 rounded-xl border border-white/15 bg-black/50 px-3.5 py-2.5 text-sm text-white placeholder-white/40 focus:border-indigo-500 focus:outline-none"
                      />
                      <input
                        type="text"
                        value={recolorColor}
                        onChange={(e) => setRecolorColor(e.target.value)}
                        placeholder="Color or hex (e.g. emerald)"
                        className="sm:col-span-3 rounded-xl border border-white/15 bg-black/50 px-3.5 py-2.5 text-sm text-white placeholder-white/40 focus:border-indigo-500 focus:outline-none"
                      />
                      <button
                        type="submit"
                        disabled={!recolorTarget.trim() || !recolorColor.trim()}
                        className="sm:col-span-3 rounded-xl bg-indigo-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-indigo-500 disabled:opacity-40 cursor-pointer transition"
                      >
                        Apply Color
                      </button>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {QUICK_COLOR_SWATCHES.map((sw) => (
                        <button
                          key={sw.name}
                          type="button"
                          onClick={() => setRecolorColor(sw.value)}
                          className={cn(
                            "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] transition cursor-pointer",
                            recolorColor === sw.value
                              ? "border-indigo-400 bg-indigo-500/20 text-white"
                              : "border-white/10 bg-white/[0.03] text-white/65 hover:text-white",
                          )}
                        >
                          <span
                            className="h-2.5 w-2.5 rounded-full border border-white/25"
                            style={{ backgroundColor: sw.hex }}
                          />
                          {sw.name}
                        </button>
                      ))}
                    </div>
                  </form>
                )}

                {cloudTool === "backdrop" && (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (!backdropPrompt.trim()) return;
                      onAddLayer({
                        type: "background_replace",
                        label: `Backdrop: ${backdropPrompt.trim().slice(0, 34)}`,
                        prompt: backdropPrompt.trim(),
                      });
                      setBackdropPrompt("");
                    }}
                    className="flex flex-col sm:flex-row gap-2.5"
                  >
                    <input
                      type="text"
                      value={backdropPrompt}
                      onChange={(e) => setBackdropPrompt(e.target.value)}
                      placeholder="Describe any scene... e.g. 'sunlit minimalist penthouse overlooking Manhattan at dusk'"
                      className="flex-1 rounded-xl border border-white/15 bg-black/50 px-4 py-2.5 text-sm text-white placeholder-white/40 focus:border-indigo-500 focus:outline-none"
                    />
                    <button
                      type="submit"
                      disabled={!backdropPrompt.trim()}
                      className="rounded-xl bg-indigo-600 px-5 py-2.5 text-xs font-semibold text-white hover:bg-indigo-500 disabled:opacity-40 cursor-pointer transition shrink-0"
                    >
                      Swap Background
                    </button>
                  </form>
                )}

                {cloudTool === "expand" && (
                  <div className="space-y-2">
                    <p className="text-xs text-white/60">
                      AI Generative Fill invents missing pixels beyond the borders to
                      expand your photo:
                    </p>
                    <div className="flex flex-wrap gap-2">
                      {(
                        [
                          { ratio: "16:9", label: "16:9 Widescreen" },
                          { ratio: "9:16", label: "9:16 Story / Reel" },
                          { ratio: "4:5", label: "4:5 Portrait" },
                          { ratio: "1:1", label: "1:1 Square" },
                          { ratio: "3:2", label: "3:2 Landscape" },
                        ] as const
                      ).map((opt) => (
                        <button
                          key={opt.ratio}
                          type="button"
                          onClick={() =>
                            onAddLayer({
                              type: "expand",
                              label: `Magic Expand → ${opt.ratio}`,
                              aspectRatio: opt.ratio,
                            })
                          }
                          className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-3.5 py-2 text-xs font-medium text-white hover:bg-indigo-600 hover:border-indigo-500 transition cursor-pointer"
                        >
                          <Expand className="h-3.5 w-3.5" />
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {cloudTool === "fixes" && (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    <button
                      type="button"
                      onClick={() =>
                        onAddLayer({
                          type: "cutout",
                          label: "Transparent PNG Cutout",
                        })
                      }
                      className="flex flex-col items-start gap-1 rounded-xl border border-white/10 bg-white/5 p-3 text-left hover:border-indigo-500/50 hover:bg-indigo-500/10 transition cursor-pointer"
                    >
                      <span className="text-xs font-semibold text-white">
                        ✂️ Transparent Cutout
                      </span>
                      <span className="text-[11px] text-white/50">
                        Remove background cleanly
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        onAddLayer({
                          type: "restore",
                          label: "AI Restore & Sharpen",
                        })
                      }
                      className="flex flex-col items-start gap-1 rounded-xl border border-white/10 bg-white/5 p-3 text-left hover:border-indigo-500/50 hover:bg-indigo-500/10 transition cursor-pointer"
                    >
                      <span className="text-xs font-semibold text-white">
                        ✨ AI Photo Restore
                      </span>
                      <span className="text-[11px] text-white/50">
                        Fix blurry or compressed photos
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        onAddLayer({
                          type: "upscale",
                          label: "AI Super Upscale",
                        })
                      }
                      className="flex flex-col items-start gap-1 rounded-xl border border-white/10 bg-white/5 p-3 text-left hover:border-indigo-500/50 hover:bg-indigo-500/10 transition cursor-pointer"
                    >
                      <span className="text-xs font-semibold text-white">
                        🔍 AI Super Upscale
                      </span>
                      <span className="text-[11px] text-white/50">
                        Boost resolution &amp; fine detail
                      </span>
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* VERSION HISTORY FILMSTRIP */}
          {history.length > 0 && (
            <div className="glass-card border border-white/10 p-4">
              <div className="mb-3 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Sparkles className="h-4 w-4 text-indigo-400" />
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-white/80">
                    Edit History ({history.length})
                  </h3>
                </div>
                <span className="text-[11px] text-white/45">
                  Click any version to restore or branch from it
                </span>
              </div>

              <div className="flex gap-3 overflow-x-auto pb-1">
                {history.map((item) => {
                  const isActive = activeResultUrl === item.url;
                  return (
                    <div
                      key={item.id}
                      onClick={() => onRestoreHistory(item)}
                      className={cn(
                        "group relative w-28 sm:w-32 shrink-0 cursor-pointer overflow-hidden rounded-xl border transition",
                        isActive
                          ? "border-indigo-500 ring-2 ring-indigo-500/40"
                          : "border-white/10 hover:border-white/30",
                      )}
                    >
                      <div className="relative aspect-square bg-black/50">
                        <img
                          src={item.url}
                          alt={item.label}
                          className="h-full w-full object-cover"
                          loading="lazy"
                        />
                        <span className="absolute top-1.5 left-1.5 rounded bg-black/70 px-1.5 py-0.5 text-[9px] font-semibold text-white">
                          {item.engine === "cloud_ai"
                            ? item.cloudAiModel && isCloudflareModel(item.cloudAiModel)
                              ? `☁️ ${formatCloudModelLabel(item.cloudAiModel)}`
                              : "🍌 Nano Banana"
                            : item.engine === "local"
                              ? "♾️ Local"
                              : "⚡ Layers"}
                        </span>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onRemoveHistory(item.id);
                          }}
                          className="absolute top-1.5 right-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-black/70 text-white/70 opacity-0 group-hover:opacity-100 hover:bg-red-500 hover:text-white transition"
                        >
                          <Trash2 className="h-2.5 w-2.5" />
                        </button>
                      </div>
                      <div className="bg-black/60 px-2 py-1.5">
                        <p className="truncate text-[10px] font-medium text-white/90">
                          {item.label}
                        </p>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* RIGHT INSPECTOR SIDEBAR (4 COLS) */}
        <aside className="lg:col-span-4 space-y-4">
          {/* Inspector Tabs */}
          <div className="grid grid-cols-3 gap-1 rounded-xl border border-white/10 bg-white/[0.04] p-1">
            <button
              type="button"
              onClick={() => setInspectorTab("layers")}
              className={cn(
                "inline-flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-semibold transition cursor-pointer",
                inspectorTab === "layers"
                  ? "bg-indigo-600 text-white"
                  : "text-white/60 hover:text-white",
              )}
            >
              <Layers className="h-3.5 w-3.5" />
              {engine === "cloud" ? "Layers" : "Tools"}
            </button>
            <button
              type="button"
              onClick={() => setInspectorTab("color")}
              className={cn(
                "inline-flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-semibold transition cursor-pointer",
                inspectorTab === "color"
                  ? "bg-indigo-600 text-white"
                  : "text-white/60 hover:text-white",
              )}
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
              Color
            </button>
            <button
              type="button"
              onClick={() => setInspectorTab("export")}
              className={cn(
                "inline-flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-semibold transition cursor-pointer",
                inspectorTab === "export"
                  ? "bg-indigo-600 text-white"
                  : "text-white/60 hover:text-white",
              )}
            >
              <Download className="h-3.5 w-3.5" />
              Export
            </button>
          </div>

          {/* TAB 1: LAYERS & CURATED PRESETS */}
          {inspectorTab === "layers" && (
            <div className="space-y-4">
              {/* Active Layer Stack (Cloud Layers Mode) vs Cloud AI / Local AI Session Card */}
              {engine === "cloud_ai" ? (
                <div className="glass-card border border-violet-500/25 bg-violet-500/[0.05] p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-violet-200 flex items-center gap-1.5">
                      <Cloud className="h-3.5 w-3.5 text-violet-400" />
                      Cloud AI Session
                    </span>
                    <span className="text-[10px] text-white/60">
                      {formatCloudModelLabel(cloudAiModel)}
                    </span>
                  </div>
                  <p className="text-xs text-white/65">
                    {localLastPrompt
                      ? `Last scene: "${localLastPrompt}"`
                      : isSelectedCfModel
                        ? "Free Cloudflare Workers AI (10,000 Neurons/day, no card) running FLUX.2 32B & 9B multi-reference editing."
                        : "Powered by Gemini Nano Banana for realistic multi-photo scenes, natural anatomy, and sharp facial likeness."}
                  </p>
                  <div className="flex items-center justify-between rounded-lg bg-black/35 border border-white/10 px-2.5 py-1.5 text-[11px]">
                    <span className="text-white/55">Route</span>
                    <span className="font-medium text-violet-200 truncate max-w-[175px]">
                      {cloudAiLastProvider
                        ? formatCloudProviderLabel(cloudAiLastProvider)
                        : activeCloudProviderLabel}
                    </span>
                  </div>

                  {!isMultiPhotoMode && (
                    <button
                      type="button"
                      disabled={isCloudAiGenerating}
                      onClick={() => refFileInputRef.current?.click()}
                      className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg border border-cyan-500/30 bg-cyan-500/10 px-3 py-2 text-[11px] font-medium text-cyan-200 hover:bg-cyan-500/20 transition cursor-pointer disabled:opacity-40"
                    >
                      <Users className="h-3.5 w-3.5 text-cyan-300" />
                      + Combine With Another Photo
                    </button>
                  )}

                  {localConnected && (
                    <div className="grid grid-cols-2 gap-2 pt-0.5">
                      <button
                        type="button"
                        disabled={isAnyGenerativeRunning}
                        onClick={() => onRunLocalUpscale("2x")}
                        className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-white/10 bg-black/35 px-2.5 py-2 text-[11px] font-medium text-white/80 hover:border-amber-500/40 hover:bg-amber-500/10 transition cursor-pointer disabled:opacity-40"
                        title="Upscale the current result 2× locally on your Apple Silicon Mac ($0)"
                      >
                        <ZoomIn className="h-3.5 w-3.5 text-amber-400" />
                        2× Local Upscale
                      </button>
                      <button
                        type="button"
                        onClick={onOpenGallery}
                        className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-emerald-500/25 bg-emerald-500/10 px-2.5 py-2 text-[11px] font-medium text-emerald-200 hover:bg-emerald-500/20 transition cursor-pointer"
                      >
                        <Images className="h-3.5 w-3.5 text-emerald-400" />
                        Library ({galleryCount})
                      </button>
                    </div>
                  )}
                </div>
              ) : engine === "cloud" ? (
                <div className="glass-card border border-white/10 bg-white/[0.03] p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <Layers className="h-4 w-4 text-indigo-400" />
                      <h3 className="text-xs font-semibold uppercase tracking-wider text-white/90">
                        Active Edit Layers ({layers.length})
                      </h3>
                    </div>
                    {layers.length > 0 && (
                      <button
                        type="button"
                        onClick={onClearLayers}
                        className="inline-flex items-center gap-1 text-[11px] text-white/50 hover:text-red-300 transition cursor-pointer"
                      >
                        <RotateCcw className="h-3 w-3" />
                        Clear
                      </button>
                    )}
                  </div>

                  {layers.length === 0 ? (
                    <p className="rounded-lg bg-black/30 px-3 py-3 text-xs text-white/45 text-center border border-dashed border-white/10">
                      No Cloud edit layers yet. Use the prompt bar or click a preset
                      below to stack non-destructive edits.
                    </p>
                  ) : (
                    <div className="space-y-1.5">
                      {layers.filter((l) => l.enabled).length > 3 && (
                        <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-2.5 text-[11px] text-amber-200">
                          <p className="font-semibold text-amber-300">
                            ⚠️ Heavy layer stack ({layers.filter((l) => l.enabled).length} active)
                          </p>
                          <p className="mt-0.5 text-white/70">
                            Cloudinary can stall when chaining &gt;3 generative layers. The engine will safely execute the 3 most recent active layers.
                          </p>
                        </div>
                      )}
                      {layers.map((layer) => (
                        <div
                          key={layer.id}
                          className={cn(
                            "flex items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs transition",
                            layer.enabled
                              ? "border-indigo-500/30 bg-indigo-500/10 text-white"
                              : "border-white/5 bg-black/20 text-white/40 line-through",
                          )}
                        >
                          <span className="truncate font-medium">
                            {layer.label}
                          </span>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => onToggleLayer(layer.id)}
                              title={layer.enabled ? "Hide layer" : "Show layer"}
                              className="rounded p-1 hover:bg-white/10 cursor-pointer"
                            >
                              {layer.enabled ? (
                                <Eye className="h-3.5 w-3.5 text-indigo-300" />
                              ) : (
                                <EyeOff className="h-3.5 w-3.5 text-white/40" />
                              )}
                            </button>
                            <button
                              type="button"
                              onClick={() => onRemoveLayer(layer.id)}
                              title="Remove layer"
                              className="rounded p-1 hover:bg-red-500/20 hover:text-red-300 cursor-pointer"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>
                      ))}

                      <div className="flex items-center justify-between pt-1 text-[10px] text-white/45">
                        <span>Est. free Cloudinary cost:</span>
                        <span className="font-mono text-indigo-300">
                          ~{estimatedCredits} / 25 monthly credits
                        </span>
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                /* Local AI Session Summary Card + Zero-Credit Local Tools */
                <div className="glass-card border border-emerald-500/20 bg-emerald-500/[0.04] p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-emerald-300 flex items-center gap-1.5">
                      <Cpu className="h-3.5 w-3.5" />
                      Local MLX Session
                    </span>
                    <span className="text-[10px] text-white/50">
                      {LOCAL_MODEL_LABELS[localModel]}
                    </span>
                  </div>
                  <p className="text-xs text-white/65">
                    {localLastPrompt
                      ? `Last edit: "${localLastPrompt}"`
                      : "Enter any natural-language prompt below the canvas or click a 1-click preset."}
                  </p>

                  {localLastSeed && (
                    <div className="flex items-center justify-between rounded-lg bg-black/35 border border-white/10 px-2.5 py-1.5 text-[11px]">
                      <span className="font-mono text-white/65">
                        Seed #{localLastSeed}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          const nextLock = !localSeedLocked;
                          onLocalSeedLockedChange(nextLock);
                          onLocalSeedChange(nextLock ? String(localLastSeed) : "");
                        }}
                        className={cn(
                          "inline-flex items-center gap-1 rounded px-2 py-0.5 text-[10px] font-medium cursor-pointer",
                          localSeedLocked
                            ? "bg-amber-500/20 text-amber-300"
                            : "bg-white/10 text-white/75 hover:text-white",
                        )}
                      >
                        {localSeedLocked ? (
                          <Lock className="h-3 w-3" />
                        ) : (
                          <Unlock className="h-3 w-3" />
                        )}
                        {localSeedLocked ? "Locked" : "Lock Seed"}
                      </button>
                    </div>
                  )}

                  {/* Quick Local-Only Actions (Zero Cloudinary Credits) */}
                  <div className="grid grid-cols-2 gap-2 pt-1">
                    <button
                      type="button"
                      disabled={isLocalGenerating || !localConnected}
                      onClick={() => onRunLocalUpscale("2x")}
                      className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-white/10 bg-black/35 px-2.5 py-2 text-[11px] font-medium text-white/80 hover:border-amber-500/40 hover:bg-amber-500/10 transition cursor-pointer disabled:opacity-40"
                    >
                      <ZoomIn className="h-3.5 w-3.5 text-amber-400" />
                      2× Upscale
                    </button>
                    <button
                      type="button"
                      disabled={isLocalGenerating || !localConnected}
                      onClick={onRunLocalCutout}
                      className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-white/10 bg-black/35 px-2.5 py-2 text-[11px] font-medium text-white/80 hover:border-pink-500/40 hover:bg-pink-500/10 transition cursor-pointer disabled:opacity-40"
                    >
                      <Scissors className="h-3.5 w-3.5 text-pink-400" />
                      PNG Cutout
                    </button>
                  </div>

                  {!isMultiPhotoMode && (
                    <button
                      type="button"
                      disabled={isLocalGenerating || !localConnected}
                      onClick={() => refFileInputRef.current?.click()}
                      className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg border border-cyan-500/30 bg-cyan-500/10 px-3 py-2 text-[11px] font-medium text-cyan-200 hover:bg-cyan-500/20 transition cursor-pointer disabled:opacity-40"
                    >
                      <Users className="h-3.5 w-3.5 text-cyan-300" />
                      + Combine With Another Photo
                    </button>
                  )}

                  {localConnected && (
                    <button
                      type="button"
                      onClick={onOpenGallery}
                      className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg border border-emerald-500/25 bg-emerald-500/10 px-3 py-2 text-[11px] font-medium text-emerald-200 hover:bg-emerald-500/20 transition cursor-pointer"
                    >
                      <Images className="h-3.5 w-3.5 text-emerald-400" />
                      Open Saved Mac Library ({galleryCount})
                    </button>
                  )}
                </div>
              )}

              {/* Dedicated Multi-Photo Scene Presets (when 2+ photos are loaded in Cloud AI or Local AI) */}
              {isGenerativeEngine && isMultiPhotoMode && (
                <div
                  className={cn(
                    "glass-card border p-4 space-y-3",
                    isMultiAnglePack
                      ? "border-pink-500/30 bg-pink-500/[0.04]"
                      : "border-cyan-500/30 bg-cyan-500/[0.04]",
                  )}
                >
                  <div className="flex items-center justify-between gap-2">
                    <h3
                      className={cn(
                        "text-xs font-semibold uppercase tracking-wider flex items-center gap-1.5",
                        isMultiAnglePack ? "text-pink-200" : "text-cyan-200",
                      )}
                    >
                      <Users
                        className={cn(
                          "h-3.5 w-3.5",
                          isMultiAnglePack ? "text-pink-400" : "text-cyan-400",
                        )}
                      />
                      {localCastGrouping === "same_couple"
                        ? "1-Click Couple Scenes"
                        : localCastGrouping === "same_person"
                          ? "1-Click Multi-Angle Scenes"
                          : "1-Click Duo & Multi-Photo Scenes"}
                    </h3>
                    <span
                      className={cn(
                        "rounded px-1.5 py-0.5 text-[9px] font-semibold",
                        isMultiAnglePack
                          ? "bg-pink-500/20 text-pink-200"
                          : "bg-cyan-500/20 text-cyan-200",
                      )}
                    >
                      {1 + localReferenceImages.length}{" "}
                      {isMultiAnglePack ? "angles" : "photos"}
                    </span>
                  </div>
                  <div className="space-y-2 max-h-[340px] overflow-y-auto pr-1">
                    {activeMultiPhotoPresets.map((preset) => (
                      <button
                        key={preset.id}
                        type="button"
                        disabled={
                          isAnyGenerativeRunning ||
                          (engine === "local" && !localConnected)
                        }
                        onClick={() => {
                          const builtPrompt = preset.buildPrompt(
                            uniqueGroupedTags,
                            localCastGrouping,
                          );
                          setLocalPrompt(builtPrompt);
                          if (engine === "cloud_ai") {
                            onRunCloudAiPrompt(builtPrompt, {
                              overrideAspectRatio: preset.recommendedAspect,
                              forceComposeCast: true,
                            });
                          } else {
                            onRunLocalPrompt(builtPrompt, {
                              overrideAspectRatio: preset.recommendedAspect,
                              forceComposeCast: true,
                            });
                          }
                        }}
                        className="w-full rounded-xl border border-white/10 bg-black/30 p-3 text-left hover:border-cyan-400/50 hover:bg-cyan-500/10 transition cursor-pointer disabled:opacity-45"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-white">
                            {preset.name}
                          </span>
                          <span className="rounded bg-cyan-500/15 border border-cyan-500/25 px-1.5 py-0.5 text-[9px] font-medium text-cyan-200">
                            {preset.badge} · {preset.recommendedAspect}
                          </span>
                        </div>
                        <p className="mt-1 text-[11px] text-white/55 line-clamp-2">
                          {preset.description}
                        </p>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Curated One-Click Presets */}
              <div className="glass-card border border-white/10 bg-white/[0.03] p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-white/90">
                    1-Click Studio Presets
                  </h3>
                </div>

                {/* Category Filter */}
                <div className="flex flex-wrap gap-1">
                  {(
                    [
                      { id: "all", label: "All" },
                      { id: "headshots", label: "Portraits" },
                      { id: "creative", label: "Creative" },
                      { id: "product", label: "Product" },
                      { id: "fixes", label: "Fixes" },
                    ] as const
                  ).map((cat) => (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => setPresetCategory(cat.id)}
                      className={cn(
                        "rounded-md px-2 py-1 text-[11px] font-medium transition cursor-pointer",
                        presetCategory === cat.id
                          ? "bg-indigo-600/30 text-indigo-200 border border-indigo-500/50"
                          : "bg-white/[0.03] text-white/55 hover:text-white border border-transparent",
                      )}
                    >
                      {cat.label}
                    </button>
                  ))}
                </div>

                <div className="space-y-2 max-h-[380px] overflow-y-auto pr-1">
                  {filteredPresets.map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      disabled={isAnyGenerativeRunning}
                      onClick={() => onApplyPreset(preset)}
                      className="w-full rounded-xl border border-white/10 bg-black/25 p-3 text-left hover:border-indigo-500/50 hover:bg-indigo-500/10 transition cursor-pointer disabled:opacity-50"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-white">
                          {preset.name}
                        </span>
                        <span className="rounded bg-white/10 px-1.5 py-0.5 text-[9px] font-medium text-indigo-300">
                          {preset.badge}
                        </span>
                      </div>
                      <p className="mt-1 text-[11px] text-white/55 line-clamp-2">
                        {preset.description}
                      </p>
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* TAB 2: LIVE 60FPS LIGHT & COLOR */}
          {inspectorTab === "color" && (
            <div className="space-y-4">
              <MicroTuningPanel
                settings={microTuning}
                onChange={onMicroTuningChange}
                collapsible={false}
              />

              {engine === "cloud" && publicId && (
                <div className="glass-card border border-white/10 bg-white/[0.03] p-4">
                  <p className="text-xs font-semibold text-white/80 mb-3">
                    Cloud Tone Filters
                  </p>
                  <PortraitFilterBar
                    activeFilter={activeFilter}
                    onFilterChange={onFilterChange}
                    className="justify-start"
                  />
                </div>
              )}
            </div>
          )}

          {/* TAB 3: EXPORT & FRAMING */}
          {inspectorTab === "export" && (
            <StudioExportPanel
              engine={engine}
              publicId={publicId}
              activeImageUrl={activeResultUrl}
              layers={layers}
              aspectRatio={aspectRatio}
              onAspectRatioChange={onAspectRatioChange}
              filter={activeFilter}
              microTuning={microTuning}
            />
          )}
        </aside>
      </div>

      {/* Interactive Brush Mask Editor Modal (lazy-loaded) */}
      <Suspense fallback={null}>
        {brushMaskOpen && maskSourceImageUrl && (
          <BrushMaskEditor
            sourceImageUrl={maskSourceImageUrl}
            initialMaskDataUrl={localMaskDataUrl}
            onSave={(maskData, previewData) => {
              onSaveBrushMask(maskData, previewData);
              setBrushMaskOpen(false);
            }}
            onClose={() => setBrushMaskOpen(false)}
          />
        )}
      </Suspense>
    </main>
  );
}
