import React, { useEffect, useState } from 'react';
import type { Project, Language } from '../types.ts';
import { useContent } from '../context/ContentContext.tsx';
import { pick, formatProjectFullDate } from '../hooks/useProjects.ts';
import { ProjectPhotoFrame } from './ProjectPhotoFrame.tsx';
import { CalendarDays, X } from 'lucide-react';
import { MEASUREMENTS_ENABLED } from '../shared/projectSchema.ts';

/**
 * The project page itself, shared by the public site and the admin preview so what the
 * admin sees in "Vista previa" is exactly what visitors get.
 */
export const ProjectView: React.FC<{ project: Project; language: Language; preview?: boolean }> = ({ project: rawProject, language, preview = false }) => {
  const { content } = useContent();
  const [zoom, setZoom] = useState<{ url: string; caption: string } | null>(null);
  const es = language === 'es';
  // Photos that were never uploaded have no URL and are not shown. The cover also stays in its block.
  const cover = rawProject.coverImage;
  const coverPhoto = rawProject.sections.flatMap(s => s.photos).find(ph => ph.url && ph.url === cover);
  const project: Project = {
    ...rawProject,
    sections: rawProject.sections.map(s => ({ ...s, photos: s.photos.filter(ph => ph.url) })),
  };

  useEffect(() => {
    if (!zoom) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setZoom(null);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [zoom]);

  const title = pick(project.title, language);
  const inst = [project.instrument.brand, project.instrument.model].filter(Boolean).join(' ');
  const price = pick(project.priceNote, language);
  const serviceName = (id: string) => content.services.find(s => s.id === id)?.name[language] ?? id;
  const m = project.measurements;
  const hasMeasurements = MEASUREMENTS_ENABLED && !!m && Array.isArray(m.rows) && m.rows.length > 0 && m.columns.length > 0;

  return (
    <article className="space-y-14 max-w-6xl mx-auto">
      <header className={`grid gap-8 lg:gap-12 items-center ${cover ? 'lg:grid-cols-12' : ''}`}>
        <div className={`space-y-5 ${cover ? 'lg:col-span-7' : ''}`}>
        <div className="text-sm font-semibold text-amber-400 tracking-wide">
          {[project.instrument.type, inst].filter(Boolean).join(' · ')}
        </div>
        <h1 className="text-3xl sm:text-4xl font-extrabold text-silver tracking-tight max-w-4xl">{title}</h1>
        <div className="flex items-center gap-2 text-sm text-zinc-300">
          <CalendarDays className="w-4 h-4 text-amber-400" aria-hidden="true" />
          <span className="text-zinc-500">{es ? 'Fecha del trabajo:' : 'Date of the work:'}</span>
          <time dateTime={project.date} className="font-medium">{formatProjectFullDate(project.date, language)}</time>
        </div>
        <p className="text-base text-zinc-300 leading-relaxed max-w-4xl">{pick(project.summary, language)}</p>
        <div className="flex flex-wrap gap-2">
          {project.serviceIds.map(id => (
            <span key={id} className="px-2.5 py-1 rounded-md bg-zinc-800 text-xs text-amber-300/90">
              {serviceName(id)}
            </span>
          ))}
        </div>
        </div>
        {cover && (
          <div className="lg:col-span-5">
            <button
              type="button"
              onClick={() => setZoom({ url: cover, caption: '' })}
              className="block w-full overflow-hidden rounded-2xl border border-zinc-800 hover:border-amber-500/50 transition-colors"
              aria-label={es ? 'Ampliar foto' : 'Enlarge photo'}
            >
              <ProjectPhotoFrame url={cover} alt={title} framing={coverPhoto} loading="eager" />
            </button>
          </div>
        )}
      </header>

      {project.sections.map((section, i) => (
        <section
          key={i}
          className={`glow grid gap-6 lg:gap-10 rounded-2xl border border-zinc-800/80 bg-zinc-900/50 p-6 sm:p-9 ${section.photos.length > 0 ? 'lg:grid-cols-12' : ''}`}
        >
          {/* Text on the left, photos on the right (full width below on small screens) */}
          <div className={`space-y-5 ${section.photos.length > 0 ? 'lg:col-span-5 lg:sticky lg:top-24 lg:self-start' : 'max-w-4xl'}`}>
            {pick(section.title, language) && (
              <h2 className="text-xl sm:text-2xl font-bold text-zinc-100">
                <span className="text-amber-400 font-mono text-base mr-3">{String(i + 1).padStart(2, '0')}</span>
                {pick(section.title, language)}
              </h2>
            )}
            {pick(section.body, language) && (
              <div className="text-sm sm:text-base text-zinc-300 leading-relaxed space-y-3">
                {pick(section.body, language).split(/\n{2,}/).map((para, j) => (
                  <p key={j}>{para}</p>
                ))}
              </div>
            )}
          </div>
          {section.photos.length > 0 && (
            <div className="lg:col-span-7 grid grid-cols-2 gap-4 items-start">
              {section.photos.map(ph => {
                const caption = pick(ph.caption, language);
                return (
                  <figure key={ph.id} className="space-y-2">
                    <button
                      type="button"
                      onClick={() => setZoom({ url: ph.url, caption })}
                      className="block w-full overflow-hidden rounded-xl border border-zinc-800 hover:border-amber-500/50 transition-colors"
                      aria-label={es ? 'Ampliar foto' : 'Enlarge photo'}
                    >
                      <ProjectPhotoFrame url={ph.url} alt={pick(ph.alt, language) || caption} framing={ph} />
                    </button>
                    {caption && <figcaption className="text-xs text-zinc-500">{caption}</figcaption>}
                  </figure>
                );
              })}
            </div>
          )}
        </section>
      ))}

      {hasMeasurements && (
        <section className="space-y-4">
          <h2 className="text-xl sm:text-2xl font-bold text-zinc-100">
            {pick(m.title, language) || (es ? 'Mediciones' : 'Measurements')}
          </h2>
          <div className="rounded-xl border border-zinc-800 overflow-x-auto max-w-3xl">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-zinc-900 text-amber-300 text-left">
                  <th className="px-4 py-3 font-semibold">{pick(m.labelHeader, language)}</th>
                  {m.columns.map((c, ci) => (
                    <th key={ci} className="px-4 py-3 font-semibold whitespace-nowrap">{pick(c, language)}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {m.rows.map((r, ri) => (
                  <tr key={ri} className="odd:bg-zinc-900/50 even:bg-zinc-950/40 border-t border-zinc-800/70">
                    <td className="px-4 py-2.5 text-zinc-200">{pick(r.label, language)}</td>
                    {m.columns.map((_, ci) => (
                      <td key={ci} className="px-4 py-2.5 font-mono text-zinc-300 whitespace-nowrap">{r.values[ci] ?? ''}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {pick(m.note, language) && <p className="text-xs text-zinc-500 max-w-3xl">{pick(m.note, language)}</p>}
        </section>
      )}

      {price && (
        <p className="text-sm text-zinc-300">
          <span className="text-zinc-500">{es ? 'Importe de este trabajo: ' : 'Price of this job: '}</span>
          <span className="font-bold text-amber-300">{price}</span>
        </p>
      )}

      {zoom && (
        <div
          className="fixed inset-0 z-50 bg-black/90 flex flex-col items-center justify-center p-4 gap-3"
          onClick={() => setZoom(null)}
          role="dialog"
          aria-modal="true"
        >
          <button type="button" className="absolute top-4 right-4 p-2 text-zinc-300 hover:text-white" aria-label="Cerrar">
            <X className="w-6 h-6" />
          </button>
          <img src={zoom.url} alt={zoom.caption} className="max-h-[85vh] max-w-full object-contain rounded-lg" />
          {zoom.caption && <p className="text-sm text-zinc-300">{zoom.caption}</p>}
        </div>
      )}
    </article>
  );
};
