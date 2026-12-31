declare module 'three' {
  export const SRGBColorSpace: string;

  export class Vector3 {
    x: number;
    y: number;
    z: number;
    constructor(x?: number, y?: number, z?: number);
    set(x: number, y: number, z: number): this;
    copy(v: Vector3): this;
  }

  export class Matrix4 {
    constructor();
  }

  export class Color {
    r: number;
    g: number;
    b: number;
    constructor(color?: string | number);
    copy(c: Color): this;
    set(color: string | number): this;
    convertLinearToSRGB(): this;
  }

  export class Group {
    position: Vector3;
    constructor();
  }

  export class Texture {
    image?: { width?: number; height?: number };
    wrapS?: number;
    wrapT?: number;
    anisotropy?: number;
    dispose(): void;
  }

  export class Scene {
    constructor();
    add(obj: unknown): this;
  }

  export class PerspectiveCamera {
    aspect: number;
    zoom: number;
    position: Vector3;
    view: { enabled: boolean; offsetX: number; offsetY: number } | null;
    constructor(fov?: number, aspect?: number, near?: number, far?: number);
    updateProjectionMatrix(): void;
    updateMatrixWorld(force?: boolean): void;
    setViewOffset(
      fullWidth: number,
      fullHeight: number,
      x: number,
      y: number,
      width: number,
      height: number,
    ): void;
    clearViewOffset(): void;
  }

  export interface WebGLRendererParameters {
    canvas?: HTMLCanvasElement;
    antialias?: boolean;
    alpha?: boolean;
    powerPreference?: string;
  }

  export class WebGLRenderer {
    domElement: HTMLCanvasElement;
    capabilities: {
      getMaxAnisotropy(): number;
      maxTextureSize: number;
    };
    constructor(params?: WebGLRendererParameters);
    getPixelRatio(): number;
    setPixelRatio(value: number): void;
    setSize(width: number, height: number, updateStyle?: boolean): void;
    setClearColor(color: Color | number, alpha?: number): void;
    outputColorSpace: string;
    render(scene: Scene, camera: PerspectiveCamera): void;
    dispose(): void;
  }
}

declare module '@folio/anim' {
  export function clamp(x: number, min: number, max: number): number;
}

declare module '@folio/binding' {
  import type * as THREE from 'three';
  export function loadBindings(renderer: THREE.WebGLRenderer, ready?: () => void): Promise<void>;
  export function resetBindings(): void;
  export function setDefaultBinding(kind: import('./types').BindingKind): void;
}

declare module '@folio/book3d' {
  import type * as THREE from 'three';
  import type { ResolvedPaper } from '@folio/paper';

  export interface BookDimensions {
    Wc: number;
    Hc: number;
    T: number;
    arc: number;
  }

  export interface BookMaterialEntry {
    color: THREE.Color;
    uniforms?: {
      art?: { value: THREE.Texture };
      artPx?: { value: { set(x: number, y: number): void } };
    };
    dispose(): void;
  }

  export interface BookMaterials {
    cover?: BookMaterialEntry;
    back?: BookMaterialEntry;
    cloth?: BookMaterialEntry;
    endpaper?: BookMaterialEntry;
    spine?: BookMaterialEntry;
    headband?: BookMaterialEntry;
    edge?: BookMaterialEntry;
  }

  export interface BookTextures {
    spine?: THREE.Texture | null;
  }

  export function bookDims(pages: number, aspect: number, calRel?: number, from?: number): BookDimensions;
  export function makeBookMaterials(
    look: import('./types').BookLook,
    tex: BookTextures,
    shared: { paper: unknown; edges: THREE.Texture },
    dims: BookDimensions,
    paper: ResolvedPaper,
  ): BookMaterials;
  export function ageBookMaterials(mats: BookMaterials, paper: ResolvedPaper, seed: number, dims: BookDimensions): void;
  export function restyleBookMaterials(mats: BookMaterials, look: import('./types').BookLook, clearCover?: boolean): void;
}

declare module '@folio/bookmats' {
  import type * as THREE from 'three';
  export function edgesPicture(aniso: number, onLoad?: () => void): THREE.Texture;
}

declare module '@folio/env' {
  import type { Reader } from '@folio/reader';

  export interface PrefStorage {
    get(key: string): string | null;
    set(key: string, value: string): void;
    remove(key: string): void;
  }

  export interface LinkDescription {
    kind: 'wiki' | 'external';
    found?: boolean;
    label?: string;
    title?: string;
    url: string;
  }

  export interface LinkHandler {
    describeLink(url: string, reader: Reader): LinkDescription;
    openLink(url: string, reader: Reader): boolean;
  }

  export function assetUrl(rel: string): string;
  export function setAssetResolver(fn: ((rel: string) => string) | null): void;
  export function setAsyncAssetResolver(fn: ((rel: string) => Promise<string>) | null): void;
  export function setPaletteHost(el: HTMLElement | (() => HTMLElement | null) | null): void;
  export function setLinkHandler(handler: LinkHandler | null): void;
  export function setPrefStorage(storage: PrefStorage | null): void;
}

declare module '@folio/ink' {
  export type InkStroke = import('./types').InkStroke;

  export interface MarkerColorDef {
    id: string;
    name: string;
    rgb: [number, number, number];
    a: number;
    ui: string;
  }

  export const MARKER_COLORS: MarkerColorDef[];
  export const TOOL_KIND: Record<string, string>;

  export interface InkColorDef {
    id: string;
    name: string;
    rgb?: [number, number, number];
  }

  export interface InkSettingsController {
    reload(): void;
    markerColor(id: string): MarkerColorDef;
    penColor(): InkColorDef;
    pencilGrade(): InkColorDef;
    pencilColor(): InkColorDef;
  }

  export const inkSettings: InkSettingsController;
}

declare module '@folio/painter' {
  export interface PainterConfig {
    workerUrl?: string | null;
    pdfWorkerUrl?: string | null;
  }
  export function configurePainter(cfg?: PainterConfig): void;
}

declare module '@folio/table' {
  export interface TableDef {
    key: import('./types').TableStyle;
    label: string;
  }
  export const TABLES: TableDef[];
  export class Table {
    style: import('./types').TableStyle;
    dark: boolean;
    constructor(app: unknown);
    set(style: import('./types').TableStyle, dark: boolean): void;
    refresh(): void;
  }
  export function resetWood(): void;
}

declare module '@folio/lampshow' {
  export class LampShow {
    group: unknown;
    constructor(app: unknown);
    update(): void;
    dispose(): void;
  }
}

declare module '@folio/leaves' {
  export function fromOf(meta: import('./types').NoteBookMeta): number;
}

declare module '@folio/lighting' {
  import type * as THREE from 'three';

  export interface LightDef {
    label: string;
    warmth?: [number, number, number];
    brightness: [number, number, number];
    liveliness?: [number, number, number];
    time?: [number, number, number];
    side: number;
    timer?: boolean;
  }

  export interface LightSettings {
    side: number;
    brightness: number;
    warmth?: number;
    time?: number;
    liveliness?: number;
    clock?: boolean;
  }

  export interface CandleState {
    remaining: number;
  }

  export const LIGHTS: Record<string, LightDef>;
  export const DIM: [number, number];

  export class Lighting {
    choice: string;
    room: string | null;
    daylight: number;
    dark: boolean;
    candleLit: CandleState | null;
    evening: THREE.Color;
    beams: { restore(): void };
    constructor(app: unknown);
    restore(): void;
    isOn(id: string): boolean;
    setChoice(id: string): void;
    settings(id?: string): LightSettings;
    sideOf(id: string): number;
    set(id: string, key: keyof LightSettings, value: number): void;
    toggle(id: string, on?: boolean): void;
    lightCandle(minutes: number): void;
    addCandleTime(minutes: number): void;
    snuffCandle(): void;
    update(dt: number): number;
    beforeRender(renderer: THREE.WebGLRenderer): void;
    dispose(): void;
  }
}

declare module '@folio/loupe' {
  import type * as THREE from 'three';
  export class Loupe {
    enabled: boolean;
    at: { x: number; y: number };
    constructor();
    setSize(w: number, h: number, ratio: number, maxTextureSize: number): void;
    point(x: number, y: number, instant?: boolean): void;
    holds(x: number, y: number): boolean;
    update(dt: number): boolean;
    render(
      renderer: THREE.WebGLRenderer,
      scene: THREE.Scene,
      camera: THREE.PerspectiveCamera,
      under: THREE.Vector3,
      z: number,
    ): void;
    dispose(): void;
  }
}

declare module '@folio/markers' {
  export interface BookmarkFlag {
    spread: number;
    page?: number;
    front?: boolean;
  }

  export function flagsOf(meta: import('./types').NoteBookMeta): BookmarkFlag[];
}

declare module '@folio/pagestore' {
  export function drop(id: string): Promise<void> | void;
}

declare module '@folio/palette' {
  import type * as THREE from 'three';

  export interface WallDef {
    key: import('./types').WallTheme;
    label: string;
    bg: string | null;
  }

  export const WALLS: WallDef[];

  export class Palette {
    bg: THREE.Color;
    constructor();
    set(theme: import('./types').WallTheme, look: import('./types').BookLook | null, instant?: boolean): void;
    update(dt: number, evening: THREE.Color): boolean;
  }
}

declare module '@folio/paper' {
  export interface PaperTypeDef {
    label: string;
    note?: string;
    gsm: number;
    surface: number;
    sheen: number;
    shade: number;
  }

  export interface FullPaperSettings {
    v: number;
    type: string;
    gsm: number;
    surface: number;
    sheen: number;
    shade: number;
    age: number;
    wear: number;
  }

  export interface ResolvedPaper {
    settings: FullPaperSettings;
    type: string;
    caliper: number;
    calRel: number;
    opacity: number;
    wear: number;
    edge: string;
  }

  export const PAPER_TYPES: Record<string, PaperTypeDef>;
  export const PAPER_ORDER: string[];
  export function fullSettings(p?: import('./types').PaperSettings | null): FullPaperSettings;
  export function resolvePaper(
    p: import('./types').PaperSettings | undefined | null,
    opts?: { scanTone?: string | null; lived?: number; type?: boolean; strong?: boolean },
  ): ResolvedPaper;
  export function fromType(meta: import('./types').NoteBookMeta): boolean;
  export function reliefOf(type: string): Record<string, number | boolean | string>;
  export function describeWeight(r: ResolvedPaper): string;
}

declare module '@folio/papermaps' {
  import type * as THREE from 'three';
  export class PaperMaps {
    constructor(
      renderer: THREE.WebGLRenderer,
      opts: { aniso?: number; changed?: () => void; relief: (type: string) => Record<string, number | boolean | string> },
    );
    restore(): void;
    dispose(): void;
  }
}

declare module '@folio/pdfdoc' {
  export interface PdfViewport {
    width: number;
    height: number;
  }

  export interface PdfPage {
    getViewport(opts: { scale: number }): PdfViewport;
  }

  export interface PdfDocument {
    numPages: number;
    getPage(num: number): Promise<PdfPage>;
    destroy(): void;
  }

  export interface PdfJsConfig {
    workerSrc?: string;
    cMapUrl?: string;
    standardFontDataUrl?: string;
  }

  export function configurePdfJs(cfg?: PdfJsConfig): void;
  export function openPdf(bytes: ArrayBuffer | Uint8Array): Promise<PdfDocument>;
  export function readOutline(doc: PdfDocument): Promise<import('./types').BookOutlineItem[]>;
}

declare module '@folio/reader' {
  import type * as THREE from 'three';
  import type { BookmarkFlag } from '@folio/markers';
  import type { BookDimensions, BookMaterials, BookTextures } from '@folio/book3d';

  export interface ReaderBookEntry {
    meta: import('./types').NoteBookMeta;
    d: BookDimensions;
    look: import('./types').BookLook;
    tex: BookTextures | null;
    mats: BookMaterials | null;
    model: { hurt: { wear: number; seed: number } } | null;
    slot: THREE.Group;
    yaw: number;
    yawV: { v: number };
    coverState: 'none' | 'loading' | 'ready';
    coverTex: THREE.Texture | null;
    paperEdge: string;
  }

  export interface ReaderBarState {
    left?: number | string | null;
    right?: number | string | null;
    pages?: number;
    canPrev?: boolean;
    canNext?: boolean;
    bookmarked?: boolean;
    undo?: boolean;
    redo?: boolean;
    tool?: string | null;
  }

  export interface PickedBox {
    l: number;
    r: number;
    t: number;
    b: number;
  }

  export interface SearchState {
    q: string;
    hits: unknown[];
    at: number;
  }

  export interface LocalizedPointerEvent {
    type: string;
    pointerId?: number;
    pointerType?: string;
    button?: number;
    buttons?: number;
    clientX: number;
    clientY: number;
    ctrlKey?: boolean;
    metaKey?: boolean;
    shiftKey?: boolean;
    altKey?: boolean;
    pressure?: number;
    altitudeAngle?: number;
    tiltX?: number;
    tiltY?: number;
    width?: number;
    height?: number;
    deltaX?: number;
    deltaY?: number;
    deltaMode?: number;
    timeStamp: number;
    getCoalescedEvents?: () => Array<Partial<LocalizedPointerEvent>>;
    getPredictedEvents?: () => Array<Partial<LocalizedPointerEvent>>;
  }

  export interface LampFrame {
    M: THREE.Matrix4;
    s: number;
    stand: THREE.Vector3;
    center: THREE.Vector3;
    foot: (l: unknown, side: number) => THREE.Vector3;
    aim: (l: unknown, side: number, v: THREE.Vector3) => THREE.Vector3;
  }

  export interface ReaderTextWords {
    words(page: number): unknown;
    find(query: string): Array<{ n: number }> | null;
  }

  export class Reader {
    isOpen: boolean;
    phase: string;
    tool: string | null;
    zoom: number;
    pan: { x: number; y: number };
    model: { group: { position: THREE.Vector3 } } | null;
    d: { pages: number } | null;
    outline: import('./types').BookOutlineItem[];
    text: ReaderTextWords | null;
    ink: { marks: Map<number, import('./types').InkStroke[]> } | null;
    nums: { page(label: string, fallback: number): number | null } | null;
    search: SearchState | null;
    picked: unknown;
    lit: { page: number; strokes: import('./types').InkStroke[]; dye: import('@folio/ink').MarkerColorDef } | null;
    carrier: { step(busy: boolean): void } | null;
    zoomed: boolean;
    held: { remove(): void } | null;
    constructor(app: unknown);
    open(entry: ReaderBookEntry, opts?: { at?: number | null; immediate?: boolean }): Promise<void>;
    close(immediate?: boolean): void;
    reopen(): Promise<void>;
    hold(): void;
    home(): void;
    resize(): void;
    repaint(): void;
    applyPaper(silent?: boolean): void;
    onZoomSettled(): void;
    saveNow(): void;
    update(dt: number, clock: number): boolean;
    beforeRender(renderer: THREE.WebGLRenderer, camera: THREE.PerspectiveCamera): void;
    dispose(): void;
    prev(): void;
    next(): void;
    returnToFinger(): void;
    undo(redo: boolean): void;
    setTool(tool: string): void;
    toggleBookmark(): void;
    goToPage(page: number): void;
    pageName(page: number): string;
    pageHere(): number;
    jumpTo(spread: number, side?: number): void;
    syncFlags(): void;
    updateBar(): void;
    pickFlag(x: number, y: number): BookmarkFlag | null;
    pointerDown(e: LocalizedPointerEvent): void;
    pointerMove(e: LocalizedPointerEvent): void;
    pointerUp(e: LocalizedPointerEvent): void;
    wheel(e: LocalizedPointerEvent): void;
    key(e: KeyboardEvent): boolean;
    endSearch(): void;
    lookFor(query: string): void;
    nextFind(dir: number): void;
    pickedText(): string;
    pickedBox(): PickedBox | null;
    dropPicked(): void;
    markPicked(mark: string): void;
    dye(color: import('@folio/ink').MarkerColorDef | null): void;
    lampFrame(): LampFrame;
    sheet?: import('./types').PaperSettings;
  }
}

declare module '@folio/stamping' {
  import type * as THREE from 'three';
  export function coverArt(meta: import('./types').NoteBookMeta, look: import('./types').BookLook, w: number, h: number, aniso: number): THREE.Texture;
  export function spineArt(meta: import('./types').NoteBookMeta, look: import('./types').BookLook, arc: number, h: number, w: number, aniso: number): THREE.Texture;
}

declare module '@folio/textbook' {
  export interface RasterResult {
    w: number;
    h: number;
    grey?: Uint8Array;
    rgb?: Uint8Array;
    mask?: Uint8Array;
    math?: boolean;
    ptW: number;
    exH?: number;
    valign?: number;
  }

  export interface TypesetterConfig {
    createWorker?: () => Worker;
    rpcAssets?: boolean;
    readAsset?: (name: string) => Promise<Uint8Array | null>;
    renderMath?: (tex: string, display: boolean) => Promise<RasterResult | null>;
    renderMermaid?: (code: string) => Promise<RasterResult | null>;
  }

  export interface NoteAsset {
    bytes: Uint8Array;
    type: string;
  }

  export interface ObsidianCompilePayload {
    vaultName: string;
    sourcePath: string;
    coverKey?: string;
    preferStyle?: string;
    title: string;
    author: string;
    tags: string[];
  }

  export interface TypesetResult {
    pdf: ArrayBuffer | Uint8Array;
    pages: number;
    front: number;
    rtl?: boolean;
    style: string;
    sheet?: import('./types').PaperSettings | null;
    map: unknown;
    about?: Partial<import('./types').NoteBookTextInfo>;
    cover?: { bytes: Uint8Array; type: string };
  }

  export interface ResetBookOverride {
    src: Blob;
    srcName: string;
    assets: Record<string, NoteAsset> | null;
    obsidian: ObsidianCompilePayload;
    fingerprint: string;
    title?: string;
    author?: string;
    tags?: string[];
    coverKey?: string;
    section?: string;
    obsidianMeta?: Partial<import('./types').NoteBookMeta['obsidian']>;
  }

  export const TYPESET_V: number;
  export function configureTypesetter(cfg: TypesetterConfig | null): void;
  export function abandon(): void;
  export function typeset(
    req: {
      key: string;
      file:
        | { name: string; bytes: ArrayBuffer; assets?: Record<string, NoteAsset> | null; obsidian?: ObsidianCompilePayload | null }
        | (() => Promise<{ name: string; bytes: ArrayBuffer; assets?: Record<string, NoteAsset> | null; obsidian?: ObsidianCompilePayload | null }>);
      assets?: Record<string, NoteAsset> | null;
      obsidian?: ObsidianCompilePayload | null;
      choice: import('./types').BookChoice;
      only?: number;
      cover?: boolean;
    },
    step?: ((fraction: number) => void) | null,
  ): Promise<TypesetResult>;
  export function coverOf(made: TypesetResult): Promise<HTMLCanvasElement | null>;
  export function printOf(bytes: ArrayBuffer): Promise<string>;
  export function saidOf(
    made: TypesetResult,
    choice: import('./types').BookChoice,
    was?: Partial<import('./types').NoteBookTextInfo> | null,
  ): import('./types').NoteBookTextInfo;
  export function resetBook(
    meta: import('./types').NoteBookMeta,
    choice: import('./types').BookChoice,
    opts?: {
      ready?: (() => { meta: import('./types').NoteBookMeta; marks?: Map<number, import('./types').InkStroke[]> | null }) | null;
      step?: ((fraction: number) => void) | null;
      override?: ResetBookOverride | null;
      force?: boolean;
    },
  ): Promise<void>;
}

declare module '@folio/textstore' {
  export function drop(id: string): Promise<void> | void;
}

declare module '@folio/textures' {
  import type * as THREE from 'three';
  export const CLOTHS: string[];
  export const CLOTH_NAMES: Record<string, string>;
  export function chooseLook(id: string, title: string, opts?: { designed?: boolean }): Partial<import('./types').BookLook>;
  export function coverPicture(img: ImageBitmap, aspect: number): HTMLCanvasElement;
  export function hexToRgb(hex: string): [number, number, number];
  export function luminance(hex: string): number;
  export function printedTexture(canvas: HTMLCanvasElement, aniso: number): THREE.Texture;
  export function themePalette(look: import('./types').BookLook): { bg: string; fg: string };
}

declare module '@folio/type/obsidian' {
  export interface FrontmatterData {
    title?: string;
    author?: string;
    tags?: string[];
    aliases?: string[];
    coverPath?: string;
    preferStyle?: string;
  }

  export interface FrontmatterResult {
    data: FrontmatterData;
    body: string;
  }

  export interface WikiTarget {
    target: string;
    heading: string;
    alias: string;
    isImage: boolean;
  }

  export interface WikiUrl {
    target: string;
    heading: string;
  }

  export const IMAGE_EXT: RegExp;
  export function parseFrontmatter(md: string): FrontmatterResult;
  export function expandEmbeds(
    md: string,
    opts: { fromPath: string; resolveNote: (target: string) => { relPath: string; text: string } | null },
  ): string;
  export function extractImageRefs(md: string): string[];
  export function parseWikiTarget(raw: string): WikiTarget;
  export function parseWikiUrl(url: string): WikiUrl | null;
  export function matchOutlinePage(outline: import('./types').BookOutlineItem[] | undefined, heading: string): number | null;
}

declare module '@folio/type/styles' {
  export interface CurioDef {
    hidden?: boolean;
  }

  export interface TypefaceDef {
    name: string;
  }

  export interface ResolvedLook {
    type?: string;
    justify?: boolean;
    apart?: number;
    notes?: string;
    head?: string;
    hyphens?: boolean;
    lining?: boolean;
    han?: boolean;
  }

  export const CURIOS: Record<string, CurioDef>;
  export const START: Record<string, number>;
  export const STEPS: Record<string, number>;
  export const STYLES: Record<string, unknown>;
  export const TYPES: Record<string, TypefaceDef>;
  export function lookFor(
    choice: import('./types').BookChoice,
    storyHint: { lang?: string; greek?: number; han?: boolean },
  ): ResolvedLook;
}

declare module '@folio/type/worker' {}

declare module '@folio/words' {
  export function wordsUnder(words: unknown, stroke: import('./types').InkStroke): string;
}

declare module '@folio/years' {
  export function resetScuffs(): void;
  export function seedOf(meta: import('./types').NoteBookMeta): number;
}
