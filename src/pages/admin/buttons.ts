// One set of button styles for the whole admin, so every button reacts the same way on hover.

const base =
  'inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold border transition-colors disabled:opacity-50 disabled:cursor-not-allowed';

/** Secondary: outline, turns amber on hover. */
export const btnCls = `${base} border-zinc-700 text-zinc-200 hover:border-amber-500/60 hover:text-amber-300`;
/** Primary action (save, publish, new): solid amber, a lighter amber on hover. */
export const btnPrimaryCls = `${base} bg-amber-500 border-amber-500 text-zinc-950 hover:bg-amber-400 hover:border-amber-400`;
/** Destructive: outline, turns red on hover. */
export const btnDangerCls = `${base} border-zinc-700 text-zinc-200 hover:border-red-500/60 hover:text-red-300`;
/** Low emphasis (cancel). */
export const btnGhostCls = `${base} border-transparent text-zinc-400 hover:text-zinc-200`;
