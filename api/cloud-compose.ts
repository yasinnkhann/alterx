import { GoogleGenAI } from "@google/genai";
import { metric } from "@vercel/functions";
import { generateText } from "ai";

type CloudModelId = "gemini-nano-banana-2.1" | "gemini-3-pro-image";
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

const ALLOWED_MODELS = new Set<CloudModelId>([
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

function normalizeMimeType(
  raw: string | null | undefined,
): "image/jpeg" | "image/png" | "image/webp" {
  const clean = (raw || "").split(";")[0].trim().toLowerCase();
  if (clean === "image/png") return "image/png";
  if (clean === "image/webp") return "image/webp";
  return "image/jpeg";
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
  const hasDirectGeminiKey = Boolean(process.env.GEMINI_API_KEY?.trim());
  const hasGatewayAuth = Boolean(
    process.env.AI_GATEWAY_API_KEY?.trim() ||
      process.env.VERCEL_OIDC_TOKEN?.trim() ||
      request.headers.get("x-vercel-oidc-token")?.trim(),
  );
  const defaultProvider = hasDirectGeminiKey
    ? "gemini-direct"
    : hasGatewayAuth
      ? "vercel-ai-gateway"
      : null;

  return {
    serverConfigured: Boolean(defaultProvider),
    defaultProvider,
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
    lower.includes("invalid api key")
  ) {
    return {
      status: 401,
      code: "INVALID_API_KEY",
      message:
        "Authentication failed. Check your Gemini API key or Vercel AI Gateway credentials.",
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
        "Vercel AI Gateway needs a verified payment method on file to unlock Gateway credits — or paste your own Google AI Studio Gemini API key in Cloud AI Settings.",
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
        "Vercel AI Gateway credits are empty. Top up Gateway credits on Vercel or paste your own Google AI Studio Gemini API key in Cloud AI Settings.",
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
        "Your Google AI Studio key is on the Free Tier, which has 0 quota for Gemini Nano Banana image generation. Enable Pay-as-you-go billing in Google AI Studio (~$0.03/image) or add credits in Vercel AI Gateway.",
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
    lower.includes("blocked")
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
          id: "gemini-nano-banana-2.1",
          name: "Nano Banana 2.1",
          gatewayId: "google/gemini-nano-banana-2.1",
          description: "Fast frontier multi-photo realism (~6s)",
        },
        {
          id: "gemini-3-pro-image",
          name: "Nano Banana Pro",
          gatewayId: "google/gemini-3-pro-image",
          description: "Highest fidelity for complex poses & lighting (~12s)",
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
  let model: CloudModelId = "gemini-nano-banana-2.1";
  let provider: "gemini-byok" | "gemini-direct" | "vercel-ai-gateway" | "none" =
    "none";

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

    // Determine authentication path:
    // 1. Optional user-supplied BYOK key via x-gemini-api-key header (never logged)
    // 2. Server GEMINI_API_KEY env var (direct @google/genai Interactions API)
    // 3. Server Vercel AI Gateway (OIDC token on Vercel or AI_GATEWAY_API_KEY)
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
          "Cloud AI needs either Vercel AI Gateway auth or a Google AI Studio API key. Add your Gemini API key in Cloud AI Settings or configure GEMINI_API_KEY on Vercel.",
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
