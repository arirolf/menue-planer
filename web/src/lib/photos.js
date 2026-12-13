// Photos are made smaller on the phone before uploading: a 12 MP camera photo
// becomes a few hundred KB, and the server needs no image library.

const FULL_EDGE = 2000; // book pages must stay readable when zoomed
const THUMB_EDGE = 480;

// Draws the image at most maxEdge px on its long side and returns a JPEG blob
async function toJpeg(bitmap, maxEdge, quality) {
  const scale = Math.min(1, maxEdge / Math.max(bitmap.width, bitmap.height));
  const width = Math.round(bitmap.width * scale);
  const height = Math.round(bitmap.height * scale);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  // JPEG has no transparency: white instead of black behind transparent PNGs
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(bitmap, 0, 0, width, height);
  return new Promise((resolve, reject) =>
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('resize failed'))), 'image/jpeg', quality)
  );
}

// Upload body the server expects: [4 bytes thumb length][thumb JPEG][full JPEG]
export async function photoBody(file) {
  // from-image: phones store portrait photos sideways plus an EXIF "rotate" flag
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  try {
    const full = await toJpeg(bitmap, FULL_EDGE, 0.85);
    const thumb = await toJpeg(bitmap, THUMB_EDGE, 0.8);
    const length = new Uint8Array(4);
    new DataView(length.buffer).setUint32(0, thumb.size);
    return new Blob([length, thumb, full], { type: 'application/octet-stream' });
  } finally {
    bitmap.close?.();
  }
}

// Resizes and uploads a picked file; resolves with the server's JSON answer
export async function uploadPhoto(url, file, method = 'POST') {
  const body = await photoBody(file);
  const res = await fetch(url, {
    method,
    headers: { 'Content-Type': 'application/octet-stream' },
    body,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const error = new Error(data.error || 'upload failed');
    error.status = res.status;
    throw error;
  }
  return data;
}

// Opens the phone's camera / gallery picker; resolves with the file or null
export function pickPhoto() {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/*';
    input.addEventListener('change', () => resolve(input.files?.[0] ?? null), { once: true });
    input.addEventListener('cancel', () => resolve(null), { once: true });
    input.click();
  });
}
