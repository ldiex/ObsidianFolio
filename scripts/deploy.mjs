import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PLUGIN_ROOT = path.resolve(__dirname, '..');
const DIST = path.join(PLUGIN_ROOT, 'dist');
const MANIFEST = JSON.parse(fs.readFileSync(path.join(PLUGIN_ROOT, 'manifest.json'), 'utf8'));
const RELEASE_FILES = ['main.js', 'manifest.json', 'styles.css'];

const rawVaultPath = process.argv[2] || process.env.OBSIDIAN_VAULT;
const vaultPath = rawVaultPath ? rawVaultPath.replace(/^["']|["']$/g, '') : '';
if (!vaultPath) {
  console.error('Usage: node scripts/deploy.mjs "<path-to-obsidian-vault>"');
  console.error('   or: OBSIDIAN_VAULT="<path>" npm run deploy');
  process.exit(1);
}

const resolvedVault = path.resolve(vaultPath);
if (!fs.existsSync(resolvedVault)) {
  console.error(`Vault directory does not exist: ${resolvedVault}`);
  process.exit(1);
}
if (!fs.existsSync(DIST)) {
  console.error('dist/ directory missing. Run "npm run build" first.');
  process.exit(1);
}

const targetDir = path.join(resolvedVault, '.obsidian', 'plugins', MANIFEST.id);
fs.mkdirSync(targetDir, { recursive: true });

let count = 0;
for (const name of RELEASE_FILES) {
  const src = path.join(DIST, name);
  if (!fs.existsSync(src)) {
    console.error(`Missing release file in dist/: ${name}. Run "npm run build" first.`);
    process.exit(1);
  }
  const dest = path.join(targetDir, name);
  const s = fs.statSync(src);
  if (fs.existsSync(dest)) {
    const d = fs.statSync(dest);
    if (d.size === s.size && Math.floor(d.mtimeMs) === Math.floor(s.mtimeMs)) continue;
  }
  fs.copyFileSync(src, dest);
  fs.utimesSync(dest, s.atime, s.mtime);
  count++;
}

console.log(`Deployed ${MANIFEST.id} (${RELEASE_FILES.join(', ')}) to ${targetDir} (${count} file(s) updated).`);
console.log('Reload Obsidian (or disable/re-enable the plugin) to pick up changes.');
