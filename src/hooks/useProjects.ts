import { useEffect, useState } from 'react';
import type { Project, ProjectSummary, LocalizedText, Language } from '../types.ts';

type State<T> = { data: T | null; loading: boolean; error: boolean; notFound?: boolean };

/** Text in the active language, falling back to Spanish when a translation is missing. */
export const pick = (text: LocalizedText | undefined, lang: Language): string =>
  (text && (text[lang] || text.es || text.en)) || '';

export function formatProjectDate(date: string, lang: Language): string {
  const d = new Date(`${date}T00:00:00`);
  if (Number.isNaN(d.getTime())) return date;
  return d.toLocaleDateString(lang === 'es' ? 'es-ES' : 'en-GB', { year: 'numeric', month: 'long' });
}

/** Full date, e.g. "2 de diciembre de 2026". */
export function formatProjectFullDate(date: string, lang: Language): string {
  const d = new Date(`${date}T00:00:00`);
  if (Number.isNaN(d.getTime())) return date;
  return d.toLocaleDateString(lang === 'es' ? 'es-ES' : 'en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
}

export function useProjectList(): State<ProjectSummary[]> {
  const [state, setState] = useState<State<ProjectSummary[]>>({ data: null, loading: true, error: false });
  useEffect(() => {
    let alive = true;
    fetch('/api/projects')
      .then(r => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then(d => alive && setState({ data: d.projects || [], loading: false, error: false }))
      .catch(() => alive && setState({ data: null, loading: false, error: true }));
    return () => {
      alive = false;
    };
  }, []);
  return state;
}

export function useProject(slug: string): State<Project> {
  const [state, setState] = useState<State<Project>>({ data: null, loading: true, error: false });
  useEffect(() => {
    let alive = true;
    setState({ data: null, loading: true, error: false });
    fetch(`/api/projects/${encodeURIComponent(slug)}`)
      .then(async r => {
        if (r.status === 404) return alive && setState({ data: null, loading: false, error: false, notFound: true });
        if (!r.ok) throw new Error(String(r.status));
        const d = await r.json();
        if (alive) setState({ data: d.project, loading: false, error: false });
      })
      .catch(() => alive && setState({ data: null, loading: false, error: true }));
    return () => {
      alive = false;
    };
  }, [slug]);
  return state;
}
