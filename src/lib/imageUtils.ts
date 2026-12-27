/**
 * Client-side image compression using Canvas.
 * Keeps uploaded mobile photos crisp while staying comfortably inside Firestore document limits.
 */
export async function compressImageFile(
  file: File,
  options: { maxWidth?: number; quality?: number; maxDataUrlLength?: number } = {}
): Promise<string> {
  const maxWidth = options.maxWidth ?? 1080;
  let quality = options.quality ?? 0.75;
  const maxDataUrlLength = options.maxDataUrlLength ?? 560_000;

  if (!file.type.startsWith('image/')) {
    throw new Error('يرجى اختيار ملف صورة صالح.');
  }

  const bitmap = await loadDrawable(file);
  const srcW = bitmap.width;
  const srcH = bitmap.height;

  let targetW = Math.min(srcW, maxWidth);
  let targetH = Math.round((srcH * targetW) / Math.max(1, srcW));

  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('تعذر معالجة الصورة في هذا المتصفح.');

  let dataUrl = '';
  for (let attempt = 0; attempt < 5; attempt++) {
    canvas.width = Math.max(1, Math.round(targetW));
    canvas.height = Math.max(1, Math.round(targetH));
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bitmap.source, 0, 0, canvas.width, canvas.height);

    dataUrl = canvas.toDataURL('image/jpeg', quality);
    if (dataUrl.length <= maxDataUrlLength) break;

    quality = Math.max(0.45, quality - 0.1);
    targetW *= 0.82;
    targetH *= 0.82;
  }

  if (bitmap.cleanup) bitmap.cleanup();

  if (dataUrl.length > maxDataUrlLength) {
    throw new Error('حجم الصورة كبير جداً حتى بعد الضغط، اختر صورة أصغر.');
  }

  return dataUrl;
}

async function loadDrawable(
  file: File
): Promise<{ width: number; height: number; source: CanvasImageSource; cleanup?: () => void }> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bm = await createImageBitmap(file);
      return {
        width: bm.width,
        height: bm.height,
        source: bm,
        cleanup: () => bm.close(),
      };
    } catch {
      // Fallback to HTMLImageElement
    }
  }

  const url = URL.createObjectURL(file);
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      resolve({
        width: img.naturalWidth || img.width,
        height: img.naturalHeight || img.height,
        source: img,
        cleanup: () => URL.revokeObjectURL(url),
      });
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('تعذر قراءة ملف الصورة.'));
    };
    img.src = url;
  });
}

export function isValidImageValue(raw?: string | null): boolean {
  const val = (raw || '').trim();
  if (!val) return true;
  if (val.startsWith('https://')) return val.length <= 500;
  if (val.startsWith('data:image/')) return val.length <= 600_000;
  return false;
}
