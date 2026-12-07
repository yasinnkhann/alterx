import type { LocalAspectRatio, LocalModelId } from "../types";

export const MAX_EXTRA_CAST_PHOTOS = 4; // Up to 5 total photos (1 main + 4 extra)

export interface CastSubjectDescriptor {
  /** 1-based image index matching mflux --image-paths order */
  index: number;
  label: string;
}

export interface MultiPhotoPreset {
  id: string;
  name: string;
  description: string;
  badge: string;
  recommendedAspect: LocalAspectRatio;
  buildPrompt: (tags: string[]) => string;
}

export const LOCAL_ASPECT_RATIO_OPTIONS: Array<{
  id: LocalAspectRatio;
  label: string;
  hint: string;
}> = [
  { id: "auto", label: "Auto", hint: "Match photo" },
  { id: "4:3", label: "4:3", hint: "Best for 2+ people" },
  { id: "16:9", label: "16:9", hint: "Cinematic wide" },
  { id: "1:1", label: "1:1", hint: "Square" },
  { id: "3:4", label: "3:4", hint: "Portrait" },
  { id: "9:16", label: "9:16", hint: "Story / Reel" },
];

export function defaultSubjectLabel(indexOneBased: number): string {
  if (indexOneBased === 1) return "Person A";
  if (indexOneBased === 2) return "Person B";
  if (indexOneBased === 3) return "Person C";
  return `Photo ${indexOneBased}`;
}

/** Convert an editable subject label ("Person A", "My Dog") into a clean @Tag ("@PersonA", "@MyDog"). */
export function labelToTag(label: string, fallbackIndex: number): string {
  const cleaned = label
    .trim()
    .replace(/^@+/, "")
    .replace(/[^a-zA-Z0-9\s_-]/g, "")
    .split(/\s+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join("");
  return `@${cleaned || `Photo${fallbackIndex}`}`;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function imageToken(index: number, model: LocalModelId): string {
  return model === "qwen-2.1-turbo" ? `<image${index}>` : `image ${index}`;
}

function formatSubjectList(indices: number[], model: LocalModelId): string {
  const tokens = indices.map((i) => imageToken(i, model));
  if (tokens.length === 0) return "";
  if (tokens.length === 1) return tokens[0];
  if (tokens.length === 2) return `${tokens[0]} and ${tokens[1]}`;
  return `${tokens.slice(0, -1).join(", ")}, and ${tokens[tokens.length - 1]}`;
}

/**
 * Compile a user's multi-photo prompt containing @Tags (like "@PersonA and @PersonB laughing at a cafe")
 * or plain language ("make both of them hike in the Alps") into optimal model-native tokens
 * (<image1>, <image2> for Qwen 2.1 Turbo; image 1, image 2 for FLUX.2 Klein 4B).
 */
export function compileMultiPhotoPrompt(
  rawPrompt: string,
  subjects: CastSubjectDescriptor[],
  model: LocalModelId,
): string {
  const trimmed = rawPrompt.trim();
  if (!trimmed || subjects.length <= 1) {
    return trimmed;
  }

  let compiled = trimmed;
  const referencedIndices = new Set<number>();

  // Replace longest tags/labels first so e.g. "@PersonA2" matches before "@PersonA"
  const sortedSubjects = [...subjects].sort((a, b) => {
    const aLen = Math.max(a.label.length, labelToTag(a.label, a.index).length);
    const bLen = Math.max(b.label.length, labelToTag(b.label, b.index).length);
    return bLen - aLen;
  });

  const prepositionBefore = /\b(?:from|in|of|inside|into|onto)\s+$/i;

  for (const subj of sortedSubjects) {
    const tag = labelToTag(subj.label, subj.index);
    const tok = imageToken(subj.index, model);

    // 1. Replace @Handle occurrences (e.g. @PersonA, @Alex)
    const tagRe = new RegExp(`${escapeRegExp(tag)}(?![a-zA-Z0-9_])`, "gi");
    compiled = compiled.replace(tagRe, (_match, offset: number, full: string) => {
      referencedIndices.add(subj.index);
      const prefix = full.slice(Math.max(0, offset - 16), offset);
      return prepositionBefore.test(prefix) ? tok : `the subject from ${tok}`;
    });

    // 2. Replace explicit "@PhotoN" / "@ImageN" aliases if user typed them directly
    const genericTagRe = new RegExp(
      `@(?:photo|image|person)\\s*${subj.index}(?![a-zA-Z0-9_])`,
      "gi",
    );
    compiled = compiled.replace(
      genericTagRe,
      (_match, offset: number, full: string) => {
        referencedIndices.add(subj.index);
        const prefix = full.slice(Math.max(0, offset - 16), offset);
        return prepositionBefore.test(prefix) ? tok : `the subject from ${tok}`;
      },
    );

    // 3. Replace exact label name (e.g. "Person A", "Person B") when >= 3 chars
    const cleanLabel = subj.label.trim();
    if (cleanLabel.length >= 3) {
      const labelRe = new RegExp(
        `(?<![@a-zA-Z0-9_])${escapeRegExp(cleanLabel)}(?![a-zA-Z0-9_])`,
        "gi",
      );
      compiled = compiled.replace(
        labelRe,
        (_match, offset: number, full: string) => {
          referencedIndices.add(subj.index);
          const prefix = full.slice(Math.max(0, offset - 16), offset);
          return prepositionBefore.test(prefix) ? tok : `the subject from ${tok}`;
        },
      );
    }
  }

  // 4. Normalize plain "image 1" / "photo 2" syntax to <imageN> for Qwen 2.1 Turbo
  for (const subj of subjects) {
    const plainRe = new RegExp(
      `\\b(?:image|photo|picture)\\s*${subj.index}\\b`,
      "gi",
    );
    if (plainRe.test(compiled)) {
      referencedIndices.add(subj.index);
      if (model === "qwen-2.1-turbo") {
        compiled = compiled.replace(plainRe, `<image${subj.index}>`);
      }
    }
    if (model === "qwen-2.1-turbo" && compiled.includes(`<image${subj.index}>`)) {
      referencedIndices.add(subj.index);
    }
  }

  const allIndices = subjects.map((s) => s.index);
  const referencesExtraPhoto = allIndices
    .slice(1)
    .some((idx) => referencedIndices.has(idx));

  // If the user wrote a natural prompt without tagging individual images
  // (e.g., "Make them both laugh together at a sunny beach"), bind all input images explicitly.
  if (!referencesExtraPhoto) {
    const listStr = formatSubjectList(allIndices, model);
    compiled = `Create a single cohesive, photorealistic photograph combining the subjects from ${listStr} together in the same scene: ${compiled}`;
  }

  // Ensure crisp identity preservation & unified lighting across all combined photos
  const hasIdentityHint =
    /preserve.*(face|identit)|keep.*(face|identit)/i.test(compiled);
  if (!hasIdentityHint) {
    const listStr = formatSubjectList(allIndices, model);
    compiled = `${compiled}. Strictly preserve the exact facial features, hair, and identity of the subjects from ${listStr}, with unified natural lighting, realistic scale, and cohesive shadows.`;
  }

  return compiled;
}

export const MULTI_PHOTO_PRESETS: MultiPhotoPreset[] = [
  {
    id: "duo-cafe",
    name: "Coffee Shop Hangout",
    description: "Both subjects laughing together over lattes at a sunlit café",
    badge: "Duo Scene",
    recommendedAspect: "4:3",
    buildPrompt: ([a, b]) =>
      `${a} and ${b} sitting together at a cozy sunlit outdoor café table, smiling and talking warmly over iced lattes, candid 35mm photography with soft golden afternoon bokeh`,
  },
  {
    id: "duo-street-walk",
    name: "Candid City Walk",
    description: "Walking side-by-side down a warm golden-hour street",
    badge: "Duo Scene",
    recommendedAspect: "4:3",
    buildPrompt: ([a, b]) =>
      `${a} and ${b} walking side-by-side down a charming European cobblestone street at golden hour, smiling naturally toward the camera, Leica 50mm candid street photography`,
  },
  {
    id: "duo-studio",
    name: "Editorial Duo Portrait",
    description: "Clean magazine-grade studio portrait with both people",
    badge: "Studio",
    recommendedAspect: "4:3",
    buildPrompt: ([a, b]) =>
      `Editorial magazine duo portrait of ${a} and ${b} standing close together against a clean neutral charcoal studio backdrop, soft sculpted studio key lighting, sharp focus on both faces`,
  },
  {
    id: "duo-beach-sunset",
    name: "Sunset Beach Together",
    description: "Relaxed golden-hour ocean photo with warm coastal light",
    badge: "Travel",
    recommendedAspect: "16:9",
    buildPrompt: ([a, b]) =>
      `${a} and ${b} standing together on a scenic ocean beach at sunset, relaxed natural smiles, warm golden horizon glow, gentle ocean waves behind them, shot on 35mm film`,
  },
  {
    id: "duo-tokyo-night",
    name: "Tokyo Neon Night",
    description: "Cinematic rain-slicked neon night street together",
    badge: "Cinematic",
    recommendedAspect: "16:9",
    buildPrompt: ([a, b]) =>
      `${a} and ${b} standing together in a cinematic rain-slicked Tokyo alleyway at night, glowing neon signs reflecting on wet pavement, warm skin lighting, shallow depth of field`,
  },
  {
    id: "duo-paris-selfie",
    name: "Paris Travel Selfie",
    description: "Candid vacation selfie together overlooking the Eiffel Tower",
    badge: "Travel",
    recommendedAspect: "4:3",
    buildPrompt: ([a, b]) =>
      `Candid handheld travel selfie of ${a} and ${b} smiling happily side-by-side on a sunny Parisian terrace with the Eiffel Tower visible in the softly blurred background`,
  },
  {
    id: "duo-outfit-transfer",
    name: "Wear Outfit from Photo 2",
    description: "Dress Subject 1 in the exact outfit/clothing shown in Photo 2",
    badge: "Wardrobe",
    recommendedAspect: "3:4",
    buildPrompt: ([a, b]) =>
      `${a} wearing the exact outfit and jacket from ${b}, natural studio lighting, realistic fabric drape and fit while keeping the face and hair of ${a} completely unchanged`,
  },
  {
    id: "duo-scene-transfer",
    name: "Place Subject 1 in Photo 2's World",
    description: "Seamlessly place Subject 1 into the setting/location of Photo 2",
    badge: "Composite",
    recommendedAspect: "4:3",
    buildPrompt: ([a, b]) =>
      `Place ${a} naturally inside the exact environment and background of ${b}, matching the lighting direction, shadows, color temperature, and depth of field seamlessly`,
  },
];

export function buildQuickMultiPhotoIdeas(tags: string[]): string[] {
  const [a = "@PersonA", b = "@PersonB", c] = tags;
  if (c) {
    return [
      `${a}, ${b}, and ${c} hanging out together at a sunlit outdoor café laughing`,
      `Candid group photo of ${a}, ${b}, and ${c} on a sunset beach`,
      `Editorial studio group portrait of ${a}, ${b}, and ${c} with dramatic lighting`,
    ];
  }
  return [
    `${a} and ${b} laughing together at a sunlit coffee shop`,
    `${a} and ${b} taking a candid travel selfie in Paris at golden hour`,
    `${a} and ${b} high-fiving on a scenic mountain overlook at sunset`,
    `${a} wearing the outfit from ${b} in a clean editorial studio`,
  ];
}
