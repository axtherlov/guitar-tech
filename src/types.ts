export type Language = 'es' | 'en';

export interface ServiceItem {
  id: string;
  order: number;
  name: Record<Language, string>;
  shortDesc: Record<Language, string>;
  problems: Record<Language, string[]>;
  workIncluded: Record<Language, string[]>;
  /** Things the service does NOT cover; shown with a red ✗ after the included work. */
  notIncluded?: Record<Language, string[]>;
  /** Price shown in the card's top-right corner. One option per line, e.g. "Básico desde 30 €\nCompleto desde 50 €". */
  price?: Record<Language, string>;
  /** Hides the "prices are subject to prior inspection" note under this service's price. */
  hidePriceNote?: boolean;
  image?: string;
  imageAlt?: Record<Language, string>;
  category: 'setup' | 'electronics' | 'modifications' | 'frets' | 'repairs' | 'maintenance' | 'onsite' | 'b2b';
}

export interface AboutSectionData {
  experience: Record<Language, string[]>;
  passion: Record<Language, string[]>;
  philosophy: Record<Language, string[]>;
  equipment: Record<Language, string[]>;
  ownerNotice: Record<Language, string>;
}

export interface SiteContent {
  brandName: string;
  whatsappNumber: string;
  isWhatsappConfigured: boolean;
  defaultIntroMessage: Record<Language, string>;
  serviceArea: Record<Language, string>;
  hero: {
    badge: Record<Language, string>;
    title: Record<Language, string>;
    subtitle: Record<Language, string>;
    ctaQuote: Record<Language, string>;
    ctaWhatsapp: Record<Language, string>;
  };
  approach: {
    title: Record<Language, string>;
    subtitle: Record<Language, string>;
    pillars: Array<{
      title: Record<Language, string>;
      description: Record<Language, string>;
    }>;
  };
  about: AboutSectionData;
  services: ServiceItem[];
  coverage: {
    title: Record<Language, string>;
    workshopDescription: Record<Language, string>;
    onsiteDescription: Record<Language, string>;
    areasList: Record<Language, string[]>;
  };
  seo: Record<Language, {
    title: string;
    description: string;
    keywords: string;
  }>;
  lastUpdated: string;
  version: number;
  /** Version of the default services this content was last seeded from (see SERVICES_SEED_VERSION). */
  servicesSeed?: number;
}

export interface BackupItem {
  filename: string;
  timestamp: string;
  sizeBytes: number;
  version: number;
}

// ---------------------------------------------------------------------------
// Projects (portfolio of completed jobs). Stored apart from SiteContent so that
// adding projects never grows /api/content. Clients are always anonymous: there
// is deliberately no field for a client name or photo.
// ---------------------------------------------------------------------------

export type LocalizedText = Record<Language, string>;

export type ProjectSectionKind = 'diagnosis' | 'work' | 'result';

export interface ProjectPhoto {
  /** Stable reference ("foto-01") used by the JSON import to match uploaded files. */
  id: string;
  /** Empty until the photo is uploaded. */
  url: string;
  caption: LocalizedText;
  alt: LocalizedText;
  /** Framing inside the fixed 4:3 frame: zoom 1-2 and focus point 0-100 (default centered, no zoom). */
  zoom?: number;
  focusX?: number;
  focusY?: number;
}

export interface ProjectSection {
  kind?: ProjectSectionKind;
  title: LocalizedText;
  body: LocalizedText;
  photos: ProjectPhoto[];
  /** Optional measurements table shown inside this block (e.g. "Mediciones finales"). Empty rows = not shown. */
  table?: ProjectMeasurements;
}

/** One row of the measurements table: a label plus one value per column (units included, e.g. "2,25 mm"). */
export interface ProjectMeasurementRow {
  label: LocalizedText;
  values: string[];
}

/** Table like the one in the workshop report: header row, rows, and notes underneath. Empty rows = not shown. */
export interface ProjectMeasurements {
  title: LocalizedText;
  /** Header of the first (label) column, e.g. "Cuerda". */
  labelHeader: LocalizedText;
  /** Headers of the value columns. */
  columns: LocalizedText[];
  rows: ProjectMeasurementRow[];
  /** Notes under the table (caveats, extra readings). */
  note: LocalizedText;
}

export interface Project {
  id: string;
  slug: string;
  status: 'draft' | 'published';
  /** ISO date (YYYY-MM-DD) of the job. */
  date: string;
  featured?: boolean;
  title: LocalizedText;
  summary: LocalizedText;
  instrument: { type: string; brand: string; model: string };
  serviceIds: string[];
  coverImage: string;
  /** Framing of the cover in its 4:3 frame. Empty = use the framing of the block photo with the same URL (or centered). */
  coverFraming?: { zoom?: number; focusX?: number; focusY?: number };
  sections: ProjectSection[];
  /** Optional price shown on the project page. Empty = not shown. */
  priceNote: LocalizedText;
  createdAt: string;
  updatedAt: string;
}

/** What the public list endpoint returns (no sections). */
export type ProjectSummary = Pick<
  Project,
  'id' | 'slug' | 'date' | 'featured' | 'title' | 'summary' | 'instrument' | 'serviceIds' | 'coverImage'
>;
