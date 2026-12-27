// What a book needs before it can be set: its faces, the packs of Chinese type its signs are in, where its words may be cut.

import { CODE, Case, isHan, openFace } from './faces.js';
import { hyphensFor } from './hyphen.js';

/** Every sign the book has (code points). */
export function signsOf(story) {
  const set = new Set();
  const take = (t) => {
    for (const c of (t || '').normalize('NFC')) set.add(c.codePointAt(0));
  };
  const runs = (rs) => {
    for (const r of rs || []) take(r.t);
  };
  take(story.title + story.author + (story.subtitle || '') + '0123456789.·' + (story.han ? '目錄註〇一二三四五六七八九十百「」『』' : ''));
  for (const b of story.blocks) {
    runs(b.runs);
    if (b.k === 'code') {
      take(b.lang || '');
      for (const l of b.lines || []) take(l);
    }
    if (b.k === 'mermaid' && b.code) take(b.code);
    if (b.k === 'math' && b.tex) take(b.tex);
    for (const row of b.rows || []) for (const c of row.cells || row) runs(c.runs);
    runs(b.cap);
  }
  for (const n of story.notes.values()) for (const b of n) runs(b.runs);
  return set;
}

function storyHasCode(story) {
  const inRuns = (rs) => (rs || []).some((r) => (r.s || 0) & CODE || r.math);
  for (const b of story.blocks) {
    if (b.k === 'code' || b.k === 'mermaid' || b.k === 'math') return true;
    if (inRuns(b.runs) || inRuns(b.cap)) return true;
    for (const row of b.rows || []) for (const c of row.cells || row) if (inRuns(c.runs)) return true;
  }
  for (const n of story.notes.values()) for (const b of n) if (inRuns(b.runs)) return true;
  return false;
}

let index = null;
/** The Chinese signs among them, each with the face (a pack) it is in. */
async function hanFor(kind, signs, bin, text, optional = false) {
  index = index || text('han').then((t) => {
    const m = new Map();
    t.split('\n').forEach((l, n) => {
      for (const c of l) m.set(c.codePointAt(0), n);
    });
    return m;
  });
  index.catch(() => (index = null));
  let at;
  try {
    at = await index;
  } catch (err) {
    if (optional) return new Map();
    throw err;
  }
  const need = new Map();
  for (const c of [...signs, 0x3001, 0x3002, 0xff0c]) if (at.has(c)) need.set(at.get(c), [...(need.get(at.get(c)) || []), c]);
  const out = new Map();
  let lastErr = null;
  await Promise.all([...need].map(async ([n, cs]) => {
    try {
      const f = await openFace(`${kind}-${n}`, bin);
      for (const c of cs) if (f.has(c)) out.set(c, f);
    } catch (err) {
      lastErr = err;
      if (!optional) console.warn(`Font pack ${kind}-${n} unavailable:`, err);
    }
  }));
  if (!optional && out.size === 0 && need.size > 0 && lastErr) throw lastErr;
  return out;
}

/**
 * { type (Case), hyphens (lang) => … } for a look (styles.js) and a story. bin(name), text(name): the files' contents, from
 * assets/type.
 */
export async function prepare(look, story, { bin, text }) {
  const f = look.faces || {};
  const open = (n) => (n ? openFace(n, bin) : null);
  const signs = signsOf(story);
  const han = story.han || [...signs].some(isHan);
  const [r, i, b, d, db, greek, init, song, kai] = await Promise.all([
    open(f.r || 'garamond-r'), open(f.i), open(f.b), open(f.d), open(f.db), open(f.greek), open(f.init),
    han ? hanFor(look.han0 || 'song', signs, bin, text, false) : null,
    han && story.han && look.han0 !== 'kai' ? hanFor('kai', signs, bin, text, true) : null,
  ]);
  // (a sign the brush never learnt is taken from type, and the other way round)
  if (song) {
    const gone = [...signs].filter((c) => isHan(c) && !song.has(c));
    if (gone.length) for (const [c, x] of await hanFor(look.han0 === 'kai' ? 'song' : 'kai', gone, bin, text, true)) if (!song.has(c)) song.set(c, x);
  }
  const holes = new Set([...(f.holes || '')].map((c) => c.codePointAt(0)));
  const has = (c) => ([r, i, b, greek].some((x) => x && x.has(c)) && !holes.has(c)) || (song && song.has(c));
  // (what only stands in for a rare sign may be out of reach without a network: the book is set without it)
  const maybe = (n) => open(n).catch(() => null);
  const own = (await Promise.all((f.spare || []).map(maybe))).filter(Boolean);
  const lost = [...signs].filter((c) => c > 0x20 && !has(c) && !own.some((x) => x.has(c)) && !/[\p{M}\p{Cf}\p{Z}]/u.test(String.fromCodePoint(c)));
  const spare = lost.length || holes.size ? [...own, await maybe('noto-r')].filter(Boolean) : own;
  if (lost.some((c) => c >= 0x590 && c < 0x600) || lost.some((c) => c >= 0xfb1d && c < 0xfb50)) spare.push(...[await maybe('hebrew-r')].filter(Boolean));
  if (lost.some((c) => c >= 0x600 && c < 0x700)) spare.push(...[await maybe('arabic-r')].filter(Boolean));
  const hasCode = storyHasCode(story);
  const [code, codeB] = hasCode ? await Promise.all([maybe('courier-r'), maybe('courier-b')]) : [null, null];
  const pats = new Map();
  if (look.hyphens !== false) {
    const langs = new Set([story.lang, story.greek || greek ? 'grc' : null].filter(Boolean));
    for (const l of langs) pats.set(l, await hyphensFor(l, (x) => text('hyph-' + x)));
  }
  return { type: new Case({ r, i, b, d, db, greek, greekScale: f.greekScale, init, code, codeB, spare, han: song, kai, plain: f.plain, holes: f.holes, roman: f.roman, mono: f.mono, lining: !!look.lining }), hyphens: (l) => pats.get(l) || null };
}
