import React, { useMemo, useState } from 'react';
import { useContent } from '../context/ContentContext.tsx';
import { useProjectList, pick, formatProjectDate } from '../hooks/useProjects.ts';
import { Hammer } from 'lucide-react';

export const ProjectsPage: React.FC = () => {
  const { content, language, navigate } = useContent();
  const { data: projects, loading, error } = useProjectList();
  // Multi-select: empty = all. A project shows if it has at least one of the selected services.
  const [selected, setSelected] = useState<string[]>([]);
  const toggle = (id: string) => setSelected(prev => (prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]));
  const es = language === 'es';

  const base = es ? '/es/proyectos' : '/en/projects';
  const serviceName = (id: string) => content.services.find(s => s.id === id)?.name[language] ?? id;

  // Only offer filters for services that actually have projects
  const usedServiceIds = useMemo(
    () => Array.from(new Set((projects || []).flatMap(p => p.serviceIds))),
    [projects]
  );
  const visible = (projects || []).filter(p => selected.length === 0 || p.serviceIds.some(id => selected.includes(id)));

  return (
    <div className="space-y-10">
      <div className="max-w-3xl">
        <div className="text-xs font-semibold text-amber-400 uppercase tracking-widest mb-2">
          {es ? 'Portafolio' : 'Portfolio'}
        </div>
        <h1 className="text-3xl sm:text-4xl font-extrabold text-silver tracking-tight mb-4">
          {es ? 'Trabajos realizados' : 'Completed work'}
        </h1>
        <p className="text-sm sm:text-base text-zinc-400 leading-relaxed">
          {es
            ? 'Cada instrumento se documenta con fotos, mediciones y el detalle de lo que se hizo. Así puedes ver cómo trabajo antes de confiarme tu guitarra.'
            : 'Every instrument is documented with photos, measurements and a detailed account of the work. See how I work before trusting me with your guitar.'}
        </p>
      </div>

      {usedServiceIds.length > 1 && (
        <div className="flex flex-wrap gap-2">
          {['all', ...usedServiceIds].map(id => {
            const active = id === 'all' ? selected.length === 0 : selected.includes(id);
            return (
            <button
              key={id}
              type="button"
              aria-pressed={active}
              onClick={() => (id === 'all' ? setSelected([]) : toggle(id))}
              className={`px-3.5 py-1.5 rounded-full text-xs font-medium border transition-colors ${
                active
                  ? 'bg-amber-500 text-zinc-950 border-amber-500 font-bold'
                  : 'border-zinc-700 text-zinc-300 hover:border-amber-500/60 hover:text-amber-300'
              }`}
            >
              {id === 'all' ? (es ? 'Todos' : 'All') : serviceName(id)}
            </button>
            );
          })}
        </div>
      )}

      {loading && <p className="text-sm text-zinc-500">{es ? 'Cargando proyectos…' : 'Loading projects…'}</p>}
      {error && (
        <p className="text-sm text-red-300">
          {es ? 'No se pudieron cargar los proyectos. Inténtalo de nuevo más tarde.' : 'Projects could not be loaded. Please try again later.'}
        </p>
      )}

      {!loading && !error && visible.length === 0 && (
        <div className="rounded-2xl border border-zinc-800 bg-zinc-900/50 p-10 text-center">
          <Hammer className="w-8 h-8 text-amber-400 mx-auto mb-3" />
          <p className="text-zinc-300 font-medium">
            {es ? 'Pronto publicaré los primeros trabajos.' : 'The first projects will be published soon.'}
          </p>
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
        {visible.map(p => {
          const href = `${base}/${p.slug}`;
          const inst = [p.instrument.brand, p.instrument.model].filter(Boolean).join(' ');
          return (
            <a
              key={p.id}
              href={href}
              onClick={e => {
                e.preventDefault();
                navigate(href);
              }}
              className="group glow rounded-2xl overflow-hidden border border-zinc-800/80 bg-zinc-900/60 hover:border-amber-500/40 transition-all duration-300 hover:-translate-y-1.5 flex flex-col"
            >
              <div className="aspect-[4/3] bg-zinc-950 overflow-hidden">
                {p.coverImage && (
                  <img
                    src={p.coverImage}
                    alt={pick(p.title, language)}
                    loading="lazy"
                    className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                  />
                )}
              </div>
              <div className="p-5 flex-1 flex flex-col gap-3">
                <div className="text-[11px] text-zinc-500 uppercase tracking-wider">
                  {[inst, formatProjectDate(p.date, language)].filter(Boolean).join(' · ')}
                </div>
                <h2 className="text-lg font-bold text-zinc-100 group-hover:text-amber-300 transition-colors leading-snug">
                  {pick(p.title, language)}
                </h2>
                <p className="text-sm text-zinc-400 line-clamp-3">{pick(p.summary, language)}</p>
                <div className="mt-auto flex flex-wrap gap-1.5 pt-2">
                  {p.serviceIds.map(id => (
                    <span key={id} className="px-2 py-0.5 rounded-md bg-zinc-800 text-[11px] text-amber-300/90">
                      {serviceName(id)}
                    </span>
                  ))}
                </div>
              </div>
            </a>
          );
        })}
      </div>
    </div>
  );
};
