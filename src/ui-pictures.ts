// Visual preview helpers backed by inlined UI sprite sheets (zero relative CSS URLs, zero innerHTML).
// - applySpriteTile: maps a tile inside a horizontal strip sprite (lights, papers, tables, skins)
// - applyBindingSwatch: tints cloth/leather texture swatch from bindings.webp
// - drawFaceGlyph: renders tinted typeface preview glyphs from faces.webp onto <canvas>
// - drawTool: Blender-rendered tray tools (tray.webp) recolored in linear RGB

import { assetUrl } from '@folio/env';

export const LIGHT_TILES = ['candle', 'oil', 'desk', 'fire', 'sun', 'rain'] as const;
export const TABLE_TILES = ['none', 'painted', 'oak', 'walnut', 'leather'] as const;
export const FACE_TILES = [
  'garamond',
  'source',
  'basker',
  'termes',
  'modern',
  'fell',
  'noto',
  'inter',
  'jost',
  'courier',
] as const;
export const SKIN_TILES = ['papyrus', 'parchment', 'bamboo', 'letter', 'indigo'] as const;

export type ToolSpriteKind = 'pen' | 'pencil' | 'marker' | 'eraser';

export interface SpriteTileOptions {
  over?: number;
  autoHeight?: boolean;
}

export function applySpriteTile(
  el: HTMLElement,
  sheet: string,
  index: number,
  count: number,
  opts: SpriteTileOptions = {},
): void {
  const url = assetUrl(`assets/ui/${sheet}.webp`);
  if (!url || count < 1 || index < 0) return;
  const over = opts.over ?? 0;
  const z = 1 + 2 * over;
  const sizeX = +(count * z * 100).toFixed(2);
  const sizeY = opts.autoHeight ? 'auto' : `${+(z * 100).toFixed(2)}%`;
  const posX = count > 1 ? (((index * z + over) / (count * z - 1)) * 100).toFixed(3) : '50';
  const posY = over ? '50%' : '0%';
  el.setCssProps({
    '--folio-bg-img': `url("${url}")`,
    '--folio-bg-size': `${sizeX}% ${sizeY}`,
    '--folio-bg-pos': `${posX}% ${posY}`,
  });
}

export function applyBindingSwatch(el: HTMLElement, kind: 'cloth' | 'leather', clothHex: string): void {
  el.dataset.kind = kind;
  const url = assetUrl('assets/ui/bindings.webp');
  if (url) {
    el.setCssProps({
      '--folio-cloth': clothHex,
      '--folio-cloth-img': `url("${url}")`,
    });
  } else {
    el.setCssProps({ '--folio-cloth': clothHex });
  }
}

// ------------------------------------------------------------------ typeface preview glyphs
let faceSheetPromise: Promise<HTMLImageElement> | null = null;

function loadFaceSheet(): Promise<HTMLImageElement> {
  if (faceSheetPromise !== null) return faceSheetPromise;
  const url = assetUrl('assets/ui/faces.webp');
  if (!url) return Promise.reject(new Error('faces.webp unavailable'));
  faceSheetPromise = (async () => {
    const im = new Image();
    im.src = url;
    await im.decode();
    return im;
  })();
  faceSheetPromise.catch(() => {
    faceSheetPromise = null;
  });
  return faceSheetPromise;
}

export async function drawFaceGlyph(
  canvas: HTMLCanvasElement,
  index: number,
  color: string,
): Promise<void> {
  if (index < 0 || index >= FACE_TILES.length) return;
  const key = `${index}:${color}`;
  if (canvas.dataset.key === key) return;
  canvas.dataset.key = key;
  let im: HTMLImageElement;
  try {
    im = await loadFaceSheet();
  } catch {
    return;
  }
  if (canvas.dataset.key !== key) return;
  const tw = Math.floor(im.width / FACE_TILES.length);
  const th = im.height;
  if (tw <= 0 || th <= 0) return;
  canvas.width = tw;
  canvas.height = th;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.clearRect(0, 0, tw, th);
  ctx.globalCompositeOperation = 'source-over';
  ctx.drawImage(im, index * tw, 0, tw, th, 0, 0, tw, th);
  ctx.globalCompositeOperation = 'source-in';
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, tw, th);
  ctx.globalCompositeOperation = 'source-over';
}

// ------------------------------------------------------------------ Blender-rendered tray tools
const TOOLS: ToolSpriteKind[] = ['pen', 'pencil', 'marker', 'eraser'];
const LIN = Float32Array.from({ length: 256 }, (_, i) =>
  i / 255 <= 0.04045 ? i / 255 / 12.92 : Math.pow((i / 255 + 0.055) / 1.055, 2.4),
);
const enc = (v: number): number =>
  255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * Math.pow(Math.min(1, v), 1 / 2.4) - 0.055);

interface ToolSheetData {
  px: Uint8ClampedArray;
  W: number;
  w: number;
  h: number;
}

let sheetPromise: Promise<ToolSheetData> | null = null;

function loadToolSheet(): Promise<ToolSheetData> {
  if (sheetPromise !== null) return sheetPromise;
  const url = assetUrl('assets/ui/tray.webp');
  if (!url) return Promise.reject(new Error('tray.webp unavailable'));
  sheetPromise = (async () => {
    const im = new Image();
    im.src = url;
    await im.decode();
    const c = createEl('canvas');
    c.width = im.width;
    c.height = im.height;
    const x = c.getContext('2d', { willReadFrequently: true });
    if (!x) throw new Error('Canvas 2D unavailable');
    x.drawImage(im, 0, 0);
    return {
      px: x.getImageData(0, 0, c.width, c.height).data,
      W: c.width,
      w: Math.floor(c.width / TOOLS.length),
      h: Math.floor(c.height / 2),
    };
  })();
  sheetPromise.catch(() => {
    sheetPromise = null;
  });
  return sheetPromise;
}

export async function drawTool(
  canvas: HTMLCanvasElement,
  kind: ToolSpriteKind,
  rgb: readonly [number, number, number] = [0, 0, 0],
): Promise<void> {
  const key = `${kind}:${rgb[0]},${rgb[1]},${rgb[2]}`;
  if (canvas.dataset.key === key) return;
  canvas.dataset.key = key;
  let S: ToolSheetData;
  try {
    S = await loadToolSheet();
  } catch {
    return;
  }
  if (canvas.dataset.key !== key) return;
  canvas.width = S.w;
  canvas.height = S.h;
  const x = canvas.getContext('2d');
  if (!x) return;
  const out = x.createImageData(S.w, S.h);
  const inkR = LIN[Math.max(0, Math.min(255, rgb[0]))];
  const inkG = LIN[Math.max(0, Math.min(255, rgb[1]))];
  const inkB = LIN[Math.max(0, Math.min(255, rgb[2]))];
  const x0 = TOOLS.indexOf(kind) * S.w;
  if (x0 < 0) return;
  for (let r = 0; r < S.h; r++) {
    for (let c = 0; c < S.w; c++) {
      const i = 4 * (r * S.W + x0 + c);
      const add = LIN[S.px[i + 4 * S.h * S.W]];
      const o = 4 * (r * S.w + c);
      out.data[o] = enc(LIN[S.px[i]] + add * inkR);
      out.data[o + 1] = enc(LIN[S.px[i + 1]] + add * inkG);
      out.data[o + 2] = enc(LIN[S.px[i + 2]] + add * inkB);
      out.data[o + 3] = S.px[i + 3];
    }
  }
  x.putImageData(out, 0, 0);
}

export function resetUiPictures(): void {
  sheetPromise = null;
  faceSheetPromise = null;
}
