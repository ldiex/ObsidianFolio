// Drop-in replacement for the engine's `js/store.js` inside the Obsidian plugin.
// - Note metadata & marks persist in Obsidian's `data.json` (via loadData/saveData).
// - Heavy PDF blobs, source snapshots, line maps, and cover blobs live in a dedicated
//   IndexedDB cache (`folio-book-reader-cache-v1`) backed by a small in-memory LRU.

import { setPrefStorage } from '@folio/env';
import { inkSettings } from '@folio/ink';
import { drop as dropPages } from '@folio/pagestore';
import { drop as dropText } from '@folio/textstore';
import type { FolioPersistedData, InkStroke, NoteBookMeta } from './types';
import { DEFAULT_SETTINGS } from './types';

const CACHE_DB_NAME = 'folio-book-reader-cache-v1';
const CACHE_DB_VERSION = 1;
const MEM_LRU_MAX = 8;

export interface MadeRecord {
  id: string;
  blob: Blob;
  src?: Blob;
  srcName?: string;
  map?: unknown;
  assets?: Record<string, unknown>;
  obsidian?: unknown;
}

type PersistedRaw = Partial<FolioPersistedData>;

let _loadData: (() => Promise<unknown>) | null = null;
let _saveData: ((data: FolioPersistedData) => Promise<void>) | null = null;
let _state: FolioPersistedData = {
  settings: { ...DEFAULT_SETTINGS },
  notes: {},
  marks: {},
  prefs: {},
  lighting: null,
  inkSettings: null,
};
let _saveTimer: number | null = null;
let _dirty = false;
let _cacheDbPromise: Promise<IDBDatabase> | null = null;

const _memFiles = new Map<string, MadeRecord>();
const _memCovers = new Map<string, Blob>();

function lruSet<T>(map: Map<string, T>, key: string, value: T): void {
  map.delete(key);
  map.set(key, value);
  while (map.size > MEM_LRU_MAX) {
    for (const oldest of map.keys()) {
      map.delete(oldest);
      break;
    }
  }
}

export function noteIdForPath(notePath: string): string {
  return 'obs:' + String(notePath || '').replace(/\\/g, '/').replace(/^\/+/, '');
}

export async function initPluginStore(io: {
  loadData: () => Promise<unknown>;
  saveData: (data: FolioPersistedData) => Promise<void>;
}): Promise<FolioPersistedData> {
  _loadData = io.loadData;
  _saveData = io.saveData;
  const raw = ((await _loadData().catch(() => null)) || {}) as PersistedRaw;
  _state = {
    settings: {
      ...DEFAULT_SETTINGS,
      ...(raw.settings || {}),
      defaultPaper: {
        ...DEFAULT_SETTINGS.defaultPaper,
        ...(raw.settings?.defaultPaper || {}),
      },
    },
    notes: raw.notes && typeof raw.notes === 'object' ? raw.notes : {},
    marks: raw.marks && typeof raw.marks === 'object' ? raw.marks : {},
    prefs: raw.prefs && typeof raw.prefs === 'object' ? raw.prefs : {},
    lighting: raw.lighting || null,
    inkSettings: raw.inkSettings || null,
  };
  setPrefStorage({
    get: (key: string) => (_state.prefs && key in _state.prefs ? _state.prefs[key] : null),
    set: (key: string, value: string) => {
      if (!_state.prefs) _state.prefs = {};
      _state.prefs[key] = value;
      scheduleSave();
    },
    remove: (key: string) => {
      if (_state.prefs && key in _state.prefs) {
        delete _state.prefs[key];
        scheduleSave();
      }
    },
  });
  inkSettings.reload();
  return _state;
}

export function resetPrefStorage(): void {
  setPrefStorage(null);
}

export function getStoreState(): FolioPersistedData {
  return _state;
}

export function getNoteMeta(notePath: string): NoteBookMeta | null {
  return _state.notes[noteIdForPath(notePath)] || null;
}

function scheduleSave(): void {
  _dirty = true;
  if (_saveTimer !== null) window.clearTimeout(_saveTimer);
  _saveTimer = window.setTimeout(() => {
    _saveTimer = null;
    void flushStore();
  }, 450);
}

export async function flushStore(): Promise<void> {
  if (_saveTimer !== null) {
    window.clearTimeout(_saveTimer);
    _saveTimer = null;
  }
  if (!_dirty || !_saveData) return;
  _dirty = false;
  try {
    await _saveData(_state);
  } catch (err) {
    _dirty = true;
    console.warn('Folio Book Reader: failed to save plugin data', err);
  }
}

export function saveSettingsState(patch: Partial<FolioPersistedData['settings']>): void {
  _state.settings = { ..._state.settings, ...patch };
  scheduleSave();
}

export function saveLightingState(data: Record<string, unknown> | null): void {
  _state.lighting = data;
  scheduleSave();
}

export function saveInkSettingsState(data: Record<string, unknown> | null): void {
  _state.inkSettings = data;
  scheduleSave();
}

// ------------------------------------------------------------------ IndexedDB binary cache
function openCacheDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  if (_cacheDbPromise !== null) return _cacheDbPromise;
  _cacheDbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(CACHE_DB_NAME, CACHE_DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('files')) db.createObjectStore('files', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('covers')) db.createObjectStore('covers', { keyPath: 'id' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => {
      _cacheDbPromise = null;
      reject(req.error instanceof Error ? req.error : new Error('IndexedDB open failed'));
    };
  });
  return _cacheDbPromise.catch(() => null);
}

function idbReq(req: IDBRequest<unknown>): Promise<unknown> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error instanceof Error ? req.error : new Error('IndexedDB request failed'));
  });
}

async function idbPut(storeName: 'files' | 'covers', value: unknown): Promise<void> {
  const db = await openCacheDb();
  if (!db) return;
  await new Promise<void>((resolve, reject) => {
    const t = db.transaction([storeName], 'readwrite');
    t.objectStore(storeName).put(value);
    t.oncomplete = () => resolve();
    t.onerror = () => reject(t.error instanceof Error ? t.error : new Error('IndexedDB write failed'));
    t.onabort = () => reject(t.error instanceof Error ? t.error : new Error('IndexedDB aborted'));
  });
}

async function idbGet<T>(storeName: 'files' | 'covers', key: string): Promise<T | null> {
  const db = await openCacheDb();
  if (!db) return null;
  try {
    const t = db.transaction([storeName], 'readonly');
    const res = await idbReq(t.objectStore(storeName).get(key));
    return (res as T | undefined) || null;
  } catch {
    return null;
  }
}

async function idbDelete(storeName: 'files' | 'covers', key: string): Promise<void> {
  const db = await openCacheDb();
  if (!db) return;
  try {
    await new Promise<void>((resolve, reject) => {
      const t = db.transaction([storeName], 'readwrite');
      t.objectStore(storeName).delete(key);
      t.oncomplete = () => resolve();
      t.onerror = () => reject(t.error instanceof Error ? t.error : new Error('IndexedDB delete failed'));
    });
  } catch {
    /* ignore */
  }
}

export async function clearPdfCache(): Promise<void> {
  _memFiles.clear();
  _memCovers.clear();
  const db = await openCacheDb();
  if (!db) return;
  await new Promise<void>((resolve, reject) => {
    const t = db.transaction(['files', 'covers'], 'readwrite');
    t.objectStore('files').clear();
    t.objectStore('covers').clear();
    t.oncomplete = () => resolve();
    t.onerror = () => reject(t.error instanceof Error ? t.error : new Error('IndexedDB clear failed'));
  });
}

export async function renameNote(oldPath: string, newPath: string): Promise<void> {
  const oldId = noteIdForPath(oldPath);
  const newId = noteIdForPath(newPath);
  if (oldId === newId) return;

  const meta = _state.notes[oldId];
  if (meta) {
    meta.id = newId;
    meta.fileName = newPath.split('/').pop() || meta.fileName;
    if (meta.obsidian) {
      meta.obsidian.primaryFile = newPath;
      meta.obsidian.relPaths = [newPath];
    }
    _state.notes[newId] = meta;
    delete _state.notes[oldId];
  }
  if (_state.marks[oldId]) {
    _state.marks[newId] = _state.marks[oldId];
    delete _state.marks[oldId];
  }

  const cachedFile = _memFiles.get(oldId) || (await idbGet<MadeRecord>('files', oldId));
  if (cachedFile) {
    const nextFile: MadeRecord = { ...cachedFile, id: newId };
    lruSet(_memFiles, newId, nextFile);
    _memFiles.delete(oldId);
    await idbPut('files', nextFile).catch(() => {});
    await idbDelete('files', oldId);
  }
  const cachedCover = _memCovers.get(oldId) || (await idbGet<{ id: string; blob: Blob }>('covers', oldId))?.blob;
  if (cachedCover) {
    lruSet(_memCovers, newId, cachedCover);
    _memCovers.delete(oldId);
    await idbPut('covers', { id: newId, blob: cachedCover }).catch(() => {});
    await idbDelete('covers', oldId);
  }

  scheduleSave();
  await flushStore();
}

// ------------------------------------------------------------------ js/store.js contract
export async function persist(): Promise<boolean> {
  return true;
}

export async function listBooks(): Promise<NoteBookMeta[]> {
  return Object.values(_state.notes);
}

export async function putBook(book: NoteBookMeta): Promise<void> {
  if (!book || !book.id) return;
  _state.notes[book.id] = book;
  scheduleSave();
}

export async function putBooks(books: NoteBookMeta[]): Promise<void> {
  if (!books || !books.length) return;
  for (const b of books) {
    if (b && b.id) _state.notes[b.id] = b;
  }
  scheduleSave();
}

export async function addBook(
  book: NoteBookMeta,
  fileBlob: Blob,
  coverBlob: Blob | null,
  made: Omit<MadeRecord, 'id' | 'blob'> | null = null,
): Promise<void> {
  _state.notes[book.id] = book;
  const rec: MadeRecord = { id: book.id, blob: fileBlob, ...(made || {}) };
  lruSet(_memFiles, book.id, rec);
  await idbPut('files', rec).catch(() => {});
  if (coverBlob) {
    lruSet(_memCovers, book.id, coverBlob);
    await idbPut('covers', { id: book.id, blob: coverBlob }).catch(() => {});
  }
  scheduleSave();
}

export async function getFile(id: string): Promise<Blob | null> {
  const rec = await getMade(id);
  return rec ? rec.blob : null;
}

export async function getMade(id: string): Promise<MadeRecord | null> {
  const hit = _memFiles.get(id);
  if (hit) {
    lruSet(_memFiles, id, hit);
    return hit;
  }
  const stored = await idbGet<MadeRecord>('files', id);
  if (stored) lruSet(_memFiles, id, stored);
  return stored;
}

export async function resetBook(
  book: NoteBookMeta,
  fileBlob: Blob,
  made: Omit<MadeRecord, 'id' | 'blob'>,
  marks: Map<number, InkStroke[]> | null = null,
  coverBlob: Blob | null = null,
): Promise<void> {
  void dropPages(book.id);
  void dropText(book.id);
  _state.notes[book.id] = book;
  const rec: MadeRecord = { id: book.id, blob: fileBlob, ...(made || {}) };
  lruSet(_memFiles, book.id, rec);
  await idbPut('files', rec).catch(() => {});
  if (coverBlob) {
    lruSet(_memCovers, book.id, coverBlob);
    await idbPut('covers', { id: book.id, blob: coverBlob }).catch(() => {});
  }
  if (marks) {
    const pageMap: Record<string, InkStroke[]> = {};
    for (const [page, strokes] of marks) {
      if (strokes && strokes.length) pageMap[String(page)] = strokes;
    }
    if (Object.keys(pageMap).length) _state.marks[book.id] = pageMap;
    else delete _state.marks[book.id];
  }
  scheduleSave();
}

export async function getCover(id: string): Promise<Blob | null> {
  const hit = _memCovers.get(id);
  if (hit) {
    lruSet(_memCovers, id, hit);
    return hit;
  }
  const stored = await idbGet<{ id: string; blob: Blob }>('covers', id);
  if (stored && stored.blob) {
    lruSet(_memCovers, id, stored.blob);
    return stored.blob;
  }
  return null;
}

export async function deleteBook(id: string): Promise<void> {
  void dropPages(id);
  void dropText(id);
  delete _state.notes[id];
  delete _state.marks[id];
  _memFiles.delete(id);
  _memCovers.delete(id);
  await idbDelete('files', id);
  await idbDelete('covers', id);
  scheduleSave();
}

export async function getMarks(bookId: string): Promise<Map<number, InkStroke[]>> {
  const map = new Map<number, InkStroke[]>();
  const pages = _state.marks[bookId];
  if (!pages) return map;
  for (const [p, strokes] of Object.entries(pages)) {
    const pageNum = Number(p);
    if (Number.isFinite(pageNum) && Array.isArray(strokes) && strokes.length) {
      map.set(pageNum, strokes);
    }
  }
  return map;
}

export async function putMarks(bookId: string, page: number, strokes: InkStroke[]): Promise<void> {
  if (!strokes || !strokes.length) {
    if (_state.marks[bookId]) {
      delete _state.marks[bookId][String(page)];
      if (!Object.keys(_state.marks[bookId]).length) delete _state.marks[bookId];
    }
  } else {
    if (!_state.marks[bookId]) _state.marks[bookId] = {};
    _state.marks[bookId][String(page)] = strokes;
  }
  scheduleSave();
}

export async function countMarks(): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  for (const [bookId, pages] of Object.entries(_state.marks)) {
    const n = Object.keys(pages).length;
    if (n > 0) out.set(bookId, n);
  }
  return out;
}

export async function listVaults(): Promise<unknown[]> {
  return [];
}
export async function getVault(): Promise<null> {
  return null;
}
export async function putVault(): Promise<void> {}
export async function deleteVault(): Promise<void> {}
