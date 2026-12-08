import { GoogleGenAI } from "@google/genai";
import { metric } from "@vercel/functions";
import { generateText } from "ai";

type CloudModelId =
  | "cf-flux-2-dev"
  | "cf-flux-2-klein-9b"
  | "gemini-nano-banana-2.1"
  | "gemini-3-pro-image";
type CloudAspectRatio = "auto" | "4:3" | "16:9" | "1:1" | "3:4" | "9:16";
type CloudImageSize = "1K" | "2K";

interface CloudComposeImageInput {
  dataUrl?: string;
  url?: string;
}

interface CloudComposeBody {
  prompt?: string;
  model?: string;
  aspectRatio?: string;
  imageSize?: string;
  images?: CloudComposeImageInput[];
}

interface ResolvedImage {
  base64: string;
  mimeType: "image/jpeg" | "image/png" | "image/webp";
}

const CLOUDFLARE_MODEL_MAP: Record<
  "cf-flux-2-dev" | "cf-flux-2-klein-9b",
  { cfModel: string; steps?: number; maxInputImages: number }
> = {
  "cf-flux-2-dev": {
    cfModel: "@cf/black-forest-labs/flux-2-dev",
    steps: 20,
    maxInputImages: 4,
  },
  "cf-flux-2-klein-9b": {
    cfModel: "@cf/black-forest-labs/flux-2-klein-9b",
    // Distilled Klein 9B uses fixed 4 steps — passing steps throws an error on Cloudflare
    maxInputImages: 4,
  },
};

const ALLOWED_MODELS = new Set<CloudModelId>([
  "cf-flux-2-dev",
  "cf-flux-2-klein-9b",
  "gemini-nano-banana-2.1",
  "gemini-3-pro-image",
]);

const ALLOWED_ASPECT_RATIOS = new Set<CloudAspectRatio>([
  "auto",
  "4:3",
  "16:9",
  "1:1",
  "3:4",
  "9:16",
]);

const ALLOWED_IMAGE_SIZES = new Set<CloudImageSize>(["1K", "2K"]);

const MAX_IMAGES = 6;
const MAX_REMOTE_IMAGE_BYTES = 8 * 1024 * 1024;
const DATA_URL_RE = /^data:(image\/(?:jpeg|jpg|png|webp));base64,([A-Za-z0-9+/=]+)$/i;
const SAFE_CF_ACCOUNT_RE = /^[a-fA-F0-9]{16,64}$/;

function isCloudflareModel(
  model: CloudModelId,
): model is "cf-flux-2-dev" | "cf-flux-2-klein-9b" {
  return model === "cf-flux-2-dev" || model === "cf-flux-2-klein-9b";
}

function normalizeMimeType(
  raw: string | null | undefined,
): "image/jpeg" | "image/png" | "image/webp" {
  const clean = (raw || "").split(";")[0].trim().toLowerCase();
  if (clean === "image/png") return "image/png";
  if (clean === "image/webp") return "image/webp";
  return "image/jpeg";
}

function sniffBase64Mime(base64: string): "image/jpeg" | "image/png" | "image/webp" {
  if (base64.startsWith("iVBORw0KGgo")) return "image/png";
  if (base64.startsWith("UklGR")) return "image/webp";
  return "image/jpeg";
}

function computeCloudflareDimensions(
  aspectRatio: CloudAspectRatio,
  isMultiPhoto: boolean,
): { width: number; height: number } {
  switch (aspectRatio) {
    case "4:3":
      return { width: 1024, height: 768 };
    case "16:9":
      return { width: 1024, height: 576 };
    case "1:1":
      return { width: 1024, height: 1024 };
    case "3:4":
      return { width: 768, height: 1024 };
    case "9:16":
      return { width: 576, height: 1024 };
    default:
      return isMultiPhoto
        ? { width: 1024, height: 768 }
        : { width: 1024, height: 1024 };
  }
}

function isSafeRemoteUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== "https:") return false;
    const host = parsed.hostname.toLowerCase();
    if (
      host === "localhost" ||
      host.endsWith(".local") ||
      host.endsWith(".internal") ||
      host === "0.0.0.0" ||
      host.startsWith("127.") ||
      host.startsWith("10.") ||
      host.startsWith("192.168.") ||
      host.startsWith("169.254.") ||
      host === "::1" ||
      host === "[::1]" ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(host)
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

async function resolveImageInput(
  item: CloudComposeImageInput,
): Promise<ResolvedImage> {
  if (typeof item.dataUrl === "string" && item.dataUrl.trim()) {
    const match = DATA_URL_RE.exec(item.dataUrl.trim());
    if (!match) {
      throw new Error(
        "Unsupported image encoding. Please use JPG, PNG, or WEBP images.",
      );
    }
    return {
      mimeType: normalizeMimeType(match[1]),
      base64: match[2],
    };
  }

  if (typeof item.url === "string" && item.url.trim()) {
    const targetUrl = item.url.trim();
    if (!isSafeRemoteUrl(targetUrl)) {
      throw new Error("Remote image URL must be a public HTTPS address.");
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15_000);
    try {
      const res = await fetch(targetUrl, { signal: controller.signal });
      if (!res.ok) {
        throw new Error(`Could not fetch reference image (HTTP ${res.status}).`);
      }
      const contentType = res.headers.get("content-type") || "image/jpeg";
      if (!contentType.toLowerCase().startsWith("image/")) {
        throw new Error("Remote URL did not return an image.");
      }
      const arrayBuf = await res.arrayBuffer();
      if (arrayBuf.byteLength === 0 || arrayBuf.byteLength > MAX_REMOTE_IMAGE_BYTES) {
        throw new Error("Reference image exceeds the 8 MB limit.");
      }
      return {
        mimeType: normalizeMimeType(contentType),
        base64: Buffer.from(arrayBuf).toString("base64"),
      };
    } finally {
      clearTimeout(timer);
    }
  }

  throw new Error("Each reference image must include image data or an HTTPS URL.");
}

function detectServerAuth(request: Request) {
  const hasCloudflareServer = Boolean(
    process.env.CLOUDFLARE_ACCOUNT_ID?.trim() &&
      process.env.CLOUDFLARE_API_TOKEN?.trim(),
  );
  const hasDirectGeminiKey = Boolean(process.env.GEMINI_API_KEY?.trim());
  const hasGatewayAuth = Boolean(
    process.env.AI_GATEWAY_API_KEY?.trim() ||
      process.env.VERCEL_OIDC_TOKEN?.trim() ||
      request.headers.get("x-vercel-oidc-token")?.trim(),
  );
  const defaultProvider = hasCloudflareServer
    ? "cloudflare-server"
    : hasDirectGeminiKey
      ? "gemini-direct"
      : hasGatewayAuth
        ? "vercel-ai-gateway"
        : null;

  return {
    serverConfigured: Boolean(defaultProvider),
    defaultProvider,
    hasCloudflareServer,
    hasGatewayAuth,
    hasDirectGeminiKey,
  };
}

function classifyError(err: unknown): {
  status: number;
  code: string;
  message: string;
} {
  const raw = err instanceof Error ? err.message : String(err || "Unknown error");
  const lower = raw.toLowerCase();

  if (
    lower.includes("401") ||
    lower.includes("api_key_invalid") ||
    lower.includes("api key not valid") ||
    lower.includes("unauthorized") ||
    lower.includes("unauthenticated") ||
    lower.includes("invalid api key") ||
    lower.includes("authentication error") ||
    lower.includes("invalid access token")
  ) {
    return {
      status: 401,
      code: "INVALID_API_KEY",
      message:
        "Authentication failed. Double-check your API key / token and Account ID.",
    };
  }
  if (
    lower.includes("customer_verification_required") ||
    lower.includes("credit card") ||
    lower.includes("payment method")
  ) {
    return {
      status: 403,
      code: "VERIFICATION_REQUIRED",
      message:
        "Vercel AI Gateway needs a verified payment method on file — switch to Free Cloudflare FLUX.2 (no card required) or use a billed Gemini key.",
    };
  }
  if (
    lower.includes("402") ||
    lower.includes("insufficient_funds") ||
    lower.includes("quota_for_entity_exceeded") ||
    lower.includes("insufficient credits") ||
    lower.includes("out of credits")
  ) {
    return {
      status: 402,
      code: "INSUFFICIENT_CREDITS",
      message:
        "Credits are empty on this provider. Switch to Free Cloudflare FLUX.2 (10,000 Neurons/day, no card) or top up credits.",
    };
  }
  if (
    lower.includes("limit: 0") ||
    lower.includes("free tier") ||
    lower.includes("ai.dev/rate-limit")
  ) {
    return {
      status: 402,
      code: "FREE_TIER_NO_IMAGE_QUOTA",
      message:
        "Your Google AI Studio key is on the Free Tier (0 quota for Nano Banana). Switch to Free Cloudflare FLUX.2 (no card required) or enable Pay-as-you-go billing on AI Studio.",
    };
  }
  if (
    lower.includes("daily free allocation") ||
    lower.includes("neuron") ||
    lower.includes("10,000")
  ) {
    return {
      status: 429,
      code: "CF_DAILY_LIMIT",
      message:
        "You reached Cloudflare's free daily 10,000-Neuron limit (resets at 00:00 UTC). Switch to Local Mac AI ($0 unlimited) in the meantime!",
    };
  }
  if (
    lower.includes("429") ||
    lower.includes("rate limit") ||
    lower.includes("too_many_requests") ||
    lower.includes("resource_exhausted") ||
    lower.includes("quota")
  ) {
    return {
      status: 429,
      code: "RATE_LIMITED",
      message:
        "Cloud AI is temporarily rate-limited. Wait a few seconds and try again.",
    };
  }
  if (
    lower.includes("safety") ||
    lower.includes("prohibited") ||
    lower.includes("blocked") ||
    lower.includes("nsfw")
  ) {
    return {
      status: 422,
      code: "SAFETY_BLOCKED",
      message:
        "The model declined to generate this prompt due to safety filters. Try rephrasing the scene description.",
    };
  }

  return {
    status: 500,
    code: "GENERATION_FAILED",
    message: raw.slice(0, 320) || "Cloud AI generation failed.",
  };
}

export async function GET(request: Request): Promise<Response> {
  const auth = detectServerAuth(request);
  return Response.json(
    {
      ok: true,
      ...auth,
      models: [
        {
          id: "cf-flux-2-dev",
          name: "FLUX.2 [dev] 32B",
          provider: "cloudflare",
          freeNoCard: true,
          description: "Free 32B multi-photo realism via Cloudflare Workers AI (no card, ~2-4/day)",
        },
        {
          id: "cf-flux-2-klein-9b",
          name: "FLUX.2 Klein 9B",
          provider: "cloudflare",
          freeNoCard: true,
          description: "Fast free 9B multi-photo via Cloudflare Workers AI (no card, ~5-6/day)",
        },
        {
          id: "gemini-nano-banana-2.1",
          name: "Nano Banana 2.1",
          provider: "google",
          freeNoCard: false,
          gatewayId: "google/gemini-nano-banana-2.1",
          description: "Fast frontier multi-photo realism (~6s, paid tier)",
        },
        {
          id: "gemini-3-pro-image",
          name: "Nano Banana Pro",
          provider: "google",
          freeNoCard: false,
          gatewayId: "google/gemini-3-pro-image",
          description: "Highest fidelity for complex poses & lighting (~12s, paid tier)",
        },
      ],
    },
    {
      headers: {
        "Cache-Control": "no-store",
      },
    },
  );
}

export async function POST(request: Request): Promise<Response> {
  const startedAt = performance.now();
  let model: CloudModelId = "cf-flux-2-dev";
  let provider:
    | "cloudflare-byok"
    | "cloudflare-server"
    | "gemini-byok"
    | "gemini-direct"
    | "vercel-ai-gateway"
    | "none" = "none";

  try {
    let body: CloudComposeBody;
    try {
      body = (await request.json()) as CloudComposeBody;
    } catch {
      return Response.json(
        { error: "Invalid JSON request body.", code: "BAD_REQUEST" },
        { status: 400 },
      );
    }

    const prompt = typeof body.prompt === "string" ? body.prompt.trim() : "";
    if (!prompt) {
      return Response.json(
        { error: "Please enter a scene prompt.", code: "BAD_REQUEST" },
        { status: 400 },
      );
    }
    if (prompt.length > 4000) {
      return Response.json(
        { error: "Prompt is too long (max 4,000 characters).", code: "BAD_REQUEST" },
        { status: 400 },
      );
    }

    if (body.model && ALLOWED_MODELS.has(body.model as CloudModelId)) {
      model = body.model as CloudModelId;
    }

    const aspectRatio: CloudAspectRatio =
      body.aspectRatio && ALLOWED_ASPECT_RATIOS.has(body.aspectRatio as CloudAspectRatio)
        ? (body.aspectRatio as CloudAspectRatio)
        : "auto";

    const imageSize: CloudImageSize =
      body.imageSize && ALLOWED_IMAGE_SIZES.has(body.imageSize as CloudImageSize)
        ? (body.imageSize as CloudImageSize)
        : "1K";

    const rawImages = Array.isArray(body.images) ? body.images : [];
    if (rawImages.length === 0) {
      return Response.json(
        { error: "At least one reference photo is required.", code: "BAD_REQUEST" },
        { status: 400 },
      );
    }
    if (rawImages.length > MAX_IMAGES) {
      return Response.json(
        {
          error: `Up to ${MAX_IMAGES} reference photos can be sent at once.`,
          code: "BAD_REQUEST",
        },
        { status: 400 },
      );
    }

    const resolvedImages = await Promise.all(rawImages.map(resolveImageInput));

    // =========================================================================
    // PATH A: CLOUDFLARE WORKERS AI (FREE 10,000 NEURONS/DAY · NO CREDIT CARD)
    // =========================================================================
    if (isCloudflareModel(model)) {
      const byokAccountId = request.headers.get("x-cf-account-id")?.trim() || "";
      const byokToken = request.headers.get("x-cf-api-token")?.trim() || "";
      const serverAccountId = process.env.CLOUDFLARE_ACCOUNT_ID?.trim() || "";
      const serverToken = process.env.CLOUDFLARE_API_TOKEN?.trim() || "";

      const accountId = byokAccountId || serverAccountId;
      const apiToken = byokToken || serverToken;

      if (!accountId || !apiToken) {
        return Response.json(
          {
            error:
              "Enter your free Cloudflare Account ID and Workers AI API Token (no credit card required — 10,000 free Neurons/day).",
            code: "MISSING_CF_CREDENTIALS",
          },
          { status: 401 },
        );
      }

      if (!SAFE_CF_ACCOUNT_RE.test(accountId)) {
        return Response.json(
          {
            error:
              "Cloudflare Account ID looks invalid — it should be a 32-character hex ID from your Cloudflare dashboard.",
            code: "INVALID_API_KEY",
          },
          { status: 400 },
        );
      }

      provider = byokToken ? "cloudflare-byok" : "cloudflare-server";
      const spec = CLOUDFLARE_MODEL_MAP[model];
      const cfImages = resolvedImages.slice(0, spec.maxInputImages);
      const dims = computeCloudflareDimensions(aspectRatio, cfImages.length > 1);

      const form = new FormData();
      form.append("prompt", prompt);
      form.append("width", String(dims.width));
      form.append("height", String(dims.height));
      if (spec.steps) {
        form.append("steps", String(spec.steps));
      }

      cfImages.forEach((img, idx) => {
        const bytes = Buffer.from(img.base64, "base64");
        const ext =
          img.mimeType === "image/png"
            ? "png"
            : img.mimeType === "image/webp"
              ? "webp"
              : "jpg";
        const blob = new Blob([bytes], { type: img.mimeType });
        form.append(`input_image_${idx}`, blob, `ref_${idx}.${ext}`);
      });

      const cfUrl = `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(accountId)}/ai/run/${spec.cfModel}`;
      const cfRes = await fetch(cfUrl, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiToken}`,
        },
        body: form,
      });

      const respContentType = (cfRes.headers.get("content-type") || "").toLowerCase();

      if (!cfRes.ok) {
        let cfErrMsg = `Cloudflare Workers AI returned HTTP ${cfRes.status}.`;
        try {
          if (respContentType.includes("application/json")) {
            const errJson = (await cfRes.json()) as {
              errors?: Array<{ message?: string; code?: number }>;
              messages?: Array<{ message?: string }>;
            };
            const firstErr =
              errJson.errors?.[0]?.message || errJson.messages?.[0]?.message;
            if (firstErr) {
              cfErrMsg = `Cloudflare (${cfRes.status}): ${firstErr}`;
            }
          } else {
            const txt = (await cfRes.text()).trim();
            if (txt) cfErrMsg = `Cloudflare (${cfRes.status}): ${txt.slice(0, 260)}`;
          }
        } catch {
          // keep default message
        }
        throw new Error(cfErrMsg);
      }

      let outBase64 = "";
      let outMime: "image/jpeg" | "image/png" | "image/webp" = "image/jpeg";

      if (respContentType.startsWith("image/")) {
        const arr = await cfRes.arrayBuffer();
        outBase64 = Buffer.from(arr).toString("base64");
        outMime = normalizeMimeType(respContentType);
      } else {
        const cfJson = (await cfRes.json()) as {
          success?: boolean;
          result?: { image?: string };
          image?: string;
          errors?: Array<{ message?: string }>;
        };
        const rawB64 = cfJson.result?.image || cfJson.image || "";
        if (!rawB64) {
          const msg =
            cfJson.errors?.[0]?.message ||
            "Cloudflare Workers AI did not return an image.";
          throw new Error(msg);
        }
        outBase64 = rawB64.includes(",") ? rawB64.split(",")[1] : rawB64;
        outMime = sniffBase64Mime(outBase64);
      }

      const elapsedMs = Math.round(performance.now() - startedAt);
      metric("cloud_compose.requests", 1, {
        outcome: "success",
        provider,
        model,
      });
      metric("cloud_compose.duration_ms", elapsedMs, {
        outcome: "success",
        provider,
        model,
      });

      return Response.json({
        ok: true,
        imageDataUrl: `data:${outMime};base64,${outBase64}`,
        mimeType: outMime,
        model,
        provider,
        elapsedMs,
      });
    }

    // =========================================================================
    // PATH B: GOOGLE GEMINI NANO BANANA (DIRECT INTERACTIONS API OR AI GATEWAY)
    // =========================================================================
    const byokKey = request.headers.get("x-gemini-api-key")?.trim() || "";
    const serverGeminiKey = process.env.GEMINI_API_KEY?.trim() || "";
    const auth = detectServerAuth(request);

    const directApiKey = byokKey || serverGeminiKey;

    if (directApiKey) {
      provider = byokKey ? "gemini-byok" : "gemini-direct";
      const ai = new GoogleGenAI({
        apiKey: directApiKey,
        apiVersion: "v1beta",
      });

      const interaction = await ai.interactions.create(
        {
          model,
          input: [
            { type: "text", text: prompt },
            ...resolvedImages.map((img) => ({
              type: "image" as const,
              mime_type: img.mimeType,
              data: img.base64,
            })),
          ],
          response_format: {
            type: "image",
            mime_type: "image/jpeg",
            ...(aspectRatio !== "auto" ? { aspect_ratio: aspectRatio } : {}),
            image_size: imageSize,
          },
        },
        {
          // Avoid 34s SDK backoff loops on hard Free Tier (limit: 0) or billing errors
          retries: { strategy: "none" },
        },
      );

      const outImg = interaction.output_image;
      if (!outImg?.data) {
        const refusalText = interaction.output_text?.trim();
        metric("cloud_compose.requests", 1, {
          outcome: "no_image",
          provider,
          model,
        });
        return Response.json(
          {
            error:
              refusalText ||
              "Gemini completed the request without returning an image. Try describing the scene more clearly.",
            code: "NO_IMAGE_RETURNED",
          },
          { status: 422 },
        );
      }

      const outMime = normalizeMimeType(outImg.mime_type || "image/jpeg");
      const elapsedMs = Math.round(performance.now() - startedAt);

      metric("cloud_compose.requests", 1, {
        outcome: "success",
        provider,
        model,
      });
      metric("cloud_compose.duration_ms", elapsedMs, {
        outcome: "success",
        provider,
        model,
      });

      return Response.json({
        ok: true,
        imageDataUrl: `data:${outMime};base64,${outImg.data}`,
        mimeType: outMime,
        model,
        provider,
        elapsedMs,
        interactionId: interaction.id,
      });
    }

    if (auth.hasGatewayAuth) {
      provider = "vercel-ai-gateway";
      const gatewayModelId = `google/${model}`;

      const googleOptions: Record<string, unknown> = {
        responseModalities: ["TEXT", "IMAGE"],
      };
      const imageConfig: Record<string, string> = {
        imageSize,
      };
      if (aspectRatio !== "auto") {
        imageConfig.aspectRatio = aspectRatio;
      }
      googleOptions.imageConfig = imageConfig;

      const result = await generateText({
        model: gatewayModelId,
        messages: [
          {
            role: "user",
            content: [
              { type: "text", text: prompt },
              ...resolvedImages.map((img) => ({
                type: "file" as const,
                data: Buffer.from(img.base64, "base64"),
                mediaType: img.mimeType,
              })),
            ],
          },
        ],
        providerOptions: {
          google: googleOptions as Record<string, never>,
        },
      });

      const imageFile = result.files?.find((f) =>
        f.mediaType?.startsWith("image/"),
      );

      if (!imageFile) {
        metric("cloud_compose.requests", 1, {
          outcome: "no_image",
          provider,
          model,
        });
        return Response.json(
          {
            error:
              result.text?.trim() ||
              "Cloud AI did not return an image for this prompt. Try adjusting your description.",
            code: "NO_IMAGE_RETURNED",
          },
          { status: 422 },
        );
      }

      const outMime = normalizeMimeType(imageFile.mediaType);
      const outBase64 =
        imageFile.base64 || Buffer.from(imageFile.uint8Array).toString("base64");
      const elapsedMs = Math.round(performance.now() - startedAt);

      metric("cloud_compose.requests", 1, {
        outcome: "success",
        provider,
        model,
      });
      metric("cloud_compose.duration_ms", elapsedMs, {
        outcome: "success",
        provider,
        model,
      });

      return Response.json({
        ok: true,
        imageDataUrl: `data:${outMime};base64,${outBase64}`,
        mimeType: outMime,
        model,
        provider,
        elapsedMs,
      });
    }

    return Response.json(
      {
        error:
          "Cloud AI needs either a free Cloudflare Workers AI token (no credit card), Vercel AI Gateway credits, or a billed Google AI Studio API key.",
        code: "MISSING_API_KEY",
      },
      { status: 401 },
    );
  } catch (err) {
    const elapsedMs = Math.round(performance.now() - startedAt);
    const classified = classifyError(err);
    console.error("[cloud-compose] Generation failed:", {
      code: classified.code,
      status: classified.status,
      provider,
      model,
      elapsedMs,
    });
    metric("cloud_compose.requests", 1, {
      outcome: "error",
      provider,
      model,
    });
    metric("cloud_compose.duration_ms", elapsedMs, {
      outcome: "error",
      provider,
      model,
    });

    return Response.json(
      {
        error: classified.message,
        code: classified.code,
      },
      { status: classified.status },
    );
  }
}
