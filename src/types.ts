export type WallTheme = 'light' | 'dark' | 'color';
export type TableStyle = 'none' | 'painted' | 'oak' | 'walnut' | 'leather';
export type BindingKind = 'cloth' | 'leather';
export type WikiLinkMode = 'book' | 'markdown';

export interface InkStroke {
  tool: string;
  pts: number[];
  w: number;
  c?: number[];
  a?: number;
  tip?: 'round' | 'chisel';
  wf?: number[];
  gf?: number[];
  g?: string;
  t?: string;
}

export interface PaperSettings {
  type: string;
  gsm?: number;
  surface?: number;
  sheen?: number;
  shade?: number;
  age?: number;
  wear?: number;
  v?: number;
}

export interface FolioPluginSettings {
  defaultStyle: string;
  defaultPaper: PaperSettings;
  defaultWall: WallTheme;
  defaultTable: TableStyle;
  defaultBinding: BindingKind;
  autoReloadOnModify: boolean;
  modifyDebounceMs: number;
  wikiLinkMode: WikiLinkMode;
  strongThrough: boolean;
  livingWear: boolean;
}

export const DEFAULT_SETTINGS: FolioPluginSettings = {
  defaultStyle: 'auto',
  defaultPaper: { type: 'wove' },
  defaultWall: 'light',
  defaultTable: 'none',
  defaultBinding: 'cloth',
  autoReloadOnModify: true,
  modifyDebounceMs: 1200,
  wikiLinkMode: 'book',
  strongThrough: false,
  livingWear: false,
};

export interface BookOutlineItem {
  title: string;
  page: number | null;
  depth: number;
}

export interface BookLook {
  cloth: string;
  ink: string;
  accent: string;
  material?: BindingKind;
  coverMode?: 'cloth' | 'image';
  spineStyle?: string;
  motif?: string;
  type?: number;
}

export interface BookObsidianInfo {
  primaryFile: string;
  sourceHash: string;
  tags?: string[];
  aliases?: string[];
  coverKey?: string;
  compiled?: boolean;
  relPaths?: string[];
}

export type BookChoiceValue = string | number | boolean | undefined;
export type BookChoice = Record<string, BookChoiceValue>;

export interface NoteBookTextInfo {
  kind: string;
  title: string;
  subtitle?: string;
  author?: string;
  year?: number;
  lang?: string;
  suits?: string[];
  best?: string;
  notes?: number;
  tags?: string[];
  aliases?: string[];
  links?: string[];
  preferStyle?: string;
  style: string;
  choice: BookChoice;
  front: number;
  typesetV: number;
  sheet?: PaperSettings;
  at?: Record<number, [number, number]>;
}

export interface NoteBookMeta {
  id: string;
  title: string;
  author: string;
  pages: number;
  aspect: number;
  pageW: number;
  pageH: number;
  size: number;
  fileName: string;
  fingerprint: string;
  addedAt: number;
  openedAt: number;
  spread: number;
  side?: number;
  near?: { page: number; u: number; v: number; cm: number };
  from?: number;
  cut?: number;
  rtl?: boolean;
  bookmarks: number[];
  flagNames?: Record<number, string>;
  look: BookLook;
  paper?: PaperSettings | null;
  outline?: BookOutlineItem[];
  tags?: string[];
  aliases?: string[];
  section?: string;
  pageTone?: string;
  toneV?: number;
  inner?: number;
  nums?: Record<string, unknown>;
  handled?: string;
  turns?: number;
  text: NoteBookTextInfo;
  obsidian: BookObsidianInfo;
}

export interface FolioPersistedData {
  settings: FolioPluginSettings;
  notes: Record<string, NoteBookMeta>;
  marks: Record<string, Record<string, InkStroke[]>>;
  prefs?: Record<string, string>;
  lighting?: Record<string, unknown> | null;
  inkSettings?: Record<string, unknown> | null;
}

export interface LinkHistoryItem {
  path: string;
  page: number;
  title: string;
}

export interface OpenNoteOptions {
  atPage?: number | null;
  heading?: string | null;
  forceRetypeset?: boolean;
  fromHistory?: boolean;
}
