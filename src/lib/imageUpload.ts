"use client";

import type { SupabaseClient } from "@supabase/supabase-js";

const MAX_DIMENSION = 1600;
const WEBP_QUALITY = 0.82;

/**
 * 將手機拍照或相簿圖片於前端重新繪製至 Canvas：
 * 1. 自動等比縮放至最長邊 <= 1600px，壓縮為 WebP，避免 4–8MB 原圖拖慢官網。
 * 2. 透過 Canvas 重新編碼，徹底剝離 EXIF（包含 GPS 定位座標與拍攝裝置資訊），保護工作室隱私。
 */
export async function compressAndStripExif(file: File): Promise<{
  blob: Blob;
  ext: "webp" | "jpg";
  mime: string;
}> {
  const bitmap = await createImageBitmap(file);
  try {
    let targetW = bitmap.width;
    let targetH = bitmap.height;

    if (targetW > MAX_DIMENSION || targetH > MAX_DIMENSION) {
      if (targetW >= targetH) {
        targetH = Math.round((targetH / targetW) * MAX_DIMENSION);
        targetW = MAX_DIMENSION;
      } else {
        targetW = Math.round((targetW / targetH) * MAX_DIMENSION);
        targetH = MAX_DIMENSION;
      }
    }

    const canvas = document.createElement("canvas");
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      throw new Error("無法初始化圖片壓縮畫布");
    }

    ctx.drawImage(bitmap, 0, 0, targetW, targetH);

    const webpBlob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/webp", WEBP_QUALITY)
    );

    if (webpBlob && webpBlob.type === "image/webp") {
      return { blob: webpBlob, ext: "webp", mime: "image/webp" };
    }

    const jpegBlob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/jpeg", 0.85)
    );
    if (!jpegBlob) {
      throw new Error("圖片壓縮失敗，請換一張照片重試");
    }
    return { blob: jpegBlob, ext: "jpg", mime: "image/jpeg" };
  } finally {
    bitmap.close();
  }
}

export async function uploadProductImage(
  supabase: SupabaseClient,
  file: File
): Promise<string> {
  const { blob, ext, mime } = await compressAndStripExif(file);

  const randomPart =
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID().slice(0, 12)
      : Math.random().toString(36).slice(2, 12);

  const filePath = `products/${Date.now()}-${randomPart}.${ext}`;

  const { error: uploadError } = await supabase.storage
    .from("product-images")
    .upload(filePath, blob, {
      contentType: mime,
      cacheControl: "31536000",
      upsert: false,
    });

  if (uploadError) {
    throw new Error(`圖片上傳失敗：${uploadError.message}`);
  }

  const { data } = supabase.storage.from("product-images").getPublicUrl(filePath);
  return data.publicUrl;
}
