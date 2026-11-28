import type { CloudinaryUploadResult } from "../types";

export async function dataUrlToFile(
  dataUrl: string,
  filename = "alterx-photo.png",
): Promise<File> {
  const res = await fetch(dataUrl);
  const blob = await res.blob();
  const ext = blob.type.split("/")[1]?.replace("jpeg", "jpg") || "png";
  const finalName = filename.includes(".") ? filename : `${filename}.${ext}`;
  return new File([blob], finalName, { type: blob.type || "image/png" });
}

export async function uploadImageToCloudinary(
  file: File,
  onProgress?: (percent: number) => void,
): Promise<CloudinaryUploadResult> {
  const cloudName = import.meta.env.VITE_CLOUDINARY_CLOUD_NAME;
  const uploadPreset = import.meta.env.VITE_CLOUDINARY_UPLOAD_PRESET;

  if (!cloudName || !uploadPreset) {
    throw new Error("Cloudinary upload is not configured.");
  }

  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    const formData = new FormData();
    formData.append("file", file);
    formData.append("upload_preset", uploadPreset);

    xhr.upload.addEventListener("progress", (event) => {
      if (event.lengthComputable && onProgress) {
        onProgress(Math.round((event.loaded / event.total) * 100));
      }
    });

    xhr.addEventListener("load", () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        try {
          resolve(JSON.parse(xhr.responseText) as CloudinaryUploadResult);
        } catch {
          reject(new Error("Invalid response from Cloudinary"));
        }
        return;
      }
      try {
        const body = JSON.parse(xhr.responseText) as {
          error?: { message?: string };
        };
        reject(
          new Error(body.error?.message ?? `Upload failed (${xhr.status})`),
        );
      } catch {
        reject(new Error(`Upload failed (${xhr.status})`));
      }
    });

    xhr.addEventListener("error", () => {
      reject(new Error("Upload failed. Check your connection."));
    });

    xhr.addEventListener("abort", () => reject(new Error("Upload cancelled")));

    xhr.open(
      "POST",
      `https://api.cloudinary.com/v1_1/${cloudName}/image/upload`,
    );

    xhr.send(formData);
  });
}

export interface CloudinaryVideoUploadResult extends CloudinaryUploadResult {
  duration?: number;
  frame_rate?: number;
}

export async function uploadVideoToCloudinary(
  file: File,
  onProgress?: (percent: number) => void,
): Promise<CloudinaryVideoUploadResult> {
  const cloudName = import.meta.env.VITE_CLOUDINARY_CLOUD_NAME;
  const uploadPreset = import.meta.env.VITE_CLOUDINARY_UPLOAD_PRESET;

  if (!cloudName || !uploadPreset) {
    throw new Error("Cloudinary upload is not configured.");
  }

  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    const formData = new FormData();
    formData.append("file", file);
    formData.append("upload_preset", uploadPreset);

    xhr.upload.addEventListener("progress", (event) => {
      if (event.lengthComputable && onProgress) {
        onProgress(Math.round((event.loaded / event.total) * 100));
      }
    });

    xhr.addEventListener("load", () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        try {
          resolve(JSON.parse(xhr.responseText) as CloudinaryVideoUploadResult);
        } catch {
          reject(new Error("Invalid response from Cloudinary"));
        }
        return;
      }
      try {
        const body = JSON.parse(xhr.responseText) as {
          error?: { message?: string };
        };
        reject(
          new Error(body.error?.message ?? `Video upload failed (${xhr.status})`),
        );
      } catch {
        reject(new Error(`Video upload failed (${xhr.status})`));
      }
    });

    xhr.addEventListener("error", () => {
      reject(new Error("Video upload failed. Check your connection."));
    });

    xhr.addEventListener("abort", () =>
      reject(new Error("Video upload cancelled")),
    );

    xhr.open(
      "POST",
      `https://api.cloudinary.com/v1_1/${cloudName}/video/upload`,
    );

    xhr.send(formData);
  });
}

export async function uploadRawSubtitleToCloudinary(
  srtContent: string,
  filename = "alterx-captions.srt",
): Promise<CloudinaryUploadResult> {
  const cloudName = import.meta.env.VITE_CLOUDINARY_CLOUD_NAME;
  const uploadPreset = import.meta.env.VITE_CLOUDINARY_UPLOAD_PRESET;

  if (!cloudName || !uploadPreset) {
    throw new Error("Cloudinary upload is not configured.");
  }

  const blob = new Blob([srtContent], { type: "text/plain;charset=utf-8" });
  const file = new File([blob], filename, { type: "text/plain" });
  const formData = new FormData();
  formData.append("file", file);
  formData.append("upload_preset", uploadPreset);

  const res = await fetch(
    `https://api.cloudinary.com/v1_1/${cloudName}/raw/upload`,
    {
      method: "POST",
      body: formData,
    },
  );
  if (!res.ok) {
    throw new Error(`Subtitle upload failed (${res.status})`);
  }
  return (await res.json()) as CloudinaryUploadResult;
}
