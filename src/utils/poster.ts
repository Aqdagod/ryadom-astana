export const POSTER_MIME_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;
export const POSTER_MAX_SIZE = 5 * 1024 * 1024;
const POSTER_EDGE = 1600;

export function posterIssue(file: File): 'type' | 'size' | null {
  if (!POSTER_MIME_TYPES.some((type) => type === file.type)) return 'type';
  return file.size > POSTER_MAX_SIZE ? 'size' : null;
}

export async function preparePoster(file: File): Promise<File> {
  const header = new Uint8Array(await file.slice(0, 12).arrayBuffer());
  const jpeg = header[0] === 0xff && header[1] === 0xd8 && header[2] === 0xff;
  const png = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((byte, i) => header[i] === byte);
  const webp = String.fromCharCode(...header.slice(0, 4), ...header.slice(8, 12)) === 'RIFFWEBP';
  if (!(file.type === 'image/jpeg' && jpeg || file.type === 'image/png' && png || file.type === 'image/webp' && webp)) {
    throw new Error('Image content does not match the file type');
  }
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const ratio = Math.min(1, POSTER_EDGE / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(image.naturalWidth * ratio));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * ratio));
    const drawing = canvas.getContext('2d');
    if (!drawing) return file;
    drawing.drawImage(image, 0, 0, canvas.width, canvas.height);
    const encoded = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, file.type, 0.85));
    if (!encoded || encoded.type !== file.type || encoded.size > POSTER_MAX_SIZE ||
        (ratio === 1 && encoded.size >= file.size)) return file;
    return new File([encoded], file.name, { type: file.type });
  } finally {
    URL.revokeObjectURL(url);
  }
}
