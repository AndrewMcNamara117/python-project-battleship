import { ACCENT, INK, SURFACE } from '@/lib/tokens';

/**
 * THE SHARE PICTURE — a finished session as an Instagram story.
 *
 * Drawn on a canvas in the athlete's own browser. A photo they add is never
 * uploaded, and nothing that says where they train or how they feel goes on
 * it: no map, no heart rate, no notes, no name.
 */

export const CARD = { width: 1080, height: 1920 } as const;
export const HANDLE = '@ironmilesclub';
/** Instagram lays its own controls over the top and bottom of a story. */
const SAFE_TOP = 270;
const SAFE_BOTTOM = 1570;
const MARGIN = 90;
/** Proportions of the official mark: viewBox 780 × 660. */
const MARK_RATIO = 780 / 660;

export interface ShareContent {
  /** "Strength — Foundation A" */
  session: string;
  headline: string;
  /** The one number worth a stranger's glance. */
  hero: { value: string; label: string };
  stats: { value: string; label: string }[];
  weeks: number;
}

export interface FinishStat {
  label: string;
  value: string;
}

/** The best new lift leads; otherwise the biggest thing the session measured. */
export function shareContent(input: {
  session: string;
  headline: string;
  stats: FinishStat[];
  newBests: { name: string; value: string }[];
  weeks: number;
}): ShareContent {
  const { session, headline, newBests, weeks } = input;
  const stats = [...input.stats];
  if (newBests.length) {
    return { session, headline, hero: { value: newBests[0].value, label: newBests[0].name }, stats: stats.slice(0, 3), weeks };
  }
  const lead = Math.max(0, stats.findIndex((s) => s.label === 'kg lifted' || s.label === 'km' || s.label === 'mi'));
  const [top] = stats.splice(lead, 1);
  // "13 km" and "4,185 kg" read as one thing; the session says what it was
  const hero = top ? { value: `${top.value} ${top.label.replace(' lifted', '')}`, label: session } : { value: 'Done', label: session };
  return { session, headline, hero, stats: stats.slice(0, 3), weeks };
}

/** The largest size, up to `max`, at which the text fits the width. */
export function fitSize(measure: (size: number) => number, max: number, width: number, min = 48): number {
  let size = max;
  while (size > min && measure(size) > width) size -= 4;
  return size;
}

/** Cover the frame, keeping the middle, as a phone's own crop would. */
export function coverRect(w: number, h: number) {
  const scale = Math.max(CARD.width / w, CARD.height / h);
  const dw = w * scale;
  const dh = h * scale;
  return { x: (CARD.width - dw) / 2, y: (CARD.height - dh) / 2, w: dw, h: dh };
}

type Picture = CanvasImageSource & { width: number; height: number };

export function drawShareCard(
  ctx: CanvasRenderingContext2D,
  content: ShareContent,
  assets: { font: string; mark: CanvasImageSource | null; photo: Picture | null },
) {
  const { width: W, height: H } = CARD;
  const { font, mark, photo } = assets;
  const type = (weight: number, size: number) => `${weight} ${size}px ${font}`;
  const inner = W - MARGIN * 2;
  ctx.clearRect(0, 0, W, H);
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';

  // ---- ground ----
  ctx.fillStyle = SURFACE.onyx;
  ctx.fillRect(0, 0, W, H);
  if (photo) {
    const r = coverRect(photo.width, photo.height);
    ctx.drawImage(photo, r.x, r.y, r.w, r.h);
    // dark where the words are, clear where the person is
    const shade = ctx.createLinearGradient(0, 0, 0, H);
    shade.addColorStop(0, 'rgba(11,11,11,0.72)');
    shade.addColorStop(0.24, 'rgba(11,11,11,0.12)');
    shade.addColorStop(0.42, 'rgba(11,11,11,0.18)');
    shade.addColorStop(0.62, 'rgba(11,11,11,0.82)');
    shade.addColorStop(1, 'rgba(11,11,11,0.95)');
    ctx.fillStyle = shade;
    ctx.fillRect(0, 0, W, H);
  } else if (mark) {
    // no photo: the mark itself, large and quiet, off the right edge and clear
    // of the words underneath
    ctx.save();
    ctx.globalAlpha = 0.16;
    const h = 500;
    ctx.drawImage(mark, W - h * MARK_RATIO + 70, 390, h * MARK_RATIO, h);
    ctx.restore();
  }

  // ---- brand, top left ----
  let x = MARGIN;
  if (mark) {
    ctx.drawImage(mark, x, SAFE_TOP, 72 * MARK_RATIO, 72);
    x += 72 * MARK_RATIO + 26;
  }
  ctx.font = type(800, 44);
  spaced(ctx, 6);
  ctx.fillStyle = INK.primary;
  ctx.fillText('IRON', x, SAFE_TOP + 52);
  x += ctx.measureText('IRON ').width;
  ctx.fillStyle = ACCENT.mint;
  ctx.fillText('MILES', x, SAFE_TOP + 52);
  spaced(ctx, 0);

  // ---- from the bottom up, so a photo keeps its middle ----
  let y = SAFE_BOTTOM;
  ctx.font = type(800, 38);
  ctx.fillStyle = INK.primary;
  ctx.fillText('Forge One More', MARGIN, y);
  ctx.textAlign = 'right';
  ctx.font = type(600, 34);
  ctx.fillStyle = INK.body;
  ctx.fillText(HANDLE, W - MARGIN, y);
  ctx.textAlign = 'left';

  y -= 82;
  ctx.fillStyle = 'rgba(255,255,255,0.22)';
  ctx.fillRect(MARGIN, y, inner, 2);

  const row = content.weeks > 1 ? [...content.stats, { value: String(content.weeks), label: 'weeks in a row' }] : content.stats;
  if (row.length) {
    y -= 62;
    const col = inner / row.length;
    const size = fitSize((s) => { ctx.font = type(800, s); return Math.max(...row.map((r) => ctx.measureText(r.value).width)); }, 72, col - 28);
    const small = fitSize((s) => { ctx.font = type(600, s); return Math.max(...row.map((r) => ctx.measureText(r.label).width)); }, 34, col - 20, 24);
    row.forEach((r, i) => {
      ctx.fillStyle = INK.body;
      ctx.font = type(600, small);
      ctx.fillText(r.label, MARGIN + col * i, y);
      ctx.fillStyle = INK.primary;
      ctx.font = type(800, size);
      ctx.fillText(r.value, MARGIN + col * i, y - 52);
    });
    y -= 52 + size + 58;
  } else y -= 90;

  ctx.fillStyle = INK.primary;
  ctx.font = type(700, fitSize((s) => { ctx.font = type(700, s); return ctx.measureText(content.hero.label).width; }, 52, inner, 30));
  ctx.fillText(content.hero.label, MARGIN, y);
  const big = fitSize((s) => { ctx.font = type(800, s); return ctx.measureText(content.hero.value).width; }, 230, inner);
  y -= 84;
  ctx.fillStyle = ACCENT.mint;
  ctx.font = type(800, big);
  ctx.fillText(content.hero.value, MARGIN - big * 0.04, y);
  y -= big * 0.74 + 56;
  ctx.fillStyle = INK.primary;
  ctx.font = type(700, fitSize((s) => { ctx.font = type(700, s); return ctx.measureText(content.headline).width; }, 58, inner, 34));
  ctx.fillText(content.headline, MARGIN, y);
}

/** letterSpacing is not in every browser; without it the wordmark is just tighter. */
function spaced(ctx: CanvasRenderingContext2D, px: number) {
  if ('letterSpacing' in ctx) (ctx as { letterSpacing: string }).letterSpacing = `${px}px`;
}
