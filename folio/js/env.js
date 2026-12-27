// Host environment hooks for embedding Folio Book Reader modules inside Obsidian or other hosts.
// Default behavior matches the standalone web app exactly.

let _resolveAsset = (rel) => rel;
let _resolveAssetAsync = null;
let _getPaletteHost = () => (typeof document !== 'undefined' ? document.body : null);
let _linkHandler = null;
let _hasCustomAssetResolver = false;
let _prefStorage = null;

export function setAssetResolver(fn) {
  _hasCustomAssetResolver = typeof fn === 'function';
  _resolveAsset = _hasCustomAssetResolver ? fn : (rel) => rel;
}

export function setAsyncAssetResolver(fn) {
  _resolveAssetAsync = typeof fn === 'function' ? fn : null;
}

export function hasCustomAssetResolver() {
  return _hasCustomAssetResolver;
}

export function assetUrl(rel) {
  return _resolveAsset(rel);
}

export async function loadAssetUrl(rel) {
  if (_resolveAssetAsync) return _resolveAssetAsync(rel);
  return _resolveAsset(rel);
}

export function setPrefStorage(storage) {
  _prefStorage = storage && typeof storage.get === 'function' ? storage : null;
}

export function getPref(key) {
  try {
    if (_prefStorage) return _prefStorage.get(key);
    return typeof localStorage !== 'undefined' ? localStorage.getItem(key) : null;
  } catch {
    return null;
  }
}

export function setPref(key, value) {
  try {
    if (_prefStorage) _prefStorage.set(key, value);
    else if (typeof localStorage !== 'undefined') localStorage.setItem(key, value);
  } catch {
    /* not remembered */
  }
}

export function removePref(key) {
  try {
    if (_prefStorage) _prefStorage.remove(key);
    else if (typeof localStorage !== 'undefined') localStorage.removeItem(key);
  } catch {
    /* not remembered */
  }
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
