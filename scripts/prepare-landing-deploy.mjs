import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const source = path.join(root, 'landing');
const target = path.join(root, 'dist', 'landing');

fs.rmSync(target, { recursive: true, force: true });
fs.mkdirSync(target, { recursive: true });

let copied = 0;
let skipped = 0;

function copyDir(from, to) {
  fs.mkdirSync(to, { recursive: true });
  for (const entry of fs.readdirSync(from, { withFileTypes: true })) {
    if (entry.name.startsWith('.')) {
      skipped += 1;
      continue;
    }
    const src = path.join(from, entry.name);
    const dest = path.join(to, entry.name);
    if (entry.isDirectory()) {
      copyDir(src, dest);
      continue;
    }
    // Large APK files are hosted as a release asset; the site keeps a relative copy in landing/downloads.
    if (entry.name.toLowerCase().endsWith('.apk')) {
      skipped += 1;
      continue;
    }
    fs.copyFileSync(src, dest);
    copied += 1;
  }
}

copyDir(source, target);
console.log(`Landing deploy bundle ready at dist/landing (${copied} files copied, ${skipped} skipped).`);
