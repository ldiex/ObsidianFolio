// Host environment hooks for embedding ObsidianFolio modules inside Obsidian or other hosts.
// Default behavior matches the standalone web app exactly.

let _resolveAsset = (rel) => rel;
let _getPaletteHost = () => (typeof document !== 'undefined' ? document.body : null);
let _linkHandler = null;
let _hasCustomAssetResolver = false;

export function setAssetResolver(fn) {
  _hasCustomAssetResolver = typeof fn === 'function';
  _resolveAsset = _hasCustomAssetResolver ? fn : (rel) => rel;
}

export function hasCustomAssetResolver() {
  return _hasCustomAssetResolver;
}

export function assetUrl(rel) {
  return _resolveAsset(rel);
}

export function setPaletteHost(el) {
  _getPaletteHost = typeof el === 'function' ? el : el ? () => el : () => (typeof document !== 'undefined' ? document.body : null);
}

export function getPaletteHost() {
  return _getPaletteHost();
}

export function setLinkHandler(handler) {
  _linkHandler = handler || null;
}

export function getLinkHandler() {
  return _linkHandler;
}
