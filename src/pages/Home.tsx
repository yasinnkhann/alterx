import { Suspense, lazy, useState } from "react";
import { LandingPage } from "../components/LandingPage";
import { PhotoStudio } from "../components/PhotoStudio";
import { useStudio } from "../hooks/use-studio";
import { useMotion } from "../hooks/use-motion";
import type { StudioMode } from "../types";
import {
  Camera,
  Cpu,
  Film,
  Images,
  Loader2,
  RefreshCw,
  Sparkles,
} from "lucide-react";
import { cn } from "../lib/utils";

const MotionStudio = lazy(() =>
  import("../components/MotionStudio").then((m) => ({
    default: m.MotionStudio,
  })),
);

const LocalGalleryModal = lazy(() =>
  import("../components/LocalGalleryModal").then((m) => ({
    default: m.LocalGalleryModal,
  })),
);

const LocalSetupModal = lazy(() =>
  import("../components/LocalSetupModal").then((m) => ({
    default: m.LocalSetupModal,
  })),
);

export default function Home() {
  const studio = useStudio();
  const [studioMode, setStudioMode] = useState<StudioMode>("photo");
  const [galleryOpen, setGalleryOpen] = useState(false);
  const [setupModalOpen, setSetupModalOpen] = useState(false);

  const motionEngine = studio.engine === "local" ? "local" : "cloud";

  const motion = useMotion({
    engine: motionEngine,
    localHealth: studio.localHealth,
    soundAlertsEnabled: studio.soundAlertsEnabled,
    onGalleryUpdated: () => {
      void studio.refreshGallery();
    },
  });

  const localConnected = Boolean(
    studio.localHealth?.ok &&
      (studio.localHealth.mfluxInstalled ||
        studio.localHealth.video?.ffmpeg?.installed),
  );

  const handleReset = () => {
    if (
      (studio.isLocalGenerating || studio.isCloudAiGenerating) &&
      !window.confirm(
        "An AI render is still running. Cancel it and choose a new photo?",
      )
    ) {
      return;
    }
    studio.resetStudio();
    setStudioMode("photo");
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const handleOpenGallery = () => {
    setGalleryOpen(true);
    void studio.refreshGallery();
  };

  /** Lazy on-click local check: connects seamlessly if running, otherwise opens Setup Guide */
  const handleTryConnectLocal = async () => {
    if (localConnected) {
      studio.setEngine("local");
      return;
    }
    const ok = await studio.tryConnectLocal();
    if (!ok) {
      setSetupModalOpen(true);
    }
  };

  const handleHeaderLocalClick = async () => {
    if (localConnected) {
      setSetupModalOpen(true);
      return;
    }
    const ok = await studio.tryConnectLocal();
    if (!ok) {
      setSetupModalOpen(true);
    }
  };

  const handleSendPhotoToMotion = (imageUrl: string, label?: string) => {
    motion.loadPhotoForAnimation(imageUrl, label || "Photo Studio Edit");
    setStudioMode("motion");
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-30 border-b border-white/10 bg-[#0a0a0f]/85 backdrop-blur-md px-4 sm:px-6 py-3 flex items-center justify-between gap-3">
        {/* Left: Brand Logo */}
        <button
          type="button"
          onClick={() => {
            if (studioMode === "motion") {
              setStudioMode("photo");
            } else if (studio.hasPhoto) {
              handleReset();
            }
          }}
          className="flex items-center gap-2.5 text-left cursor-pointer group shrink-0"
        >
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-indigo-500/20 to-purple-500/20 text-indigo-400 border border-indigo-500/30 group-hover:border-indigo-400/50 transition">
            <Sparkles className="h-4 w-4 text-indigo-400 group-hover:rotate-12 transition-transform duration-300" />
          </div>
          <div>
            <span className="text-base sm:text-lg font-bold tracking-tight text-white">
              Alter<span className="text-indigo-400">x</span>
            </span>
          </div>
        </button>

        {/* Center: Photo | Motion Mode Switcher */}
        <nav
          aria-label="Studio Mode"
          className="inline-flex items-center gap-1 rounded-xl border border-white/10 bg-white/[0.04] p-1"
        >
          <button
            type="button"
            onClick={() => setStudioMode("photo")}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-lg px-3 sm:px-4 py-1.5 text-xs font-semibold transition cursor-pointer",
              studioMode === "photo"
                ? "bg-indigo-600 text-white shadow-md shadow-indigo-600/25"
                : "text-white/65 hover:text-white hover:bg-white/5",
            )}
          >
            <Camera className="h-3.5 w-3.5" />
            <span>Photo</span>
            {(studio.isLocalGenerating || studio.isCloudAiGenerating) &&
              studioMode !== "photo" && (
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" />
              )}
          </button>

          <button
            type="button"
            onClick={() => setStudioMode("motion")}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-lg px-3 sm:px-4 py-1.5 text-xs font-semibold transition cursor-pointer",
              studioMode === "motion"
                ? "bg-gradient-to-r from-indigo-600 to-purple-600 text-white shadow-md shadow-purple-600/25"
                : "text-white/65 hover:text-white hover:bg-white/5",
            )}
          >
            <Film className="h-3.5 w-3.5" />
            <span>Motion</span>
            {motion.isAnyMotionJobRunning && studioMode !== "motion" && (
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" />
            )}
          </button>
        </nav>

        {/* Right: Library, Local Mac AI Pill, New Photo */}
        <div className="flex items-center gap-2 shrink-0">
          {/* Persistent Local Studio Library Button */}
          {localConnected && (
            <button
              type="button"
              onClick={handleOpenGallery}
              className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/25 bg-emerald-500/10 px-3 py-1.5 text-xs font-medium text-emerald-200 hover:bg-emerald-500/20 transition cursor-pointer"
              title="Open auto-saved local studio photos & MP4 videos from ~/Pictures/Alterx"
            >
              <Images className="h-3.5 w-3.5 text-emerald-400" />
              <span className="hidden sm:inline">Library</span>
              <span className="rounded-full bg-black/35 px-1.5 py-0.5 text-[10px] font-mono text-emerald-300">
                {studio.galleryItems.length ||
                  studio.localHealth?.galleryCount ||
                  0}
              </span>
            </button>
          )}

          {/* Clean On-Click Local Mac AI Pill (Zero unrequested probes for new visitors) */}
          <button
            type="button"
            onClick={() => void handleHeaderLocalClick()}
            disabled={studio.checkingLocal}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[11px] font-medium transition cursor-pointer border",
              localConnected
                ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20"
                : "border-white/15 bg-white/[0.04] text-white/75 hover:border-emerald-500/40 hover:bg-emerald-500/10 hover:text-emerald-200",
            )}
            title={
              localConnected
                ? "Connected to Local Mac AI — click for hardware & video engine status"
                : "Click to connect or set up unlimited $0 Local Mac AI"
            }
          >
            {studio.checkingLocal ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin text-emerald-400" />
            ) : localConnected ? (
              <span className="h-2 w-2 rounded-full bg-emerald-400 animate-pulse" />
            ) : (
              <Cpu className="h-3.5 w-3.5 text-emerald-400" />
            )}
            <span className="hidden md:inline">
              {studio.checkingLocal ? "Checking Mac..." : "Local Mac AI"}
            </span>
            {localConnected && (
              <span className="rounded-full bg-emerald-400/20 px-1.5 py-0.2 text-[9px] font-semibold uppercase tracking-wider text-emerald-200">
                Active
              </span>
            )}
          </button>

          {studioMode === "photo" && studio.hasPhoto && (
            <button
              type="button"
              onClick={handleReset}
              className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3 py-1.5 text-xs font-medium text-white/90 hover:bg-white/10 hover:text-white transition cursor-pointer"
            >
              <RefreshCw className="h-3.5 w-3.5 text-indigo-400" />
              <span className="hidden sm:inline">New Photo</span>
            </button>
          )}
        </div>
      </header>

      {studioMode === "motion" ? (
        <Suspense
          fallback={
            <div className="flex min-h-[60vh] items-center justify-center text-xs text-white/60 gap-2">
              <Loader2 className="h-4 w-4 animate-spin text-indigo-400" />
              Loading Motion Studio...
            </div>
          }
        >
          <MotionStudio
            motion={motion}
            engine={motionEngine}
            onEngineChange={studio.setEngine}
            localHealth={studio.localHealth}
            checkingLocal={studio.checkingLocal}
            photoStudioImageUrl={studio.activeResultUrl}
            onTryConnectLocal={handleTryConnectLocal}
            onOpenSetupModal={() => setSetupModalOpen(true)}
            onOpenThumbnailInPhotoStudio={(item) => {
              studio.loadGalleryItemIntoStudio(item);
              setStudioMode("photo");
              window.scrollTo({ top: 0, behavior: "smooth" });
            }}
          />
        </Suspense>
      ) : !studio.hasPhoto ? (
        <LandingPage
          uploadStatus={studio.uploadStatus}
          uploadError={studio.uploadError}
          localHealth={studio.localHealth}
          onUploadError={studio.handleUploadError}
          onUploadStart={studio.handleUploadStart}
          onUploadSuccess={studio.handleUploadSuccess}
          onLocalOnlyUpload={studio.handleLocalOnlyUpload}
          onMultiLocalUpload={studio.handleMultiPhotoUpload}
          onSelectSample={studio.loadSamplePhoto}
          onSelectDuoSample={studio.loadDuoSamplePhotos}
          onOpenSetupModal={() => void handleHeaderLocalClick()}
        />
      ) : (
        <PhotoStudio
          key={studio.studioSessionId}
          publicId={studio.publicId}
          originalPreviewUrl={studio.originalPreviewUrl}
          primarySubjectLabel={studio.primarySubjectLabel}
          onPrimarySubjectLabelChange={studio.setPrimarySubjectLabel}
          activeResultUrl={studio.activeResultUrl}
          cloudResultUrl={studio.cloudResultUrl}
          localResultUrl={studio.localResultUrl}
          localPreviousResultUrl={studio.localPreviousResultUrl}
          hasCloudEdits={studio.hasCloudEdits}
          activeSamplePrompts={studio.activeSamplePrompts}
          promotingToCloud={studio.promotingToCloud}
          onPromoteLocalToCloud={studio.promoteLocalPhotoToCloud}
          engine={studio.engine}
          onEngineChange={studio.setEngine}
          cloudAiStatus={studio.cloudAiStatus}
          cloudAiModel={studio.cloudAiModel}
          onCloudAiModelChange={studio.setCloudAiModel}
          cloudAiImageSize={studio.cloudAiImageSize}
          onCloudAiImageSizeChange={studio.setCloudAiImageSize}
          cloudAiByokKey={studio.cloudAiByokKey}
          onSaveCloudAiByokKey={studio.saveCloudAiByokKey}
          onClearCloudAiByokKey={studio.clearCloudAiByokKey}
          cloudAiCfAccountId={studio.cloudAiCfAccountId}
          cloudAiCfApiToken={studio.cloudAiCfApiToken}
          onSaveCloudAiCfCredentials={studio.saveCloudAiCfCredentials}
          onClearCloudAiCfCredentials={studio.clearCloudAiCfCredentials}
          cloudAiJob={studio.cloudAiJob}
          cloudAiLastProvider={studio.cloudAiLastProvider}
          onRunCloudAiPrompt={studio.runCloudAiPrompt}
          onRegenerateCloudAiEdit={studio.regenerateCloudAiEdit}
          onCancelCloudAiJob={studio.cancelCloudAiJob}
          localHealth={studio.localHealth}
          checkingLocal={studio.checkingLocal}
          onRefreshLocalHealth={studio.refreshLocalHealth}
          onTryConnectLocal={handleTryConnectLocal}
          onOpenSetupModal={() => setSetupModalOpen(true)}
          localModel={studio.localModel}
          onLocalModelChange={studio.setLocalModel}
          localResolution={studio.localResolution}
          onLocalResolutionChange={studio.setLocalResolution}
          localAspectRatio={studio.localAspectRatio}
          onLocalAspectRatioChange={studio.setLocalAspectRatio}
          localComposeMode={studio.localComposeMode}
          onLocalComposeModeChange={studio.setLocalComposeMode}
          localCastGrouping={studio.localCastGrouping}
          onLocalCastGroupingChange={studio.setLocalCastGrouping}
          localStrength={studio.localStrength}
          onLocalStrengthChange={studio.setLocalStrength}
          localAutoMask={studio.localAutoMask}
          onLocalAutoMaskChange={studio.setLocalAutoMask}
          localMaskDataUrl={studio.localMaskDataUrl}
          localMaskPreviewUrl={studio.localMaskPreviewUrl}
          onSaveBrushMask={studio.saveLocalBrushMask}
          onClearBrushMask={studio.clearLocalBrushMask}
          localReferenceImages={studio.localReferenceImages}
          onAddReferenceFiles={studio.addLocalReferenceFiles}
          onAddReferenceFromUrl={studio.addLocalReferenceFromUrl}
          onRenameReferenceImage={studio.renameLocalReferenceImage}
          onPromoteReferenceToPrimary={studio.promoteReferenceToPrimary}
          onRemovePrimaryCastPhoto={studio.removePrimaryCastPhoto}
          onRemoveReferenceImage={studio.removeLocalReferenceImage}
          onClearReferenceImages={studio.clearLocalReferenceImages}
          localNegativePrompt={studio.localNegativePrompt}
          onLocalNegativePromptChange={studio.setLocalNegativePrompt}
          localStyleMode={studio.localStyleMode}
          onLocalStyleModeChange={studio.setLocalStyleMode}
          localLoraPath={studio.localLoraPath}
          onLocalLoraPathChange={studio.setLocalLoraPath}
          localLoraScale={studio.localLoraScale}
          onLocalLoraScaleChange={studio.setLocalLoraScale}
          localSeed={studio.localSeed}
          onLocalSeedChange={studio.setLocalSeed}
          localSeedLocked={studio.localSeedLocked}
          onLocalSeedLockedChange={studio.setLocalSeedLocked}
          localLastSeed={studio.localLastSeed}
          localEnhancePrompt={studio.localEnhancePrompt}
          onLocalEnhancePromptChange={studio.setLocalEnhancePrompt}
          localVerify={studio.localVerify}
          onLocalVerifyChange={studio.setLocalVerify}
          soundAlertsEnabled={studio.soundAlertsEnabled}
          onSoundAlertsEnabledChange={studio.setSoundAlertsEnabled}
          onRequestDesktopNotifications={studio.requestDesktopNotifications}
          localJob={studio.localJob}
          localLastPrompt={studio.localLastPrompt}
          localLastOperation={studio.localLastOperation}
          chainLocalEdits={studio.chainLocalEdits}
          onChainLocalEditsChange={studio.setChainLocalEdits}
          onRunLocalPrompt={studio.runLocalAiPrompt}
          onRegenerateLocalEdit={studio.regenerateLocalEdit}
          onRunLocalUpscale={studio.runLocalUpscale}
          onRunLocalCutout={studio.runLocalCutout}
          onCancelLocalJob={studio.cancelActiveLocalJob}
          galleryCount={
            studio.galleryItems.length || studio.localHealth?.galleryCount || 0
          }
          onOpenGallery={handleOpenGallery}
          layers={studio.layers}
          estimatedCredits={studio.estimatedCredits}
          onAddLayer={studio.addLayer}
          onToggleLayer={studio.toggleLayer}
          onRemoveLayer={studio.removeLayer}
          onClearLayers={studio.clearLayers}
          onApplySmartCloudPrompt={studio.applySmartCloudPrompt}
          onApplyPreset={studio.applyPreset}
          aspectRatio={studio.aspectRatio}
          onAspectRatioChange={studio.setAspectRatio}
          activeFilter={studio.activeFilter}
          onFilterChange={studio.setActiveFilter}
          microTuning={studio.microTuning}
          onMicroTuningChange={studio.setMicroTuning}
          history={studio.history}
          onAddToHistory={studio.addToHistory}
          onRestoreHistory={studio.restoreHistoryItem}
          onRemoveHistory={studio.removeHistoryItem}
          onSendToMotion={handleSendPhotoToMotion}
        />
      )}

      <Suspense fallback={null}>
        {galleryOpen && (
          <LocalGalleryModal
            items={studio.galleryItems}
            galleryDir={studio.galleryDir}
            loading={studio.galleryLoading}
            canAddAsReference={studio.hasPhoto}
            onRefresh={studio.refreshGallery}
            onOpenFolder={studio.openGalleryInFinder}
            onLoadItem={(item) => {
              studio.loadGalleryItemIntoStudio(item);
              setStudioMode("photo");
            }}
            onAnimatePhoto={(item) =>
              handleSendPhotoToMotion(
                item.imageUrl,
                item.prompt.slice(0, 32) || item.filename,
              )
            }
            onOpenVideoInClipper={(item) => {
              if (item.videoUrl) {
                void motion.sendVideoUrlToClipper(
                  item.videoUrl,
                  item.prompt.slice(0, 32) || item.filename,
                );
                setStudioMode("motion");
              }
            }}
            onAddAsReference={(item) =>
              studio.addLocalReferenceFromUrl(
                item.prompt.slice(0, 24) || item.filename,
                item.imageUrl,
              )
            }
            onDeleteItem={studio.deleteGalleryEntry}
            onClose={() => setGalleryOpen(false)}
          />
        )}

        {setupModalOpen && (
          <LocalSetupModal
            isOpen={setupModalOpen}
            localHealth={studio.localHealth}
            onClose={() => setSetupModalOpen(false)}
            onSwitchToCloud={() => studio.setEngine("cloud")}
            onSwitchToLocal={() => studio.setEngine("local")}
            onRecheckConnection={() =>
              studio.refreshLocalHealth({ switchToLocal: false })
            }
          />
        )}
      </Suspense>
    </div>
  );
}
