// Self-contained classic Web Worker entry for ObsidianFolio's typesetter.
// Because esbuild bundles this as IIFE, `import.meta.url` is absent and
// `js/type/worker.js` automatically fetches font/hyphen assets via RPC.
import '../folio/js/type/worker.js';
