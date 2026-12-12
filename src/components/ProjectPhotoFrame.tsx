import React from 'react';

/** Framing chosen in the admin: zoom is limited (1x-2x) and focus is the point kept visible (0-100%). */
export interface PhotoFraming {
  zoom?: number;
  focusX?: number;
  focusY?: number;
}

export const MAX_PHOTO_ZOOM = 2;

/**
 * Every project photo is shown in the same 4:3 frame so the page stays tidy. The admin can only
 * zoom a little and choose which part stays visible; the full photo opens in the lightbox.
 * Used both by the public page and by the admin preview, so both always match.
 */
export const ProjectPhotoFrame: React.FC<{
  url: string;
  alt: string;
  framing?: PhotoFraming;
  className?: string;
  loading?: 'lazy' | 'eager';
}> = ({ url, alt, framing, className = '', loading = 'lazy' }) => {
  const fx = framing?.focusX ?? 50;
  const fy = framing?.focusY ?? 50;
  const zoom = Math.min(MAX_PHOTO_ZOOM, Math.max(1, framing?.zoom ?? 1));
  return (
    <div className={`aspect-[4/3] overflow-hidden bg-zinc-950 ${className}`}>
      <img
        src={url}
        alt={alt}
        loading={loading}
        draggable={false}
        className="w-full h-full object-cover select-none"
        style={{ objectPosition: `${fx}% ${fy}%`, transform: `scale(${zoom})`, transformOrigin: `${fx}% ${fy}%` }}
      />
    </div>
  );
};
