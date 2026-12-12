import type {
  Project,
  ProjectSection,
  ProjectPhoto,
  ProjectMeasurements,
  LocalizedText,
  ProjectSectionKind,
} from '../types.js';

// Single source of truth for the Project JSON format. Used by:
//  - the admin importer (paste JSON produced by an AI from the luthier's report),
//  - the server, to sanitize anything it stores,
//  - buildProjectPrompt(), so the prompt handed to the AI never drifts from the validator.
// Only type imports from ../types.js: this file runs in the browser and in Node.

export const PROJECT_SCHEMA_VERSION = 1;

const KINDS: ProjectSectionKind[] = ['diagnosis', 'work', 'result'];
const MAX_TEXT = 4000;
const MAX_SECTIONS = 30;
const MAX_PHOTOS_PER_SECTION = 40;
const MAX_MEASUREMENT_ROWS = 40;
const MAX_MEASUREMENT_COLUMNS = 6;

export type ProjectDraft = Omit<Project, 'id' | 'slug' | 'createdAt' | 'updatedAt' | 'status' | 'coverImage'> & {
  coverImage: string;
};

export interface ImportResult {
  ok: boolean;
  draft?: ProjectDraft;
  /** Blocking problems (nothing usable was found). */
  errors: string[];
  /** Non-blocking notes: fields that were missing or ignored. */
  warnings: string[];
}

const str = (v: unknown, max = MAX_TEXT): string =>
  typeof v === 'string' ? v.trim().slice(0, max) : typeof v === 'number' ? String(v) : '';

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Accepts {es,en} or a plain string (taken as Spanish). */
export function toLocalized(v: unknown, max = MAX_TEXT): LocalizedText {
  if (typeof v === 'string') return { es: v.trim().slice(0, max), en: '' };
  if (isObj(v)) return { es: str(v.es, max), en: str(v.en, max) };
  return { es: '', en: '' };
}

const emptyLocalized = (t: LocalizedText) => !t.es && !t.en;

export function isValidDate(v: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v));
}

/** Strips ```json fences and any text around the outermost JSON object. */
export function extractJson(text: string): string {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const body = fenced ? fenced[1] : text;
  const start = body.indexOf('{');
  const end = body.lastIndexOf('}');
  return start >= 0 && end > start ? body.slice(start, end + 1) : body;
}

const clampNum = (v: unknown, min: number, max: number) =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : undefined;

function normalizeCoverFraming(raw: unknown): Project['coverFraming'] {
  if (!isObj(raw)) return undefined;
  const out: NonNullable<Project['coverFraming']> = {};
  const zoom = clampNum(raw.zoom, 1, 2);
  const focusX = clampNum(raw.focusX, 0, 100);
  const focusY = clampNum(raw.focusY, 0, 100);
  if (zoom !== undefined && zoom > 1) out.zoom = zoom;
  if (focusX !== undefined && focusX !== 50) out.focusX = focusX;
  if (focusY !== undefined && focusY !== 50) out.focusY = focusY;
  return Object.keys(out).length ? out : undefined;
}

function normalizePhoto(raw: unknown, fallbackId: string): ProjectPhoto | null {
  if (!isObj(raw)) return null;
  const id = str(raw.photoRef ?? raw.id, 60) || fallbackId;
  const url = str(raw.url, 600);
  const photo: ProjectPhoto = {
    id,
    url: /^(https?:\/\/|\/)/.test(url) ? url : '',
    caption: toLocalized(raw.caption, 400),
    alt: toLocalized(raw.alt, 400),
  };
  // Framing is limited on purpose: small zoom, focus inside the photo
  const num = (v: unknown, min: number, max: number) =>
    typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : undefined;
  const zoom = num(raw.zoom, 1, 2);
  const focusX = num(raw.focusX, 0, 100);
  const focusY = num(raw.focusY, 0, 100);
  if (zoom !== undefined && zoom > 1) photo.zoom = zoom;
  if (focusX !== undefined && focusX !== 50) photo.focusX = focusX;
  if (focusY !== undefined && focusY !== 50) photo.focusY = focusY;
  return photo;
}

function normalizeSection(raw: unknown, counter: { n: number }): ProjectSection | null {
  if (!isObj(raw)) return null;
  const photosRaw = Array.isArray(raw.photos) ? raw.photos.slice(0, MAX_PHOTOS_PER_SECTION) : [];
  const photos: ProjectPhoto[] = [];
  for (const p of photosRaw) {
    counter.n += 1;
    const photo = normalizePhoto(p, `foto-${String(counter.n).padStart(2, '0')}`);
    if (photo) photos.push(photo);
  }
  const kind = KINDS.includes(raw.kind as ProjectSectionKind) ? (raw.kind as ProjectSectionKind) : undefined;
  const section: ProjectSection = { title: toLocalized(raw.title, 200), body: toLocalized(raw.body), photos };
  if (kind) section.kind = kind;
  const table = normalizeMeasurements(raw.table);
  if (table.rows.length > 0 && table.columns.length > 0) section.table = table;
  return section;
}

export const emptyMeasurements = (): ProjectMeasurements => ({
  title: { es: '', en: '' },
  labelHeader: { es: '', en: '' },
  columns: [],
  rows: [],
  note: { es: '', en: '' },
});

/**
 * Accepts the table format, or the older flat list [{label, value, unit}] (converted to a
 * single "Valor" column) so previously generated JSON keeps importing.
 */
export function normalizeMeasurements(raw: unknown): ProjectMeasurements {
  const out = emptyMeasurements();
  if (Array.isArray(raw)) {
    out.columns = [{ es: 'Valor', en: 'Value' }];
    for (const r of raw.slice(0, MAX_MEASUREMENT_ROWS)) {
      if (!isObj(r)) continue;
      const label = toLocalized(r.label, 200);
      const value = [str(r.value, 60), str(r.unit, 20)].filter(Boolean).join(' ');
      if (!emptyLocalized(label) && value) out.rows.push({ label, values: [value] });
    }
    return out;
  }
  if (!isObj(raw)) return out;
  out.title = toLocalized(raw.title, 200);
  out.labelHeader = toLocalized(raw.labelHeader, 100);
  out.note = toLocalized(raw.note, 1200);
  out.columns = (Array.isArray(raw.columns) ? raw.columns.slice(0, MAX_MEASUREMENT_COLUMNS) : []).map(c => toLocalized(c, 100));
  for (const r of (Array.isArray(raw.rows) ? raw.rows.slice(0, MAX_MEASUREMENT_ROWS) : [])) {
    if (!isObj(r)) continue;
    const label = toLocalized(r.label, 200);
    if (emptyLocalized(label)) continue;
    const given = Array.isArray(r.values) ? r.values : [];
    // One value per column: pad with "" or trim extras
    out.rows.push({ label, values: out.columns.map((_, i) => str(given[i], 60)) });
  }
  return out;
}

/**
 * Sanitizes any object into a Project draft. Unknown fields (including anything that
 * could identify the client) are dropped. Used by the server before storing.
 */
export function normalizeProjectDraft(raw: unknown, validServiceIds?: string[]): ImportResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  if (!isObj(raw)) return { ok: false, errors: ['El contenido no es un objeto JSON.'], warnings };

  const title = toLocalized(raw.title, 200);
  if (emptyLocalized(title)) errors.push('Falta el título ("title").');

  const summary = toLocalized(raw.summary, 1200);
  if (emptyLocalized(summary)) warnings.push('Falta el resumen ("summary"): es obligatorio para publicar.');

  let date = str(raw.date, 10);
  if (!isValidDate(date)) {
    if (date) warnings.push(`Fecha "${date}" no válida (usa AAAA-MM-DD): se usó la de hoy.`);
    else warnings.push('Falta la fecha: se usó la de hoy.');
    date = new Date().toISOString().slice(0, 10);
  }

  const inst = isObj(raw.instrument) ? raw.instrument : {};
  const instrument = { type: str(inst.type, 80), brand: str(inst.brand, 80), model: str(inst.model, 80) };
  if (!instrument.brand && !instrument.model) warnings.push('Faltan marca/modelo del instrumento.');

  let serviceIds = Array.isArray(raw.serviceIds) ? raw.serviceIds.map(v => str(v, 80)).filter(Boolean) : [];
  if (validServiceIds) {
    const unknown = serviceIds.filter(id => !validServiceIds.includes(id));
    if (unknown.length) warnings.push(`Servicios desconocidos ignorados: ${unknown.join(', ')}.`);
    serviceIds = serviceIds.filter(id => validServiceIds.includes(id));
  }
  if (serviceIds.length === 0) warnings.push('No hay servicios asociados: elige al menos uno para poder publicar.');

  const counter = { n: 0 };
  const sections = (Array.isArray(raw.sections) ? raw.sections.slice(0, MAX_SECTIONS) : [])
    .map(s => normalizeSection(s, counter))
    .filter((s): s is ProjectSection => s !== null);
  if (sections.length === 0) warnings.push('No hay secciones de contenido.');

  const priceNote = toLocalized(raw.priceNote, 200);

  // Duplicate photo refs would break the upload-by-order matching.
  const seen = new Set<string>();
  let duplicates = 0;
  for (const s of sections) {
    for (const p of s.photos) {
      if (seen.has(p.id)) {
        duplicates += 1;
        p.id = `${p.id}-${duplicates + 1}`;
      }
      seen.add(p.id);
    }
  }
  if (duplicates) warnings.push(`${duplicates} referencias de foto repetidas fueron renombradas.`);

  if (errors.length) return { ok: false, errors, warnings };

  const draft: ProjectDraft = {
    date,
    featured: raw.featured === true,
    title,
    summary,
    instrument,
    serviceIds,
    coverImage: str(raw.coverImage, 600),
    ...(normalizeCoverFraming(raw.coverFraming) ? { coverFraming: normalizeCoverFraming(raw.coverFraming) } : {}),
    sections,
    priceNote,
  };
  return { ok: true, draft, errors, warnings };
}

/** Parses the text pasted in the admin (raw JSON, or JSON inside a chat reply). */
export function parseProjectImport(text: string, validServiceIds?: string[]): ImportResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(extractJson(text));
  } catch {
    return { ok: false, errors: ['No se pudo leer como JSON. Copia solo el bloque JSON que devolvió la IA.'], warnings: [] };
  }
  const result = normalizeProjectDraft(parsed, validServiceIds);
  if (isObj(parsed) && parsed.schemaVersion !== undefined && parsed.schemaVersion !== PROJECT_SCHEMA_VERSION) {
    result.warnings.push(`schemaVersion ${String(parsed.schemaVersion)} distinto del esperado (${PROJECT_SCHEMA_VERSION}).`);
  }
  return result;
}

/** Unique, URL-safe slug from a title. */
export function slugify(text: string): string {
  return (
    text
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 80) || 'proyecto'
  );
}

const EXAMPLE_JSON = `{
  "schemaVersion": ${PROJECT_SCHEMA_VERSION},
  "title": "Squier Telecaster: nivelación de precisión y reparaciones",
  "summary": "Resumen de 2-3 frases del trabajo realizado.",
  "date": "2026-12-02",
  "instrument": { "type": "guitarra eléctrica", "brand": "Squier", "model": "Telecaster" },
  "serviceIds": ["fret-leveling"],
  "sections": [
    {
      "title": "Mediciones finales",
      "body": "Texto del apartado: qué se encontró, qué se hizo y con qué resultado.",
      "table": {
        "labelHeader": "Cuerda",
        "columns": ["Acción (traste 12)", "Altura sobre traste 1"],
        "rows": [{ "label": "Mi grave (6.ª)", "values": ["2,25 mm", "0,53 mm"] }],
        "note": "Mediciones orientativas."
      },
      "photos": [
        {
          "photoRef": "foto-01",
          "caption": "Unión mástil-cuerpo antes de intervenir.",
          "alt": "Vista lateral de la unión del mástil."
        }
      ]
    }
  ],
  "priceNote": ""
}`;

/** Prompt the luthier pastes into any AI together with his report. */
export function buildProjectPrompt(services: { id: string; name: string }[]): string {
  const serviceList = services.map(s => `"${s.id}" (${s.name})`).join(', ');
  return `Eres un asistente que convierte informes técnicos de luthería en datos para un portafolio web. Te adjunto un informe (PDF o texto). Devuelve ÚNICAMENTE un bloque JSON válido con la estructura del ejemplo, sin comentarios ni texto fuera del JSON.

REGLAS
1. No inventes datos. Si algo no figura en el informe, deja el campo vacío ("" o []) en lugar de suponerlo.
2. Escribe TODOS los textos solo en español, como texto simple (cadenas), tal como en el ejemplo. No traduzcas al inglés: la traducción se hace después, en el panel de administración.
3. Campos obligatorios, no los dejes vacíos: "title", "summary" (2-3 frases), "date", al menos un "serviceIds", y en cada bloque de "sections" tanto "title" (título breve) como "body" (descripción).
4. Crea una entrada en "sections" por cada bloque del informe (diagnóstico, intervención, resultado…), en el mismo orden del informe. Cada bloque puede llevar cero, una o varias fotos.
5. Si un bloque del informe contiene una TABLA de mediciones (p. ej. "Mediciones finales / cuerdas al aire"), añade en ese bloque el campo opcional "table": "labelHeader" = cabecera de la primera columna (p. ej. "Cuerda"), "columns" = cabeceras del resto de columnas, "rows" = una fila por elemento medido con "label" (primera columna) y "values" (un valor por columna, en el mismo orden, con su unidad: "2,25 mm"), y "note" = notas o salvedades que el informe pone bajo la tabla ("mediciones orientativas"…). Copia los números tal cual, sin redondear. Sin tabla en el informe, no pongas "table". El resto del texto del bloque va en "body".
6. Tono profesional y claro, sin exageraciones comerciales.
7. PRIVACIDAD: no incluyas nombre del cliente, teléfono, dirección ni ningún dato personal. El cliente es siempre anónimo.
8. Cada fotografía del informe es un elemento de "photos" con "photoRef" secuencial en el orden en que aparece en todo el documento: "foto-01", "foto-02", "foto-03"… (sin repetir). Añade "caption" (pie breve, una línea) y "alt" (descripción para accesibilidad). No pongas URLs: las imágenes se suben después.
9. "serviceIds": usa SOLO ids de esta lista: ${serviceList}. Elige los que correspondan al trabajo realizado.
10. "date" en formato AAAA-MM-DD. "priceNote": déjalo SIEMPRE vacío ("") salvo que el informe indique explícitamente un importe; no inventes ni estimes precios.
11. Omite portada, índices, cabeceras y pies de página repetidos del PDF: solo el contenido técnico.

12. El ejemplo de abajo sirve solo para mostrar la estructura: no copies sus textos, nombres ni valores. Todo el contenido debe salir del informe.

EJEMPLO DE ESTRUCTURA
${EXAMPLE_JSON}

Ahora procesa el informe adjunto y responde solo con el JSON.`;
}

/** Prompt for the automatic PDF import: the report text comes with [FOTO n] markers placed where each photo appears. */
export function buildPdfImportPrompt(services: { id: string; name: string }[], reportText: string): string {
  return `${buildProjectPrompt(services)}

REGLAS ADICIONALES PARA ESTE INFORME
- El texto del informe viene dividido por páginas y contiene marcas [FOTO n] en el punto exacto donde aparece cada fotografía. Usa "photoRef": "foto-NN" con el número de la marca a dos dígitos ([FOTO 7] → "foto-07"), dentro del bloque al que pertenece esa foto (normalmente el apartado donde aparece la marca).
- Usa cada marca exactamente una vez y no inventes marcas que no existan. Los pies de foto ("caption") y descripciones ("alt") se redactan a partir del texto cercano a la marca.
- Devuelve SOLO el JSON, sin explicaciones ni bloques de código.

INFORME
${reportText}`;
}
