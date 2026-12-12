import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { Project, ProjectSection, ProjectPhoto, ProjectMeasurements, LocalizedText, Language, ServiceItem } from '../../types.ts';
import { ProjectPhotoFrame } from '../../components/ProjectPhotoFrame.tsx';
import { PhotoFramer } from './PhotoFramer.tsx';
import { ProjectView } from '../../components/ProjectView.tsx';
import {
  buildProjectPrompt,
  parseProjectImport,
  emptyMeasurements,
  type ProjectDraft,
} from '../../shared/projectSchema.ts';
import { sortFilesByName, uploadImage } from '../../shared/imageUpload.ts';
import { useContent } from '../../context/ContentContext.tsx';
import { btnCls, btnPrimaryCls, btnDangerCls, btnGhostCls } from './buttons.ts';
import { Languages, Loader2, Plus, Trash2, Copy, Upload, Star, Eye, EyeOff, ArrowLeft, AlertTriangle, CheckCircle2, ImagePlus, GripVertical, Crop, ExternalLink } from 'lucide-react';

interface Props {
  token: string;
  services: ServiceItem[];
  onSessionExpired: () => void;
  /** Current URL: /admin/proyectos (list), /admin/proyectos/nuevo, or /admin/proyectos/<id> */
  path: string;
  navigate: (path: string, options?: { replace?: boolean }) => void;
}

const LIST_PATH = '/admin/proyectos';

/** Manual import (copy prompt, paste JSON). Shown only when VITE_SHOW_PROMPT_IMPORT=true; hidden if unset. */
const SHOW_PROMPT_IMPORT = import.meta.env.VITE_SHOW_PROMPT_IMPORT === 'true';

// Editor state = a project that may not exist on the server yet.
type Editing = Omit<Project, 'id' | 'slug' | 'createdAt' | 'updatedAt'> & { id?: string; slug?: string };

const L = (es = '', en = ''): LocalizedText => ({ es, en });

const emptyProject = (): Editing => ({
  status: 'draft',
  date: new Date().toISOString().slice(0, 10),
  title: L(),
  summary: L(),
  instrument: { type: '', brand: '', model: '' },
  serviceIds: [],
  coverImage: '',
  sections: [],
  priceNote: L(),
});

const inputCls = 'w-full px-3 py-2 bg-zinc-950 border border-zinc-800 rounded-lg text-xs text-zinc-100';
const labelCls = 'block text-xs font-semibold text-zinc-300 mb-1';

export const ProjectsAdmin: React.FC<Props> = ({ token, services, onSessionExpired, path, navigate }) => {
  const [projects, setProjects] = useState<Project[]>([]);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState<{ type: 'ok' | 'error'; text: string } | null>(null);

  // /admin/proyectos -> list, /admin/proyectos/nuevo -> new, /admin/proyectos/<id> -> edit that project
  const routeId = /^\/admin\/proyectos\/([^/]+)\/?$/.exec(path)?.[1];
  const isNew = routeId === 'nuevo';

  const headers = useMemo(() => ({ Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }), [token]);

  const load = async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/admin/projects', { headers });
      if (res.status === 401 || res.status === 403) return onSessionExpired();
      const data = await res.json();
      setProjects(data.projects || []);
    } catch {
      setMessage({ type: 'error', text: 'No se pudieron cargar los proyectos.' });
    } finally {
      setLoading(false);
    }
  };

  // Reload whenever we land on the list (or open a project directly from its URL)
  useEffect(() => {
    if (!routeId || !isNew) load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, routeId === undefined]);

  const remove = async (p: Project) => {
    if (!window.confirm(`¿Eliminar el proyecto ${p.slug} «${p.title.es || p.title.en}»? Se borrarán también sus fotos. Esta acción no se puede deshacer.`)) return;
    const res = await fetch(`/api/admin/projects/${encodeURIComponent(p.slug)}`, { method: 'DELETE', headers });
    if (res.status === 401 || res.status === 403) return onSessionExpired();
    if (res.ok) {
      setMessage({ type: 'ok', text: `Proyecto ${p.slug} eliminado.` });
      load();
    } else {
      setMessage({ type: 'error', text: 'No se pudo eliminar.' });
    }
  };

  // Keeps the list in sync with what the editor saved, and moves a brand-new project to its own URL
  const onSaved = (saved: Project) => {
    setProjects(prev => [saved, ...prev.filter(x => x.id !== saved.id)]);
    if (isNew) navigate(`${LIST_PATH}/${saved.slug}`, { replace: true });
  };

  if (routeId) {
    const found = isNew ? undefined : projects.find(x => x.slug === routeId);
    if (!isNew && !found) {
      return loading ? (
        <p className="text-xs text-zinc-500">Cargando proyecto {routeId}…</p>
      ) : (
        <div className="space-y-4">
          <p className="text-sm text-zinc-300">No existe ningún proyecto con el ID «{routeId}».</p>
          <button type="button" className={btnCls} onClick={() => navigate(LIST_PATH)}>
            <ArrowLeft className="w-4 h-4" /> Volver a la lista
          </button>
        </div>
      );
    }
    // Same key for "new" and "edit": the editor keeps its state when a new project gets its URL
    return (
      <ProjectEditor
        key="editor"
        initial={found ?? emptyProject()}
        token={token}
        services={services}
        onSessionExpired={onSessionExpired}
        onSaved={onSaved}
        onClose={() => navigate(LIST_PATH)}
      />
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <p className="text-xs text-zinc-400 max-w-xl">
          Cada proyecto es un caso de estudio del portafolio y tiene un ID corto (p-0001…) que es el mismo en el admin, en la web pública y en la carpeta de sus fotos. Los clientes son siempre anónimos.
        </p>
        <button type="button" onClick={() => navigate(`${LIST_PATH}/nuevo`)} className={`${btnPrimaryCls}`}>
          <Plus className="w-4 h-4" /> Nuevo proyecto
        </button>
      </div>

      {message && (
        <div className={`p-3 rounded-lg text-xs ${message.type === 'ok' ? 'bg-emerald-500/10 text-emerald-300' : 'bg-red-500/10 text-red-300'}`}>
          {message.text}
        </div>
      )}

      {loading ? (
        <p className="text-xs text-zinc-500">Cargando…</p>
      ) : projects.length === 0 ? (
        <p className="text-sm text-zinc-500 border border-dashed border-zinc-800 rounded-xl p-8 text-center">Aún no hay proyectos.</p>
      ) : (
        <div className="space-y-3">
          {projects.map(p => (
            <div key={p.id} className="flex items-center gap-4 bg-zinc-900/60 border border-zinc-800 rounded-xl p-3">
              <div className="w-20 h-14 rounded-md bg-zinc-950 overflow-hidden shrink-0">
                {p.coverImage && <img src={p.coverImage} alt="" className="w-full h-full object-cover" />}
              </div>
              <div className="flex-1 min-w-0">
                <a
                  href={`${LIST_PATH}/${p.slug}`}
                  onClick={e => {
                    e.preventDefault();
                    navigate(`${LIST_PATH}/${p.slug}`);
                  }}
                  className="block text-sm font-bold text-zinc-100 truncate hover:text-amber-300"
                >
                  {p.title.es || p.title.en}
                </a>
                <div className="text-[11px] text-zinc-500">
                  <span className="font-mono text-amber-400/90">{p.slug}</span> · {p.date} · {[p.instrument.brand, p.instrument.model].filter(Boolean).join(' ')}
                </div>
              </div>
              <span className={`text-[11px] px-2 py-0.5 rounded-md font-semibold ${p.status === 'published' ? 'bg-emerald-500/15 text-emerald-300' : 'bg-zinc-800 text-zinc-400'}`}>
                {p.status === 'published' ? 'Publicado' : 'Borrador'}
              </span>
              <button type="button" className={btnCls} onClick={() => navigate(`${LIST_PATH}/${p.slug}`)}>
                Editar
              </button>
              <button type="button" className={`${btnDangerCls}`} onClick={() => remove(p)} aria-label="Eliminar">
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

// ---------------------------------------------------------------------------

type Lang = 'es' | 'en';
type Attempt = 'none' | 'draft' | 'publish';

/** Red border + ring when a mandatory field is empty. */
const fieldCls = (invalid?: boolean) => (invalid ? inputCls.replace('border-zinc-800', 'border-red-500 ring-1 ring-red-500/40') : inputCls);

const Required: React.FC = () => <span className="text-red-400"> *</span>;
const FieldError: React.FC = () => <p className="text-[11px] text-red-400 mt-1">Campo obligatorio</p>;

/** One field, bound to the language selected in the site header (ES by default). In EN the Spanish text is shown as a guide. */
const LocalizedInput: React.FC<{
  label: string;
  value: LocalizedText;
  onChange: (v: LocalizedText) => void;
  lang: Lang;
  multiline?: boolean;
  required?: boolean;
  invalid?: boolean;
  id?: string;
}> = ({ label, value, onChange, lang, multiline, required, invalid, id }) => {
  const Tag = multiline ? 'textarea' : 'input';
  return (
    <div>
      <label htmlFor={id} className={labelCls}>
        {label}
        {required && <Required />}
      </label>
      <Tag
        id={id}
        value={value[lang]}
        placeholder={lang === 'en' ? value.es : ''}
        aria-invalid={invalid || undefined}
        onChange={(e: React.ChangeEvent<HTMLInputElement & HTMLTextAreaElement>) => onChange({ ...value, [lang]: e.target.value })}
        className={fieldCls(invalid)}
        {...(multiline ? { rows: 4 } : {})}
      />
      {invalid && <FieldError />}
    </div>
  );
};

// --- measurements table of a block --------------------------------------------

const TableEditor = ({ lang, table, onChange }: { lang: Language; table?: ProjectMeasurements; onChange: (t?: ProjectMeasurements) => void }) => {
  if (!table) {
    return (
      <button type="button" className={btnCls} onClick={() => onChange({ ...emptyMeasurements(), columns: [L()], rows: [{ label: L(), values: [''] }] })}>
        <Plus className="w-4 h-4" /> Añadir tabla de mediciones
      </button>
    );
  }
  const set = (patch: Partial<ProjectMeasurements>) => onChange({ ...table, ...patch });
  const ph = (t: LocalizedText, base: string) => (lang === 'en' ? t.es || base : base);
  const setText = (t: LocalizedText, v: string): LocalizedText => ({ ...t, [lang]: v });
  return (
    <div className="rounded-lg border border-zinc-800 bg-zinc-950/40 p-4 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h4 className="text-xs font-bold text-zinc-100">Tabla de mediciones</h4>
          <p className="text-[11px] text-zinc-500">Una fila por elemento medido; escribe el valor con su unidad (p. ej. «2,25 mm»). Los valores no se traducen.</p>
        </div>
        <button type="button" className={btnDangerCls} aria-label="Quitar tabla" onClick={() => { if (window.confirm('¿Quitar la tabla de este bloque?')) onChange(undefined); }}>
          <Trash2 className="w-3.5 h-3.5" />
        </button>
      </div>
      <div className="overflow-x-auto">
        <table className="text-xs border-separate border-spacing-1">
          <thead>
            <tr>
              <th><input className={`${inputCls} min-w-[9rem] font-semibold`} placeholder={ph(table.labelHeader, 'Cabecera 1.ª columna (Cuerda)')} value={table.labelHeader[lang]} onChange={e => set({ labelHeader: setText(table.labelHeader, e.target.value) })} /></th>
              {table.columns.map((c, ci) => (
                <th key={ci}>
                  <div className="flex items-center gap-1">
                    <input className={`${inputCls} min-w-[9rem] font-semibold`} placeholder={ph(c, 'Cabecera')} value={c[lang]} onChange={e => set({ columns: table.columns.map((x, j) => (j === ci ? setText(x, e.target.value) : x)) })} />
                    {table.columns.length > 1 && (
                      <button type="button" className="p-1 text-zinc-500 hover:text-red-300" aria-label="Quitar columna" onClick={() => set({ columns: table.columns.filter((_, j) => j !== ci), rows: table.rows.map(r => ({ ...r, values: r.values.filter((_, j) => j !== ci) })) })}>
                        <Trash2 className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                </th>
              ))}
              <th />
            </tr>
          </thead>
          <tbody>
            {table.rows.map((r, ri) => (
              <tr key={ri}>
                <td><input className={inputCls} placeholder={ph(r.label, 'Fila')} value={r.label[lang]} onChange={e => set({ rows: table.rows.map((x, j) => (j === ri ? { ...x, label: setText(x.label, e.target.value) } : x)) })} /></td>
                {table.columns.map((_, ci) => (
                  <td key={ci}><input className={`${inputCls} font-mono`} value={r.values[ci] ?? ''} onChange={e => set({ rows: table.rows.map((x, j) => (j === ri ? { ...x, values: table.columns.map((__, k) => (k === ci ? e.target.value : x.values[k] ?? '')) } : x)) })} /></td>
                ))}
                <td>
                  <button type="button" className="p-1 text-zinc-500 hover:text-red-300" aria-label="Quitar fila" onClick={() => set({ rows: table.rows.filter((_, j) => j !== ri) })}>
                    <Trash2 className="w-3 h-3" />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="flex flex-wrap gap-2">
        <button type="button" className={btnCls} onClick={() => set({ rows: [...table.rows, { label: L(), values: table.columns.map(() => '') }] })}>
          <Plus className="w-4 h-4" /> Añadir fila
        </button>
        {table.columns.length < 6 && (
          <button type="button" className={btnCls} onClick={() => set({ columns: [...table.columns, L()], rows: table.rows.map(r => ({ ...r, values: [...r.values, ''] })) })}>
            <Plus className="w-4 h-4" /> Añadir columna
          </button>
        )}
      </div>
      <LocalizedInput lang={lang} label="Notas bajo la tabla" value={table.note} onChange={note => set({ note })} multiline />
    </div>
  );
};

// --- translation helpers -----------------------------------------------------

/** Applies fn to every bilingual text of the project, always in the same order. The key identifies the text. */
const mapTexts = (pr: Editing, fn: (t: LocalizedText, key: string) => LocalizedText): Editing => ({
  ...pr,
  title: fn(pr.title, 'title'),
  summary: fn(pr.summary, 'summary'),
  priceNote: fn(pr.priceNote, 'priceNote'),
  sections: pr.sections.map((sec, i) => ({
    ...sec,
    title: fn(sec.title, `s${i}.title`),
    body: fn(sec.body, `s${i}.body`),
    photos: sec.photos.map(ph => ({ ...ph, caption: fn(ph.caption, `ph:${ph.id}.caption`), alt: fn(ph.alt ?? L(), `ph:${ph.id}.alt`) })),
    ...(sec.table
      ? {
          table: {
            ...sec.table,
            title: fn(sec.table.title, `s${i}.t.title`),
            labelHeader: fn(sec.table.labelHeader, `s${i}.t.lh`),
            columns: sec.table.columns.map((c, ci) => fn(c, `s${i}.t.c${ci}`)),
            rows: sec.table.rows.map((r, ri) => ({ ...r, label: fn(r.label, `s${i}.t.r${ri}`) })),
            note: fn(sec.table.note, `s${i}.t.note`),
          },
        }
      : {}),
  })),
});

/** Texts of the last saved version, by key. */
const savedTexts = (pr: Editing) => {
  const m = new Map<string, LocalizedText>();
  mapTexts(pr, (t, key) => {
    m.set(key, t);
    return t;
  });
  return m;
};

/**
 * The English needs attention when the Spanish has text and the English is empty, or the Spanish was edited since the
 * last save while the English was left untouched (it is now out of date).
 */
const needsEnglish = (t: LocalizedText, saved?: LocalizedText) =>
  !!t.es.trim() && (!t.en.trim() || (!!saved && t.es !== saved.es && t.en === saved.en));
/** Texts to translate when the user accepts: the ones above, plus English that is just a copy of the Spanish. */
const toTranslate = (t: LocalizedText, saved?: LocalizedText) => needsEnglish(t, saved) || (!!t.es.trim() && t.en === t.es);
const copySpanish = (pr: Editing, saved: Map<string, LocalizedText>) =>
  mapTexts(pr, (t, key) => (needsEnglish(t, saved.get(key)) ? { ...t, en: t.es } : t));
const countWhere = (pr: Editing, saved: Map<string, LocalizedText>) => {
  let n = 0;
  mapTexts(pr, (t, key) => {
    if (needsEnglish(t, saved.get(key))) n++;
    return t;
  });
  return n;
};

const ProjectEditor: React.FC<{
  initial: Editing;
  token: string;
  services: ServiceItem[];
  onSessionExpired: () => void;
  onSaved: (project: Project) => void;
  onClose: () => void;
}> = ({ initial, token, services, onSessionExpired, onSaved, onClose }) => {
  const { language, setLanguage } = useContent();
  const lang: Lang = language === 'en' ? 'en' : 'es';
  // Last saved version: used to know which Spanish texts changed and need their English updated
  const baseline = useRef<Editing>(initial);
  const markSaved = (proj: Project) => {
    baseline.current = proj;
    onSaved(proj);
  };
  const [view, setView] = useState<'edit' | 'preview'>('edit');
  const [attempt, setAttempt] = useState<Attempt>('none');
  const [showTranslate, setShowTranslate] = useState(false);
  const [translating, setTranslating] = useState(false);
  const [p, setP] = useState<Editing>(initial);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ type: 'ok' | 'error' | 'warn'; lines: string[] } | null>(null);
  const [importText, setImportText] = useState('');
  const [showImport, setShowImport] = useState(false);
  const pdfInput = useRef<HTMLInputElement>(null);
  const [pdfStatus, setPdfStatus] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const [replaceTarget, setReplaceTarget] = useState<{ s: number; ph: number } | null>(null);
  const replaceInput = useRef<HTMLInputElement>(null);
  const addInput = useRef<HTMLInputElement>(null);
  const addTarget = useRef<number>(0);
  const [framer, setFramer] = useState<{ s: number; ph: number } | 'cover' | null>(null);
  const coverInput = useRef<HTMLInputElement>(null);
  // Drag & drop (native HTML5): what is being dragged, and where it would land
  const drag = useRef<{ kind: 'section'; si: number } | { kind: 'photo'; si: number; pi: number } | null>(null);
  const [overKey, setOverKey] = useState<string | null>(null);

  const serviceOptions = services.map(s => ({ id: s.id, name: s.name.es }));
  const allPhotos = p.sections.flatMap(s => s.photos);
  const pending = allPhotos.filter(ph => !ph.url).length;

  const copyPrompt = async () => {
    try {
      await navigator.clipboard.writeText(buildProjectPrompt(serviceOptions));
      setNotice({ type: 'ok', lines: ['Prompt copiado. Pégalo en tu IA junto con el informe (PDF o texto).'] });
    } catch {
      setNotice({ type: 'error', lines: ['No se pudo copiar al portapapeles.'] });
    }
  };

  const applyImport = () => {
    const result = parseProjectImport(importText, services.map(s => s.id));
    if (!result.ok || !result.draft) {
      setNotice({ type: 'error', lines: result.errors });
      return;
    }
    const d: ProjectDraft = result.draft;
    setP(prev => ({ ...prev, ...d, status: 'draft' }));
    setShowImport(false);
    setImportText('');
    const photos = d.sections.reduce((n, s) => n + s.photos.length, 0);
    setNotice({
      type: result.warnings.length ? 'warn' : 'ok',
      lines: [
        `Importado como borrador: ${d.sections.length} secciones y ${photos} huecos de foto.`,
        ...result.warnings,
        photos ? 'Siguiente paso: sube las fotos abajo.' : '',
      ].filter(Boolean),
    });
  };

  /** One button: reads the PDF in the browser (text + photos), the AI structures the text, photos land in their blocks. */
  const importPdf = async (file: File) => {
    if ((p.title.es.trim() || p.sections.length > 0) && !window.confirm('Esto reemplaza el contenido actual del formulario. ¿Continuar?')) return;
    setNotice(null);
    try {
      setPdfStatus('Leyendo el PDF…');
      const { extractPdf } = await import('../../shared/pdfExtract.ts');
      const ex = await extractPdf(file, setPdfStatus);
      if (ex.text.replace(/=== Página \d+ ===|\[FOTO \d+\]/g, '').trim().length < 50) {
        throw new Error('No se pudo leer texto del PDF (¿es un PDF escaneado?). Usa «Copiar prompt» con tu IA.');
      }

      setPdfStatus(`Analizando el informe con IA (${ex.images.length} fotos encontradas)…`);
      const res = await fetch('/api/admin/import-pdf', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: ex.text, services: serviceOptions }),
      });
      if (res.status === 401 || res.status === 403) return onSessionExpired();
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'La IA no pudo procesar el informe.');
      const parsed = parseProjectImport(String(data.json ?? ''), services.map(sv => sv.id));
      if (!parsed.ok || !parsed.draft) throw new Error(`La IA devolvió un resultado no válido: ${parsed.errors.join(' ')}`);

      // 1) Save the draft (creates the project folder / ID)
      setPdfStatus('Creando el borrador…');
      const put = async (body: unknown) => {
        const r = await fetch('/api/admin/projects', {
          method: 'PUT',
          headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        });
        if (r.status === 401 || r.status === 403) throw new Error('SESSION_EXPIRED');
        const d = await r.json();
        if (!r.ok) throw new Error(d.error || 'No se pudo guardar el borrador.');
        return d.project as Project;
      };
      const created = await put({ ...p, ...parsed.draft, coverImage: '', status: 'draft' });
      setP(created);
      markSaved(created);

      // 2) Upload the photos and put each one in the slot its marker points to
      const urls: string[] = [];
      for (let i = 0; i < ex.images.length; i++) {
        setPdfStatus(`Subiendo fotos: ${i + 1} de ${ex.images.length}…`);
        urls.push(await uploadImage(ex.images[i], token, created.slug));
      }
      const used = new Set<number>();
      const sections = created.sections.map(sec => ({
        ...sec,
        photos: sec.photos.map(ph => {
          const n = Number(/^foto-(\d+)$/.exec(ph.id)?.[1]) - 1;
          if (Number.isInteger(n) && urls[n] && !used.has(n)) {
            used.add(n);
            return { ...ph, url: urls[n] };
          }
          return ph;
        }),
      }));
      const unassigned = urls.map((u, i) => ({ u, i })).filter(x => !used.has(x.i));
      if (unassigned.length) {
        if (sections.length === 0) sections.push({ title: L('Galería'), body: L(), photos: [] });
        const last = sections[sections.length - 1];
        unassigned.forEach(x => last.photos.push({ id: nextPhotoId(sections), url: x.u, caption: L(), alt: L() }));
      }
      const firstUrl = sections.flatMap(sec => sec.photos).find(ph => ph.url)?.url ?? '';
      setPdfStatus('Guardando…');
      const saved = await put({ ...created, sections, coverImage: firstUrl, status: 'draft' });
      setP(saved);
      markSaved(saved);

      const empty = saved.sections.flatMap(sec => sec.photos).filter(ph => !ph.url).length;
      setNotice({
        type: parsed.warnings.length || unassigned.length || empty ? 'warn' : 'ok',
        lines: [
          `Proyecto rellenado automáticamente: ${saved.sections.length} bloques y ${used.size} de ${urls.length} fotos colocadas en su bloque.`,
          ...(unassigned.length ? [`${unassigned.length} fotos no tenían marca en el texto y se añadieron al último bloque: revísalas.`] : []),
          ...(empty ? [`${empty} huecos de foto quedaron vacíos.`] : []),
          ...(ex.skipped ? [`Se ignoraron ${ex.skipped} imágenes pequeñas o repetidas (logos, iconos).`] : []),
          ...parsed.warnings,
          'Revisa los textos y elige la foto de portada (estrella) antes de publicar. Se guardó como borrador.',
        ],
      });
    } catch (err) {
      if (err instanceof Error && err.message === 'SESSION_EXPIRED') return onSessionExpired();
      setNotice({ type: 'error', lines: [err instanceof Error ? err.message : 'No se pudo importar el PDF.'] });
    } finally {
      setPdfStatus(null);
    }
  };

  // --- photos -------------------------------------------------------------

  const guard = async (fn: () => Promise<void>) => {
    try {
      await fn();
    } catch (err) {
      if (err instanceof Error && err.message === 'SESSION_EXPIRED') return onSessionExpired();
      setNotice({ type: 'error', lines: [err instanceof Error ? err.message : 'Error al subir la imagen.'] });
    } finally {
      setUploading(null);
    }
  };

  /** Photos live in the project's folder, so a brand-new project is saved as a draft first to get its slug. */
  const ensureSlug = async (): Promise<string> => {
    if (p.slug) return p.slug;
    if (!p.title.es.trim()) {
      setAttempt(a => (a === 'publish' ? a : 'draft'));
      setLanguage('es');
      scrollToField('f-title');
      throw new Error('Escribe el título (en español) antes de subir fotos: se usa para crear la carpeta del proyecto.');
    }
    const res = await fetch('/api/admin/projects', {
      method: 'PUT',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...p, status: 'draft' }),
    });
    if (res.status === 401 || res.status === 403) throw new Error('SESSION_EXPIRED');
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'No se pudo crear el borrador');
    setP(prev => ({ ...prev, id: data.project.id, slug: data.project.slug }));
    markSaved(data.project);
    return data.project.slug as string;
  };

  /** Files sorted by name fill the empty photo slots in order; extras go to the last section. */
  const uploadBulk = (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    const files = sortFilesByName(Array.from(fileList));
    guard(async () => {
      const slug = await ensureSlug();
      const urls: string[] = [];
      for (let i = 0; i < files.length; i++) {
        setUploading(`Subiendo ${i + 1} de ${files.length}…`);
        urls.push(await uploadImage(files[i], token, slug));
      }
      setP(prev => {
        let next = 0;
        const sections = prev.sections.map(s => ({
          ...s,
          photos: s.photos.map(ph => (ph.url || next >= urls.length ? ph : { ...ph, url: urls[next++] })),
        }));
        const extras = urls.slice(next);
        if (extras.length) {
          if (sections.length === 0) sections.push({ title: L('Galería', 'Gallery'), body: L(), photos: [] });
          const last = sections[sections.length - 1];
          const count = sections.reduce((n, s) => n + s.photos.length, 0);
          last.photos = [
            ...last.photos,
            ...extras.map((url, i) => ({ id: `foto-${String(count + i + 1).padStart(2, '0')}`, url, caption: L(), alt: L() })),
          ];
        }
        const firstUrl = sections.flatMap(s => s.photos).find(ph => ph.url)?.url ?? '';
        return { ...prev, sections, coverImage: prev.coverImage || firstUrl };
      });
      setNotice({ type: 'ok', lines: [`${urls.length} fotos subidas.`] });
    });
  };

  const replacePhoto = (fileList: FileList | null) => {
    const target = replaceTarget;
    // Read the file now: the input is cleared right after this handler, which empties the FileList
    const file = fileList?.[0];
    if (!file || !target) return;
    guard(async () => {
      setUploading('Subiendo…');
      const slug = await ensureSlug();
      const url = await uploadImage(file, token, slug);
      setP(prev => {
        const old = prev.sections[target.s]?.photos[target.ph]?.url;
        return {
          ...prev,
          coverImage: old && prev.coverImage === old ? url : prev.coverImage,
          sections: prev.sections.map((s, si) =>
            si !== target.s ? s : { ...s, photos: s.photos.map((ph, pi) => (pi === target.ph ? { ...ph, url } : ph)) }
          ),
        };
      });
    });
  };

  /** Own cover: a photo uploaded just for the cover, not tied to any block. */
  const uploadCover = (fileList: FileList | null) => {
    const file = fileList?.[0]; // read now: the input is cleared right after this handler
    if (!file) return;
    guard(async () => {
      setUploading('Subiendo portada…');
      const slug = await ensureSlug();
      const url = await uploadImage(file, token, slug);
      setP(prev => ({ ...prev, coverImage: url, coverFraming: undefined }));
    });
  };

  // --- section helpers ----------------------------------------------------

  const updateSection = (i: number, patch: Partial<ProjectSection>) =>
    setP(prev => ({ ...prev, sections: prev.sections.map((s, si) => (si === i ? { ...s, ...patch } : s)) }));

  const removePhoto = (si: number, pi: number) =>
    setP(prev => {
      const url = prev.sections[si].photos[pi].url;
      return {
        ...prev,
        coverImage: url && prev.coverImage === url ? '' : prev.coverImage,
        sections: prev.sections.map((s, i) => (i !== si ? s : { ...s, photos: s.photos.filter((_, j) => j !== pi) })),
      };
    });

  const nextPhotoId = (sections: ProjectSection[], offset = 0) => {
    const used = new Set(sections.flatMap(s => s.photos.map(ph => ph.id)));
    let n = used.size + 1 + offset;
    while (used.has(`foto-${String(n).padStart(2, '0')}`)) n++;
    return `foto-${String(n).padStart(2, '0')}`;
  };

  /** Adds new photos at the end of one section (the free-form way: no JSON needed). */
  const addPhotosToSection = (si: number, fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    const files = sortFilesByName(Array.from(fileList));
    guard(async () => {
      const slug = await ensureSlug();
      const urls: string[] = [];
      for (let i = 0; i < files.length; i++) {
        setUploading(`Subiendo ${i + 1} de ${files.length}…`);
        urls.push(await uploadImage(files[i], token, slug));
      }
      setP(prev => {
        const sections = prev.sections.map(s => ({ ...s, photos: [...s.photos] }));
        if (!sections[si]) return prev;
        urls.forEach(url => {
          sections[si].photos.push({ id: nextPhotoId(sections), url, caption: L(), alt: L() });
        });
        return { ...prev, sections, coverImage: prev.coverImage || urls[0] };
      });
    });
  };

  /** Image files dragged from the computer (not an internal photo/block drag). */
  const hasFiles = (e: React.DragEvent) => !drag.current && Array.from(e.dataTransfer.types).includes('Files');

  /**
   * Files dropped from a folder. On a photo slot (pi): the first file goes into that slot and the rest into the
   * following empty slots of the block, then appended. On the block itself (pi = null): empty slots first, then appended.
   */
  const dropFiles = (si: number, pi: number | null, fileList: FileList) => {
    const files = sortFilesByName(Array.from(fileList).filter(f => f.type.startsWith('image/')));
    if (files.length === 0) {
      setNotice({ type: 'error', lines: ['Solo se pueden soltar imágenes (JPG, PNG o WebP).'] });
      return;
    }
    guard(async () => {
      const slug = await ensureSlug();
      const urls: string[] = [];
      for (let i = 0; i < files.length; i++) {
        setUploading(`Subiendo ${i + 1} de ${files.length}…`);
        urls.push(await uploadImage(files[i], token, slug));
      }
      setP(prev => {
        const sections = prev.sections.map(sec => ({ ...sec, photos: [...sec.photos] }));
        const photos = sections[si]?.photos;
        if (!photos) return prev;
        let coverImage = prev.coverImage;
        const queue = [...urls];
        if (pi !== null && photos[pi]) {
          const old = photos[pi].url;
          const url = queue.shift() as string;
          photos[pi] = { ...photos[pi], url };
          if (old && coverImage === old) coverImage = url;
        }
        for (let j = pi === null ? 0 : pi + 1; j < photos.length && queue.length; j++) {
          if (!photos[j].url) photos[j] = { ...photos[j], url: queue.shift() as string };
        }
        queue.forEach(url => photos.push({ id: nextPhotoId(sections), url, caption: L(), alt: L() }));
        return { ...prev, sections, coverImage: coverImage || urls[0] };
      });
    });
  };

  const patchPhoto = (si: number, pi: number, patch: Partial<ProjectPhoto>) =>
    setP(prev => ({
      ...prev,
      sections: prev.sections.map((s, i) => (i !== si ? s : { ...s, photos: s.photos.map((ph, j) => (j === pi ? { ...ph, ...patch } : ph)) })),
    }));

  const moveSection = (from: number, to: number) =>
    setP(prev => {
      if (from === to || to < 0 || to >= prev.sections.length) return prev;
      const a = [...prev.sections];
      const [item] = a.splice(from, 1);
      a.splice(to, 0, item);
      return { ...prev, sections: a };
    });

  /** Moves a photo before position `toPi` of section `toSi` (toPi = length appends). Works across sections. */
  const movePhoto = (fromSi: number, fromPi: number, toSi: number, toPi: number) =>
    setP(prev => {
      const sections = prev.sections.map(s => ({ ...s, photos: [...s.photos] }));
      const [photo] = sections[fromSi].photos.splice(fromPi, 1);
      if (!photo) return prev;
      let at = toPi;
      if (fromSi === toSi && fromPi < toPi) at -= 1;
      sections[toSi].photos.splice(at, 0, photo);
      return { ...prev, sections };
    });

  const endDrag = () => {
    drag.current = null;
    setOverKey(null);
  };

  // --- save ---------------------------------------------------------------

  const scrollToField = (id: string) =>
    setTimeout(() => {
      const el = document.getElementById(id);
      el?.scrollIntoView({ block: 'center', behavior: 'smooth' });
      el?.focus?.({ preventScroll: true });
    }, 60);

  /** Mandatory fields to publish (they are checked on the Spanish text). */
  const missingToPublish = (pr: Editing) => {
    const m: { id: string; label: string }[] = [];
    if (!pr.title.es.trim()) m.push({ id: 'f-title', label: 'título' });
    if (!pr.summary.es.trim()) m.push({ id: 'f-summary', label: 'resumen' });
    if (!pr.date) m.push({ id: 'f-date', label: 'fecha' });
    if (pr.serviceIds.length === 0) m.push({ id: 'f-services', label: 'al menos un servicio' });
    if (!pr.coverImage) m.push({ id: 'f-cover', label: 'foto de portada (estrella o portada propia)' });
    pr.sections.forEach((sec, i) => {
      if (!sec.title.es.trim()) m.push({ id: `f-s${i}-title`, label: `título del bloque ${i + 1}` });
      if (!sec.body.es.trim()) m.push({ id: `f-s${i}-body`, label: `descripción del bloque ${i + 1}` });
    });
    return m;
  };

  const failValidation = (missing: { id: string; label: string }[]) => {
    setLanguage('es');
    setView('edit');
    setNotice({ type: 'error', lines: [`Faltan campos obligatorios: ${missing.map(x => x.label).join(', ')}.`] });
    scrollToField(missing[0].id);
  };

  const apiError = (err: unknown, fallback: string) => {
    if (err instanceof Error && err.message === 'SESSION_EXPIRED') return onSessionExpired();
    setNotice({ type: 'error', lines: [err instanceof Error ? err.message : fallback] });
  };

  const translateProject = async (pr: Editing): Promise<Editing> => {
    const texts: string[] = [];
    const saved = savedTexts(baseline.current);
    mapTexts(pr, (t, key) => {
      if (toTranslate(t, saved.get(key))) texts.push(t.es);
      return t;
    });
    if (texts.length === 0) return pr;
    const res = await fetch('/api/admin/translate', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ texts }),
    });
    if (res.status === 401 || res.status === 403) throw new Error('SESSION_EXPIRED');
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'No se pudo traducir.');
    let i = 0;
    return mapTexts(pr, (t, key) => (toTranslate(t, saved.get(key)) ? { ...t, en: data.translations[i++] } : t));
  };

  /** "Traducir al inglés" button: fills the English fields and switches to EN so they can be reviewed. */
  const translateNow = async () => {
    setTranslating(true);
    try {
      const next = await translateProject(p);
      setP(next);
      setLanguage('en');
      setNotice({ type: 'ok', lines: ['Traducción añadida. Revisa los textos en inglés y pulsa Guardar.'] });
    } catch (err) {
      apiError(err, 'No se pudo traducir.');
    } finally {
      setTranslating(false);
    }
  };

  const save = async (status: 'draft' | 'published', project: Editing = p, silent = false) => {
    setSaving(true);
    try {
      const res = await fetch('/api/admin/projects', {
        method: 'PUT',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...project, status }),
      });
      if (res.status === 401 || res.status === 403) return onSessionExpired();
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Error al guardar');
      setP(data.project);
      markSaved(data.project);
      setAttempt('none');
      if (!silent) {
        setNotice({ type: 'ok', lines: [status === 'published' ? 'Proyecto publicado.' : 'Borrador guardado.'] });
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    } catch (err) {
      setNotice({ type: 'error', lines: [err instanceof Error ? err.message : 'Error al guardar'] });
    } finally {
      setSaving(false);
    }
  };

  const requestDraft = () => {
    if (!p.title.es.trim()) {
      setAttempt('draft');
      failValidation([{ id: 'f-title', label: 'título' }]);
      return;
    }
    save('draft');
  };

  const requestPublish = () => {
    setAttempt('publish');
    const missing = missingToPublish(p);
    if (missing.length) return failValidation(missing);
    if (pending > 0 && !window.confirm(`Hay ${pending} fotos sin subir: no se mostrarán. ¿Publicar igualmente?`)) return;
    // Anything without an English version? Ask first; otherwise publish straight away.
    if (countWhere(p, savedTexts(baseline.current)) > 0) setShowTranslate(true);
    else save('published');
  };

  /** Answer of the pop-up: translate (provider call) or copy the Spanish text as-is, then publish. */
  const publishWithEnglish = async (translate: boolean) => {
    setShowTranslate(false);
    let next: Editing;
    if (translate) {
      setTranslating(true);
      try {
        next = await translateProject(p);
      } catch (err) {
        apiError(err, 'No se pudo traducir.');
        setNotice(n => ({ type: 'error', lines: [...(n?.lines ?? []), 'No se ha publicado. Puedes reintentar o publicar solo en español.'] }));
        return;
      } finally {
        setTranslating(false);
      }
    } else {
      next = copySpanish(p, savedTexts(baseline.current));
    }
    setP(next);
    await save('published', next);
  };

  return (
    <div className="space-y-6">
      <div className="space-y-3">
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <button type="button" onClick={onClose} className={btnCls}>
            <ArrowLeft className="w-4 h-4" /> Volver a la lista
          </button>
          {p.slug && p.status === 'published' && (
            <a href={`/es/proyectos/${p.slug}`} target="_blank" rel="noreferrer" className={btnCls}>
              <ExternalLink className="w-3.5 h-3.5" /> Ver en la web
            </a>
          )}
        </div>

        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-3">
          <div className="inline-flex rounded-lg border border-zinc-700 overflow-hidden text-xs font-semibold" role="tablist">
            {([['edit', 'Editar'], ['preview', 'Vista previa']] as const).map(([id, label]) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={view === id}
                onClick={() => {
                  // Opening the preview also saves (as a safety net), keeping the current status
                  if (id === 'preview' && view !== 'preview' && p.title.es.trim() && (p.status === 'draft' || missingToPublish(p).length === 0)) {
                    save(p.status, p, true);
                  }
                  setView(id);
                  window.scrollTo({ top: 0 });
                }}
                className={`px-4 py-2 transition-colors ${view === id ? 'bg-amber-500 text-zinc-950' : 'text-zinc-300 hover:bg-zinc-800'}`}
              >
                {label}
              </button>
            ))}
          </div>
          <span className={`text-sm px-3 py-1.5 rounded-lg font-semibold ${p.status === 'published' ? 'bg-emerald-500/15 text-emerald-300' : 'bg-zinc-800 text-zinc-300'}`}>
            {p.status === 'published' ? 'Publicado' : 'Borrador'}
          </span>
          </div>
          <div className="flex items-center gap-2">
            {view === 'edit' && (
            <button type="button" disabled={saving} onClick={requestDraft} className={btnCls}>
              <EyeOff className="w-4 h-4" /> {p.status === 'published' ? 'Despublicar' : 'Guardar borrador'}
            </button>
            )}
            <button type="button" disabled={saving} onClick={requestPublish} className={`${btnPrimaryCls}`}>
              <Eye className="w-4 h-4" /> {p.status === 'published' ? 'Guardar y mantener publicado' : 'Publicar'}
            </button>
          </div>
        </div>
      </div>

      {notice && (
        <div
          className={`p-3 rounded-lg text-xs space-y-1 ${
            notice.type === 'ok' ? 'bg-emerald-500/10 text-emerald-300' : notice.type === 'warn' ? 'bg-amber-500/10 text-amber-200' : 'bg-red-500/10 text-red-300'
          }`}
        >
          {notice.lines.map((l, i) => (
            <div key={i} className="flex gap-2">
              {notice.type === 'ok' ? <CheckCircle2 className="w-3.5 h-3.5 shrink-0 mt-0.5" /> : <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />}
              <span>{l}</span>
            </div>
          ))}
        </div>
      )}

      {view === 'preview' ? (
        <div className="space-y-4">
          <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 flex flex-wrap items-center justify-between gap-3 text-xs text-amber-100">
            <span>
              Vista previa: así se verá en la web{p.status !== 'published' ? ' (todavía no está publicado)' : ''}. Incluye los cambios que aún no has guardado. Idioma: el del selector ES/EN de arriba a la derecha.
            </span>
          </div>
          <div className="max-w-6xl mx-auto pt-2">
            <ProjectView
              preview
              language={lang}
              project={{ id: 'preview', slug: p.slug ?? 'p-nuevo', createdAt: '', updatedAt: '', ...p } as Project}
            />
          </div>
        </div>
      ) : (
      <>
      {/* Import everything from a PDF (text + photos) */}
      <div className="bg-zinc-900/60 border border-zinc-800 rounded-xl p-5 space-y-3">
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div>
            <h3 className="text-sm font-bold text-zinc-100">Importar proyecto desde PDF</h3>
            <p className="text-[11px] text-zinc-500">
              Sube el informe: la IA rellena los textos y cada foto se coloca en su bloque. Se guarda como borrador y luego lo revisas. Reemplaza el contenido actual del formulario.
            </p>
          </div>
          <button type="button" onClick={() => pdfInput.current?.click()} disabled={!!pdfStatus || !!uploading} className={`${btnPrimaryCls}`}>
            {pdfStatus ? <Loader2 className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />} Subir PDF
          </button>
        </div>
        {pdfStatus && <p className="text-xs text-amber-300">{pdfStatus}</p>}
        <input ref={pdfInput} type="file" accept="application/pdf" hidden onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) importPdf(f); }} />
      </div>

      {/* Import from AI (copy prompt + paste JSON): hidden for now, set VITE_SHOW_PROMPT_IMPORT=true to bring it back */}
      {SHOW_PROMPT_IMPORT && <div className="bg-zinc-900/60 border border-zinc-800 rounded-xl p-5 space-y-3">
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div>
            <h3 className="text-sm font-bold text-zinc-100">Importar desde el informe (IA) <span className="ml-1 text-[11px] font-normal text-zinc-500">· opcional</span></h3>
            <p className="text-[11px] text-zinc-500">1) Copia el prompt · 2) Pégalo en tu IA con el informe · 3) Pega aquí el JSON que devuelve.</p>
          </div>
          <div className="flex gap-2">
            <button type="button" onClick={copyPrompt} className={btnCls}>
              <Copy className="w-4 h-4" /> Copiar prompt
            </button>
            <button type="button" onClick={() => setShowImport(v => !v)} className={btnCls}>
              {showImport ? 'Ocultar' : 'Pegar JSON'}
            </button>
          </div>
        </div>
        {showImport && (
          <div className="space-y-2">
            <textarea
              value={importText}
              onChange={e => setImportText(e.target.value)}
              rows={8}
              placeholder='{ "schemaVersion": 1, "title": { ... } }'
              className={`${inputCls} font-mono`}
            />
            <button type="button" onClick={applyImport} disabled={!importText.trim()} className={`${btnPrimaryCls}`}>
              Rellenar proyecto
            </button>
            {(p.id || p.sections.length > 0) && <span className="text-[11px] text-zinc-500 ml-2">Reemplaza el contenido actual del formulario.</span>}
          </div>
        )}
      </div>}

      {/* Basics */}
      <div className="bg-zinc-900/60 border border-zinc-800 rounded-xl p-5 space-y-4">
        <LocalizedInput id="f-title" lang={lang} required invalid={attempt !== 'none' && !p.title.es.trim()} label="Título" value={p.title} onChange={title => setP({ ...p, title })} />
        <LocalizedInput id="f-summary" lang={lang} required invalid={attempt === 'publish' && !p.summary.es.trim()} label="Resumen" value={p.summary} onChange={summary => setP({ ...p, summary })} multiline />
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div>
            <label htmlFor="f-date" className={labelCls}>Fecha<Required /></label>
            <input id="f-date" type="date" value={p.date} aria-invalid={(attempt === 'publish' && !p.date) || undefined} onChange={e => setP({ ...p, date: e.target.value })} className={fieldCls(attempt === 'publish' && !p.date)} />
          </div>
          {(['type', 'brand', 'model'] as const).map(k => (
            <div key={k}>
              <label className={labelCls}>{{ type: 'Tipo', brand: 'Marca', model: 'Modelo' }[k]}</label>
              <input value={p.instrument[k]} onChange={e => setP({ ...p, instrument: { ...p.instrument, [k]: e.target.value } })} className={inputCls} />
            </div>
          ))}
        </div>
        <div>
          <label className={labelCls}>Servicios realizados<Required /></label>
          <div id="f-services" tabIndex={-1} className={`flex flex-wrap gap-2 rounded-lg ${attempt === 'publish' && p.serviceIds.length === 0 ? 'border border-red-500 ring-1 ring-red-500/40 p-2' : ''}`}>
            {serviceOptions.map(s => {
              const on = p.serviceIds.includes(s.id);
              return (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setP({ ...p, serviceIds: on ? p.serviceIds.filter(x => x !== s.id) : [...p.serviceIds, s.id] })}
                  className={`px-3 py-1.5 rounded-full text-xs border ${on ? 'bg-amber-500 text-zinc-950 border-amber-500 font-bold' : 'border-zinc-700 text-zinc-300 hover:border-amber-500/60'}`}
                >
                  {s.name}
                </button>
              );
            })}
          </div>
          {attempt === 'publish' && p.serviceIds.length === 0 && <FieldError />}
        </div>
        {/* Cover: same frame as the public page */}
        {(() => {
          const coords = p.coverImage
            ? p.sections.flatMap((sec, si) => sec.photos.map((ph, pi) => ({ si, pi, ph }))).find(x => x.ph.url === p.coverImage)
            : undefined;
          const ph = coords?.ph;
          return (
            <div id="f-cover-preview">
              <label className={labelCls}>Portada (así se ve en la web)</label>
              <div className="flex items-start gap-3 flex-wrap">
                <div className="w-64 rounded-xl overflow-hidden border border-zinc-700">
                  {p.coverImage ? (
                    <ProjectPhotoFrame url={p.coverImage} alt="" framing={p.coverFraming ?? ph} />
                  ) : (
                    <div className="aspect-[4/3] flex items-center justify-center bg-zinc-950 text-[11px] text-zinc-500 text-center px-4">Elige una foto con la estrella <Star className="inline w-3 h-3 ml-1" /> o sube una propia</div>
                  )}
                </div>
                <div className="text-[11px] text-zinc-500 max-w-xs space-y-2">
                  <p>La portada se muestra arriba, junto al resumen. La misma foto también puede estar en su bloque.</p>
                  <p>Elige una foto de los bloques con la estrella <Star className="inline w-3 h-3" /> o sube una portada propia.</p>
                  <div className="flex flex-wrap gap-2">
                    <button type="button" className={btnCls} disabled={!!uploading} onClick={() => coverInput.current?.click()}>
                      <Upload className="w-3.5 h-3.5" /> {coords || !p.coverImage ? 'Subir portada propia' : 'Cambiar portada propia'}
                    </button>
                    {p.coverImage && (
                      <button type="button" className={btnCls} onClick={() => setFramer('cover')}>
                        <Crop className="w-3.5 h-3.5" /> Encuadre de la portada
                      </button>
                    )}
                    {p.coverImage && !coords && (
                      <button type="button" className={btnDangerCls} onClick={() => setP({ ...p, coverImage: '', coverFraming: undefined })}>
                        <Trash2 className="w-3.5 h-3.5" /> Quitar
                      </button>
                    )}
                  </div>
                </div>
              </div>
            </div>
          );
        })()}
      </div>

      {/* Pending photo slots created by the AI import */}
      {pending > 0 && (
        <div className="bg-amber-500/10 border border-amber-500/30 rounded-xl p-4 flex items-center justify-between gap-3 flex-wrap">
          <p className="text-xs text-amber-100">
            Hay {pending} huecos de foto sin subir (del JSON importado). Selecciona todas las fotos a la vez: se asignan por orden de nombre (foto-01, foto-02…).
          </p>
          <button type="button" onClick={() => fileInput.current?.click()} disabled={!!uploading} className={btnCls}>
            <Upload className="w-4 h-4" /> {uploading ?? 'Subir fotos de los huecos'}
          </button>
        </div>
      )}
      {uploading && pending === 0 && <p className="text-xs text-amber-300">{uploading}</p>}
      <input ref={fileInput} type="file" accept="image/*" multiple hidden onChange={e => { uploadBulk(e.target.files); e.target.value = ''; }} />
      <input ref={coverInput} type="file" accept="image/*" hidden onChange={e => { uploadCover(e.target.files); e.target.value = ''; }} />
      <input ref={replaceInput} type="file" accept="image/*" hidden onChange={e => { replacePhoto(e.target.files); e.target.value = ''; }} />
      <input ref={addInput} type="file" accept="image/*" multiple hidden onChange={e => { addPhotosToSection(addTarget.current, e.target.files); e.target.value = ''; }} />

      {/* Sections: free-form blocks (subtitle + description + photos), reorderable by drag & drop */}
      <div className="space-y-4">
        <div>
          <h3 className="text-sm font-bold text-zinc-100">Bloques del proyecto</h3>
          <p className="text-[11px] text-zinc-500">
            Cada bloque tiene título, descripción y las fotos que quieras. Añade tantos como necesite el trabajo. Arrastra el asa <GripVertical className="inline w-3 h-3" /> para reordenar bloques y arrastra las fotos para reordenarlas o pasarlas a otro bloque. También puedes arrastrar imágenes desde una carpeta de tu ordenador: sobre un hueco (rellena ese hueco y los siguientes vacíos) o sobre el bloque (rellena sus huecos y añade el resto).
          </p>
          <div id="f-cover" tabIndex={-1} className={`mt-2 text-[11px] rounded-lg ${attempt === 'publish' && !p.coverImage ? 'border border-red-500 ring-1 ring-red-500/40 p-2 text-red-300' : 'text-zinc-500'}`}>
            Portada<Required />: marca una foto con la estrella <Star className="inline w-3 h-3" /> o sube una propia (arriba, en «Portada»). {p.coverImage ? '(elegida)' : '(sin elegir)'}
          </div>
        </div>

        {p.sections.map((s, si) => (
          <div
            key={si}
            id={`section-card-${si}`}
            onDragOver={e => {
              if (drag.current?.kind === 'section' || hasFiles(e)) {
                e.preventDefault();
                setOverKey(`s${si}`);
              }
            }}
            onDrop={e => {
              if (drag.current?.kind === 'section') {
                e.preventDefault();
                moveSection(drag.current.si, si);
              } else if (hasFiles(e)) {
                e.preventDefault();
                dropFiles(si, null, e.dataTransfer.files);
              }
              endDrag();
            }}
            className={`glow bg-zinc-900/60 border border-zinc-800 rounded-xl p-5 space-y-4 transition-colors ${overKey === `s${si}` ? 'ring-2 ring-amber-500' : ''}`}
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span
                  draggable
                  onDragStart={e => {
                    drag.current = { kind: 'section', si };
                    e.dataTransfer.effectAllowed = 'move';
                    e.dataTransfer.setData('text/plain', `section-${si}`);
                    const card = document.getElementById(`section-card-${si}`);
                    if (card) e.dataTransfer.setDragImage(card, 20, 20);
                  }}
                  onDragEnd={endDrag}
                  className="cursor-grab active:cursor-grabbing p-1 text-zinc-500 hover:text-amber-300"
                  title="Arrastrar para reordenar el bloque"
                  aria-label="Arrastrar para reordenar el bloque"
                >
                  <GripVertical className="w-4 h-4" />
                </span>
                <span className="text-base font-mono font-semibold text-amber-400">Bloque {String(si + 1).padStart(2, '0')}</span>
              </div>
              <div className="flex gap-2">
                <button type="button" disabled={si === 0} className={btnCls} onClick={() => moveSection(si, si - 1)} aria-label="Subir bloque">↑</button>
                <button type="button" disabled={si === p.sections.length - 1} className={btnCls} onClick={() => moveSection(si, si + 1)} aria-label="Bajar bloque">↓</button>
                <button
                  type="button"
                  className={`${btnDangerCls}`}
                  onClick={() => {
                    if (s.photos.length > 0 && !window.confirm('Este bloque tiene fotos. ¿Eliminarlo?')) return;
                    setP(prev => ({ ...prev, sections: prev.sections.filter((_, i) => i !== si) }));
                  }}
                  aria-label="Eliminar bloque"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            <LocalizedInput id={`f-s${si}-title`} lang={lang} required invalid={attempt === 'publish' && !s.title.es.trim()} label="Título" value={s.title} onChange={title => updateSection(si, { title })} />
            <LocalizedInput id={`f-s${si}-body`} lang={lang} required invalid={attempt === 'publish' && !s.body.es.trim()} label="Descripción" value={s.body} onChange={body => updateSection(si, { body })} multiline />

            <TableEditor lang={lang} table={s.table} onChange={table => updateSection(si, { table })} />

            {/* Photos of this block */}
            <div
              className={`rounded-lg space-y-3 ${overKey === `p${si}-end` ? 'outline outline-2 outline-amber-500/70 outline-offset-2' : ''}`}
              onDragOver={e => {
                if (drag.current?.kind === 'photo') {
                  e.preventDefault();
                  setOverKey(`p${si}-end`);
                }
              }}
              onDrop={e => {
                if (drag.current?.kind === 'photo') {
                  e.preventDefault();
                  movePhoto(drag.current.si, drag.current.pi, si, s.photos.length);
                  endDrag();
                }
              }}
            >
              {s.photos.length > 0 && (
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                  {s.photos.map((ph, pi) => (
                    <div
                      key={ph.id}
                      draggable
                      onDragStart={e => {
                        drag.current = { kind: 'photo', si, pi };
                        e.dataTransfer.effectAllowed = 'move';
                        e.dataTransfer.setData('text/plain', ph.id);
                      }}
                      onDragEnd={endDrag}
                      onDragOver={e => {
                        if (drag.current?.kind === 'photo' || hasFiles(e)) {
                          e.preventDefault();
                          e.stopPropagation();
                          setOverKey(`p${si}-${pi}`);
                        }
                      }}
                      onDrop={e => {
                        if (drag.current?.kind === 'photo') {
                          e.preventDefault();
                          e.stopPropagation();
                          movePhoto(drag.current.si, drag.current.pi, si, pi);
                          endDrag();
                        } else if (hasFiles(e)) {
                          e.preventDefault();
                          e.stopPropagation();
                          dropFiles(si, pi, e.dataTransfer.files);
                          endDrag();
                        }
                      }}
                      className={`bg-zinc-950/60 border rounded-lg p-2 space-y-2 cursor-grab active:cursor-grabbing transition-colors ${overKey === `p${si}-${pi}` ? 'border-amber-500' : 'border-zinc-800'}`}
                    >
                      <div className="rounded-md overflow-hidden border border-dashed border-zinc-700">
                        {ph.url ? (
                          <ProjectPhotoFrame url={ph.url} alt="" framing={ph} />
                        ) : (
                          <div className="aspect-[4/3] flex items-center justify-center bg-zinc-900">
                            <ImagePlus className="w-5 h-5 text-zinc-600" />
                          </div>
                        )}
                      </div>
                      <div className="flex items-center gap-1">
                        <button type="button" title="Usar como portada" disabled={!ph.url} onClick={() => setP({ ...p, coverImage: ph.url, coverFraming: undefined })} className={`p-1 rounded border ${p.coverImage && p.coverImage === ph.url ? 'border-amber-500 text-amber-400' : 'border-zinc-700 text-zinc-500 hover:text-amber-300'} disabled:opacity-30`}>
                          <Star className="w-3.5 h-3.5" />
                        </button>
                        <button type="button" title="Encuadre (zoom y posición)" disabled={!ph.url} onClick={() => setFramer({ s: si, ph: pi })} className="p-1 rounded border border-zinc-700 text-zinc-500 hover:text-amber-300 disabled:opacity-30">
                          <Crop className="w-3.5 h-3.5" />
                        </button>
                        <button type="button" title="Subir / reemplazar la imagen" onClick={() => { setReplaceTarget({ s: si, ph: pi }); replaceInput.current?.click(); }} className="p-1 rounded border border-zinc-700 text-zinc-500 hover:text-amber-300">
                          <Upload className="w-3.5 h-3.5" />
                        </button>
                        <button type="button" title="Quitar foto" onClick={() => removePhoto(si, pi)} className="p-1 rounded border border-zinc-700 text-zinc-500 hover:text-red-300 ml-auto">
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      <input placeholder={lang === 'en' ? ph.caption.es || 'Pie de foto' : 'Pie de foto'} value={ph.caption[lang]} onChange={e => patchPhoto(si, pi, { caption: { ...ph.caption, [lang]: e.target.value } })} className={inputCls} />
                    </div>
                  ))}
                </div>
              )}
              <button type="button" disabled={!!uploading} className={btnCls} onClick={() => { addTarget.current = si; addInput.current?.click(); }}>
                <ImagePlus className="w-4 h-4" /> Añadir fotos a este bloque
              </button>
            </div>
          </div>
        ))}

        <button type="button" className={btnCls} onClick={() => setP(prev => ({ ...prev, sections: [...prev.sections, { title: L(), body: L(), photos: [] }] }))}>
          <Plus className="w-4 h-4" /> Añadir bloque
        </button>
      </div>

      {framer === 'cover' && p.coverImage && (
        <PhotoFramer
          url={p.coverImage}
          framing={p.coverFraming ?? p.sections.flatMap(s => s.photos).find(ph => ph.url === p.coverImage) ?? {}}
          onChange={f => setP(prev => ({ ...prev, coverFraming: { zoom: f.zoom, focusX: f.focusX, focusY: f.focusY } }))}
          onClose={() => setFramer(null)}
        />
      )}
      {framer && framer !== 'cover' && p.sections[framer.s]?.photos[framer.ph]?.url && (
        <PhotoFramer
          url={p.sections[framer.s].photos[framer.ph].url}
          framing={p.sections[framer.s].photos[framer.ph]}
          onChange={f => patchPhoto(framer.s, framer.ph, { zoom: f.zoom, focusX: f.focusX, focusY: f.focusY })}
          onClose={() => setFramer(null)}
        />
      )}

      </>
      )}

      {showTranslate && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/70 p-4" role="dialog" aria-modal="true" aria-labelledby="tr-title">
          <div className="w-full max-w-md rounded-2xl border border-zinc-700 bg-zinc-900 p-6 space-y-4">
            <h3 id="tr-title" className="text-base font-bold text-zinc-100">¿Añadir las traducciones al inglés?</h3>
            <p className="text-xs text-zinc-400">
              Hay {countWhere(p, savedTexts(baseline.current))} textos nuevos o modificados en español cuyo inglés falta o ha quedado desactualizado. Si aceptas, se traducen automáticamente y luego puedes revisarlos con el selector EN de arriba a la derecha. Si no, se copia el texto en español tal cual en los campos en inglés (podrás traducirlos más adelante).
            </p>
            <div className="flex flex-col gap-2">
              <button type="button" onClick={() => publishWithEnglish(true)} className={`${btnPrimaryCls}`}>
                <Languages className="w-4 h-4" /> Sí, traducir y publicar
              </button>
              <button type="button" onClick={() => publishWithEnglish(false)} className={`${btnCls} justify-center`}>
                No, publicar con el texto en español
              </button>
              <button type="button" onClick={() => setShowTranslate(false)} className={`${btnGhostCls}`}>
                Cancelar
              </button>
            </div>
          </div>
        </div>
      )}
      {translating && !showTranslate && <p className="fixed bottom-4 right-4 z-[100] rounded-lg bg-zinc-900 border border-zinc-700 px-3 py-2 text-xs text-amber-300">Traduciendo…</p>}
    </div>
  );
};
