// Markdown & Obsidian Flavored Markdown (OFM) as a story (see txt.js, which hands it over).

import { I, B, SUP, LNUM, CODE, STRIKE, MARK, LINK } from './faces.js';
import { gatherNotes, noEnd, oldPages, said } from './gather.js';
import { expandEmbeds, extractInlineTags, makeWikiUrl, parseFrontmatter, parseWikiTarget, stripObsidianComments } from './obsidian.js';
import { nice, open, tidy, tongue } from './txt.js';

/** Told by its name, or by headings with # and something else only Markdown has. */
export function isMarkdown(s, name = '') {
  if (/\.(?:md|markdown|mdown|mkd)$/i.test(name)) return true;
  const bit = s.slice(0, 60000);
  const heads = (bit.match(/^#{1,6} \S.*$/gm) || []).length;
  if (/\[\[[^\]]+\]\]|^>\s*\[![\w-]+\]|^\$\$|\\\(|\\\[|\\begin\{(?:equation|align|gather|multline|eqnarray|flalign|alignat)/m.test(bit)) return true;
  return heads > 1 && (/\]\((?:https?|#|\.)|\*\*\S|^```|^> |^---\n[\s\S]{0,2000}?\n---$|^\|.*\|$/m.test(bit) || heads > 3 || (!/^#(?![# ])/m.test(bit) && (bit.match(/^#{1,6} .*$/gm) || []).every((x) => x.length < 60) && heads < 0.1 * bit.split('\n').length));
}

const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', nbsp: '\u00a0', mdash: '—', ndash: '–', hellip: '…', copy: '©', apos: "'" };
const entity = (t) => t.replace(/&(?:#(\d+)|#x([\da-f]+)|(\w+));/gi, (m, d, x, n) => (d ? String.fromCodePoint(+d) : x ? String.fromCodePoint(parseInt(x, 16)) : NAMED[n] ?? m));
const decodeSafe = (u) => {
  try { return decodeURIComponent(u); } catch { return u; }
};
const capWord = (s) => (s ? s[0].toUpperCase() + s.slice(1) : '');

function parseStdImg(altRaw, urlRaw) {
  let alt = (altRaw || '').trim();
  let widthPx = 0;
  const wm = alt.match(/^(.*?)\|(\d+)(?:x\d+)?$/i);
  if (wm) {
    alt = wm[1].trim();
    widthPx = parseInt(wm[2], 10) || 0;
  } else if (/^\d+(?:x\d+)?$/i.test(alt)) {
    widthPx = parseInt(alt, 10) || 0;
    alt = '';
  }
  const target = decodeSafe(urlRaw.trim().replace(/^<|>$/g, '').split(/\s+["']/)[0]);
  return { target, alt, widthPx };
}

const safeUrl = (u) => {
  const s = String(u || '').trim().replace(/^<|>$/g, '');
  return /^(?:https?|mailto|obsidian):/i.test(s) ? s : '';
};

const resolveMdHref = (raw) => {
  const ext = safeUrl(raw);
  if (ext) return ext;
  const s = String(raw || '').trim().replace(/^<|>$/g, '');
  if (!s) return '';
  if (s.startsWith('#')) {
    return makeWikiUrl({ target: '', heading: decodeSafe(s.slice(1).trim()) });
  }
  if (!/^[a-z][a-z0-9+.-]*:/i.test(s)) {
    const hashIdx = s.indexOf('#');
    const pathPart = hashIdx >= 0 ? s.slice(0, hashIdx) : s;
    const fragPart = hashIdx >= 0 ? s.slice(hashIdx + 1) : '';
    if (/\.(?:md|markdown)$/i.test(pathPart)) {
      const target = decodeSafe(pathPart).replace(/^\.\//, '').replace(/\.(?:md|markdown)$/i, '').trim();
      const frag = decodeSafe(fragPart || '').trim();
      return makeWikiUrl({
        target,
        heading: frag.startsWith('^') ? '' : frag,
        blockId: frag.startsWith('^') ? frag.slice(1).trim() : '',
      });
    }
  }
  return '';
};

function trimBareUrl(raw) {
  let u = raw;
  let tail = '';
  while (u.length) {
    const ch = u[u.length - 1];
    if (/[.,;:!?'"`]/.test(ch)) {
      tail = ch + tail;
      u = u.slice(0, -1);
      continue;
    }
    if (ch === ')') {
      const opens = (u.match(/\(/g) || []).length;
      const closes = (u.match(/\)/g) || []).length;
      if (closes > opens) {
        tail = ch + tail;
        u = u.slice(0, -1);
        continue;
      }
    }
    break;
  }
  return [u, tail];
}

/** A line's marks as runs. */
function spans(src, notes, story) {
  const runs = [];
  const push = (t, s, extra = null, url = null) => {
    if (!t) return;
    const obj = { t: entity(t), s };
    if (url) obj.url = url;
    if (extra) Object.assign(obj, extra);
    runs.push(obj);
  };
  const go = (t, st, url = null) => {
    const re = new RegExp([
      /(?<ticks>`+)(?<code>[\s\S]*?)\k<ticks>(?!`)/.source,
      /\\\((?<plmath>[\s\S]+?)\\\)/.source,
      /\\\[(?<blmath>[\s\S]+?)\\\]/.source,
      /\$\$(?<dmath>[\s\S]+?)\$\$/.source,
      /\\(?<esc>[\\`*_{}[\]()#+.!|<>~=$%-])/.source,
      /(?<!\\)\$(?!\$)(?<imath>(?:[^$\\\n]|\\.)+?)(?<!\\)\$(?!\d)/.source,
      /!\[\[(?<wimg>[^\]]+)\]\]/.source,
      /!\[(?<ialt>[^\]]*)\]\((?<iurl>[^)]+)\)/.source,
      /\[\^(?<fn>[^\]\s]+)\]/.source,
      /\[\[(?<wiki>[^\]]+)\]\]/.source,
      /\[(?<ltxt>(?:[^[\]]|\[[^\]]*\])+)\](?:\((?<lurl><[^>\n]+>|[^()\s]*(?:\([^)]*\)[^()\s]*)?)(?:\s+["'][^)]*["'])?\)|\[[^\]]*\])/.source,
      /<(?<auto>(?:https?:\/\/|mailto:)[^>\s]+)>/.source,
      /(?<bareurl>https?:\/\/[^\s<>"'\]}，。；：、！？）】》」』]+)/.source,
      /(?<br><br\s*\/?>|\n)/.source,
      /<mark>(?<hmark>[\s\S]*?)<\/mark>/.source,
      /<(?:del|s)>(?<hdel>[\s\S]*?)<\/(?:del|s)>/.source,
      /<code>(?<hcode>[\s\S]*?)<\/code>/.source,
      /<\/?[a-z][^>]*>/.source,
      /==(?=\S)(?<mark>[\s\S]*?\S)==/.source,
      /\*\*\*(?=\S)(?<bi>(?:(?!\*\*\*)[\s\S])*?\S)\*\*\*(?!\*)/.source,
      /\*\*(?=\S)(?<bold>(?:(?!\*\*)[\s\S])*?\S)\*\*(?!\*)/.source,
      /(?<![\p{L}\p{N}_])__(?=\S)(?<ubold>(?:(?!__)[\s\S])*?\S)__(?![\p{L}\p{N}_])/.source,
      /(?<!\*)\*(?!\*)(?=\S)(?<ital>(?:\*\*[^*\n]+\*\*|[^*])*?\S)\*(?!\*)/.source,
      /(?<![\p{L}\p{N}_])_(?!_)(?=\S)(?<uital>(?:(?!_)[\s\S])*?\S)_(?![\p{L}\p{N}_])/.source,
      /~~(?=\S)(?<strike>[\s\S]*?\S)~~/.source,
    ].join('|'), 'giu');
    let at = 0;
    for (const m of t.matchAll(re)) {
      const g = m.groups;
      push(t.slice(at, m.index), st, null, url);
      at = m.index + m[0].length;
      if (g.esc !== undefined) push(g.esc, st, null, url);
      else if (g.code !== undefined) {
        const val = g.code.trim();
        if (notes.sections && /^\d{1,4}(?:\.\d{1,3})*\.?[a-f]?$/.test(val)) {
          runs.push({ t: val.replace(/^(\d+)\.([a-f])$/, '$1$2'), s: SUP | LNUM, sec: 1 }, { t: '\u2009', s: 0, sec: 1 });
        } else {
          push(g.code.replace(/\n/g, ' '), st | CODE, { raw: 1 }, url);
        }
      } else if (g.plmath !== undefined) {
        const tex = g.plmath.trim();
        if (tex) {
          runs.push({ math: tex, t: tex, raw: 1, ...(url && { url }) });
          if (story) story.hasMath = true;
        }
      } else if (g.blmath !== undefined) {
        const tex = g.blmath.trim();
        if (tex) {
          runs.push({ math: tex, display: 1, t: tex, raw: 1, ...(url && { url }) });
          if (story) story.hasMath = true;
        }
      } else if (g.dmath !== undefined) {
        const tex = g.dmath.trim();
        if (tex) {
          runs.push({ math: tex, display: 1, t: tex, raw: 1, ...(url && { url }) });
          if (story) story.hasMath = true;
        }
      } else if (g.imath !== undefined) {
        const inner = g.imath;
        const trimmed = inner.trim();
        const hasMathOp = /[\\^_{}=+\-*/<>|()[\]α-ωΑ-Ω]/.test(trimmed) || /^[a-zA-Z]$/.test(trimmed);
        const looksCurrency = /^\d[\d,.]*[,\s]+[a-zA-Z]/.test(trimmed) && !hasMathOp;
        const looseText = (/^\s/.test(inner) || /\s$/.test(inner)) && /\s/.test(trimmed) && !hasMathOp;
        if (!trimmed || looksCurrency || looseText) push(m[0], st, null, url);
        else {
          runs.push({ math: trimmed, t: trimmed, raw: 1, ...(url && { url }) });
          if (story) story.hasMath = true;
        }
      } else if (g.wimg !== undefined) {
        const p = parseWikiTarget(g.wimg);
        if (p.isImage) runs.push({ mdImg: { target: p.target, alt: p.alias, widthPx: p.widthPx }, t: '', raw: 1, ...(url && { url }) });
        else go(p.display, st | LINK, makeWikiUrl(p) || url);
      } else if (g.iurl !== undefined) {
        runs.push({ mdImg: parseStdImg(g.ialt, g.iurl), t: '', raw: 1, ...(url && { url }) });
      } else if (g.fn !== undefined) {
        if (notes.has('m' + g.fn)) runs.push({ n: 'm' + g.fn });
        else push(m[0], st, null, url);
      } else if (g.wiki !== undefined) {
        const p = parseWikiTarget(g.wiki);
        if (story && p.target && !story.links.includes(p.target)) story.links.push(p.target);
        go(p.display, st | LINK, makeWikiUrl(p) || url);
      } else if (g.ltxt !== undefined) {
        go(g.ltxt, st | LINK, resolveMdHref(g.lurl) || url);
      } else if (g.auto !== undefined) {
        const u = safeUrl(g.auto);
        push(g.auto.replace(/^mailto:/i, ''), st | LINK, { raw: 1, ...(u && { url: u }) });
      } else if (g.bareurl !== undefined) {
        const [clean, tail] = trimBareUrl(g.bareurl);
        const u = safeUrl(clean);
        if (u) push(clean, st | LINK, { raw: 1, url: u });
        else push(clean, st, null, url);
        if (tail) push(tail, st, null, url);
      } else if (g.br !== undefined) {
        runs.push({ br: 1 });
      } else if (g.hmark !== undefined) {
        go(g.hmark, st | MARK, url);
      } else if (g.hdel !== undefined) {
        go(g.hdel, st | STRIKE, url);
      } else if (g.hcode !== undefined) {
        push(g.hcode, st | CODE, { raw: 1 }, url);
      } else if (g.mark !== undefined) {
        go(g.mark, st | MARK, url);
      } else if (g.bi !== undefined) {
        go(g.bi, st | B | I, url);
      } else if (g.bold !== undefined) {
        go(g.bold, st | B, url);
      } else if (g.ubold !== undefined) {
        go(g.ubold, st | B, url);
      } else if (g.ital !== undefined) {
        go(g.ital, st ^ I, url);
      } else if (g.uital !== undefined) {
        go(g.uital, st ^ I, url);
      } else if (g.strike !== undefined) {
        go(g.strike, st | STRIKE, url);
      }
    }
    push(t.slice(at), st, null, url);
  };
  go(src, 0);
  return runs;
}

const ITEM = /^(\s*)([-*+]|\d{1,4}[.)])(\s+)(\S.*)$/;
const RULE = /^\s{0,3}(?:(?:\*\s*){3,}|(?:-\s*){3,}|(?:_\s*){3,})$/;
const HEAD = /^\s{0,3}(#{1,6})\s+(.*?)(?:\s+#+)?\s*$/;
const FENCE = /^\s{0,3}(```+|~~~+)(.*)$/;
const CALLOUT_HEAD = /^\[!([\w-]+)\]([+-])?(?:\s+(.*))?$/;

export function readMd(raw, name, story, opts = {}) {
  const { data: fm, body: fmBody } = parseFrontmatter(raw);
  story.title ||= opts.title || fm.title || '';
  story.subtitle ||= fm.subtitle || '';
  story.author ||= opts.author || fm.author || '';
  story.year ||= fm.year || 0;
  story.publisher ||= fm.publisher || '';
  story.tags ||= [];
  story.aliases ||= [];
  story.links ||= [];
  for (const t of fm.tags || []) if (!story.tags.includes(t)) story.tags.push(t);
  for (const a of fm.aliases || []) if (!story.aliases.includes(a)) story.aliases.push(a);
  if (opts.tags) for (const t of opts.tags) if (!story.tags.includes(t)) story.tags.push(t);
  story.coverPath ||= opts.coverPath || fm.coverPath || '';
  story.preferStyle ||= opts.preferStyle || fm.preferStyle || '';
  story.folioBook = !!(opts.folioBook ?? fm.folioBook);
  story.compiled = !!opts.compiled;
  if (fm.translator) story.others.push(fm.translator);
  if (fm.editor) story.others.push(fm.editor);

  let s = fmBody.replace(/<!--[\s\S]*?-->/g, '');
  s = stripObsidianComments(s);
  if (opts.resolveNote) s = expandEmbeds(s, { fromPath: opts.fromPath || '', resolveNote: opts.resolveNote });
  for (const tg of extractInlineTags(s)) if (!story.tags.includes(tg)) story.tags.push(tg);

  const t = tongue(s.replace(/https?:\S+/g, ''));
  Object.assign(story, { lang: t.lang, greek: t.greek, han: !!t.han });

  // notes: [^1]: their text, and what is set in under it
  const lines = s.split('\n').map((l) => l.replace(/\t/g, (m, i) => (i < 12 && /^\s*\S+$/.test(l.slice(0, i)) ? '\t' : '    ')));
  const notes = new Map();
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(/^\s{0,3}\[\^([^\]\s]+)\]:\s*(.*)$/);
    if (!m) continue;
    const text = [m[2]];
    let k = i + 1;
    while (k < lines.length && (/^(?: {2,}|\t)\S/.test(lines[k]) || (!lines[k].trim() && /^(?: {2,}|\t)\S/.test(lines[k + 1] || '')))) text.push(lines[k++].trim());
    notes.set('m' + m[1], text);
    lines.splice(i, k - i);
    i--;
  }
  // (`12.a`, again and again: the sections of an edition)
  notes.sections = !story.compiled && (s.match(/`\d{1,4}(?:\.\d{1,3})*\.?[a-f]?`/g) || []).length > 8;
  const say = (x) => {
    const runs = spans(x, notes, story);
    return runs.map((r) => (r.t && !r.raw ? { ...r, t: tidy(r.t.replace(/\n/g, ' '), t.lang) } : r));
  };
  for (const [k, v] of notes) story.notes.set(k, v.join('\n').split(/\n\n+/).filter((x) => x.trim()).map((x) => ({ k: 'p', runs: say(x.replace(/\n/g, ' ')) })));

  const { blocks } = story;
  let calloutSeq = 0;
  /** Lines to blocks; more: what all of them have (a quotation or callout). */
  const read = (ls, more = {}) => {
    let i = 0;
    let gap = 0;
    while (i < ls.length) {
      const l = ls[i];
      if (!l.trim()) {
        i++;
        gap++;
        continue;
      }
      // fenced code block (or mermaid diagram)
      const f = l.match(FENCE);
      if (f) {
        const fenceChar = f[1][0];
        const fenceLen = f[1].length;
        const lang = (f[2] || '').trim().split(/\s+/)[0] || '';
        let e = i + 1;
        const closeRe = new RegExp(`^\\s{0,3}${fenceChar}{${fenceLen},}\\s*$`);
        while (e < ls.length && !closeRe.test(ls[e])) e++;
        const bodyLines = ls.slice(i + 1, e);
        if (lang.toLowerCase() === 'mermaid') {
          blocks.push({ k: 'mermaid', code: bodyLines.join('\n').trim() });
        } else {
          blocks.push({ k: 'code', lang, lines: bodyLines });
        }
        i = e + 1;
        gap = 0;
        continue;
      }
      // display math: $$ ... $$ (single-line, or multi-line including content on opening/closing lines)
      const dmSingle = l.match(/^\s*\$\$(.+?)\$\$\s*$/);
      if (dmSingle && dmSingle[1].trim()) {
        blocks.push({ k: 'math', tex: dmSingle[1].trim(), ...more });
        story.hasMath = true;
        i++;
        gap = 0;
        continue;
      }
      const dmOpen = l.match(/^\s*\$\$(.*)$/);
      if (dmOpen) {
        const firstPart = dmOpen[1];
        const parts = firstPart.trim() ? [firstPart] : [];
        let e = i + 1;
        let tail = '';
        let closed = false;
        while (e < ls.length) {
          const ci = ls[e].indexOf('$$');
          if (ci >= 0) {
            const before = ls[e].slice(0, ci);
            if (before.trim()) parts.push(before);
            tail = ls[e].slice(ci + 2).trim();
            closed = true;
            break;
          }
          parts.push(ls[e]);
          e++;
        }
        if (closed) {
          const tex = parts.join('\n').trim();
          if (tex) {
            blocks.push({ k: 'math', tex, ...more });
            story.hasMath = true;
          }
          if (tail) blocks.push({ k: 'p', ...more, runs: say(tail) });
          i = e + 1;
          gap = 0;
          continue;
        }
      }
      // display math: \[ ... \] (single-line or multi-line)
      const brSingle = l.match(/^\s*\\\[(.+?)\\\]\s*$/);
      if (brSingle && brSingle[1].trim()) {
        blocks.push({ k: 'math', tex: brSingle[1].trim(), ...more });
        story.hasMath = true;
        i++;
        gap = 0;
        continue;
      }
      const brOpen = l.match(/^\s*\\\[(.*)$/);
      if (brOpen) {
        const parts = brOpen[1].trim() ? [brOpen[1]] : [];
        let e = i + 1;
        let tail = '';
        let closed = false;
        while (e < ls.length) {
          const ci = ls[e].indexOf('\\]');
          if (ci >= 0) {
            const before = ls[e].slice(0, ci);
            if (before.trim()) parts.push(before);
            tail = ls[e].slice(ci + 2).trim();
            closed = true;
            break;
          }
          parts.push(ls[e]);
          e++;
        }
        if (closed) {
          const tex = parts.join('\n').trim();
          if (tex) {
            blocks.push({ k: 'math', tex, ...more });
            story.hasMath = true;
          }
          if (tail) blocks.push({ k: 'p', ...more, runs: say(tail) });
          i = e + 1;
          gap = 0;
          continue;
        }
      }
      // raw top-level LaTeX math environment (\begin{equation}...\end{equation}, align, gather, ...)
      const envOpen = l.match(/^\s*\\begin\{(equation|align|gather|multline|eqnarray|flalign|alignat)(\*?)\}/);
      if (envOpen) {
        const endRe = new RegExp(`\\\\end\\{${envOpen[1]}${envOpen[2] ? '\\*' : ''}\\}`);
        const parts = [l];
        let e = i;
        while (e < ls.length && !endRe.test(ls[e])) {
          e++;
          if (e < ls.length) parts.push(ls[e]);
        }
        blocks.push({ k: 'math', tex: parts.join('\n').trim(), ...more });
        story.hasMath = true;
        i = e + 1;
        gap = 0;
        continue;
      }
      // standalone Obsidian wikilink or standard image block
      const wImgLine = l.trim().match(/^!\[\[([^\]]+)\]\]$/);
      if (wImgLine) {
        const p = parseWikiTarget(wImgLine[1]);
        if (p.isImage) {
          blocks.push({ k: 'md-img', target: p.target, alt: p.alias, widthPx: p.widthPx, ...more });
          i++;
          gap = 0;
          continue;
        }
      }
      const sImgLine = l.trim().match(/^!\[([^\]]*)\]\(([^)\s]+)(?:\s+["'][^"']*["'])?\)$/);
      if (sImgLine) {
        blocks.push({ k: 'md-img', ...parseStdImg(sImgLine[1], sImgLine[2]), ...more });
        i++;
        gap = 0;
        continue;
      }
      const h = l.match(HEAD) || (ls[i + 1] && /^\s{0,3}(?:=+|-+)\s*$/.test(ls[i + 1]) && !ITEM.test(l) && !/^\s*[>|]/.test(l) && [0, ls[i + 1].includes('=') ? '#' : '##', l.trim()]);
      if (h) {
        if (h[2].trim()) blocks.push({ k: 'h', lvl0: 1, level: h[1].length, runs: say(h[2].trim()).map((r) => (r.t ? { ...r, s: (r.s || 0) & (I | CODE) } : r)) });
        i += l.match(HEAD) ? 1 : 2;
        gap = 0;
        continue;
      }
      if (RULE.test(l)) {
        if (blocks.length && blocks[blocks.length - 1].k !== 'hr') blocks.push({ k: 'hr' });
        i++;
        continue;
      }
      if (/^\s{0,3}>/.test(l)) {
        const q = [];
        while (i < ls.length && (/^\s{0,3}>/.test(ls[i]) || (ls[i].trim() && q.length && q[q.length - 1].trim()))) q.push(ls[i++].replace(/^\s{0,3}> ?/, ''));
        const cm = q[0] && q[0].match(CALLOUT_HEAD);
        if (cm) {
          const calloutType = cm[1].toLowerCase();
          const calloutId = 'co' + ++calloutSeq;
          const titleText = (cm[3] || '').trim() || capWord(calloutType);
          blocks.push({ k: 'p', cls: 'callout-title', calloutId, calloutType, runs: say(titleText) });
          const rest = q.slice(1);
          if (rest.some((line) => line.trim())) read(rest, { cls: 'callout', calloutId, calloutType });
        } else {
          read(q, { cls: 'quote' });
        }
        gap = 0;
        continue;
      }
      // a table: its second line is all dashes
      if (l.includes('|') && ls[i + 1] && /^\s*\|?\s*:?-{2,}:?\s*(?:\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(ls[i + 1]) && ls[i + 1].includes('-')) {
        const cells = (x) => x.trim().replace(/^\||(?<!\\)\|$/g, '').split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, '|'));
        const rows = [cells(l).map((c) => ({ runs: c ? say(c) : [], head: true }))];
        i += 2;
        while (i < ls.length && ls[i].includes('|') && ls[i].trim()) rows.push(cells(ls[i++]).map((c) => ({ runs: c ? say(c) : [] })));
        blocks.push({ k: 'table', rows });
        gap = 0;
        continue;
      }
      const it = l.match(ITEM);
      if (it) {
        // a list, what is set in under its items with them
        const base = it[1].length;
        while (i < ls.length) {
          const m = ls[i].match(ITEM);
          if (!m) {
            if (!ls[i].trim() && ITEM.test(ls[i + 1] || '')) i++;
            else break;
            continue;
          }
          const text = [m[4]];
          let k = i + 1;
          while (k < ls.length && ls[k].trim() && !ITEM.test(ls[k]) && !HEAD.test(ls[k]) && !FENCE.test(ls[k]) && !/^\s*(?:\$\$|\\\[|\\begin\{(?:equation|align|gather|multline|eqnarray|flalign|alignat)\*?\})/.test(ls[k])) text.push(ls[k++].trim());
          const box = text[0].match(/^\[([ xX\-])\]\s+(.*)$/);
          let task = null;
          if (box) {
            task = box[1] === ' ' ? 'todo' : box[1] === '-' ? 'cancel' : 'done';
            text[0] = box[2];
          }
          const prefix = task ? [] : [{ t: /\d/.test(m[2]) ? m[2].replace(')', '.') + ' ' : '— ', s: 0 }];
          blocks.push({
            k: 'p',
            cls: 'item',
            ...(more.calloutId && { calloutId: more.calloutId, calloutType: more.calloutType }),
            ...(task && { task }),
            in: Math.min(3, Math.round(Math.max(0, m[1].length - base) / 2)),
            runs: [...prefix, ...say(text.join(' '))],
          });
          i = k;
        }
        gap = 0;
        continue;
      }
      // a paragraph; two spaces at a line's end: the line ends there
      const text = [];
      while (i < ls.length && ls[i].trim() && !(text.length && (HEAD.test(ls[i]) || FENCE.test(ls[i]) || RULE.test(ls[i]) || /^\s{0,3}>/.test(ls[i]) || ITEM.test(ls[i]) || /^\s*\$\$/.test(ls[i]) || /^\s*\\\[/.test(ls[i]) || /^\s*\\begin\{(?:equation|align|gather|multline|eqnarray|flalign|alignat)\*?\}/.test(ls[i]) || (ls[i + 1] && /^\s{0,3}=+\s*$/.test(ls[i + 1]))))) text.push(ls[i++]);
      const hard = text.map((x) => /(?: {2,}|\\)$/.test(x));
      if (text.length > 1 && hard.slice(0, -1).every(Boolean)) {
        text.forEach((x, n) => blocks.push({ k: 'p', cls: 'verse', ...(more.calloutId && { calloutId: more.calloutId, calloutType: more.calloutType }), in: 0, gap: !n && blocks[blocks.length - 1]?.cls === 'verse', runs: say(x.replace(/\\$/, '').trim()) }));
        gap = 0;
        continue;
      }
      let one = '';
      text.forEach((x, n) => (one += (n ? (hard[n - 1] ? '\n' : ' ') : '') + x.replace(/\\$/, '').trim()));
      const runs = say(one);
      if (runs.some((r) => r.mdImg) && runs.every((r) => r.mdImg || (r.t !== undefined && !r.t.trim()))) {
        for (const r of runs) if (r.mdImg) blocks.push({ k: 'md-img', ...r.mdImg, ...more });
      } else if (runs.length === 1 && runs[0].math && runs[0].display) {
        blocks.push({ k: 'math', tex: runs[0].math, ...more });
      } else {
        blocks.push({ k: 'p', ...more, raw: text.length === 1 ? text[0] : undefined, gap: gap > 2 && blocks.length > 0, runs });
      }
      gap = 0;
    }
  };
  read(lines);
  tidied(story, name);
  gatherNotes(story);
  oldPages(story);
  noEnd(story);
  open(story);
  for (const b of story.blocks) delete b.raw;
  return story;
}

/** What only the file needs is dropped, what counts lines and sections becomes a count, headings get their rank. */
function tidied(story, name) {
  let { blocks } = story;
  const flat = (x) => x.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  // its title over it all (skipped for compiled multi-note books where every H1 is a chapter)
  if (!story.compiled) {
    const h1 = blocks.findIndex((b) => b.k === 'h');
    if (h1 >= 0 && h1 < 3 && blocks[h1].level === 1 && (!story.title || flat(said(blocks[h1])) === flat(story.title) || blocks.filter((b) => b.k === 'h' && b.level === 1).length === 1)) {
      story.title ||= said(blocks[h1]).trim();
      if (flat(said(blocks[h1])) === flat(story.title)) {
        blocks.splice(h1, 1);
        const sub = blocks[h1];
        if (sub?.k === 'p' && sub.runs.length && sub.runs.every((r) => r.s & I) && said(sub).length < 90) {
          if (!story.subtitle || flat(said(sub)) === flat(story.subtitle)) story.subtitle = said(sub).trim();
          blocks.splice(h1, 1);
        }
      }
    }
  }
  story.title ||= nice(name.replace(/\.[^.]+$/, '').replace(/[_]+/g, ' ').trim()) || 'Untitled';
  // “**Author:** …” and the like, before the text begins
  for (let i = 0; i < Math.min(8, blocks.length); i++) {
    const b = blocks[i];
    if (b.k !== 'p' || b.calloutId || b.task) continue;
    const m = said(b).match(/^([\p{L}_ ]{2,24}):\s*(.*)$/u);
    if (!m || !(b.runs[0]?.s & B)) continue;
    if (/^author|autor$/i.test(m[1])) story.author ||= m[2].trim();
    else if (/^translat|^edit/i.test(m[1])) story.others.push(m[2].trim());
    else if (!/_|^(?:source|url|link|date|year|language|licen[cs]e|isbn|doi)$/i.test(m[1])) continue;
    blocks.splice(i--, 1);
  }
  const first = blocks.findIndex((b) => b.k === 'h');
  if (first >= 0 && first < 3 && !story.compiled && /^(?:text|the text|texte|testo|κείμενον?)$/i.test(said(blocks[first]).trim())) blocks.splice(first, 1);
  // who may use it, at its end
  if (!story.compiled) {
    const lic = blocks.findIndex((b, i) => b.k === 'h' && i > blocks.length * 0.6 && /^(?:licen[cs]es?|copyright|rights|provenance|licen[cs]es? and \p{L}+)$/iu.test(said(b).trim()));
    if (lic >= 0 && !blocks.slice(lic + 1).some((b) => b.k === 'h' && b.level <= blocks[lic].level)) {
      const rest = blocks.slice(lic + 1).filter((b) => b.k === 'p').map((b) => said(b).trim());
      if (rest.join('').length < 1500) {
        story.rights.push(...rest);
        blocks = blocks.slice(0, lic);
      }
    }
  }
  // `12.a` by itself: a section of the text begins; “5⇥verse”: its count
  const out = [];
  let sec = '';
  const counted = blocks.filter((b) => b.raw && /^\s*\d{1,5}[a-z]?\t\S/.test(b.raw)).length;
  const verse = counted > 5 && blocks.filter((b) => b.raw && /^\s*\d{1,5}[a-z]?\t\S.{0,85}$/.test(b.raw)).length > 0.8 * counted;
  const names = new Map();
  const who = (b) => (b.runs?.[0]?.s & B && b.runs.length > 1 ? b.runs[0].t.trim().replace(/[.:]$/, '') : '');
  for (const b of blocks) if (b.k === 'p' && !b.calloutId && !b.task) {
    const r = b.runs.filter((q) => q.t && !/^\d{1,5}[a-z]?\s*$/.test(q.t));
    const w = who({ runs: r });
    if (w && w.length < 34) names.set(w, (names.get(w) || 0) + 1);
  }
  const talk = [...names.values()].filter((n) => n > 3).length > 1;
  for (const b of blocks) {
    const mark = !story.compiled && b.raw && b.raw.match(/^\s*`([^`]{1,14})`\s*$/);
    if (mark) {
      sec = mark[1];
      continue;
    }
    const no = b.raw && b.raw.match(/^\s*(\d{1,5}[a-z]?)\t(?=\S)/);
    if (no) {
      // (its number is the first run's beginning)
      let n = no[1].length;
      b.runs = b.runs.flatMap((r) => {
        if (!r.t || n < 0) return [r];
        const cut = r.t.replace(/^\s*/, '');
        if (n > 0 && cut.startsWith(no[1])) {
          n = -1;
          const rest = cut.slice(no[1].length).trimStart();
          return rest ? [{ ...r, t: rest }] : [];
        }
        return [r];
      });
      if (b.runs[0]?.t) b.runs[0].t = b.runs[0].t.trimStart();
      if (verse) {
        b.cls = 'verse';
        b.in = 0;
        if (+no[1] % 5 === 0) b.no = no[1];
      } else sec = no[1];
    }
    if (b.k === 'p' && !b.calloutId && !b.task && talk && who(b) && names.get(who(b)) > 1) {
      const w = who(b);
      if (b.cls === 'verse') {
        out.push({ k: 'h', speaker: 1, lvl: 1, open: false, runs: [{ t: w, s: 0 }] });
        b.runs = b.runs.slice(1);
        if (b.runs[0]?.t) b.runs[0].t = b.runs[0].t.trimStart();
      } else {
        b.runs[0] = { ...b.runs[0], t: w + '.' };
        if (b.runs[1]?.t) b.runs[1] = { ...b.runs[1], t: ' ' + b.runs[1].t.trimStart() };
      }
    }
    if (sec && b.k === 'p' && b.runs.length) {
      if (b.cls === 'verse') (b.no ||= sec), (b.gap = !!out.length && out[out.length - 1].cls === 'verse');
      else b.runs.unshift({ t: sec.replace(/^(\d+)\.([a-e])$/, '$1$2'), s: SUP | LNUM, sec: 1 }, { t: '\u2009', s: 0, sec: 1 });
      sec = '';
    }
    out.push(b);
  }
  // ranks: 0 the highest there is
  const ranks = [...new Set(out.filter((b) => b.k === 'h' && !b.speaker).map((b) => b.level))].sort((a, b) => a - b);
  let prev = null;
  for (const b of out) {
    if (b.k === 'h' && !b.speaker) {
      b.depth = Math.min(3, ranks.indexOf(b.level));
      b.join = !!prev && prev.k === 'h' && !prev.speaker && prev.depth < b.depth;
      b.open = b.depth < 2 && !b.join;
      b.lvl = b.open || b.join ? 0 : Math.max(1, b.depth);
    }
    prev = b;
  }
  story.blocks = out;
}
