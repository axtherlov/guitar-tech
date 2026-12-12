// Browser-side helpers: shrink photos before upload (phones produce 4-8 MB images).

const MAX_SIDE = 1600;

/** Natural sort by file name, so "foto-2" comes before "foto-10". */
export const sortFilesByName = (files: File[]): File[] =>
  [...files].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }));

export async function compressImage(file: File): Promise<Blob> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/webp', 0.82));
  if (!blob || blob.type !== 'image/webp') throw new Error('Este navegador no pudo convertir la imagen a WebP.');
  return blob;
}

/** Uploads one image into the project's folder and returns its public URL. */
export async function uploadImage(file: File, token: string, projectSlug: string): Promise<string> {
  const blob = await compressImage(file);
  const res = await fetch(`/api/admin/uploads?project=${encodeURIComponent(projectSlug)}`, {
    method: 'POST',
    headers: { 'Content-Type': blob.type, Authorization: `Bearer ${token}` },
    body: blob,
  });
  if (res.status === 401 || res.status === 403) throw new Error('SESSION_EXPIRED');
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Error ${res.status} al subir ${file.name}`);
  return data.url as string;
}
