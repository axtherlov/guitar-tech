import React, { useState, useEffect } from 'react';
import { useContent, SessionExpiredError } from '../context/ContentContext.tsx';
import { SiteContent, BackupItem, ServiceItem, LocalizedText } from '../types.ts';
import { translateTexts } from '../shared/translate.ts';
import { ProjectsAdmin } from './admin/ProjectsAdmin.tsx';
import { btnCls, btnPrimaryCls, btnGhostCls } from './admin/buttons.ts';
import {
  Lock,
  LogOut,
  Save,
  Check,
  AlertTriangle,
  History,
  Settings,
  Briefcase,
  FolderOpen,
  FileText,
  Search,
  RotateCcw,
  Plus,
  Trash2,
  CheckCircle2,
  Languages
} from 'lucide-react';

type Lang = 'es' | 'en';

const fieldCls = 'w-full px-3 py-2 bg-zinc-950 border border-zinc-800 rounded-lg text-xs text-zinc-100 focus:outline-none focus:border-amber-400';

/** One field per text, bound to the language chosen in the site header (ES by default). In EN the Spanish text is the placeholder. */
const Field: React.FC<{
  label: string;
  value: string;
  onChange: (v: string) => void;
  guide?: string;
  rows?: number;
  placeholder?: string;
}> = ({ label, value, onChange, guide, rows, placeholder }) => (
  <div>
    <label className="block text-xs font-semibold text-zinc-300 mb-1">{label}</label>
    {rows ? (
      <textarea rows={rows} value={value} onChange={e => onChange(e.target.value)} placeholder={guide || placeholder} className={fieldCls} />
    ) : (
      <input type="text" value={value} onChange={e => onChange(e.target.value)} placeholder={guide || placeholder} className={fieldCls} />
    )}
  </div>
);

/**
 * Applies fn to every bilingual text that can be edited in this panel, always in the same order.
 * The key identifies the text (stable even if services are reordered) so it can be compared with the saved version.
 */
const mapSiteTexts = (c: SiteContent, fn: (t: LocalizedText, key: string) => LocalizedText): SiteContent => {
  const seoTitle = fn({ es: c.seo.es.title, en: c.seo.en.title }, 'seo.title');
  const seoDesc = fn({ es: c.seo.es.description, en: c.seo.en.description }, 'seo.description');
  return {
    ...c,
    defaultIntroMessage: fn(c.defaultIntroMessage, 'defaultIntroMessage'),
    serviceArea: fn(c.serviceArea, 'serviceArea'),
    hero: { ...c.hero, title: fn(c.hero.title, 'hero.title'), subtitle: fn(c.hero.subtitle, 'hero.subtitle') },
    about: { ...c.about, ownerNotice: fn(c.about.ownerNotice, 'about.ownerNotice') },
    services: c.services.map(sv => ({
      ...sv,
      name: fn(sv.name, `service:${sv.id}:name`),
      shortDesc: fn(sv.shortDesc, `service:${sv.id}:shortDesc`),
      ...(sv.price ? { price: fn(sv.price, `service:${sv.id}:price`) } : {}),
    })),
    seo: {
      ...c.seo,
      es: { ...c.seo.es, title: seoTitle.es, description: seoDesc.es },
      en: { ...c.seo.en, title: seoTitle.en, description: seoDesc.en },
    },
  };
};

/** Texts of the last saved version, by key. */
const savedTexts = (c: SiteContent) => {
  const m = new Map<string, LocalizedText>();
  mapSiteTexts(c, (t, key) => {
    m.set(key, t);
    return t;
  });
  return m;
};

/**
 * An English text needs attention when the Spanish one has text and the English one is either empty, or the Spanish
 * was edited since the last save while the English was left untouched (so it is now out of date).
 */
const needsEnglish = (t: LocalizedText, saved?: LocalizedText) =>
  !!t.es?.trim() && (!t.en?.trim() || (!!saved && t.es !== saved.es && t.en === saved.en));
/** Texts to translate when the user accepts: the ones above, plus English that is just a copy of the Spanish. */
const toTranslate = (t: LocalizedText, saved?: LocalizedText) => needsEnglish(t, saved) || (!!t.es?.trim() && t.en === t.es);

const countSite = (c: SiteContent, test: (t: LocalizedText, saved?: LocalizedText) => boolean, saved: Map<string, LocalizedText>) => {
  let n = 0;
  mapSiteTexts(c, (t, key) => {
    if (test(t, saved.get(key))) n++;
    return t;
  });
  return n;
};

export const AdminPage: React.FC = () => {
  const { content, updateContent, language, navigate, currentPath } = useContent();
  const lang: Lang = language === 'en' ? 'en' : 'es';

  const [token, setToken] = useState<string | null>(null);
  const [usernameInput, setUsernameInput] = useState('');
  const [passwordInput, setPasswordInput] = useState('');
  const [loginError, setLoginError] = useState<string | null>(null);
  // Every section has its own URL (/admin/contacto, /admin/servicios, /admin/proyectos, /admin/sobre-mi,
  // /admin/seo, /admin/copias), so it can be bookmarked and the browser back button works.
  type TabId = 'general' | 'services' | 'projects' | 'content' | 'seo' | 'backups';
  const TAB_PATHS: Record<TabId, string> = {
    general: '/admin/contacto',
    services: '/admin/servicios',
    projects: '/admin/proyectos',
    content: '/admin/sobre-mi',
    seo: '/admin/seo',
    backups: '/admin/copias'
  };
  const cleanPath = currentPath.replace(/\/+$/, '');
  const activeTab: TabId = cleanPath.startsWith('/admin/proyectos')
    ? 'projects'
    : ((Object.keys(TAB_PATHS) as TabId[]).find(id => TAB_PATHS[id] === cleanPath) ?? 'general');
  const selectTab = (id: string) => navigate(TAB_PATHS[id as TabId]);

  // Plain /admin (or an unknown /admin/...) lands on the first section
  useEffect(() => {
    if (cleanPath !== '/admin' && cleanPath !== '' && !(Object.values(TAB_PATHS).includes(cleanPath) || cleanPath.startsWith('/admin/proyectos'))) {
      navigate(TAB_PATHS.general, { replace: true });
    } else if (cleanPath === '/admin') {
      navigate(TAB_PATHS.general, { replace: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cleanPath]);

  // Form editable state
  const [formData, setFormData] = useState<SiteContent>(content);
  const [saveStatus, setSaveStatus] = useState<'idle' | 'saving' | 'success' | 'error'>('idle');
  const [saveMessage, setSaveMessage] = useState<string>('');

  // Backups state
  const [backupsList, setBackupsList] = useState<BackupItem[]>([]);
  const [loadingBackups, setLoadingBackups] = useState(false);

  // Sync formData when content updates from context
  useEffect(() => {
    setFormData(content);
  }, [content]);

  // Check existing session token
  useEffect(() => {
    const savedToken = sessionStorage.getItem('gt_admin_token');
    if (savedToken) {
      setToken(savedToken);
      fetchBackups(savedToken);
    }
  }, []);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginError(null);

    if (!usernameInput.trim() || !passwordInput) {
      setLoginError('Introduce tu usuario y tu contraseña.');
      return;
    }

    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: usernameInput.trim(), password: passwordInput })
      });
      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.error || 'Usuario o contraseña incorrectos');
      }
      const data = await res.json();
      setToken(data.token);
      sessionStorage.setItem('gt_admin_token', data.token);
      fetchBackups(data.token);
    } catch (err: any) {
      setLoginError(err.message || 'Error al iniciar sesión');
    }
  };

  const handleLogout = async () => {
    if (token) {
      try {
        await fetch('/api/auth/logout', {
          method: 'POST',
          headers: { 'Authorization': `Bearer ${token}` }
        });
      } catch {}
    }
    setToken(null);
    sessionStorage.removeItem('gt_admin_token');
  };

  // Sessions last 1 hour server-side. Unsaved edits live in formData, which survives going back to login.
  const expireSession = () => {
    setToken(null);
    sessionStorage.removeItem('gt_admin_token');
    setLoginError('Tu sesión ha caducado. Vuelve a iniciar sesión: los cambios sin guardar se conservan.');
  };

  const isAuthError = (res: Response) => res.status === 401 || res.status === 403;

  const fetchBackups = async (authToken: string) => {
    setLoadingBackups(true);
    try {
      const res = await fetch('/api/backups', {
        headers: { 'Authorization': `Bearer ${authToken}` }
      });
      if (isAuthError(res)) {
        expireSession();
      } else if (res.ok) {
        const data = await res.json();
        setBackupsList(data.backups || []);
      }
    } catch (err) {
      console.error('Error fetching backups:', err);
    } finally {
      setLoadingBackups(false);
    }
  };

  const [showTranslate, setShowTranslate] = useState(false);

  /** Save button: if some English texts are missing, ask whether to translate them or keep Spanish only. */
  const handleSave = () => {
    if (!token) return;
    if (countSite(formData, needsEnglish, savedTexts(content)) > 0) setShowTranslate(true);
    else doSave(formData);
  };

  const saveWithEnglish = async (translate: boolean) => {
    setShowTranslate(false);
    let next: SiteContent;
    if (translate) {
      setSaveStatus('saving');
      try {
        const texts: string[] = [];
        const saved = savedTexts(content);
        mapSiteTexts(formData, (t, key) => {
          if (toTranslate(t, saved.get(key))) texts.push(t.es);
          return t;
        });
        const translated = await translateTexts(texts, token as string);
        let i = 0;
        next = mapSiteTexts(formData, (t, key) => (toTranslate(t, saved.get(key)) ? { ...t, en: translated[i++] } : t));
      } catch (err: any) {
        if (err?.message === 'SESSION_EXPIRED') {
          setSaveStatus('idle');
          expireSession();
          return;
        }
        setSaveStatus('error');
        setSaveMessage(`${err?.message || 'No se pudo traducir.'} No se ha guardado. Puedes reintentar o guardar solo en español.`);
        setTimeout(() => setSaveStatus('idle'), 6000);
        return;
      }
    } else {
      const saved = savedTexts(content);
      next = mapSiteTexts(formData, (t, key) => (needsEnglish(t, saved.get(key)) ? { ...t, en: t.es } : t));
    }
    setFormData(next);
    await doSave(next);
  };

  const doSave = async (toSave: SiteContent) => {
    if (!token) return;
    setSaveStatus('saving');
    try {
      const success = await updateContent(toSave, token);
      if (success) {
        setSaveStatus('success');
        setSaveMessage('¡Cambios guardados con éxito y copia de seguridad generada automáticamente!');
        fetchBackups(token);
        setTimeout(() => setSaveStatus('idle'), 4000);
      } else {
        throw new Error('Error al guardar en el servidor');
      }
    } catch (err: any) {
      if (err instanceof SessionExpiredError) {
        setSaveStatus('idle');
        expireSession();
        return;
      }
      setSaveStatus('error');
      setSaveMessage(err.message || 'Ocurrió un error');
      setTimeout(() => setSaveStatus('idle'), 4000);
    }
  };

  const handleCreateManualBackup = async () => {
    if (!token) return;
    try {
      const res = await fetch('/api/backups/create', {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${token}` }
      });
      if (isAuthError(res)) {
        expireSession();
      } else if (res.ok) {
        fetchBackups(token);
        alert('Copia de seguridad manual creada con éxito.');
      }
    } catch {
      alert('Error creando la copia de seguridad.');
    }
  };

  const handleRestoreBackup = async (filename: string) => {
    if (!token) return;
    if (!window.confirm(`¿Estás seguro de restaurar la versión "${filename}"? Se guardará una copia previa de seguridad del estado actual.`)) {
      return;
    }
    try {
      const res = await fetch('/api/backups/restore', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({ filename })
      });
      if (isAuthError(res)) {
        expireSession();
      } else if (res.ok) {
        const data = await res.json();
        if (data.content) {
          setFormData(data.content);
        }
        alert('Copia de seguridad restaurada correctamente.');
        fetchBackups(token);
      } else {
        alert('Error al restaurar copia.');
      }
    } catch {
      alert('Error de conexión.');
    }
  };

  // Helper for updating nested service
  const updateService = (index: number, updated: ServiceItem) => {
    const list = [...formData.services];
    list[index] = updated;
    setFormData({ ...formData, services: list });
  };

  // If not logged in, render password barrier
  if (!token) {
    return (
      <div className="max-w-md mx-auto py-16 px-4">
        <div className="bg-zinc-900 border border-zinc-800 rounded-2xl p-8 shadow-2xl space-y-6">
          <div className="text-center space-y-2">
            <div className="w-12 h-12 rounded-xl bg-amber-500/10 border border-amber-500/20 text-amber-400 flex items-center justify-center mx-auto">
              <Lock className="w-6 h-6" />
            </div>
            <h1 className="text-xl font-bold text-zinc-100">
              Panel de Administración
            </h1>
            <p className="text-xs text-zinc-400">
              Acceso seguro para el técnico de Kuervo Guitar Tech
            </p>
          </div>

          <form onSubmit={handleLogin} noValidate className="space-y-4">
            <div>
              <label htmlFor="admin-user" className="block text-xs font-semibold text-zinc-300 mb-1.5">
                Usuario
              </label>
              <input
                id="admin-user"
                type="text"
                value={usernameInput}
                onChange={(e) => setUsernameInput(e.target.value)}
                placeholder="Introduce tu usuario..."
                className="w-full px-3.5 py-2.5 bg-zinc-950 border border-zinc-700 rounded-lg text-sm text-zinc-100 focus:outline-none focus:border-amber-400"
                autoComplete="username"
                autoCapitalize="none"
                spellCheck={false}
                autoFocus
              />
            </div>

            <div>
              <label htmlFor="admin-password" className="block text-xs font-semibold text-zinc-300 mb-1.5">
                Contraseña
              </label>
              <input
                id="admin-password"
                type="password"
                value={passwordInput}
                onChange={(e) => setPasswordInput(e.target.value)}
                placeholder="Introduce tu contraseña..."
                className="w-full px-3.5 py-2.5 bg-zinc-950 border border-zinc-700 rounded-lg text-sm text-zinc-100 focus:outline-none focus:border-amber-400"
                autoComplete="current-password"
              />
            </div>

            {loginError && (
              <p className="text-xs text-red-400 font-medium">
                {loginError}
              </p>
            )}

            <button
              type="submit"
              className={`${btnPrimaryCls} w-full py-3`}
            >
              Iniciar Sesión
            </button>
          </form>
        </div>
      </div>
    );
  }

  // One save button per section (they all save the same site content)
  const saveButton = (
    <div className="flex justify-end">
      <button
        type="button"
        onClick={handleSave}
        disabled={saveStatus === 'saving'}
        className={btnPrimaryCls}
      >
        {saveStatus === 'saving' ? (
          <span>Guardando...</span>
        ) : saveStatus === 'success' ? (
          <>
            <Check className="w-4 h-4" />
            <span>Guardado</span>
          </>
        ) : (
          <>
            <Save className="w-4 h-4" />
            <span>Guardar Cambios</span>
          </>
        )}
      </button>
    </div>
  );

  // Admin Dashboard
  return (
    <div className="space-y-8 py-4">
      
      {/* Top Bar of Admin */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-6 border-b border-zinc-800">
        <div>
          <div className="flex items-center gap-2">
            <span className="text-xs font-mono font-bold text-amber-400">v{formData.version || 1}</span>
            <span className="text-xs text-zinc-400">·</span>
            <span className="text-xs text-zinc-400">
              Última actualización: {new Date(formData.lastUpdated).toLocaleDateString()}
            </span>
          </div>
          <h1 className="text-2xl font-bold text-zinc-100">
            Gestión de Contenido y Configuración
          </h1>
        </div>

        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={handleLogout}
            className={btnCls}
          >
            <LogOut className="w-4 h-4" />
            <span>Cerrar sesión</span>
          </button>
        </div>
      </div>

      {/* Save status notification */}
      {saveMessage && (
        <div className={`p-4 rounded-xl text-xs font-medium flex items-center gap-2 ${
          saveStatus === 'success' ? 'bg-emerald-500/10 text-emerald-300 border border-emerald-500/20' : 'bg-red-500/10 text-red-300 border border-red-500/20'
        }`}>
          {saveStatus === 'success' ? <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" /> : <AlertTriangle className="w-4 h-4 text-red-400 shrink-0" />}
          <span>{saveMessage}</span>
        </div>
      )}

      {showTranslate && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/70 p-4" role="dialog" aria-modal="true" aria-labelledby="site-tr-title">
          <div className="w-full max-w-md rounded-2xl border border-zinc-700 bg-zinc-900 p-6 space-y-4">
            <h3 id="site-tr-title" className="text-base font-bold text-zinc-100">¿Añadir las traducciones al inglés?</h3>
            <p className="text-xs text-zinc-400">
              Hay {countSite(formData, needsEnglish, savedTexts(content))} textos nuevos o modificados en español cuyo inglés falta o ha quedado desactualizado. Si aceptas, se traducen automáticamente y luego puedes revisarlos con el selector EN de arriba a la derecha. Si no, se copia el texto en español tal cual en los campos en inglés (podrás traducirlos más adelante).
            </p>
            <div className="flex flex-col gap-2">
              <button type="button" onClick={() => saveWithEnglish(true)} className={btnPrimaryCls}>
                <Languages className="w-4 h-4" /> Sí, traducir y guardar
              </button>
              <button type="button" onClick={() => saveWithEnglish(false)} className={btnCls}>
                No, guardar con el texto en español
              </button>
              <button type="button" onClick={() => setShowTranslate(false)} className={btnGhostCls}>
                Cancelar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Tabs */}
      <div className="flex items-center gap-1 border-b border-zinc-800 overflow-x-auto pb-1 text-xs font-medium">
        {[
          { id: 'general', label: 'Contacto', icon: Settings },
          { id: 'services', label: 'Servicios', icon: Briefcase },
          { id: 'projects', label: 'Proyectos', icon: FolderOpen },
          { id: 'content', label: 'Sobre mí', icon: FileText },
          { id: 'seo', label: 'SEO & Metadatos', icon: Search },
          { id: 'backups', label: 'Copias de Seguridad', icon: History }
        ].map(tab => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => selectTab(tab.id)}
              className={`flex items-center gap-2 px-4 py-2.5 rounded-lg whitespace-nowrap transition-colors ${
                isActive
                  ? 'bg-zinc-800 text-amber-400 font-bold'
                  : 'text-zinc-400 hover:text-zinc-200 hover:bg-zinc-900'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* PROJECTS: portfolio of completed jobs (own storage, saved independently of the site content) */}
      {activeTab === 'projects' && token && (
        <ProjectsAdmin token={token} services={formData.services} onSessionExpired={expireSession} path={currentPath} navigate={navigate} />
      )}

      {/* TAB 1: GENERAL & WHATSAPP */}
      {activeTab === 'general' && (
        <div className="space-y-6 max-w-3xl">
          {saveButton}
          <div className="bg-zinc-900/60 border border-zinc-800 rounded-xl p-6 space-y-4">
            <h2 className="text-sm font-bold text-zinc-100 uppercase tracking-wider">
              Identidad y Datos de Contacto
            </h2>

            <div>
              <label className="block text-xs font-semibold text-zinc-300 mb-1.5">
                Nombre comercial del taller
              </label>
              <input
                type="text"
                value={formData.brandName}
                onChange={(e) => setFormData({ ...formData, brandName: e.target.value })}
                className="w-full px-3.5 py-2.5 bg-zinc-950 border border-zinc-800 rounded-lg text-sm text-zinc-100 focus:outline-none focus:border-amber-400"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-zinc-300 mb-1.5">
                Número de WhatsApp oficial (incluye prefijo internacional, ej. +34612345678)
              </label>
              <input
                type="text"
                value={formData.whatsappNumber}
                onChange={(e) => setFormData({
                  ...formData,
                  whatsappNumber: e.target.value,
                  isWhatsappConfigured: e.target.value.replace(/[^0-9]/g, '') !== '34600000000' && e.target.value.trim().length > 8
                })}
                className="w-full px-3.5 py-2.5 bg-zinc-950 border border-zinc-800 rounded-lg text-sm text-zinc-100 focus:outline-none focus:border-amber-400"
              />
              <p className="text-[11px] text-zinc-400 mt-1">
                Estado actual: {formData.isWhatsappConfigured ? (
                  <span className="text-emerald-400 font-semibold">Configurado y activo</span>
                ) : (
                  <span className="text-amber-400 font-semibold">Número de marcador de posición (no verificado)</span>
                )}
              </p>
            </div>

            <Field
              label="Mensaje inicial por defecto"
              rows={3}
              value={formData.defaultIntroMessage[lang]}
              guide={lang === 'en' ? formData.defaultIntroMessage.es : undefined}
              onChange={v => setFormData({ ...formData, defaultIntroMessage: { ...formData.defaultIntroMessage, [lang]: v } })}
            />
            <Field
              label="Área de cobertura"
              value={formData.serviceArea[lang]}
              guide={lang === 'en' ? formData.serviceArea.es : undefined}
              onChange={v => setFormData({ ...formData, serviceArea: { ...formData.serviceArea, [lang]: v } })}
            />
          </div>
        </div>
      )}

      {/* TAB 2: SERVICES */}
      {activeTab === 'services' && (
        <div className="space-y-6">
          {saveButton}
          <p className="text-xs text-zinc-400">
            Edita los nombres, descripciones cortas, problemas resueltos y trabajos técnicos incluidos para cada servicio.
          </p>

          <div className="space-y-6">
            {formData.services.map((service, index) => (
              <div key={service.id} className="bg-zinc-900/60 border border-zinc-800 rounded-xl p-6 space-y-4">
                <div className="flex items-center justify-between pb-3 border-b border-zinc-800">
                  <div className="flex items-center gap-2">
                    <span className="w-6 h-6 rounded-md bg-zinc-800 text-amber-400 flex items-center justify-center font-mono text-xs font-bold">
                      {index + 1}
                    </span>
                    <span className="font-bold text-sm text-zinc-100">{service.name.es}</span>
                  </div>
                  <span className="text-[11px] text-zinc-500 font-mono">id: {service.id}</span>
                </div>

                <Field
                  label="Nombre"
                  value={service.name[lang]}
                  guide={lang === 'en' ? service.name.es : undefined}
                  onChange={v => updateService(index, { ...service, name: { ...service.name, [lang]: v } })}
                />
                <Field
                  label="Descripción corta"
                  rows={2}
                  value={service.shortDesc[lang]}
                  guide={lang === 'en' ? service.shortDesc.es : undefined}
                  onChange={v => updateService(index, { ...service, shortDesc: { ...service.shortDesc, [lang]: v } })}
                />
                <Field
                  label="Precio — una opción por línea"
                  rows={2}
                  value={service.price?.[lang] ?? ''}
                  placeholder={lang === 'es' ? '30 €' : '€30'}
                  guide={lang === 'en' && service.price?.es ? service.price.es : undefined}
                  onChange={v => updateService(index, { ...service, price: { es: '', en: '', ...service.price, [lang]: v } })}
                />

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
                  <div>
                    <label className="block text-xs font-semibold text-zinc-300 mb-1">
                      Prioridad Comercial / Orden (1 = Primero)
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={99}
                      value={service.order || (index + 1)}
                      onChange={(e) => {
                        const s = { ...service, order: parseInt(e.target.value, 10) || (index + 1) };
                        updateService(index, s);
                      }}
                      className="w-full px-3 py-2 bg-zinc-950 border border-zinc-800 rounded-lg text-xs text-zinc-100"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-zinc-300 mb-1">
                      Ruta de Fotografía (Reemplazable con fotos del propio taller)
                    </label>
                    <input
                      type="text"
                      value={service.image || ''}
                      onChange={(e) => {
                        const s = { ...service, image: e.target.value };
                        updateService(index, s);
                      }}
                      placeholder="/images/services/..."
                      className="w-full px-3 py-2 bg-zinc-950 border border-zinc-800 rounded-lg text-xs text-zinc-100 font-mono text-[11px]"
                    />
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB 3: CONTENT & ABOUT ME */}
      {activeTab === 'content' && (
        <div className="space-y-6 max-w-3xl">
          {saveButton}
          <div className="bg-zinc-900/60 border border-zinc-800 rounded-xl p-6 space-y-4">
            <h2 className="text-sm font-bold text-zinc-100 uppercase tracking-wider">
              Página de Inicio — Titulares y Textos Principales
            </h2>

            <Field
              label="Titular Hero"
              value={formData.hero.title[lang]}
              guide={lang === 'en' ? formData.hero.title.es : undefined}
              onChange={v => setFormData({ ...formData, hero: { ...formData.hero, title: { ...formData.hero.title, [lang]: v } } })}
            />
            <Field
              label="Subtítulo Hero"
              rows={2}
              value={formData.hero.subtitle[lang]}
              guide={lang === 'en' ? formData.hero.subtitle.es : undefined}
              onChange={v => setFormData({ ...formData, hero: { ...formData.hero, subtitle: { ...formData.hero.subtitle, [lang]: v } } })}
            />
          </div>

          <div className="bg-zinc-900/60 border border-zinc-800 rounded-xl p-6 space-y-4">
            <h2 className="text-sm font-bold text-zinc-100 uppercase tracking-wider">
              Página Sobre mí — Trayectoria y Filosofía
            </h2>
            <p className="text-xs text-zinc-400">
              Aquí el propietario puede personalizar los detalles específicos de su taller y herramientas.
            </p>

            <Field
              label="Aviso de personalización"
              value={formData.about.ownerNotice[lang]}
              guide={lang === 'en' ? formData.about.ownerNotice.es : undefined}
              onChange={v => setFormData({ ...formData, about: { ...formData.about, ownerNotice: { ...formData.about.ownerNotice, [lang]: v } } })}
            />
          </div>
        </div>
      )}

      {/* TAB 4: SEO */}
      {activeTab === 'seo' && (
        <div className="space-y-6 max-w-3xl">
          {saveButton}
          <div className="bg-zinc-900/60 border border-zinc-800 rounded-xl p-6 space-y-4">
            <h2 className="text-sm font-bold text-zinc-100 uppercase tracking-wider">
              Optimización para Motores de Búsqueda (SEO Local Córdoba)
            </h2>

            <Field
              label="Título SEO"
              value={formData.seo[lang].title}
              guide={lang === 'en' ? formData.seo.es.title : undefined}
              onChange={v => setFormData({ ...formData, seo: { ...formData.seo, [lang]: { ...formData.seo[lang], title: v } } })}
            />
            <Field
              label="Meta Descripción"
              rows={3}
              value={formData.seo[lang].description}
              guide={lang === 'en' ? formData.seo.es.description : undefined}
              onChange={v => setFormData({ ...formData, seo: { ...formData.seo, [lang]: { ...formData.seo[lang], description: v } } })}
            />
          </div>
        </div>
      )}

      {/* TAB 5: BACKUPS & RESTORE */}
      {activeTab === 'backups' && (
        <div className="space-y-6 max-w-3xl">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-sm font-bold text-zinc-100 uppercase tracking-wider">
                Copias de Seguridad Automáticas
              </h2>
              <p className="text-xs text-zinc-400">
                El sistema genera automáticamente un respaldo timestamped con cada guardado. Puedes crear respaldos manuales o restaurar cualquier punto anterior.
              </p>
            </div>

            <button
              type="button"
              onClick={handleCreateManualBackup}
              className={btnCls}
            >
              <Plus className="w-3.5 h-3.5 text-amber-400" />
              <span>Crear copia ahora</span>
            </button>
          </div>

          <div className="bg-zinc-900/60 border border-zinc-800 rounded-xl overflow-hidden">
            {loadingBackups ? (
              <div className="p-8 text-center text-xs text-zinc-400">Cargando copias de seguridad...</div>
            ) : backupsList.length === 0 ? (
              <div className="p-8 text-center text-xs text-zinc-400">
                No hay copias de seguridad aún. Guarda algún cambio o crea una copia manual.
              </div>
            ) : (
              <div className="divide-y divide-zinc-800">
                {backupsList.map((b) => (
                  <div key={b.filename} className="p-4 flex items-center justify-between gap-4 text-xs">
                    <div>
                      <div className="font-mono text-zinc-200 font-semibold">{b.filename}</div>
                      <div className="text-[11px] text-zinc-400">
                        {new Date(b.timestamp).toLocaleString()} · {(b.sizeBytes / 1024).toFixed(1)} KB · v{b.version}
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => handleRestoreBackup(b.filename)}
                      className={btnCls}
                    >
                      <RotateCcw className="w-3 h-3" />
                      <span>Restaurar</span>
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

    </div>
  );
};
