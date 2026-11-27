/**
 * Banner pictures go through the host's nginx, which rejects large request bodies, and
 * Telegram shows photos at most 2560 px wide anyway. Pictures that are already small are
 * sent unchanged; larger ones are scaled down and re-encoded as JPEG until they fit.
 */
const MAX_SIDE = 2560;
const TARGET_BYTES = 900 * 1024;

export async function shrinkImage(file: File): Promise<File> {
  const bitmap = await createImageBitmap(file).catch(() => null);
  if (!bitmap) return file; // Not decodable here: let the server answer.
  try {
    const fits = file.size <= TARGET_BYTES && Math.max(bitmap.width, bitmap.height) <= MAX_SIDE;
    if (fits) return file;

    let scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
    let quality = 0.9;
    for (let attempt = 0; attempt < 8; attempt++) {
      const w = Math.max(1, Math.round(bitmap.width * scale));
      const h = Math.max(1, Math.round(bitmap.height * scale));
      const canvas = document.createElement("canvas");
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext("2d")!;
      // JPEG has no transparency; Telegram flattens photos onto white too.
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, w, h);
      ctx.drawImage(bitmap, 0, 0, w, h);
      const blob = await new Promise<Blob | null>((ok) => canvas.toBlob(ok, "image/jpeg", quality));
      if (blob && blob.size <= TARGET_BYTES) {
        return new File([blob], file.name.replace(/\.\w+$/, "") + ".jpg", { type: "image/jpeg" });
      }
      if (quality > 0.7) quality -= 0.1;
      else scale *= 0.8;
    }
    throw new Error("Could not make the picture small enough, try a smaller one");
  } finally {
    bitmap.close();
  }
}
