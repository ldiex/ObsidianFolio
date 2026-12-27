// Obsidian Flavored Markdown (OFM) helpers: YAML frontmatter, comments, tags, wikilinks, transclusions, MOC links.
// Pure JS module — safe in Web Workers, browsers, and Node.js.

export const IMAGE_EXT = /\.(?:png|jpe?g|webp|gif|svg|bmp|avif)$/i;

/** Split YAML frontmatter from Markdown body: { data, body }. */
export function parseFrontmatter(raw) {
  const m = raw.match(/^\s*---[ \t]*\n([\s\S]*?)\n(?:---|\.\.\.)[ \t]*(?:\n|$)/);
  if (!m || !/^[\w-]+(?:\s[\w-]+)*\s*:/m.test(m[1])) return { raw: {}, data: {}, body: raw };
  const map = {};
  const lines = m[1].split('\n');
  let key = '';
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (!l.trim() || /^\s*#/.test(l)) continue;
    const q = l.match(/^([\w -]+?)\s*:\s*(.*)$/);
    if (q) {
      key = q[1].trim().toLowerCase();
      const val = q[2].trim();
      if (val.startsWith('[') && val.endsWith(']')) {
        const inner = val.slice(1, -1).trim();
        map[key] = inner
          ? inner.split(',').map((x) => unquote(x.trim())).filter(Boolean)
          : [];
      } else if (val === '' || /^[|>][+-]?$/.test(val)) {
        map[key] = val.startsWith('|') || val.startsWith('>') ? '' : [];
      } else {
        map[key] = unquote(val);
      }
    } else if (key && /^\s*-\s+(.*)$/.test(l)) {
      const item = unquote(l.replace(/^\s*-\s+/, '').trim());
      if (!Array.isArray(map[key])) map[key] = map[key] ? [String(map[key])] : [];
      if (item) map[key].push(item);
    } else if (key && /^\s+\S/.test(l)) {
      const prev = Array.isArray(map[key]) ? map[key].join(' ') : String(map[key] || '');
      map[key] = `${prev} ${l.trim()}`.trim();
    }
  }
  const str = (...ks) => {
    for (const k of ks) {
      const v = map[k];
      if (Array.isArray(v)) {
        if (v.length) return v.join(', ');
      } else if (v !== undefined && v !== '') return String(v);
    }
    return '';
  };
  const arr = (...ks) => {
    const out = [];
    for (const k of ks) {
      const v = map[k];
      if (Array.isArray(v)) out.push(...v);
      else if (typeof v === 'string' && v.trim()) out.push(...v.split(/[,\s]+/).filter(Boolean));
    }
    return out;
  };
  const rawCover = str('cover', 'banner', 'image', 'thumbnail');
  const coverMatch = rawCover.match(/^\[\[([^\]|#]+)(?:[|#][^\]]*)?\]\]$/);
  const coverPath = (coverMatch ? coverMatch[1] : rawCover).trim();
  const tags = [...new Set(arr('tags', 'tag').map((t) => String(t).replace(/^#+/, '').trim()).filter(Boolean))];
  const aliases = [...new Set(
    (() => {
      const v = map.aliases ?? map.alias;
      if (Array.isArray(v)) return v.map((x) => String(x).trim()).filter(Boolean);
      if (typeof v === 'string' && v.trim()) return v.split(',').map((x) => x.trim()).filter(Boolean);
      return [];
    })(),
  )];
  const yearStr = str('year', 'date', 'published', 'created', 'updated');
  const boolVal = (v) => {
    if (typeof v === 'boolean') return v;
    const s = String(v || '').toLowerCase();
    return s === 'true' || s === 'yes' || s === '1';
  };
  const orderRaw = map.order ?? map['folio-order'];
  const orderNum = orderRaw !== undefined && orderRaw !== '' && !Array.isArray(orderRaw) ? Number(orderRaw) : NaN;
  const data = {
    title: str('title'),
    subtitle: str('subtitle', 'title_greek', 'title_original', 'original_title'),
    author: str('author', 'authors', 'creator'),
    year: +(yearStr.match(/\d{4}/) || [0])[0],
    publisher: str('publisher'),
    translator: str('translator'),
    editor: str('editor'),
    tags,
    aliases,
    coverPath,
    preferStyle: str('folio-style', 'foliostyle', 'style').toLowerCase(),
    folioBook: boolVal(map['folio-book'] ?? map.foliobook),
    order: Number.isFinite(orderNum) ? orderNum : null,
  };
  return { raw: map, data, body: raw.slice(m[0].length) };
}

function unquote(s) {
  const m = String(s).match(/^(['"])(.*)\1$/);
  return m ? m[2] : s;
}

/** Run `fn` over non-code segments of Markdown (fenced code blocks & inline backticks untouched). */
function mapOutsideCode(src, fn) {
  const lines = src.split('\n');
  const out = [];
  let fence = null;
  let buf = [];
  const flush = () => {
    if (!buf.length) return;
    out.push(fn(buf.join('\n')));
    buf = [];
  };
  for (const line of lines) {
    const fm = line.match(/^\s{0,3}(```+|~~~+)/);
    if (!fence && fm) {
      flush();
      fence = fm[1][0].repeat(fm[1].length);
      out.push(line);
    } else if (fence && line.trim().startsWith(fence.slice(0, 3))) {
      fence = null;
      out.push(line);
    } else if (fence) {
      out.push(line);
    } else {
      buf.push(line);
    }
  }
  flush();
  return out.join('\n');
}

/** Strip Obsidian %%...%% comments outside fenced code blocks and inline code. */
export function stripObsidianComments(src) {
  return mapOutsideCode(src, (chunk) => {
    let res = '';
    let i = 0;
    while (i < chunk.length) {
      if (chunk[i] === '`') {
        let j = i;
        while (chunk[j] === '`') j++;
        const ticks = chunk.slice(i, j);
        const close = chunk.indexOf(ticks, j);
        if (close >= 0) {
          res += chunk.slice(i, close + ticks.length);
          i = close + ticks.length;
          continue;
        }
      }
      if (chunk[i] === '%' && chunk[i + 1] === '%' && chunk[i - 1] !== '\\') {
        const close = chunk.indexOf('%%', i + 2);
        if (close >= 0) {
          i = close + 2;
          continue;
        }
        break;
      }
      res += chunk[i++];
    }
    return res;
  });
}

/** Extract inline #tag / #nested/tag outside code blocks, inline code, URLs, and heading prefixes. */
export function extractInlineTags(src) {
  const tags = new Set();
  mapOutsideCode(src, (chunk) => {
    // remove inline code spans and URLs before scanning tags
    const clean = chunk
      .replace(/(`+)[\s\S]*?\1/g, ' ')
      .replace(/https?:\/\/\S+/g, ' ')
      .replace(/^\s{0,3}#{1,6}\s+.*$/gm, (h) => h.replace(/^\s{0,3}#{1,6}\s+/, ' '));
    const re = /(?:^|[\s,;(])#([\p{L}_][\p{L}\p{N}_/-]*)/gu;
    for (const m of clean.matchAll(re)) {
      if (/^\d+$/.test(m[1])) continue;
      tags.add(m[1]);
    }
    return chunk;
  });
  return [...tags];
}

/** Parse wikilink inner text: "Target#Heading^block|Alias or width". */
export function parseWikiTarget(inner) {
  const raw = String(inner || '').trim();
  const pipeIdx = raw.indexOf('|');
  const left = (pipeIdx >= 0 ? raw.slice(0, pipeIdx) : raw).trim();
  const right = pipeIdx >= 0 ? raw.slice(pipeIdx + 1).trim() : '';
  let target = left;
  let heading = '';
  let blockId = '';
  const hashIdx = left.indexOf('#');
  if (hashIdx >= 0) {
    target = left.slice(0, hashIdx).trim();
    const frag = left.slice(hashIdx + 1).trim();
    if (frag.startsWith('^')) blockId = frag.slice(1).trim();
    else heading = frag;
  }
  const baseName = target.split('/').pop() || target;
  const isImage = IMAGE_EXT.test(baseName);
  let widthPx = 0;
  let alias = '';
  if (right) {
    if (isImage && /^\d+(?:x\d+)?$/i.test(right)) {
      widthPx = parseInt(right, 10) || 0;
    } else if (isImage && /^(.+?)\|(\d+)(?:x\d+)?$/i.test(right)) {
      const wm = right.match(/^(.+?)\|(\d+)(?:x\d+)?$/i);
      alias = wm[1].trim();
      widthPx = parseInt(wm[2], 10) || 0;
    } else {
      alias = right;
    }
  }
  const display = alias || (heading ? (target ? `${baseName} › ${heading}` : heading) : baseName);
  return { target, heading, blockId, alias, display, isImage, widthPx };
}

/** Extract the section under a specific Markdown heading (up to next heading of equal or higher rank). */
export function extractHeadingSection(md, headingName) {
  const want = String(headingName || '').trim().toLowerCase().replace(/\s+/g, ' ');
  if (!want) return md;
  const lines = md.split('\n');
  let start = -1;
  let level = 0;
  let fence = null;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const fm = line.match(/^\s{0,3}(```+|~~~+)/);
    if (!fence && fm) { fence = fm[1].slice(0, 3); continue; }
    if (fence && line.trim().startsWith(fence)) { fence = null; continue; }
    if (fence) continue;
    const hm = line.match(/^\s{0,3}(#{1,6})\s+(.*?)(?:\s+#+)?\s*$/);
    if (!hm) continue;
    const title = hm[2].trim().toLowerCase().replace(/\s+/g, ' ');
    if (start < 0) {
      if (title === want) {
        start = i;
        level = hm[1].length;
      }
    } else if (hm[1].length <= level) {
      return lines.slice(start, i).join('\n').trim();
    }
  }
  return start >= 0 ? lines.slice(start).join('\n').trim() : '';
}

/** Shift Markdown ATX headings down by `delta` levels (capped at h6), skipping fenced code blocks. */
export function shiftHeadings(md, delta = 1) {
  if (!delta) return md;
  const lines = md.split('\n');
  let fence = null;
  return lines.map((line) => {
    const fm = line.match(/^\s{0,3}(```+|~~~+)/);
    if (!fence && fm) { fence = fm[1].slice(0, 3); return line; }
    if (fence && line.trim().startsWith(fence)) { fence = null; return line; }
    if (fence) return line;
    const hm = line.match(/^(\s{0,3})(#{1,6})(\s+.*)$/);
    if (!hm) return line;
    const n = Math.min(6, Math.max(1, hm[2].length + delta));
    return hm[1] + '#'.repeat(n) + hm[3];
  }).join('\n');
}

/**
 * Expand non-image ![[Note]] / ![[Note#Heading]] transclusions recursively (max depth 4, cycle-guarded).
 * Skips fenced code blocks and inline code. Leaves image embeds untouched.
 */
export function expandEmbeds(md, { fromPath = '', resolveNote = null, depth = 0, visited = new Set() } = {}) {
  if (!resolveNote || depth >= 4) return md;
  const nextVisited = new Set(visited);
  if (fromPath) nextVisited.add(fromPath.toLowerCase());
  return mapOutsideCode(md, (chunk) => {
    // avoid expanding inside inline backticks
    const tokens = chunk.split(/(`+[\s\S]*?`+)/g);
    for (let i = 0; i < tokens.length; i += 2) {
      tokens[i] = tokens[i].replace(/!\[\[([^\]]+)\]\]/g, (full, inner) => {
        const parsed = parseWikiTarget(inner);
        if (parsed.isImage) return full;
        if (!parsed.target) {
          // self-heading embed ![[#Heading]]
          if (!parsed.heading || !fromPath) return full;
          return `[Embedded section: ${parsed.heading}]`;
        }
        const hit = resolveNote(parsed.target, fromPath);
        if (!hit || hit.text == null) return `*[Missing note: ${parsed.display}]*`;
        const normKey = (hit.relPath || parsed.target).toLowerCase();
        if (nextVisited.has(normKey)) return `*[Circular embed: ${parsed.display}]*`;
        let body = parseFrontmatter(hit.text).body;
        body = stripObsidianComments(body);
        if (parsed.heading) {
          const sec = extractHeadingSection(body, parsed.heading);
          if (!sec) return `*[Missing heading: ${parsed.display}]*`;
          body = sec;
        }
        const expanded = expandEmbeds(body, {
          fromPath: hit.relPath || fromPath,
          resolveNote,
          depth: depth + 1,
          visited: nextVisited,
        });
        return '\n\n' + shiftHeadings(expanded.trim(), 1) + '\n\n';
      });
    }
    return tokens.join('');
  });
}

/** Extract ordered unique note targets linked from a MOC note (excluding images and self-links). */
export function extractMocLinks(md, selfStem = '') {
  const seen = new Set();
  const links = [];
  const selfLow = selfStem.toLowerCase();
  const body = stripObsidianComments(parseFrontmatter(md).body);
  mapOutsideCode(body, (chunk) => {
    const clean = chunk.replace(/(`+)[\s\S]*?\1/g, ' ');
    for (const m of clean.matchAll(/!?\[\[([^\]]+)\]\]/g)) {
      const p = parseWikiTarget(m[1]);
      if (p.isImage || !p.target) continue;
      const key = p.target.toLowerCase();
      if (selfLow && (key === selfLow || key.endsWith('/' + selfLow))) continue;
      if (seen.has(key)) continue;
      seen.add(key);
      links.push({ target: p.target, heading: p.heading, alias: p.alias });
    }
    return chunk;
  });
  return links;
}

/** Collect all image references (![[img.png]] and ![alt](path.png)) in Markdown text outside code blocks. */
export function extractImageRefs(md) {
  const refs = new Set();
  const body = stripObsidianComments(md);
  mapOutsideCode(body, (chunk) => {
    const clean = chunk.replace(/(`+)[\s\S]*?\1/g, ' ');
    for (const m of clean.matchAll(/!\[\[([^\]]+)\]\]/g)) {
      const p = parseWikiTarget(m[1]);
      if (p.isImage && p.target) refs.add(p.target);
    }
    for (const m of clean.matchAll(/!\[[^\]]*\]\(([^)\s]+)(?:\s+["'][^"']*["'])?\)/g)) {
      const url = m[1].trim().replace(/^<|>$/g, '');
      if (url && !/^https?:|^data:/i.test(url)) refs.add(decodeSafe(url));
    }
    return chunk;
  });
  return [...refs];
}

function decodeSafe(s) {
  try { return decodeURIComponent(s); } catch { return s; }
}

/** Build an internal Folio wikilink URI (`folio-wiki:...`). */
export function makeWikiUrl({ target = '', heading = '', blockId = '' } = {}) {
  const t = String(target || '').trim();
  const h = String(heading || '').trim();
  const b = String(blockId || '').trim();
  if (!t && !h && !b) return '';
  const frag = h ? `#${encodeURIComponent(h)}` : b ? `#^${encodeURIComponent(b)}` : '';
  return `folio-wiki:${encodeURIComponent(t)}${frag}`;
}

/** Parse a `folio-wiki:` URI back into `{ target, heading, blockId }`. */
export function parseWikiUrl(url) {
  const s = String(url || '').trim();
  if (!/^folio-wiki:/i.test(s)) return null;
  const rest = s.slice('folio-wiki:'.length);
  const hashIdx = rest.indexOf('#');
  const target = decodeSafe(hashIdx >= 0 ? rest.slice(0, hashIdx) : rest).trim();
  const frag = hashIdx >= 0 ? decodeSafe(rest.slice(hashIdx + 1)).trim() : '';
  if (frag.startsWith('^')) return { target, heading: '', blockId: frag.slice(1).trim() };
  return { target, heading: frag, blockId: '' };
}

const normOutlineText = (s) =>
  String(s || '')
    .trim()
    .toLowerCase()
    .replace(/^[\s《「『“‘"'(\[]+|[\s》」』”’"')\].,，。：:；;]+$/g, '')
    .replace(/\s+/g, ' ');

const stripSectionPrefix = (s) =>
  s
    .replace(/^(?:第\s*[\d一二三四五六七八九十百零]+\s*[章节部分节篇回卷]\s*)/i, '')
    .replace(/^\d+(?:\.\d+)*[.)、:\s-]*/, '')
    .trim();

/** Match a Markdown/Obsidian heading against a book outline, returning a 1-indexed page or null. */
export function matchOutlinePage(outline, heading) {
  const want = normOutlineText(heading);
  if (!want || !Array.isArray(outline) || !outline.length) return null;
  const wantBare = stripSectionPrefix(want);
  const items = outline
    .map((o) => {
      const page = Number(o && o.page);
      const t = normOutlineText(o && o.title);
      return { page, t, bare: stripSectionPrefix(t) };
    })
    .filter((o) => o.t && Number.isFinite(o.page) && o.page > 0);
  // 1) exact normalized title match
  const exact = items.find((o) => o.t === want);
  if (exact) return exact.page;
  // 2) exact match ignoring leading section numbers (e.g. "2.1 ", "4. ", "第2章 ")
  if (wantBare) {
    const bareHit = items.find((o) => o.bare && o.bare === wantBare);
    if (bareHit) return bareHit.page;
  }
  // 3) normalized substring match
  const sub = items.find((o) => o.t.includes(want) || want.includes(o.t));
  return sub ? sub.page : null;
}

const normPath = (s) =>
  String(s || '')
    .replace(/\\/g, '/')
    .replace(/^(?:\.\/|\/)+/, '')
    .replace(/\.(?:md|markdown)$/i, '')
    .trim()
    .toLowerCase();

const stemOfPath = (s) => {
  const p = normPath(s);
  const i = p.lastIndexOf('/');
  return i >= 0 ? p.slice(i + 1) : p;
};

const rawStemOfPath = (s) => {
  const p = String(s || '')
    .replace(/\\/g, '/')
    .replace(/\.(?:md|markdown)$/i, '')
    .trim();
  const i = p.lastIndexOf('/');
  return i >= 0 ? p.slice(i + 1) : p;
};

const normTitle = (s) =>
  String(s || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');

const PREFIX_SEP = /^[:：\-—–\s(（|/]/;

/**
 * Resolve a parsed wikilink `{ target, heading, blockId }` against `currentMeta` and library `metas`.
 * Returns `{ meta, page, sameBook, heading, blockId, matchedChapter }` or null when not in library.
 */
export function resolveWikiTarget(wiki, currentMeta, metas) {
  if (!wiki) return null;
  const target = String(wiki.target || '').trim();
  const heading = String(wiki.heading || '').trim();
  const blockId = String(wiki.blockId || '').trim();

  if (!target) {
    if (!currentMeta) return null;
    return {
      meta: currentMeta,
      page: heading ? matchOutlinePage(currentMeta.outline, heading) : null,
      sameBook: true,
      heading,
      blockId,
      matchedChapter: '',
    };
  }

  const tPath = normPath(target);
  const tStem = stemOfPath(target);
  const tTitle = normTitle(target);
  const hasSlash = tPath.includes('/');

  let best = null;
  for (const m of metas || []) {
    if (!m) continue;
    const obs = m.obsidian || {};
    const compiled = !!obs.compiled;
    const primaryFile = obs.primaryFile || '';
    const relPaths = Array.isArray(obs.relPaths) && obs.relPaths.length ? obs.relPaths : primaryFile ? [primaryFile] : [];
    const aliases = [...(obs.aliases || []), ...(m.text?.aliases || []), ...(m.aliases || [])].filter(Boolean);
    const titles = [m.title, m.text?.title].filter(Boolean);
    const fileStem = m.fileName ? stemOfPath(m.fileName) : '';

    let base = 0;
    let matchedChapter = '';
    const pick = (score, chapter = '') => {
      if (score > base) {
        base = score;
        matchedChapter = chapter;
      }
    };

    for (const rp of relPaths) {
      const nrp = normPath(rp);
      const isPrimary = primaryFile && normPath(primaryFile) === nrp;
      const chap = compiled && !isPrimary ? rawStemOfPath(rp) : '';
      if (nrp === tPath) pick(100, chap);
      else if (hasSlash && nrp.endsWith('/' + tPath)) pick(95, chap);
      else if (stemOfPath(rp) === tStem) pick(!compiled || isPrimary ? 92 : 90, chap);
    }
    if (fileStem && fileStem === tStem) pick(!compiled ? 92 : 90, '');
    for (const t of titles) {
      const nt = normTitle(t);
      if (nt === tTitle) pick(85, '');
      else if (nt.startsWith(tTitle) && (nt.length === tTitle.length || PREFIX_SEP.test(nt.slice(tTitle.length)))) {
        pick(70, '');
      }
    }
    for (const a of aliases) {
      if (normTitle(a) === tTitle) pick(80, '');
    }

    if (!base) continue;

    let score = base;
    if (currentMeta?.obsidian?.vaultId && obs.vaultId === currentMeta.obsidian.vaultId) score += 5;
    if (currentMeta?.shelf && m.shelf === currentMeta.shelf) score += 3;
    if (!compiled) score += 1;

    if (!best || score > best.score) best = { meta: m, score, matchedChapter };
  }

  if (!best) return null;
  const { meta, matchedChapter } = best;
  const page = heading
    ? matchOutlinePage(meta.outline, heading)
    : matchedChapter
      ? matchOutlinePage(meta.outline, matchedChapter)
      : null;

  return {
    meta,
    page,
    sameBook: !!(currentMeta && meta.id === currentMeta.id),
    heading,
    blockId,
    matchedChapter,
  };
}
