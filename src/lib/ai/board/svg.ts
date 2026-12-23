import { z } from 'zod';

const color = z.string().regex(/^#[0-9a-fA-F]{6}$/);
export const drawing = z.object({
  kind: z.enum(['rect', 'circle', 'line', 'polyline', 'polygon', 'curve', 'label']),
  points: z.array(z.number().finite().min(0).max(640)).min(2).max(48),
  ink: color,
  fill: color.optional(),
  label: z.string().trim().min(1).max(48).optional(),
}).strict();

function xml(value: string) {
  return value.normalize('NFC').replace(/[\u0000-\u001f\ufffe\uffff]/g, ' ')
    .replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}

// All markup and attributes originate here. No model-provided XML, CSS or URLs.
function render(shape: z.infer<typeof drawing>) {
  const { kind, points: p, ink, fill, label } = shape;
  const [x, y, a, b] = p;
  const style = `stroke="${ink}" fill="${fill ?? 'none'}"`;
  const invalid = () => { throw new Error(`Invalid ${kind} geometry in 640x360 viewBox`); };
  if (kind === 'circle') {
    if (p.length !== 3 || !a || x < a || y < a || x+a > 640 || y+a > 360) invalid();
    const circleEl = `<circle cx="${x}" cy="${y}" r="${a}" ${style}/>`;
    if (!label) return circleEl;
    const textColor = fill && fill.toLowerCase() !== '#ffffff' && fill.toLowerCase() !== 'none' ? '#ffffff' : ink;
    return `${circleEl}<text x="${x}" y="${Math.min(355, Math.max(14, y + 5))}" fill="${textColor}" font-size="12" font-weight="700" text-anchor="middle">${xml(label)}</text>`;
  }
  if (p.length % 2 || p.some((v, i) => i % 2 && v > 360)) invalid();
  switch (kind) {
    case 'rect':
      if (p.length !== 4 || !a || !b || x+a > 640 || y+b > 360) invalid();
      if (!label) return `<rect x="${x}" y="${y}" width="${a}" height="${b}" rx="10" ${style}/>`;
      return `<rect x="${x}" y="${y}" width="${a}" height="${b}" rx="10" ${style}/><text x="${Math.round(x + a / 2)}" y="${Math.max(14, Math.min(355, Math.round(y + Math.min(24, b / 2 + 5))))}" fill="#0B1A33" stroke="#ffffff" stroke-width="3" paint-order="stroke" font-size="12" font-weight="700" text-anchor="middle">${xml(label)}</text>`;
    case 'label':
      if (p.length !== 2 || !label || y < 14 || y > 355) return invalid();
      return `<text x="${x}" y="${y}" fill="${ink}" stroke="#ffffff" stroke-width="4" paint-order="stroke" font-weight="600" text-anchor="middle">${xml(label)}</text>`;
    case 'curve':
      if (p.length !== 8) invalid();
      return `<path d="M${x} ${y} C${p.slice(2).join(' ')}" ${style}/>`;
    case 'line':
      if (p.length !== 4) invalid();
      return `<line x1="${x}" y1="${y}" x2="${a}" y2="${b}" stroke="${ink}"/>`;
    default:
      if (p.length < 6) invalid();
      return `<${kind} points="${p.join(' ')}" ${style}/>`;
  }
}

function shapeLayer(kind: z.infer<typeof drawing>['kind']): number {
  if (kind === 'rect' || kind === 'polygon' || kind === 'circle') return 0;
  if (kind === 'line' || kind === 'curve' || kind === 'polyline') return 1;
  return 2; // labels always on top
}

export function renderSvg(title: string, shapes: z.infer<typeof drawing>[]) {
  const ordered = [...shapes].sort((a, b) => shapeLayer(a.kind) - shapeLayer(b.kind));
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 360" role="img" font-family="system-ui, -apple-system, sans-serif" font-size="14" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><title>${xml(title)}</title><rect width="640" height="360" fill="#ffffff"/>${ordered.map(render).join('')}</svg>`;
}
