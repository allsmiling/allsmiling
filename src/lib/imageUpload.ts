"use client";

import type { SupabaseClient } from "@supabase/supabase-js";

const MAX_DIMENSION = 1600;
const DIAMOND_CANVAS_SIZE = 1200;
const DIAMOND_SQUARE_RATIO = 0.62; // 744 * sqrt(2) ≈ 1052px，四邊保留約 74px 白底留白
const WEBP_QUALITY = 0.84;

export type DiamondRotateAngle = 0 | -45 | 45;

export interface UploadImageOptions {
  diamondRotate?: DiamondRotateAngle;
}

/**
 * 將手機拍照或相簿圖片於前端重新繪製至 Canvas：
 * 1. 自動等比縮放至最長邊 <= 1600px，壓縮為 WebP，避免 4–8MB 原圖拖慢官網。
 * 2. 若指定 diamondRotate（-45 或 45），自動將斗方圖稿縮小置中旋轉 45° 呈現於白底正方形畫布，
 *    讓前景清單、商品頁與社群分享縮圖皆為俐落正菱形，且不影響後續補傳的第 2、3 張實拍圖。
 * 3. 透過 Canvas 重新編碼，徹底剝離 EXIF（包含 GPS 定位座標與拍攝裝置資訊），保護工作室隱私。
 */
export async function compressAndStripExif(
  file: File | Blob,
  options?: UploadImageOptions
): Promise<{
  blob: Blob;
  ext: "webp" | "jpg";
  mime: string;
}> {
  const diamondRotate = options?.diamondRotate ?? 0;
  const bitmap = await createImageBitmap(file);
  try {
    const canvas = document.createElement("canvas");

    if (diamondRotate === -45 || diamondRotate === 45) {
      canvas.width = DIAMOND_CANVAS_SIZE;
      canvas.height = DIAMOND_CANVAS_SIZE;
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        throw new Error("無法初始化圖片壓縮畫布");
      }

      // 純白底襯出斗方菱形（與參考視覺一致）
      ctx.fillStyle = "#FFFFFF";
      ctx.fillRect(0, 0, DIAMOND_CANVAS_SIZE, DIAMOND_CANVAS_SIZE);

      // 取中央最大正方形繪製，避免非正方原圖變形
      const srcSide = Math.min(bitmap.width, bitmap.height);
      const sx = Math.floor((bitmap.width - srcSide) / 2);
      const sy = Math.floor((bitmap.height - srcSide) / 2);
      const drawSide = Math.round(DIAMOND_CANVAS_SIZE * DIAMOND_SQUARE_RATIO);

      ctx.save();
      ctx.translate(DIAMOND_CANVAS_SIZE / 2, DIAMOND_CANVAS_SIZE / 2);
      ctx.rotate((diamondRotate * Math.PI) / 180);
      ctx.drawImage(
        bitmap,
        sx,
        sy,
        srcSide,
        srcSide,
        -drawSide / 2,
        -drawSide / 2,
        drawSide,
        drawSide
      );
      ctx.restore();
    } else {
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

      canvas.width = targetW;
      canvas.height = targetH;
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        throw new Error("無法初始化圖片壓縮畫布");
      }

      ctx.drawImage(bitmap, 0, 0, targetW, targetH);
    }

    const webpBlob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/webp", WEBP_QUALITY)
    );

    if (webpBlob && webpBlob.type === "image/webp") {
      return { blob: webpBlob, ext: "webp", mime: "image/webp" };
    }

    const jpegBlob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/jpeg", 0.86)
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
  file: File | Blob,
  options?: UploadImageOptions
): Promise<string> {
  const { blob, ext, mime } = await compressAndStripExif(file, options);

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

/**
 * 將已上傳的方圖重新轉成白底縮放 45° 正菱形並存成新圖（免重新找原圖上傳）
 */
export async function rotateExistingImageToDiamond(
  supabase: SupabaseClient,
  imageUrl: string,
  angle: -45 | 45
): Promise<string> {
  const res = await fetch(imageUrl, { mode: "cors" });
  if (!res.ok) {
    throw new Error("無法讀取原圖片，請重新上傳原圖後再轉菱形");
  }
  const sourceBlob = await res.blob();
  return uploadProductImage(supabase, sourceBlob, { diamondRotate: angle });
}
