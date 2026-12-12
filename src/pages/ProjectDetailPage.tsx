import React, { useEffect } from 'react';
import { useContent } from '../context/ContentContext.tsx';
import { useProject, pick } from '../hooks/useProjects.ts';
import { ProjectView } from '../components/ProjectView.tsx';
import { ArrowLeft } from 'lucide-react';

export const ProjectDetailPage: React.FC<{ slug: string }> = ({ slug }) => {
  const { content, language, navigate } = useContent();
  const { data: project, loading, error, notFound } = useProject(slug);
  const es = language === 'es';
  const listPath = es ? '/es/proyectos' : '/en/projects';

  useEffect(() => {
    if (project) document.title = `${pick(project.title, language)} | ${content.brandName}`;
  }, [project, language, content.brandName]);

  const back = (
    <a
      href={listPath}
      onClick={e => {
        e.preventDefault();
        navigate(listPath);
      }}
      className="inline-flex items-center gap-2 text-sm text-zinc-400 hover:text-amber-400 transition-colors"
    >
      <ArrowLeft className="w-4 h-4" />
      {es ? 'Todos los proyectos' : 'All projects'}
    </a>
  );

  if (loading) return <p className="text-sm text-zinc-500">{es ? 'Cargando…' : 'Loading…'}</p>;
  if (notFound || error || !project) {
    return (
      <div className="space-y-4">
        {back}
        <p className="text-zinc-300">
          {notFound
            ? es ? 'Este proyecto no existe o ya no está publicado.' : 'This project does not exist or is no longer published.'
            : es ? 'No se pudo cargar el proyecto.' : 'The project could not be loaded.'}
        </p>
      </div>
    );
  }

  return (
    <div className="max-w-6xl mx-auto space-y-8">
      {back}
      <ProjectView project={project} language={language} />
    </div>
  );
};
