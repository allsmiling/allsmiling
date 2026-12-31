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

function isNearWhite(r: number, g: number, b: number, a: number): boolean {
  return a < 16 || (r >= 244 && g >= 244 && b >= 244);
}

/**
 * 偵測圖片是否已經有純白邊（代表先前已轉過白底菱形），並找出實際圖案的最小外接框，
 * 避免重複點擊「左轉／右轉 45°」時每次都被 0.62 倍越縮越小！
 */
function analyzeWhiteBorder(bitmap: ImageBitmap): {
  hasWhiteCorners: boolean;
  sx: number;
  sy: number;
  sw: number;
  sh: number;
} {
  const sampleMax = 300;
  const scale = Math.min(1, sampleMax / Math.max(bitmap.width, bitmap.height));
  const w = Math.max(1, Math.round(bitmap.width * scale));
  const h = Math.max(1, Math.round(bitmap.height * scale));

  const probe = document.createElement("canvas");
  probe.width = w;
  probe.height = h;
  const pctx = probe.getContext("2d", { willReadFrequently: true });
  if (!pctx) {
    const side = Math.min(bitmap.width, bitmap.height);
    return {
      hasWhiteCorners: false,
      sx: Math.floor((bitmap.width - side) / 2),
      sy: Math.floor((bitmap.height - side) / 2),
      sw: side,
      sh: side,
    };
  }

  pctx.drawImage(bitmap, 0, 0, w, h);
  const { data } = pctx.getImageData(0, 0, w, h);

  const pxIsWhite = (x: number, y: number) => {
    const i = (y * w + x) * 4;
    return isNearWhite(data[i], data[i + 1], data[i + 2], data[i + 3]);
  };

  const m = Math.max(1, Math.min(6, Math.floor(Math.min(w, h) * 0.04)));
  const hasWhiteCorners =
    pxIsWhite(m, m) &&
    pxIsWhite(w - 1 - m, m) &&
    pxIsWhite(m, h - 1 - m) &&
    pxIsWhite(w - 1 - m, h - 1 - m);

  if (!hasWhiteCorners) {
    const side = Math.min(bitmap.width, bitmap.height);
    return {
      hasWhiteCorners: false,
      sx: Math.floor((bitmap.width - side) / 2),
      sy: Math.floor((bitmap.height - side) / 2),
      sw: side,
      sh: side,
    };
  }

  let minX = w;
  let minY = h;
  let maxX = 0;
  let maxY = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (!pxIsWhite(x, y)) {
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
      }
    }
  }

  if (maxX <= minX || maxY <= minY) {
    return { hasWhiteCorners: true, sx: 0, sy: 0, sw: bitmap.width, sh: bitmap.height };
  }

  const inv = 1 / scale;
  const sx = Math.max(0, Math.floor(minX * inv));
  const sy = Math.max(0, Math.floor(minY * inv));
  const sw = Math.min(bitmap.width - sx, Math.ceil((maxX - minX + 1) * inv));
  const sh = Math.min(bitmap.height - sy, Math.ceil((maxY - minY + 1) * inv));
  return { hasWhiteCorners: true, sx, sy, sw, sh };
}

/**
 * 將手機拍照或相簿圖片於前端重新繪製至 Canvas：
 * 1. 自動等比縮放至最長邊 <= 1600px，壓縮為 WebP，避免 4–8MB 原圖拖慢官網。
 * 2. 若指定 diamondRotate（-45 或 45），自動將斗方圖稿縮小置中旋轉 45° 呈現於白底正方形畫布；
 *    若圖片本身已有白底留白，會自動裁切白邊後再旋轉並維持標準大小，重複調整絕不越轉越小。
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

      const { hasWhiteCorners, sx, sy, sw, sh } = analyzeWhiteBorder(bitmap);
      const maxContentSpan = Math.round(DIAMOND_CANVAS_SIZE * 0.88); // ~1056px，四邊固定保留約 72px 白邊

      if (hasWhiteCorners) {
        // 先將裁切後的有效圖案旋轉到暫存畫布，再依旋轉後實際大小等比縮放至標準尺寸（絕不越轉越小）
        const diag = Math.ceil(Math.hypot(sw, sh));
        const rotCanvas = document.createElement("canvas");
        rotCanvas.width = diag;
        rotCanvas.height = diag;
        const rctx = rotCanvas.getContext("2d");
        if (!rctx) throw new Error("無法初始化旋轉畫布");

        rctx.fillStyle = "#FFFFFF";
        rctx.fillRect(0, 0, diag, diag);
        rctx.translate(diag / 2, diag / 2);
        rctx.rotate((diamondRotate * Math.PI) / 180);
        rctx.drawImage(bitmap, sx, sy, sw, sh, -sw / 2, -sh / 2, sw, sh);

        // 再掃描旋轉後的非白邊界，精準等比置中填滿 maxContentSpan
        const rotBitmap = await createImageBitmap(rotCanvas);
        try {
          const trimmed = analyzeWhiteBorder(rotBitmap);
          const fitScale = Math.min(
            maxContentSpan / Math.max(1, trimmed.sw),
            maxContentSpan / Math.max(1, trimmed.sh)
          );
          const dw = Math.round(trimmed.sw * fitScale);
          const dh = Math.round(trimmed.sh * fitScale);
          ctx.drawImage(
            rotBitmap,
            trimmed.sx,
            trimmed.sy,
            trimmed.sw,
            trimmed.sh,
            Math.round((DIAMOND_CANVAS_SIZE - dw) / 2),
            Math.round((DIAMOND_CANVAS_SIZE - dh) / 2),
            dw,
            dh
          );
        } finally {
          rotBitmap.close();
        }
      } else {
        // 首次旋轉滿版方圖：標準縮放 62% 並旋轉 ±45°
        const drawSide = Math.round(DIAMOND_CANVAS_SIZE * DIAMOND_SQUARE_RATIO);
        ctx.save();
        ctx.translate(DIAMOND_CANVAS_SIZE / 2, DIAMOND_CANVAS_SIZE / 2);
        ctx.rotate((diamondRotate * Math.PI) / 180);
        ctx.drawImage(
          bitmap,
          sx,
          sy,
          sw,
          sh,
          -drawSide / 2,
          -drawSide / 2,
          drawSide,
          drawSide
        );
        ctx.restore();
      }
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
