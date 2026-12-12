import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import express, { Request, Response, NextFunction } from 'express';
import { DEFAULT_CONTENT, SERVICES_SEED_VERSION } from '../src/data/defaultContent.js';
import type { SiteContent, Project, ProjectSummary } from '../src/types.js';
import { normalizeProjectDraft, buildPdfImportPrompt } from '../src/shared/projectSchema.js';
import { createStore, type Store } from './store.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.resolve(__dirname, '..', 'data');

// Fallback password is only honoured in development when ADMIN_PASSWORD is unset.
const DEV_FALLBACK_PASSWORD = 'guitartech2026';
// Admin login needs both a username and a password. ADMIN_USER sets the username;
// when it is not defined the username is "admin" so existing deployments keep working.
const DEFAULT_ADMIN_USER = 'admin';
const UPLOADS_DIR = path.resolve(__dirname, '..', 'public', 'uploads');
const IMAGE_EXT: Record<string, string> = { 'image/webp': 'webp', 'image/jpeg': 'jpg', 'image/png': 'png' };
const SLUG_PATTERN = /^[a-z0-9-]{1,80}$/;
const MAX_UPLOAD_BYTES = 6 * 1024 * 1024;
const BACKUP_FILENAME = /^backup-[\w-]+\.json$/;
// Public origin used by sitemap.xml and robots.txt when APP_URL is not set.
const DEFAULT_APP_URL = 'https://cuervoguitartech.com';

export const isProd = () => process.env.NODE_ENV === 'production';

// Images used to live in src/assets/images, which only exists under the Vite dev server.
// They are now static files in public/images; rewrite legacy paths found in stored content/backups.
const LEGACY_IMAGE_PREFIX = '/src/assets/images/';
const IMAGE_PREFIX = '/images/';
// Checks the real file signature instead of trusting the Content-Type header.
function matchesImageSignature(buf: Buffer, contentType: string): boolean {
  if (contentType === 'image/webp') return buf.length > 12 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP';
  if (contentType === 'image/jpeg') return buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8;
  if (contentType === 'image/png') return buf.length > 8 && buf[0] === 0x89 && buf.toString('ascii', 1, 4) === 'PNG';
  return false;
}

function toSummary(p: Project): ProjectSummary {
  return { id: p.id, slug: p.slug, date: p.date, featured: p.featured, title: p.title, summary: p.summary, instrument: p.instrument, serviceIds: p.serviceIds, coverImage: p.coverImage };
}

// Public view: photos that were never uploaded have no URL and are not shown.
function toPublic(p: Project): Project {
  return { ...p, sections: p.sections.map(s => ({ ...s, photos: s.photos.filter(ph => ph.url) })) };
}

const byNewest = (a: Project, b: Project) => b.date.localeCompare(a.date) || b.updatedAt.localeCompare(a.updatedAt);

// Images were later sorted into folders (brand/, services/, about/). Stored content and backups
// may still hold the old flat paths: rewrite them on read.
const MOVED_IMAGES: Record<string, string> = {
  '/images/el-kuervo-logo.jpg': '/images/brand/el-kuervo-logo.jpg',
  '/images/el-kuervo-logo.webp': '/images/brand/el-kuervo-logo.webp',
  '/images/hero_guitar_workbench_1793042582513.jpg': '/images/services/setup-calibration.jpg',
  '/images/fretwork_precision_luthier_1793042582589.jpg': '/images/services/fret-leveling.jpg',
  '/images/service_refretting_workshop_1793091765400.jpg': '/images/services/refretting.jpg',
  '/images/guitar_electronics_soldering_1793042584609.jpg': '/images/services/electronics.jpg',
  '/images/service_modifications_hardware_1793091764589.jpg': '/images/services/modifications.jpg',
  '/images/service_repairs_structural_1793091764480.jpg': '/images/services/repairs.jpg',
  '/images/service_onsite_studio_tech_1793091766613.jpg': '/images/services/onsite.jpg',
  '/images/technician_tools_workbench_1793042583573.jpg': '/images/about/technician-workbench.jpg',
};
function migrateContent(content: SiteContent): SiteContent {
  let raw = JSON.stringify(content);
  if (raw.includes(LEGACY_IMAGE_PREFIX)) raw = raw.split(LEGACY_IMAGE_PREFIX).join(IMAGE_PREFIX);
  for (const [oldPath, newPath] of Object.entries(MOVED_IMAGES)) {
    if (raw.includes(oldPath)) raw = raw.split(oldPath).join(newPath);
  }
  return JSON.parse(raw);
}

// Stored content predates the per-service price fields: fill them from the defaults, but only
// when the field was never set, so a price cleared from the admin panel stays empty.
function withDefaultPrices(content: SiteContent): SiteContent {
  const defaults = new Map(DEFAULT_CONTENT.services.map(s => [s.id, s]));
  return {
    ...content,
    services: content.services.map(s => {
      const d = defaults.get(s.id);
      return {
        ...s,
        price: s.price === undefined ? d?.price : s.price,
        hidePriceNote: s.hidePriceNote === undefined ? d?.hidePriceNote : s.hidePriceNote,
      };
    }),
  };
}

type Handler = (req: Request, res: Response) => Promise<void>;

// Express 4 does not catch rejected promises from async handlers.
const route = (handler: Handler) => (req: Request, res: Response, next: NextFunction) => {
  handler(req, res).catch(err => {
    console.error(`${req.method} ${req.path} failed:`, err);
    if (!res.headersSent) res.status(500).json({ error: err?.message || 'Internal error' });
    else next(err);
  });
};

/**
 * Builds the API (content, auth, backups, sitemap, robots). It is used both by the
 * local dev server (server.ts) and by the Vercel function (api/index.ts).
 * Environment is read here, not at import time, so dotenv has already run.
 */
class NoAiError extends Error {}

/** One-shot text generation. Provider by env var: ANTHROPIC_API_KEY (Claude) or GEMINI_API_KEY (Gemini). */
async function runAI(prompt: string, maxTokens: number): Promise<string> {
  if (process.env.ANTHROPIC_API_KEY) {
    const r = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'x-api-key': process.env.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
      body: JSON.stringify({ model: process.env.AI_MODEL || 'claude-sonnet-5-5', max_tokens: maxTokens, messages: [{ role: 'user', content: prompt }] }),
    });
    const data: any = await r.json();
    if (!r.ok) throw new Error(data?.error?.message || 'Error del servicio de IA');
    return data?.content?.[0]?.text ?? '';
  }
  if (process.env.GEMINI_API_KEY) {
    const { GoogleGenAI } = await import('@google/genai');
    const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
    const result = await ai.models.generateContent({
      model: process.env.AI_MODEL || process.env.TRANSLATE_MODEL || 'gemini-3.5-flash-lite',
      contents: prompt,
      config: { maxOutputTokens: maxTokens },
    });
    return result.text ?? '';
  }
  throw new NoAiError('No hay servicio de IA configurado (falta GEMINI_API_KEY o ANTHROPIC_API_KEY en el servidor).');
}

export function createApp(store: Store = createStore(DATA_DIR)) {
  const app = express();

  const envAdminPassword = process.env.ADMIN_PASSWORD;
  const envAdminUser = process.env.ADMIN_USER || DEFAULT_ADMIN_USER;

  if (!envAdminPassword && isProd()) {
    console.warn('[security] ADMIN_PASSWORD is not set: admin login is disabled in production.');
  }

  // Hash both sides so the comparison is constant-time regardless of the input length
  const sha256 = (value: string) => crypto.createHash('sha256').update(value).digest();
  const safeEqual = (a: string, b: string) => crypto.timingSafeEqual(sha256(a), sha256(b));

  const verifyAdminCredentials = (username: string, password: string): boolean => {
    const expectedPassword = envAdminPassword || (!isProd() ? DEV_FALLBACK_PASSWORD : null);
    if (expectedPassword === null) return false; // login disabled without ADMIN_PASSWORD in production
    // Evaluate both checks so the response does not reveal which one was wrong
    const userOk = safeEqual(username, envAdminUser);
    const passwordOk = safeEqual(password, expectedPassword);
    return userOk && passwordOk;
  };

  const loadContent = async (): Promise<SiteContent> => {
    try {
      const stored = await store.getContent();
      // Merge with defaults in case new fields were added
      if (stored) {
        const merged = withDefaultPrices(migrateContent({ ...DEFAULT_CONTENT, ...stored }));
        if ((stored.servicesSeed ?? 0) >= SERVICES_SEED_VERSION) return merged;
        // The code ships newer default services than the ones stored: overwrite them,
        // keeping a backup of what was there.
        const reseeded: SiteContent = {
          ...merged,
          services: DEFAULT_CONTENT.services,
          servicesSeed: SERVICES_SEED_VERSION,
          lastUpdated: new Date().toISOString(),
          version: (stored.version || 1) + 1,
        };
        try {
          await store.createBackup(stored);
          await store.setContent(reseeded);
        } catch (err) {
          console.error('Could not persist reseeded services:', err);
        }
        return reseeded;
      }
    } catch (err) {
      console.error('Error reading content, falling back to defaults:', err);
      return DEFAULT_CONTENT;
    }
    // First run: initialize storage with the defaults
    try {
      await store.setContent(DEFAULT_CONTENT);
    } catch (err) {
      console.error('Could not initialize content storage:', err);
    }
    return DEFAULT_CONTENT;
  };

  app.use(express.json({ limit: '10mb' }));

  const admin = (handler: Handler) => route(async (req, res) => {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      res.status(401).json({ error: 'Unauthorized: missing or invalid token' });
      return;
    }
    const token = authHeader.split(' ')[1];
    if (!(await store.hasToken(token))) {
      res.status(403).json({ error: 'Forbidden: invalid or expired session' });
      return;
    }
    await handler(req, res);
  });

  // 1. Get Site Content
  app.get('/api/content', route(async (_req, res) => {
    res.json({ content: await loadContent() });
  }));

  // 2. Admin Login
  app.post('/api/auth/login', route(async (req, res) => {
    const { username, password } = req.body || {};
    const validInput =
      typeof username === 'string' && typeof password === 'string' && username.trim() !== '' && password !== '';
    if (!validInput || !verifyAdminCredentials(username.trim(), password)) {
      // Same message whichever field was wrong
      res.status(401).json({ error: 'Usuario o contraseña incorrectos / Invalid username or password' });
      return;
    }
    const token = `adm_${crypto.randomBytes(32).toString('hex')}`;
    await store.addToken(token);
    res.json({ token });
  }));

  // 3. Admin Logout
  app.post('/api/auth/logout', route(async (req, res) => {
    const authHeader = req.headers.authorization;
    if (authHeader && authHeader.startsWith('Bearer ')) {
      await store.removeToken(authHeader.split(' ')[1]);
    }
    res.json({ success: true });
  }));

  // 4. Update Site Content (Protected)
  app.post('/api/content', admin(async (req, res) => {
    const updatedContent = req.body as SiteContent;
    if (!updatedContent || !updatedContent.services) {
      res.status(400).json({ error: 'Invalid content payload' });
      return;
    }
    updatedContent.lastUpdated = new Date().toISOString();
    updatedContent.version = (updatedContent.version || 1) + 1;

    await store.createBackup(updatedContent);
    await store.setContent(updatedContent);
    res.json({ success: true, content: updatedContent });
  }));

  // 5. List Backups (Protected)
  app.get('/api/backups', admin(async (_req, res) => {
    res.json({ backups: await store.listBackups() });
  }));

  // 6. Create Manual Backup (Protected)
  app.post('/api/backups/create', admin(async (_req, res) => {
    const filename = await store.createBackup(await loadContent());
    res.json({ success: true, filename });
  }));

  // 7. Restore Backup (Protected)
  app.post('/api/backups/restore', admin(async (req, res) => {
    const { filename } = req.body || {};
    if (!filename || typeof filename !== 'string' || !BACKUP_FILENAME.test(filename)) {
      res.status(400).json({ error: 'Nombre de archivo inválido' });
      return;
    }
    const backupData = await store.getBackup(filename);
    if (!backupData) {
      res.status(404).json({ error: 'Copia de seguridad no encontrada' });
      return;
    }
    // Take a snapshot of current state before restoring
    await store.createBackup(await loadContent());
    await store.setContent(backupData);
    res.json({ success: true, content: backupData });
  }));

  // ---- Projects (portfolio) ------------------------------------------------

  // Local development stores uploads under public/uploads; Vercel uses Blob (see upload route).
  app.use('/uploads', express.static(UPLOADS_DIR));

  app.get('/api/projects', route(async (_req, res) => {
    const published = (await store.listProjects()).filter(p => p.status === 'published').sort(byNewest);
    res.json({ projects: published.map(toSummary) });
  }));

  app.get('/api/projects/:slug', route(async (req, res) => {
    const project = await store.getProject(req.params.slug);
    if (!project || project.status !== 'published') {
      res.status(404).json({ error: 'Proyecto no encontrado' });
      return;
    }
    res.json({ project: toPublic(project) });
  }));

  app.get('/api/admin/projects', admin(async (_req, res) => {
    res.json({ projects: (await store.listProjects()).sort(byNewest) });
  }));

  // Create (no id) or update (id) a project. The body is re-sanitized: unknown fields are dropped.
  app.put('/api/admin/projects', admin(async (req, res) => {
    const body = req.body || {};
    const validIds = (await loadContent()).services.map(s => s.id);
    const parsed = normalizeProjectDraft(body, validIds);
    if (!parsed.ok || !parsed.draft) {
      res.status(400).json({ error: parsed.errors.join(' ') });
      return;
    }
    const draft = parsed.draft;
    const status = body.status === 'published' ? 'published' : 'draft';
    const coverOk = /^(https?:\/\/|\/)/.test(draft.coverImage);
    if (status === 'published' && (!coverOk || !draft.title.es)) {
      res.status(400).json({ error: 'Para publicar hace falta título en español y foto de portada.' });
      return;
    }

    const all = await store.listProjects();
    const existing = typeof body.id === 'string' ? all.find(p => p.id === body.id) : undefined;
    const now = new Date().toISOString();

    // Short, readable ID (p-0001, p-0002…) used everywhere: admin URL, public URL and photo folder.
    // It never changes once assigned, whatever happens to the title.
    let slug = existing?.slug;
    if (!slug) {
      const highest = all.reduce((max, p) => {
        const n = /^p-(\d+)$/.exec(p.slug);
        return n ? Math.max(max, Number(n[1])) : max;
      }, 0);
      slug = `p-${String(highest + 1).padStart(4, '0')}`;
    }

    const project: Project = {
      ...draft,
      coverImage: coverOk ? draft.coverImage : '',
      id: existing?.id ?? crypto.randomUUID(),
      slug,
      status,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    };
    await store.saveProject(project);
    res.json({ success: true, project });
  }));

  app.delete('/api/admin/projects/:slug', admin(async (req, res) => {
    const slug = req.params.slug;
    const removed = await store.deleteProject(slug);
    if (!removed) {
      res.status(404).json({ error: 'Proyecto no encontrado' });
      return;
    }
    // Remove the project's photo folder too; a failure here must not undo the deletion.
    try {
      await removeProjectPhotos(slug);
    } catch (err) {
      console.error(`Could not remove photos of ${slug}:`, err);
    }
    res.json({ success: true });
  }));

  // Each project keeps its photos in its own folder: projects/<slug>/ (Blob) or public/uploads/<slug>/ (local).
  const removeProjectPhotos = async (slug: string) => {
    if (!SLUG_PATTERN.test(slug)) return;
    if (process.env.BLOB_READ_WRITE_TOKEN) {
      const { list, del } = await import('@vercel/blob');
      const { blobs } = await list({ prefix: `projects/${slug}/` });
      if (blobs.length) await del(blobs.map(b => b.url));
      return;
    }
    fs.rmSync(path.resolve(UPLOADS_DIR, slug), { recursive: true, force: true });
  };

  // Spanish -> English translation of the project texts. The provider is picked by env var:
  // ANTHROPIC_API_KEY (Claude) or GEMINI_API_KEY (Gemini). Neither set -> 503.
  app.post('/api/admin/translate', admin(async (req, res) => {
    const texts: unknown = req.body?.texts;
    if (!Array.isArray(texts) || texts.length === 0 || texts.length > 300 || texts.some(t => typeof t !== 'string' || t.length > 5000)) {
      res.status(400).json({ error: 'Formato de textos no válido.' });
      return;
    }
    const prompt =
      'Translate the following JSON array of Spanish strings into English. Context: technical case study of a guitar repair/luthier workshop (setup, fretwork, electronics). ' +
      'Keep a clear, professional tone. Keep numbers, units, brand names and line breaks unchanged. Empty strings stay empty. ' +
      'Return ONLY a JSON array of strings with exactly ' + texts.length + ' items, in the same order, with no extra text or code fences.\n\n' +
      JSON.stringify(texts);
    let out: string;
    try {
      out = await runAI(prompt, 16000);
    } catch (err) {
      if (err instanceof NoAiError) {
        res.status(503).json({ error: err.message });
        return;
      }
      throw err;
    }
    let translations: unknown;
    try {
      translations = JSON.parse(out.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, ''));
    } catch {
      throw new Error('La traducción devolvió un formato no válido. Inténtalo de nuevo.');
    }
    if (!Array.isArray(translations) || translations.length !== texts.length || translations.some(t => typeof t !== 'string')) {
      throw new Error('La traducción devolvió un número de textos distinto al esperado. Inténtalo de nuevo.');
    }
    res.json({ translations });
  }));

  // PDF import: the browser sends the report text (with [FOTO n] markers); the AI returns the project JSON.
  app.post('/api/admin/import-pdf', admin(async (req, res) => {
    const text: unknown = req.body?.text;
    if (typeof text !== 'string' || text.trim().length < 50 || text.length > 200000) {
      res.status(400).json({ error: 'No se pudo leer texto del PDF (¿es un PDF escaneado?).' });
      return;
    }
    const services = Array.isArray(req.body?.services) ? req.body.services : [];
    const list = (services as any[]).filter(s => s && typeof s.id === 'string' && typeof s.name === 'string').slice(0, 50);
    let out: string;
    try {
      out = await runAI(buildPdfImportPrompt(list, text), 32000);
    } catch (err) {
      if (err instanceof NoAiError) {
        res.status(503).json({ error: err.message });
        return;
      }
      throw err;
    }
    res.json({ json: out });
  }));

  // Image upload (the admin compresses to WebP in the browser first). Raw binary body.
  // The project must already exist (?project=<slug>) so photos are filed in its folder.
  app.post('/api/admin/uploads', admin(async (req, res) => {
    await new Promise<void>((resolve, reject) => {
      express.raw({ type: Object.keys(IMAGE_EXT), limit: MAX_UPLOAD_BYTES })(req, res, err => (err ? reject(err) : resolve()));
    });
    const contentType = String(req.headers['content-type'] || '').split(';')[0];
    const ext = IMAGE_EXT[contentType];
    const buf = req.body;
    if (!ext || !Buffer.isBuffer(buf) || !matchesImageSignature(buf, contentType)) {
      res.status(400).json({ error: 'Formato de imagen no válido (usa WebP, JPEG o PNG).' });
      return;
    }
    const slug = String(req.query.project || '');
    if (!SLUG_PATTERN.test(slug) || !(await store.getProject(slug))) {
      res.status(400).json({ error: 'Proyecto no válido: guarda el borrador antes de subir fotos.' });
      return;
    }
    const name = `${Date.now()}-${crypto.randomBytes(6).toString('hex')}.${ext}`;

    if (process.env.BLOB_READ_WRITE_TOKEN) {
      const { put } = await import('@vercel/blob');
      const blob = await put(`projects/${slug}/${name}`, buf, { access: 'public', contentType, addRandomSuffix: false });
      res.json({ url: blob.url });
      return;
    }
    if (process.env.VERCEL) {
      res.status(503).json({ error: 'Falta BLOB_READ_WRITE_TOKEN: activa Vercel Blob en el proyecto para subir fotos.' });
      return;
    }
    const dir = path.resolve(UPLOADS_DIR, slug);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.resolve(dir, name), buf);
    res.json({ url: `/uploads/${slug}/${name}` });
  }));

  // Dynamic Sitemap & Robots.txt for Local SEO
  app.get('/sitemap.xml', route(async (_req, res) => {
    const baseUrl = process.env.APP_URL || DEFAULT_APP_URL;
    const lastMod = new Date().toISOString().split('T')[0];

    const routes = [
      { es: '/es', en: '/en', changefreq: 'weekly', priority: '1.0' },
      { es: '/es/servicios', en: '/en/services', changefreq: 'weekly', priority: '0.9' },
      { es: '/es/proyectos', en: '/en/projects', changefreq: 'weekly', priority: '0.8' },
      { es: '/es/sobre-mi', en: '/en/about', changefreq: 'monthly', priority: '0.8' },
      { es: '/es/contacto', en: '/en/contact', changefreq: 'weekly', priority: '0.9' },
      { es: '/es/politica-privacidad', en: '/en/privacy-policy', changefreq: 'yearly', priority: '0.3' }
    ];
    for (const p of (await store.listProjects()).filter(p => p.status === 'published')) {
      routes.push({ es: `/es/proyectos/${p.slug}`, en: `/en/projects/${p.slug}`, changefreq: 'monthly', priority: '0.7' });
    }

    let xml = `<?xml version="1.0" encoding="UTF-8"?>\n`;
    xml += `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n`;

    for (const r of routes) {
      for (const loc of [r.es, r.en]) {
        xml += `  <url>\n`;
        xml += `    <loc>${baseUrl}${loc}</loc>\n`;
        xml += `    <lastmod>${lastMod}</lastmod>\n`;
        xml += `    <changefreq>${r.changefreq}</changefreq>\n`;
        xml += `    <priority>${r.priority}</priority>\n`;
        xml += `    <xhtml:link rel="alternate" hreflang="es" href="${baseUrl}${r.es}"/>\n`;
        xml += `    <xhtml:link rel="alternate" hreflang="en" href="${baseUrl}${r.en}"/>\n`;
        xml += `  </url>\n`;
      }
    }

    xml += `</urlset>`;

    res.header('Content-Type', 'application/xml');
    res.send(xml);
  }));

  app.get('/robots.txt', (_req: Request, res: Response) => {
    const baseUrl = process.env.APP_URL || DEFAULT_APP_URL;
    const robots = `User-agent: *\r\nAllow: /\r\nDisallow: /admin\r\nDisallow: /api/\r\n\r\nSitemap: ${baseUrl}/sitemap.xml\r\n`;
    res.type('text/plain').send(robots);
  });

  return app;
}
