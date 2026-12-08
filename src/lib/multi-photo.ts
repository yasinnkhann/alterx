import type {
  LocalAspectRatio,
  LocalCastGrouping,
  LocalModelId,
} from "../types";

export const MAX_EXTRA_CAST_PHOTOS = 5; // Up to 6 total photos (1 main + 5 extra)

export interface CastSubjectDescriptor {
  /** 1-based image index matching mflux --image-paths order */
  index: number;
  label: string;
}

export interface GroupedCastSubject {
  tag: string;
  label: string;
  indices: number[];
}

export interface MultiPhotoPreset {
  id: string;
  name: string;
  description: string;
  badge: string;
  recommendedAspect: LocalAspectRatio;
  /** Which cast groupings this preset makes sense for */
  modes?: LocalCastGrouping[];
  buildPrompt: (tags: string[], grouping: LocalCastGrouping) => string;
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

/** Group cast photos that share the same label/tag (e.g. 2 photos labeled "Yasin" + 2 labeled "Maya"). */
export function groupCastSubjects(
  subjects: CastSubjectDescriptor[],
): GroupedCastSubject[] {
  const map = new Map<string, GroupedCastSubject>();
  for (const subj of subjects) {
    const cleanLabel = subj.label.trim() || defaultSubjectLabel(subj.index);
    const tag = labelToTag(cleanLabel, subj.index);
    const key = tag.toLowerCase();
    const existing = map.get(key);
    if (existing) {
      existing.indices.push(subj.index);
    } else {
      map.set(key, {
        tag,
        label: cleanLabel,
        indices: [subj.index],
      });
    }
  }
  return Array.from(map.values());
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function isQwenLocalModel(model: LocalModelId): boolean {
  return model === "qwen-2.1" || model === "qwen-2.1-turbo";
}

function imageToken(index: number, model: LocalModelId): string {
  return isQwenLocalModel(model) ? `<image${index}>` : `image ${index}`;
}

function formatTokenList(indices: number[], model: LocalModelId): string {
  const tokens = indices.map((i) => imageToken(i, model));
  if (tokens.length === 0) return "";
  if (tokens.length === 1) return tokens[0];
  if (tokens.length === 2) return `${tokens[0]} and ${tokens[1]}`;
  return `${tokens.slice(0, -1).join(", ")}, and ${tokens[tokens.length - 1]}`;
}

function formatGroupRef(
  indices: number[],
  model: LocalModelId,
  afterPreposition: boolean,
): string {
  const list = formatTokenList(indices, model);
  if (afterPreposition) return list;
  if (indices.length === 1) return `the subject from ${list}`;
  return `the same person shown across ${list}`;
}

/**
 * Compile a user's multi-photo prompt into optimal model-native tokens
 * (<image1>, <image2> for Qwen 2.1 Turbo; image 1, image 2 for FLUX.2 Klein 4B).
 *
 * Supports 3 modes:
 * - "same_couple": all photos are multiple angles/lighting shots of the EXACT SAME 2 people
 * - "same_person": all photos are multiple angles/lighting shots of the EXACT SAME 1 person
 * - "separate": distinct subjects, with automatic grouping when multiple photos share the same label
 */
export function compileMultiPhotoPrompt(
  rawPrompt: string,
  subjects: CastSubjectDescriptor[],
  model: LocalModelId,
  grouping: LocalCastGrouping = "separate",
): string {
  const trimmed = rawPrompt.trim();
  if (!trimmed || subjects.length <= 1) {
    return trimmed;
  }

  const allIndices = subjects.map((s) => s.index);
  const allTokensStr = formatTokenList(allIndices, model);
  const hasIdentityHint =
    /preserve.*(face|identit)|keep.*(face|identit)/i.test(trimmed);

  // MODE 1: All photos are reference angles of the EXACT SAME COUPLE (2 people)
  if (grouping === "same_couple") {
    const body = trimmed.replace(/@(?:couple|us|both)\b/gi, "the couple");
    const header = `All ${subjects.length} reference photos (${allTokensStr}) depict the EXACT SAME 2 people from different angles. Generate a single authentic candid camera photograph featuring ONLY these 2 people in the requested scene (do not add extra people): ${body}`;
    if (hasIdentityHint) return header;
    return `${header}. Match each person's exact facial structure, eyes, hair, skin tone, and body proportions from ${allTokensStr} while adapting their facial expressions naturally to fit the moment. Real unretouched skin texture with natural pores, realistic fabric creases, and natural environmental lighting and contact shadows.`;
  }

  // MODE 2: All photos are reference angles of the EXACT SAME SINGLE PERSON
  if (grouping === "same_person") {
    const body = trimmed.replace(/@(?:me|person|subject)\b/gi, "the person");
    const header = `All ${subjects.length} reference photos (${allTokensStr}) depict the EXACT SAME person from different angles. Generate a single authentic candid camera photograph featuring ONLY this person in the requested scene: ${body}`;
    if (hasIdentityHint) return header;
    return `${header}. Match the person's exact facial structure, eyes, hair, skin tone, and build from ${allTokensStr} while adapting their expression naturally to fit the scene. Real unretouched skin texture with natural pores and realistic environmental lighting.`;
  }

  // MODE 3: Separate subjects (with automatic Smart Label Grouping for matching labels!)
  const groups = groupCastSubjects(subjects);
  let compiled = trimmed;
  const referencedIndices = new Set<number>();

  // Replace longest tags/labels first so e.g. "@PersonA2" matches before "@PersonA"
  const sortedGroups = [...groups].sort((a, b) => {
    const aLen = Math.max(a.label.length, a.tag.length);
    const bLen = Math.max(b.label.length, b.tag.length);
    return bLen - aLen;
  });

  const prepositionBefore = /\b(?:from|in|of|inside|into|onto)\s+$/i;

  for (const grp of sortedGroups) {
    // 1. Replace @Handle occurrences (e.g. @PersonA, @Yasin)
    const tagRe = new RegExp(`${escapeRegExp(grp.tag)}(?![a-zA-Z0-9_])`, "gi");
    compiled = compiled.replace(tagRe, (_match, offset: number, full: string) => {
      grp.indices.forEach((i) => referencedIndices.add(i));
      const prefix = full.slice(Math.max(0, offset - 16), offset);
      return formatGroupRef(grp.indices, model, prepositionBefore.test(prefix));
    });

    // 2. Replace exact label name (e.g. "Person A", "Yasin") when >= 3 chars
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
          return formatGroupRef(
            grp.indices,
            model,
            prepositionBefore.test(prefix),
          );
        },
      );
    }
  }

  // 3. Also handle explicit @PhotoN / @ImageN / plain "image 2" references
  for (const subj of subjects) {
    const genericTagRe = new RegExp(
      `@(?:photo|image|person)\\s*${subj.index}(?![a-zA-Z0-9_])`,
      "gi",
    );
    compiled = compiled.replace(
      genericTagRe,
      (_match, offset: number, full: string) => {
        referencedIndices.add(subj.index);
        const prefix = full.slice(Math.max(0, offset - 16), offset);
        return formatGroupRef([subj.index], model, prepositionBefore.test(prefix));
      },
    );

    const plainRe = new RegExp(
      `\\b(?:image|photo|picture)\\s*${subj.index}\\b`,
      "gi",
    );
    if (plainRe.test(compiled)) {
      referencedIndices.add(subj.index);
      if (isQwenLocalModel(model)) {
        compiled = compiled.replace(plainRe, `<image${subj.index}>`);
      }
    }
    if (isQwenLocalModel(model) && compiled.includes(`<image${subj.index}>`)) {
      referencedIndices.add(subj.index);
    }
  }

  const referencesExtraPhoto = allIndices
    .slice(1)
    .some((idx) => referencedIndices.has(idx));

  // Build concise multi-angle grouping clause whenever multiple photos share one label
  const multiAngleGroups = groups.filter((g) => g.indices.length > 1);
  const groupingExplanation =
    multiAngleGroups.length > 0
      ? ` (${multiAngleGroups
          .map(
            (g) =>
              `${formatTokenList(g.indices, model)} are multiple reference angles of the exact same person`,
          )
          .join("; ")})`
      : "";

  if (!referencesExtraPhoto) {
    if (groups.length === 1) {
      // Every photo had the exact same label! Treat as same single subject automatically.
      compiled = `All ${subjects.length} reference photos (${allTokensStr}) show the exact same subject from different angles: ${compiled}`;
    } else {
      const groupDescriptions = groups
        .map((g) => formatGroupRef(g.indices, model, false))
        .join(" and ");
      compiled = `Create an authentic candid camera photograph featuring ONLY these ${groups.length} subjects together — ${groupDescriptions}${groupingExplanation}: ${compiled}`;
    }
  } else if (groupingExplanation) {
    compiled = `${compiled}.${groupingExplanation}`;
  }

  if (!/preserve.*(face|identit)|keep.*(face|identit)/i.test(compiled)) {
    compiled = `${compiled}. Match each subject's exact facial structure, hair, and identity from ${allTokensStr} while adapting expressions naturally to the moment. Natural skin pores and unretouched lighting, realistic scale, and contact shadows.`;
  }

  return compiled;
}

/**
 * Compile a refinement prompt when tweaking an already-generated multi-photo result:
 * Image 1 = current generated scene (pose/setting/clothing preserved),
 * Image 2+ = original source photo(s) strictly as facial identity anchors.
 */
export function compileMultiPhotoRefinePrompt(
  rawPrompt: string,
  anchorCount: number,
  model: LocalModelId,
): string {
  const trimmed = rawPrompt.trim();
  if (!trimmed) return trimmed;
  const mainToken = imageToken(1, model);
  if (anchorCount <= 0) {
    return `Edit ${mainToken} strictly preserving the existing scene, composition, and people: ${trimmed}. Keep authentic candid photography realism with natural unretouched skin texture.`;
  }
  const anchorIndices = Array.from({ length: anchorCount }, (_, i) => i + 2);
  const anchorList = formatTokenList(anchorIndices, model);
  return `Edit ONLY ${mainToken} (keep the scene setting, outfits, and body composition of ${mainToken} intact): ${trimmed}. Use ${anchorList} ONLY as reference for natural facial features and realistic skin texture—do NOT revert the background, pose, or smiles back to ${anchorList}.`;
}

/** Heuristic check to catch when a user types a tweak/fix while accidentally still in New Scene mode */
export function looksLikeRefinementPrompt(rawPrompt: string): boolean {
  const text = rawPrompt.trim().toLowerCase();
  if (!text) return false;
  return (
    /^(?:no\s+smil|don'?t\s+smil|stop\s+smil|none\s+of\s+us\s+should|make\s+the\s+|fix\s+the\s+|change\s+the\s+|remove\s+the\s+)/i.test(
      text,
    ) ||
    /\b(?:looks?\s+(?:too\s+)?(?:much\s+)?like\s+ai|too\s+fake|looks?\s+fake|unnatural|not\s+looking\s+at\s+(?:the\s+)?camera|less\s+ai|make\s+it\s+more\s+real)\b/i.test(
      text,
    )
  );
}

export const MULTI_PHOTO_PRESETS: MultiPhotoPreset[] = [
  {
    id: "duo-cafe",
    name: "Coffee Shop Hangout",
    description: "Laughing together over lattes at a sunlit outdoor café",
    badge: "Duo Scene",
    recommendedAspect: "4:3",
    modes: ["separate", "same_couple"],
    buildPrompt: ([a, b], grouping) =>
      grouping === "same_couple"
        ? "Sitting together at a cozy sunlit outdoor café table, smiling and laughing warmly over iced lattes, candid 35mm photography with soft golden afternoon bokeh"
        : `${a} and ${b} sitting together at a cozy sunlit outdoor café table, smiling and talking warmly over iced lattes, candid 35mm photography with soft golden afternoon bokeh`,
  },
  {
    id: "duo-street-walk",
    name: "Candid City Walk",
    description: "Walking side-by-side down a warm golden-hour street",
    badge: "Duo Scene",
    recommendedAspect: "4:3",
    modes: ["separate", "same_couple"],
    buildPrompt: ([a, b], grouping) =>
      grouping === "same_couple"
        ? "Walking hand-in-hand down a charming European cobblestone street at golden hour, smiling naturally toward the camera, Leica 50mm candid street photography"
        : `${a} and ${b} walking side-by-side down a charming European cobblestone street at golden hour, smiling naturally toward the camera, Leica 50mm candid street photography`,
  },
  {
    id: "duo-studio",
    name: "Editorial Duo Portrait",
    description: "Clean magazine-grade studio portrait with both people",
    badge: "Studio",
    recommendedAspect: "4:3",
    modes: ["separate", "same_couple"],
    buildPrompt: ([a, b], grouping) =>
      grouping === "same_couple"
        ? "Editorial magazine couple portrait standing close together against a clean neutral charcoal studio backdrop, soft sculpted studio key lighting, sharp focus on both faces"
        : `Editorial magazine duo portrait of ${a} and ${b} standing close together against a clean neutral charcoal studio backdrop, soft sculpted studio key lighting, sharp focus on both faces`,
  },
  {
    id: "duo-beach-sunset",
    name: "Sunset Beach Together",
    description: "Relaxed golden-hour ocean photo with warm coastal light",
    badge: "Travel",
    recommendedAspect: "16:9",
    modes: ["separate", "same_couple"],
    buildPrompt: ([a, b], grouping) =>
      grouping === "same_couple"
        ? "Standing together on a scenic ocean beach at sunset, relaxed natural smiles, warm golden horizon glow, gentle ocean waves behind them, shot on 35mm film"
        : `${a} and ${b} standing together on a scenic ocean beach at sunset, relaxed natural smiles, warm golden horizon glow, gentle ocean waves behind them, shot on 35mm film`,
  },
  {
    id: "duo-tokyo-night",
    name: "Tokyo Neon Night",
    description: "Cinematic rain-slicked neon night street together",
    badge: "Cinematic",
    recommendedAspect: "16:9",
    modes: ["separate", "same_couple"],
    buildPrompt: ([a, b], grouping) =>
      grouping === "same_couple"
        ? "Standing close together in a cinematic rain-slicked Tokyo alleyway at night, glowing neon signs reflecting on wet pavement, warm skin lighting, shallow depth of field"
        : `${a} and ${b} standing together in a cinematic rain-slicked Tokyo alleyway at night, glowing neon signs reflecting on wet pavement, warm skin lighting, shallow depth of field`,
  },
  {
    id: "duo-paris-selfie",
    name: "Paris Travel Selfie",
    description: "Candid vacation selfie overlooking the Eiffel Tower",
    badge: "Travel",
    recommendedAspect: "4:3",
    modes: ["separate", "same_couple"],
    buildPrompt: ([a, b], grouping) =>
      grouping === "same_couple"
        ? "Candid handheld travel selfie smiling happily side-by-side on a sunny Parisian terrace with the Eiffel Tower visible in the softly blurred background"
        : `Candid handheld travel selfie of ${a} and ${b} smiling happily side-by-side on a sunny Parisian terrace with the Eiffel Tower visible in the softly blurred background`,
  },
  {
    id: "duo-dinner-date",
    name: "Candlelit Rooftop Dinner",
    description: "Warm romantic dinner overlooking city skyline lights at dusk",
    badge: "Couple",
    recommendedAspect: "4:3",
    modes: ["same_couple", "separate"],
    buildPrompt: ([a, b], grouping) =>
      grouping === "same_couple"
        ? "Dressed in chic evening attire at a candlelit rooftop restaurant overlooking twinkling city skyline lights at twilight, warm intimate glow, natural joyful smiles, 50mm f/1.4"
        : `${a} and ${b} dressed in chic evening attire at a candlelit rooftop restaurant overlooking city skyline lights at twilight, warm candle glow, natural joyful smiles, 50mm f/1.4`,
  },
  {
    id: "solo-executive",
    name: "Executive Editorial Portrait",
    description: "Ultra-accurate multi-angle studio headshot in modern office",
    badge: "Multi-Angle",
    recommendedAspect: "3:4",
    modes: ["same_person"],
    buildPrompt: () =>
      "Confident editorial portrait in a sunlit modern architectural office wearing a tailored charcoal blazer, natural studio key light, crisp 85mm f/1.4 shallow depth of field",
  },
  {
    id: "solo-travel-italy",
    name: "Amalfi Coast Golden Hour",
    description: "Candid Mediterranean coastal travel portrait at sunset",
    badge: "Travel",
    recommendedAspect: "4:3",
    modes: ["same_person"],
    buildPrompt: () =>
      "Relaxed candid travel portrait leaning against a sunlit stone terrace overlooking the Amalfi Coast at golden hour, warm coastal breeze, crisp Leica 35mm photography",
  },
  {
    id: "solo-tokyo-street",
    name: "Tokyo Night Film Still",
    description: "Atmospheric 35mm cinematic portrait in neon-lit Tokyo",
    badge: "Cinematic",
    recommendedAspect: "16:9",
    modes: ["same_person"],
    buildPrompt: () =>
      "Cinematic 35mm film portrait standing in a rain-slicked Tokyo street at night, glowing warm and cyan neon reflections, shallow depth of field, natural film grain",
  },
  {
    id: "duo-outfit-transfer",
    name: "Wear Outfit from Photo 2",
    description: "Dress Subject 1 in the exact outfit/clothing shown in Photo 2",
    badge: "Wardrobe",
    recommendedAspect: "3:4",
    modes: ["separate"],
    buildPrompt: ([a, b]) =>
      `${a} wearing the exact outfit and jacket from ${b}, natural studio lighting, realistic fabric drape and fit while keeping the face and hair of ${a} completely unchanged`,
  },
  {
    id: "duo-scene-transfer",
    name: "Place Subject 1 in Photo 2's World",
    description: "Seamlessly place Subject 1 into the setting/location of Photo 2",
    badge: "Composite",
    recommendedAspect: "4:3",
    modes: ["separate"],
    buildPrompt: ([a, b]) =>
      `Place ${a} naturally inside the exact environment and background of ${b}, matching the lighting direction, shadows, color temperature, and depth of field seamlessly`,
  },
];

export function getPresetsForGrouping(
  grouping: LocalCastGrouping,
): MultiPhotoPreset[] {
  return MULTI_PHOTO_PRESETS.filter(
    (p) => !p.modes || p.modes.includes(grouping),
  );
}

export function buildQuickMultiPhotoIdeas(
  tags: string[],
  grouping: LocalCastGrouping = "separate",
): string[] {
  if (grouping === "same_couple") {
    return [
      "Sitting together at a sunlit Parisian café laughing over lattes",
      "Walking together along a scenic golden-hour beach at sunset",
      "Candlelit rooftop dinner overlooking twinkling city lights at night",
      "Cozy winter cabin vacation photo in matching knit sweaters",
    ];
  }
  if (grouping === "same_person") {
    return [
      "Editorial portrait in a sunlit modern loft wearing a tailored wool coat",
      "Candid golden-hour travel photo overlooking the Amalfi Coast",
      "Cinematic 35mm street portrait in Tokyo at night with neon reflections",
    ];
  }
  const uniqueTags = Array.from(new Set(tags));
  const [a = "@PersonA", b = "@PersonB", c] = uniqueTags;
  if (uniqueTags.length === 1) {
    return [
      `${a} in a sunlit Parisian café enjoying espresso at golden hour`,
      `Editorial studio portrait of ${a} with crisp rim lighting`,
      `Candid 35mm travel photo of ${a} on a scenic mountain overlook`,
    ];
  }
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
