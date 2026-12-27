// Resolves browser importmap specifier 'three' to Folio's vendored Three.js module for Node tests.
import { register } from 'node:module';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const threeUrl = pathToFileURL(path.join(root, 'folio/vendor/three/three.module.min.js')).href;

const hookSource = `
export async function resolve(specifier, context, nextResolve) {
  if (specifier === 'three') return { url: ${JSON.stringify(threeUrl)}, shortCircuit: true };
  return nextResolve(specifier, context);
}
`;
register('data:text/javascript;base64,' + Buffer.from(hookSource).toString('base64'));
