/**
 * クライアント側の顔写真リサイズ・圧縮およびリアルタイム撮影品質チェックユーティリティ
 * CoachOnboardingDemo とスマホ専用写真提出ページ（CoachPhotoUploadClient）で共有する。
 */

/** 撮影画像の簡易品質チェック（暗すぎ・白飛び・単色/壁を自動検知して弾く） */
export function analyzeCapturedImageQuality(
  canvas: HTMLCanvasElement
): { ok: boolean; reason?: string } {
  const sampleCanvas = document.createElement('canvas');
  sampleCanvas.width = 64;
  sampleCanvas.height = 48;
  const sCtx = sampleCanvas.getContext('2d');
  if (!sCtx) return { ok: true };

  sCtx.drawImage(canvas, 0, 0, 64, 48);
  const { data } = sCtx.getImageData(0, 0, 64, 48);
  const pixelCount = 64 * 48;
  let sum = 0;
  const lumas = new Float32Array(pixelCount);

  for (let i = 0; i < pixelCount; i++) {
    const idx = i * 4;
    const luma = 0.299 * data[idx] + 0.587 * data[idx + 1] + 0.114 * data[idx + 2];
    lumas[i] = luma;
    sum += luma;
  }

  const avg = sum / pixelCount;
  let varianceSum = 0;
  for (let i = 0; i < pixelCount; i++) {
    const diff = lumas[i] - avg;
    varianceSum += diff * diff;
  }
  const stdDev = Math.sqrt(varianceSum / pixelCount);

  if (avg < 25) {
    return {
      ok: false,
      reason: '画面が暗すぎます。明るい場所でお顔を映して撮影し直してください。',
    };
  }
  if (avg > 240) {
    return {
      ok: false,
      reason: '画面が明るすぎます（白飛び）。逆光を避けて撮影し直してください。',
    };
  }
  if (stdDev < 12) {
    return {
      ok: false,
      reason: '壁や単色の映像が写っています。お顔がはっきり映る状態で撮影し直してください。',
    };
  }
  return { ok: true };
}

/**
 * アップロードされた画像ファイルを最大 maxDimension px の JPEG Data URL にリサイズ・圧縮する。
 * スマホの高解像度写真でも API ペイロード上限を超えずに安全に送信できるようにする。
 */
export function compressImageFileToDataUrl(
  file: File,
  maxDimension = 1024,
  quality = 0.85
): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('画像の読み込みに失敗しました。'));
    reader.onload = () => {
      const rawDataUrl = typeof reader.result === 'string' ? reader.result : '';
      if (!rawDataUrl) {
        reject(new Error('画像データを取得できませんでした。'));
        return;
      }

      const img = new Image();
      img.onerror = () => resolve(rawDataUrl);
      img.onload = () => {
        const width = img.naturalWidth || img.width;
        const height = img.naturalHeight || img.height;
        if (!width || !height) {
          resolve(rawDataUrl);
          return;
        }

        const scale = Math.min(1, maxDimension / Math.max(width, height));
        const targetW = Math.max(1, Math.round(width * scale));
        const targetH = Math.max(1, Math.round(height * scale));

        const canvas = document.createElement('canvas');
        canvas.width = targetW;
        canvas.height = targetH;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(rawDataUrl);
          return;
        }
        ctx.drawImage(img, 0, 0, targetW, targetH);
        try {
          const compressed = canvas.toDataURL('image/jpeg', quality);
          resolve(compressed);
        } catch {
          resolve(rawDataUrl);
        }
      };
      img.src = rawDataUrl;
    };
    reader.readAsDataURL(file);
  });
}

export function formatJstTimestamp(date: Date = new Date()): string {
  return date.toLocaleString('ja-JP', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}
