import type {
  CloudAiModelId,
  CloudAiProvider,
  CloudAiStatus,
  CloudImageSize,
  LocalAspectRatio,
  LocalCastGrouping,
  LocalStyleMode,
} from "../types";
import {
  defaultSubjectLabel,
  groupCastSubjects,
  type CastSubjectDescriptor,
} from "./multi-photo";

const GEMINI_BYOK_STORAGE_KEY = "alterx_gemini_api_key";
const CF_ACCOUNT_STORAGE_KEY = "alterx_cf_account_id";
const CF_TOKEN_STORAGE_KEY = "alterx_cf_api_token";

export function isCloudflareModel(model: CloudAiModelId): boolean {
  return model === "cf-flux-2-dev" || model === "cf-flux-2-klein-9b";
}

export function readStoredGeminiKey(): string {
  try {
    return window.localStorage.getItem(GEMINI_BYOK_STORAGE_KEY)?.trim() || "";
  } catch {
    return "";
  }
}

export function saveStoredGeminiKey(key: string): void {
  try {
    const clean = key.trim();
    if (clean) {
      window.localStorage.setItem(GEMINI_BYOK_STORAGE_KEY, clean);
    } else {
      window.localStorage.removeItem(GEMINI_BYOK_STORAGE_KEY);
    }
  } catch {
    // Ignore private browsing storage errors
  }
}

export function clearStoredGeminiKey(): void {
  try {
    window.localStorage.removeItem(GEMINI_BYOK_STORAGE_KEY);
  } catch {
    // Ignore
  }
}

export function readStoredCloudflareCredentials(): {
  accountId: string;
  apiToken: string;
} {
  try {
    return {
      accountId:
        window.localStorage.getItem(CF_ACCOUNT_STORAGE_KEY)?.trim() || "",
      apiToken: window.localStorage.getItem(CF_TOKEN_STORAGE_KEY)?.trim() || "",
    };
  } catch {
    return { accountId: "", apiToken: "" };
  }
}

export function saveStoredCloudflareCredentials(
  accountId: string,
  apiToken: string,
): void {
  try {
    const cleanId = accountId.trim();
    const cleanToken = apiToken.trim();
    if (cleanId) window.localStorage.setItem(CF_ACCOUNT_STORAGE_KEY, cleanId);
    else window.localStorage.removeItem(CF_ACCOUNT_STORAGE_KEY);

    if (cleanToken)
      window.localStorage.setItem(CF_TOKEN_STORAGE_KEY, cleanToken);
    else window.localStorage.removeItem(CF_TOKEN_STORAGE_KEY);
  } catch {
    // Ignore
  }
}

export function clearStoredCloudflareCredentials(): void {
  try {
    window.localStorage.removeItem(CF_ACCOUNT_STORAGE_KEY);
    window.localStorage.removeItem(CF_TOKEN_STORAGE_KEY);
  } catch {
    // Ignore
  }
}

export function formatCloudModelLabel(model: CloudAiModelId): string {
  switch (model) {
    case "cf-flux-2-dev":
      return "FLUX.2 [dev] 32B";
    case "cf-flux-2-klein-9b":
      return "FLUX.2 Klein 9B";
    case "gemini-3-pro-image":
      return "Nano Banana Pro";
    default:
      return "Nano Banana 2.1";
  }
}

export function formatCloudProviderLabel(
  provider?: CloudAiProvider | null,
): string {
  if (provider === "cloudflare-byok") return "Cloudflare Free (Your Token)";
  if (provider === "cloudflare-server") return "Cloudflare Workers AI (Free)";
  if (provider === "gemini-byok") return "Direct Gemini (Your Key)";
  if (provider === "gemini-direct") return "Direct Gemini API";
  if (provider === "vercel-ai-gateway") return "Vercel AI Gateway";
  return "Cloud AI";
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function formatImageRefList(indices: number[], zeroIndexed: boolean): string {
  const labels = indices.map((i) =>
    zeroIndexed ? `image ${i - 1}` : `Image ${i}`,
  );
  if (labels.length === 0) return "";
  if (labels.length === 1) return labels[0];
  if (labels.length === 2) return `${labels[0]} and ${labels[1]}`;
  return `${labels.slice(0, -1).join(", ")}, and ${labels[labels.length - 1]}`;
}

function formatSubjectGroupNatural(
  indices: number[],
  afterPreposition: boolean,
  zeroIndexed: boolean,
): string {
  const list = formatImageRefList(indices, zeroIndexed);
  if (afterPreposition) return list;
  if (indices.length === 1) return `the subject from ${list}`;
  return `the exact same person shown across ${list}`;
}

function getCloudStyleDirective(styleMode: LocalStyleMode): string {
  switch (styleMode) {
    case "candid":
      return "Shoot as a raw, unretouched handheld camera photograph with authentic ambient lighting, natural skin pores and fine texture, slight optical lens grain, candid unposed body language, and zero beauty filter or studio AI gloss.";
    case "couple":
      return "Shoot as an authentic candid couple photograph on 35mm film: natural unposed chemistry, realistic relative heights and body proportions, genuine unforced facial expressions matching the moment (no stiff stock smiles), real unretouched skin pores, coherent ambient lighting and contact shadows.";
    case "identity":
      return "Prioritize exact 1:1 likeness of every person's facial bone structure, eyes, eyebrows, nose, mouth, hair, skin tone, and proportions from the reference photos above all stylization. Keep skin texture completely natural and realistic.";
    case "portrait":
      return "High-end editorial portrait photography shot on an 85mm f/1.4 lens, soft directional natural key light, crisp eye catchlights, subtle shallow depth of field, authentic skin texture.";
    case "cinematic":
      return "Cinematic 35mm motion picture film still with rich atmospheric lighting, natural shadow falloff, subtle film grain, authentic candid expressions, and believable environmental reflections.";
    case "storyboard":
      return "Clean cinematic film storyboard illustration with expressive framing and clear silhouette readability while preserving unmistakable facial likeness.";
    case "illustration":
      return "High-craft stylized digital editorial illustration with expressive lighting while keeping unmistakable facial likeness of the real subjects.";
    default:
      return "Shoot as an authentic, natural real-world photograph with realistic skin texture and pores, believable fabric creases, accurate anatomy and hands, coherent environmental lighting, and natural contact shadows. Avoid glossy AI sheen, plastic skin, or stiff posed stock-photo expressions.";
  }
}

/**
 * Compile a natural-language multi-photo (or single-photo) prompt tailored for
 * Cloud AI models:
 * - Gemini Nano Banana uses 1-indexed ("Image 1", "Image 2")
 * - Cloudflare FLUX.2 uses 0-indexed ("image 0", "image 1") matching input_image_0..3
 */
export function compileCloudComposePrompt(opts: {
  rawPrompt: string;
  subjects: CastSubjectDescriptor[];
  grouping: LocalCastGrouping;
  styleMode: LocalStyleMode;
  isMultiPhoto: boolean;
  zeroIndexed?: boolean;
}): string {
  const trimmed = opts.rawPrompt.trim();
  if (!trimmed) return "";

  const zeroIndexed = Boolean(opts.zeroIndexed);
  const styleSuffix = getCloudStyleDirective(opts.styleMode);
  const effectiveSubjects = zeroIndexed
    ? opts.subjects.slice(0, 4)
    : opts.subjects;

  if (!opts.isMultiPhoto || effectiveSubjects.length <= 1) {
    const firstImg = zeroIndexed ? "image 0" : "the attached photograph";
    return `Edit ${firstImg} according to this request: ${trimmed}. Faithfully preserve the real subject's facial identity, hair, and natural skin texture unless the request asks to change them. ${styleSuffix}`;
  }

  const allIndices = effectiveSubjects.map((s) => s.index);
  const allList = formatImageRefList(allIndices, zeroIndexed);

  if (opts.grouping === "same_couple") {
    const body = trimmed.replace(/@(?:couple|us|both)\b/gi, "the couple");
    return `All ${effectiveSubjects.length} reference photos (${allList}) show the EXACT SAME 2 people from different angles and lighting. Generate a single authentic photograph featuring ONLY these exact 2 people in the requested scene (do not add extra people unless explicitly asked): ${body}. Faithfully match both people's exact facial structure, eyes, nose, jawline, hair, skin tone, and relative heights/builds from ${allList}, while adapting their facial expressions, gaze, and body language 100% naturally to fit the requested moment (do NOT copy static smiles or poses from the reference photos unless asked). ${styleSuffix}`;
  }

  if (opts.grouping === "same_person") {
    const body = trimmed.replace(/@(?:me|person|subject)\b/gi, "the person");
    return `All ${effectiveSubjects.length} reference photos (${allList}) show the EXACT SAME person from different angles. Generate a single authentic photograph featuring ONLY this exact person: ${body}. Faithfully match their exact facial structure, eyes, hair, skin tone, and build from ${allList}, while adapting their expression, gaze, and pose naturally to fit the scene. ${styleSuffix}`;
  }

  // Separate subjects (with automatic Smart Label Grouping for matching labels)
  const groups = groupCastSubjects(effectiveSubjects);
  let compiled = trimmed;
  const referencedIndices = new Set<number>();

  const sortedGroups = [...groups].sort((a, b) => {
    const aLen = Math.max(a.label.length, a.tag.length);
    const bLen = Math.max(b.label.length, b.tag.length);
    return bLen - aLen;
  });

  const prepositionBefore = /\b(?:from|in|of|inside|into|onto)\s+$/i;

  for (const grp of sortedGroups) {
    const tagRe = new RegExp(`${escapeRegExp(grp.tag)}(?![a-zA-Z0-9_])`, "gi");
    compiled = compiled.replace(tagRe, (_match, offset: number, full: string) => {
      grp.indices.forEach((i) => referencedIndices.add(i));
      const prefix = full.slice(Math.max(0, offset - 16), offset);
      return formatSubjectGroupNatural(
        grp.indices,
        prepositionBefore.test(prefix),
        zeroIndexed,
      );
    });

    if (grp.label.length >= 3) {
      const labelRe = new RegExp(
        `(?<![@a-zA-Z0-9_])${escapeRegExp(grp.label)}(?![a-zA-Z0-9_])`,
        "gi",
      );
      compiled = compiled.replace(
        labelRe,
        (_match, offset: number, full: string) => {
          grp.indices.forEach((i) => referencedIndices.add(i));
          const prefix = full.slice(Math.max(0, offset - 16), offset);
          return formatSubjectGroupNatural(
            grp.indices,
            prepositionBefore.test(prefix),
            zeroIndexed,
          );
        },
      );
    }
  }

  for (const subj of effectiveSubjects) {
    const genericTagRe = new RegExp(
      `@(?:photo|image|person)\\s*${subj.index}(?![a-zA-Z0-9_])`,
      "gi",
    );
    compiled = compiled.replace(
      genericTagRe,
      (_match, offset: number, full: string) => {
        referencedIndices.add(subj.index);
        const prefix = full.slice(Math.max(0, offset - 16), offset);
        return formatSubjectGroupNatural(
          [subj.index],
          prepositionBefore.test(prefix),
          zeroIndexed,
        );
      },
    );
  }

  const referencesExtra = allIndices
    .slice(1)
    .some((idx) => referencedIndices.has(idx));

  const multiAngleGroups = groups.filter((g) => g.indices.length > 1);
  const groupingNote =
    multiAngleGroups.length > 0
      ? ` Note: ${multiAngleGroups
          .map(
            (g) =>
              `${formatImageRefList(g.indices, zeroIndexed)} are multiple reference angles of the exact same person`,
          )
          .join("; ")}.`
      : "";

  let core: string;
  if (!referencesExtra) {
    if (groups.length === 1) {
      core = `All ${effectiveSubjects.length} reference photos (${allList}) show the exact same subject from different angles. Generate a single authentic photograph: ${compiled}.`;
    } else {
      const groupDescriptions = groups
        .map((g) => formatSubjectGroupNatural(g.indices, false, zeroIndexed))
        .join(" and ");
      core = `Generate a single authentic photograph featuring ONLY these ${groups.length} subjects together — ${groupDescriptions}: ${compiled}.${groupingNote}`;
    }
  } else {
    core = `${compiled}.${groupingNote}`;
  }

  return `${core} Faithfully match each subject's exact facial structure, eyes, hair, skin tone, and proportions from ${allList} while adapting their facial expressions and poses naturally to fit the requested moment. ${styleSuffix}`;
}

/**
 * Compile a refinement prompt for "Tweak Current Result" in Cloud AI.
 */
export function compileCloudRefinePrompt(opts: {
  rawPrompt: string;
  anchorCount: number;
  styleMode: LocalStyleMode;
  zeroIndexed?: boolean;
}): string {
  const trimmed = opts.rawPrompt.trim();
  if (!trimmed) return "";

  const zeroIndexed = Boolean(opts.zeroIndexed);
  const mainLabel = zeroIndexed ? "image 0" : "Image 1";
  const styleSuffix = getCloudStyleDirective(opts.styleMode);
  if (opts.anchorCount <= 0) {
    return `Edit ${mainLabel} strictly preserving its existing scene, framing, outfits, and people while applying ONLY these changes: ${trimmed}. ${styleSuffix}`;
  }

  const anchorIndices = Array.from(
    { length: opts.anchorCount },
    (_, i) => i + 2,
  );
  const anchorList = formatImageRefList(anchorIndices, zeroIndexed);
  return `Edit ONLY ${mainLabel} — keep its scene setting, camera framing, outfits, lighting, and overall pose intact while applying ONLY the requested changes: ${trimmed}. Use ${anchorList} STRICTLY as facial identity reference anchors so the real people's faces, eyes, hair, and natural skin texture stay faithful — do NOT revert the background, pose, outfits, or smiles back to ${anchorList}. ${styleSuffix}`;
}

/**
 * Downscale and JPEG-compress an image in the browser.
 * - Cloudflare FLUX.2 requires every input reference image to be <= 512px.
 * - Gemini Nano Banana accepts up to 1280px cleanly within Vercel's 4.5 MB cap.
 */
export async function prepareImageForCloud(
  source: string,
  maxEdge = 1280,
  quality = 0.85,
): Promise<{ dataUrl?: string; url?: string }> {
  const trimmed = source.trim();
  if (!trimmed) {
    throw new Error("Empty image source.");
  }

  const isRemoteHttps = /^https:\/\//i.test(trimmed);

  try {
    let blob: Blob;
    if (trimmed.startsWith("data:") || trimmed.startsWith("blob:")) {
      const res = await fetch(trimmed);
      blob = await res.blob();
    } else if (isRemoteHttps || trimmed.startsWith("http://")) {
      const res = await fetch(trimmed, { mode: "cors" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      blob = await res.blob();
    } else {
      throw new Error("Unsupported image URL format.");
    }

    const bitmap = await createImageBitmap(blob);
    try {
      const srcW = bitmap.width;
      const srcH = bitmap.height;
      const longest = Math.max(srcW, srcH);
      const scale = longest > maxEdge ? maxEdge / longest : 1;
      const outW = Math.max(1, Math.round(srcW * scale));
      const outH = Math.max(1, Math.round(srcH * scale));

      const canvas = document.createElement("canvas");
      canvas.width = outW;
      canvas.height = outH;
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("Canvas context unavailable");

      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, outW, outH);
      ctx.drawImage(bitmap, 0, 0, outW, outH);

      const compressedDataUrl = canvas.toDataURL("image/jpeg", quality);
      return { dataUrl: compressedDataUrl };
    } finally {
      bitmap.close();
    }
  } catch {
    if (isRemoteHttps) {
      return { url: trimmed };
    }
    if (trimmed.startsWith("data:image/")) {
      return { dataUrl: trimmed };
    }
    throw new Error(
      "Could not prepare one of your reference photos for Cloud AI.",
    );
  }
}

export async function checkCloudComposeStatus(): Promise<CloudAiStatus | null> {
  try {
    const res = await fetch("/api/cloud-compose", {
      method: "GET",
      cache: "no-store",
    });
    if (!res.ok) return null;
    const data = (await res.json()) as CloudAiStatus;
    if (typeof data?.ok !== "boolean") return null;
    return data;
  } catch {
    return null;
  }
}

export interface CloudComposeResult {
  imageDataUrl: string;
  mimeType: string;
  model: CloudAiModelId;
  provider: CloudAiProvider;
  elapsedMs: number;
  interactionId?: string;
}

export class CloudComposeError extends Error {
  code?: string;
  status?: number;

  constructor(message: string, code?: string, status?: number) {
    super(message);
    this.name = "CloudComposeError";
    this.code = code;
    this.status = status;
  }
}

export async function runCloudComposeRequest(opts: {
  prompt: string;
  model: CloudAiModelId;
  aspectRatio: LocalAspectRatio;
  imageSize: CloudImageSize;
  imageSources: string[];
  byokApiKey?: string;
  cfAccountId?: string;
  cfApiToken?: string;
  signal?: AbortSignal;
}): Promise<CloudComposeResult> {
  const isCf = isCloudflareModel(opts.model);
  const sources = isCf ? opts.imageSources.slice(0, 4) : opts.imageSources;
  const count = sources.length;

  // Cloudflare FLUX.2 strictly requires every reference image to be <= 512x512px
  const maxEdge = isCf ? 512 : count >= 4 ? 1024 : 1280;
  const quality = isCf ? 0.88 : count >= 4 ? 0.82 : 0.85;

  const preparedImages = await Promise.all(
    sources.map((src) => prepareImageForCloud(src, maxEdge, quality)),
  );

  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  if (isCf) {
    if (opts.cfAccountId?.trim()) {
      headers["x-cf-account-id"] = opts.cfAccountId.trim();
    }
    if (opts.cfApiToken?.trim()) {
      headers["x-cf-api-token"] = opts.cfApiToken.trim();
    }
  } else if (opts.byokApiKey?.trim()) {
    headers["x-gemini-api-key"] = opts.byokApiKey.trim();
  }

  const res = await fetch("/api/cloud-compose", {
    method: "POST",
    headers,
    signal: opts.signal,
    body: JSON.stringify({
      prompt: opts.prompt,
      model: opts.model,
      aspectRatio: opts.aspectRatio,
      imageSize: opts.imageSize,
      images: preparedImages,
    }),
  });

  const payload = (await res.json().catch(() => null)) as
    | ({
        ok?: boolean;
        error?: string;
        code?: string;
      } & Partial<CloudComposeResult>)
    | null;

  if (!res.ok || !payload?.ok || !payload.imageDataUrl) {
    throw new CloudComposeError(
      payload?.error || `Cloud AI request failed (HTTP ${res.status}).`,
      payload?.code,
      res.status,
    );
  }

  return {
    imageDataUrl: payload.imageDataUrl,
    mimeType: payload.mimeType || "image/jpeg",
    model: payload.model || opts.model,
    provider: payload.provider || (isCf ? "cloudflare-byok" : "vercel-ai-gateway"),
    elapsedMs: payload.elapsedMs || 0,
    interactionId: payload.interactionId,
  };
}

export function buildSubjectsList(
  primaryLabel: string,
  extraLabels: string[],
): CastSubjectDescriptor[] {
  return [
    { index: 1, label: primaryLabel || defaultSubjectLabel(1) },
    ...extraLabels.map((label, idx) => ({
      index: idx + 2,
      label: label || defaultSubjectLabel(idx + 2),
    })),
  ];
}
