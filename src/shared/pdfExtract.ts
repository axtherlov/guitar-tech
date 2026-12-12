// Browser-side PDF reader: extracts the report text and its photos, in reading order.
// The text carries [FOTO n] markers where each photo appears, so the AI can place the photos in the right block.
// pdf.js is loaded on demand (only when the admin imports a PDF).

export interface PdfExtraction {
  /** Report text by page, with [FOTO n] markers. */
  text: string;
  /** Photos in marker order: images[0] is [FOTO 1]. */
  images: File[];
  pageCount: number;
  /** Small/repeated images that were ignored (logos, icons, repeated headers). */
  skipped: number;
}

const MIN_PIXELS = 200; // smaller images are icons/logos
const MIN_DISPLAY_PT = 60;
const ROW_TOLERANCE = 10;

type Matrix = [number, number, number, number, number, number];
const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0];
const mult = (m: Matrix, n: Matrix): Matrix => [
  m[0] * n[0] + m[1] * n[2],
  m[0] * n[1] + m[1] * n[3],
  m[2] * n[0] + m[3] * n[2],
  m[2] * n[1] + m[3] * n[3],
  m[4] * n[0] + m[5] * n[2] + n[4],
  m[4] * n[1] + m[5] * n[3] + n[5],
];

interface Candidate {
  page: number;
  x: number;
  y: number;
  canvas: HTMLCanvasElement;
  signature: string;
}
interface Line {
  y: number;
  x: number;
  str: string;
}

async function loadPdfjs() {
  const pdfjs = await import('pdfjs-dist');
  const worker = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default;
  pdfjs.GlobalWorkerOptions.workerSrc = worker;
  return pdfjs;
}

const getObj = (store: any, name: string): Promise<any> =>
  new Promise(resolve => {
    try {
      store.get(name, (obj: any) => resolve(obj));
    } catch {
      resolve(null);
    }
  });

/** Draws a pdf.js image object into a canvas (handles ImageBitmap and raw RGB/RGBA data). */
function toCanvas(img: any): HTMLCanvasElement | null {
  if (!img || !img.width || !img.height) return null;
  const canvas = document.createElement('canvas');
  canvas.width = img.width;
  canvas.height = img.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  if (img.bitmap) {
    ctx.drawImage(img.bitmap, 0, 0);
    return canvas;
  }
  const data: Uint8ClampedArray | undefined = img.data;
  if (!data) return null;
  const px = img.width * img.height;
  const rgba = new Uint8ClampedArray(px * 4);
  if (data.length === px * 4) {
    rgba.set(data);
  } else if (data.length === px * 3) {
    for (let i = 0, j = 0; i < px; i++, j += 3) {
      rgba[i * 4] = data[j];
      rgba[i * 4 + 1] = data[j + 1];
      rgba[i * 4 + 2] = data[j + 2];
      rgba[i * 4 + 3] = 255;
    }
  } else if (data.length === px) {
    for (let i = 0; i < px; i++) {
      rgba[i * 4] = rgba[i * 4 + 1] = rgba[i * 4 + 2] = data[i];
      rgba[i * 4 + 3] = 255;
    }
  } else {
    return null; // 1-bit masks and other exotic formats are not photos
  }
  ctx.putImageData(new ImageData(rgba, img.width, img.height), 0, 0);
  return canvas;
}

/** Fingerprint of the pixels (64x64 sample, every value) so only truly identical images (a logo repeated on every page) match. */
function signatureOf(canvas: HTMLCanvasElement): string {
  const small = document.createElement('canvas');
  small.width = small.height = 64;
  const ctx = small.getContext('2d')!;
  ctx.drawImage(canvas, 0, 0, 64, 64);
  const d = ctx.getImageData(0, 0, 64, 64).data;
  let h1 = 5381;
  let h2 = 52711;
  for (let i = 0; i < d.length; i++) {
    h1 = ((h1 << 5) + h1 + d[i]) | 0;
    h2 = (h2 * 33) ^ d[i];
  }
  return `${canvas.width}x${canvas.height}:${h1}:${h2 | 0}`;
}

const toFile = (canvas: HTMLCanvasElement, name: string): Promise<File> =>
  new Promise((resolve, reject) =>
    canvas.toBlob(
      blob => (blob ? resolve(new File([blob], name, { type: 'image/jpeg' })) : reject(new Error('No se pudo convertir una imagen del PDF.'))),
      'image/jpeg',
      0.92
    )
  );

export async function extractPdf(file: File, onProgress?: (msg: string) => void): Promise<PdfExtraction> {
  const pdfjs = await loadPdfjs();
  const doc = await pdfjs.getDocument({ data: await file.arrayBuffer() }).promise;
  const OPS = pdfjs.OPS as Record<string, number>;

  const pageLines: Line[][] = [];
  const pageImages: Candidate[][] = [];

  for (let p = 1; p <= doc.numPages; p++) {
    onProgress?.(`Leyendo el PDF: página ${p} de ${doc.numPages}…`);
    const page = await doc.getPage(p);

    // Text lines
    const content = await page.getTextContent();
    const items = (content.items as any[]).filter(i => typeof i.str === 'string' && i.str.trim() !== '');
    const rows: { y: number; parts: { x: number; str: string }[] }[] = [];
    for (const it of items) {
      const x = it.transform[4];
      const y = it.transform[5];
      const row = rows.find(r => Math.abs(r.y - y) <= 3);
      if (row) row.parts.push({ x, str: it.str });
      else rows.push({ y, parts: [{ x, str: it.str }] });
    }
    pageLines.push(
      rows.map(r => {
        r.parts.sort((a, b) => a.x - b.x);
        return { y: r.y, x: r.parts[0].x, str: r.parts.map(q => q.str).join(' ').replace(/\s+/g, ' ').trim() };
      })
    );

    // Images, with their position (tracking the current transformation matrix)
    const ops = await page.getOperatorList();
    const stack: Matrix[] = [];
    let ctm: Matrix = IDENTITY;
    const found: Candidate[] = [];
    for (let i = 0; i < ops.fnArray.length; i++) {
      const fn = ops.fnArray[i];
      const args = ops.argsArray[i];
      if (fn === OPS.save) stack.push(ctm);
      else if (fn === OPS.restore) ctm = stack.pop() ?? IDENTITY;
      else if (fn === OPS.transform) ctm = mult(args as Matrix, ctm);
      else if (fn === OPS.paintImageXObject || fn === OPS.paintImageXObjectRepeat) {
        const name = args[0] as string;
        const w = Math.hypot(ctm[0], ctm[1]);
        const h = Math.hypot(ctm[2], ctm[3]);
        if (w < MIN_DISPLAY_PT || h < MIN_DISPLAY_PT) continue;
        const obj = await getObj(name.startsWith('g_') ? page.commonObjs : page.objs, name);
        if (!obj || obj.width < MIN_PIXELS || obj.height < MIN_PIXELS) continue;
        const canvas = toCanvas(obj);
        if (!canvas) continue;
        found.push({
          page: p,
          x: ctm[0] * 0.5 + ctm[2] * 0.5 + ctm[4],
          y: ctm[1] * 0.5 + ctm[3] * 0.5 + ctm[5],
          canvas,
          signature: signatureOf(canvas),
        });
      }
    }
    pageImages.push(found);
  }

  // Repeated images (logos, headers) are not photos of the work
  const counts = new Map<string, number>();
  pageImages.flat().forEach(c => counts.set(c.signature, (counts.get(c.signature) ?? 0) + 1));
  const total = pageImages.flat().length;

  const textParts: string[] = [];
  const images: File[] = [];
  for (let p = 0; p < pageLines.length; p++) {
    // An image repeated on 3+ places (logo in every header) is not a photo; one reused twice is kept
    const photos = pageImages[p].filter(c => (counts.get(c.signature) ?? 0) < 3);
    type Entry = { y: number; x: number; line?: string; photo?: Candidate };
    const entries: Entry[] = [
      ...pageLines[p].map(l => ({ y: l.y, x: l.x, line: l.str })),
      ...photos.map(c => ({ y: c.y, x: c.x, photo: c })),
    ];
    // Top to bottom; side by side in the same row: left to right
    entries.sort((a, b) => (Math.abs(a.y - b.y) > ROW_TOLERANCE ? b.y - a.y : a.x - b.x));
    textParts.push(`=== Página ${p + 1} ===`);
    for (const e of entries) {
      if (e.line) {
        textParts.push(e.line);
      } else if (e.photo) {
        onProgress?.(`Extrayendo fotos: ${images.length + 1}…`);
        const n = images.length + 1;
        images.push(await toFile(e.photo.canvas, `foto-${String(n).padStart(2, '0')}.jpg`));
        textParts.push(`[FOTO ${n}]`);
      }
    }
  }

  return { text: textParts.join('\n'), images, pageCount: doc.numPages, skipped: total - images.length };
}
