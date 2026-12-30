declare module 'virtual:folio-typeset-worker' {
  const code: string;
  export default code;
}

declare module 'virtual:folio-painter-worker' {
  const code: string;
  export default code;
}

declare module 'virtual:folio-pdf-worker' {
  const code: string;
  export default code;
}

declare module 'virtual:folio-mathjax-svg' {
  const code: string;
  export default code;
}

declare module 'virtual:folio-core-assets' {
  const assets: Record<string, string>;
  export default assets;
}
