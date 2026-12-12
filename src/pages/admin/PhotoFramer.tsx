import React, { useRef } from 'react';
import { btnCls, btnPrimaryCls } from './buttons.ts';
import { X } from 'lucide-react';
import { ProjectPhotoFrame, MAX_PHOTO_ZOOM, type PhotoFraming } from '../../components/ProjectPhotoFrame.tsx';

interface Props {
  url: string;
  framing: PhotoFraming;
  onChange: (framing: PhotoFraming) => void;
  onClose: () => void;
}

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));

/** Small dialog: drag the photo to choose what stays visible, slider to zoom in a little. */
export const PhotoFramer: React.FC<Props> = ({ url, framing, onChange, onClose }) => {
  const frameRef = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; y: number; fx: number; fy: number } | null>(null);
  const fx = framing.focusX ?? 50;
  const fy = framing.focusY ?? 50;
  const zoom = framing.zoom ?? 1;

  const onPointerDown = (e: React.PointerEvent) => {
    (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
    drag.current = { x: e.clientX, y: e.clientY, fx, fy };
  };
  const onPointerMove = (e: React.PointerEvent) => {
    if (!drag.current || !frameRef.current) return;
    const rect = frameRef.current.getBoundingClientRect();
    // Dragging the photo right reveals more of its left side, so the focus moves the other way
    const dx = ((e.clientX - drag.current.x) / rect.width) * 100;
    const dy = ((e.clientY - drag.current.y) / rect.height) * 100;
    onChange({ ...framing, focusX: Math.round(clamp(drag.current.fx - dx, 0, 100)), focusY: Math.round(clamp(drag.current.fy - dy, 0, 100)) });
  };
  const endDrag = () => {
    drag.current = null;
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4" role="dialog" aria-modal="true" onClick={onClose}>
      <div className="bg-zinc-900 border border-zinc-700 rounded-2xl p-5 w-full max-w-xl space-y-4" onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-bold text-zinc-100">Encuadre de la foto</h3>
          <button type="button" onClick={onClose} className="p-1 text-zinc-400 hover:text-white" aria-label="Cerrar">
            <X className="w-5 h-5" />
          </button>
        </div>
        <p className="text-[11px] text-zinc-400">
          Todas las fotos se muestran en el mismo marco. Arrastra la foto para elegir qué parte se ve y usa el zoom solo para acercar un poco.
          Al hacer clic en la web, la foto se ve siempre completa.
        </p>
        <div
          ref={frameRef}
          className="rounded-xl overflow-hidden border border-amber-500/40 cursor-grab active:cursor-grabbing touch-none"
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
        >
          <ProjectPhotoFrame url={url} alt="" framing={framing} loading="eager" />
        </div>
        <label className="flex items-center gap-3 text-xs text-zinc-300">
          Zoom
          <input
            type="range"
            min={1}
            max={MAX_PHOTO_ZOOM}
            step={0.05}
            value={zoom}
            onChange={e => onChange({ ...framing, zoom: Number(e.target.value) })}
            className="flex-1 accent-amber-400"
          />
          <span className="w-10 text-right font-mono">{zoom.toFixed(2)}×</span>
        </label>
        <div className="flex justify-between">
          <button type="button" onClick={() => onChange({})} className={btnCls}>
            Restablecer
          </button>
          <button type="button" onClick={onClose} className={btnPrimaryCls}>
            Listo
          </button>
        </div>
      </div>
    </div>
  );
};
