import type { VectorIconName } from '../../types/canvas.ts';

export const VECTOR_ICON_PATHS: Record<VectorIconName, { label: string; paths: string[]; circles?: [number, number, number][] }> = {
  building: { label: 'Building', paths: ['M4 21V5a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v16', 'M9 21v-4h6v4', 'M8 7h2m4 0h2M8 11h2m4 0h2M2 21h20'] },
  mail: { label: 'Email', paths: ['M3 6h18a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1Z', 'm2 7 10 6 10-6'] },
  phone: { label: 'Phone', paths: ['M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 1.9.7 2.8a2 2 0 0 1-.5 2.1L8 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.5c.9.3 1.8.6 2.8.7a2 2 0 0 1 1.8 2.1Z'] },
  globe: { label: 'Website', paths: ['M2 12h20', 'M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10Z'], circles: [[12, 12, 10]] },
  pin: { label: 'Location', paths: ['M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z'], circles: [[12, 10, 3]] },
  bank: { label: 'Bank', paths: ['M3 21h18', 'M3 10h18', 'M5 6l7-3 7 3', 'M4 10v11', 'M20 10v11', 'M8 14v3', 'M12 14v3', 'M16 14v3'] },
  shield: { label: 'Verified', paths: ['M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10Z', 'm9 12 2 2 4-4'] },
  check: { label: 'Check', paths: ['m5 12 5 5L20 7'] },
  clock: { label: 'Time', paths: ['M12 6v6l4 2'], circles: [[12, 12, 10]] },
  hash: { label: 'Reference', paths: ['M4 9h16', 'M4 15h16', 'M10 3 8 21', 'M16 3l-2 18'] },
  calendar: { label: 'Calendar', paths: ['M3 6a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z', 'M16 2v4', 'M8 2v4', 'M3 10h18'] },
  'credit-card': { label: 'Payment', paths: ['M2 7a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2Z', 'M2 11h20', 'M6 15h4'] },
  truck: { label: 'Shipping', paths: ['M1 5h13v11H1z', 'M14 9h4l4 4v3h-8z'], circles: [[5.5, 18.5, 2], [17.5, 18.5, 2]] },
  plane: { label: 'Export', paths: ['M21 16v-2l-8-5V3.5a1.5 1.5 0 0 0-3 0V9l-8 5v2l8-2.5V19l-2 1.5V22l3.5-1 3.5 1v-1.5L13 19v-5.5l8 2.5Z'] },
  lock: { label: 'Secure', paths: ['M5 11h14a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2Z', 'M8 11V7a4 4 0 0 1 8 0v4'] },
  award: { label: 'Quality', paths: ['M15.477 12.89 17 22l-5-3-5 3 1.523-9.11'], circles: [[12, 8, 6]] },
  briefcase: { label: 'Business', paths: ['M3 8a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z', 'M9 6V4a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v2', 'M3 13h18'] },
  'file-text': { label: 'Document', paths: ['M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z', 'M14 2v6h6', 'M8 13h8', 'M8 17h6'] },
  percent: { label: 'Tax / Discount', paths: ['M19 5 5 19'], circles: [[6.5, 6.5, 2.5], [17.5, 17.5, 2.5]] },
  layers: { label: 'Layers', paths: ['m12 2 10 5-10 5-10-5 10-5Z', 'm2 12 10 5 10-5', 'm2 17 10 5 10-5'] },
  tag: { label: 'SKU / Tag', paths: ['M12 2H2v10l9.3 9.3a2 2 0 0 0 2.8 0l7.2-7.2a2 2 0 0 0 0-2.8L12 2Z'], circles: [[7, 7, 1.5]] },
  compass: { label: 'Global Trade', paths: ['m16.24 7.76-2.12 6.36-6.36 2.12 2.12-6.36 6.36-2.12Z'], circles: [[12, 12, 10]] },
};

export const VECTOR_ICON_NAMES = Object.keys(VECTOR_ICON_PATHS) as VectorIconName[];

export function drawVectorIcon(
  ctx: CanvasRenderingContext2D,
  name: VectorIconName,
  x: number,
  y: number,
  w: number,
  h: number,
  color: string,
  strokeWidthPx: number,
): void {
  const def = VECTOR_ICON_PATHS[name] ?? VECTOR_ICON_PATHS.building;
  const size = Math.min(w, h);
  const scale = size / 24;
  ctx.save();
  ctx.translate(x + (w - size) / 2, y + (h - size) / 2);
  ctx.scale(scale, scale);
  ctx.strokeStyle = color;
  ctx.lineWidth = Math.max(1.2, strokeWidthPx / scale);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  for (const d of def.paths) {
    if (typeof Path2D !== 'undefined') {
      ctx.stroke(new Path2D(d));
    }
  }
  if (def.circles) {
    for (const [cx, cy, r] of def.circles) {
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.stroke();
    }
  }
  ctx.restore();
}
