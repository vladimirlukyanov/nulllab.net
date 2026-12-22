// Deletes images in the local cdn/ folder that no built page uses, so that `make sync`
// can mirror the folder to cdn.nulllab.net. Runs after `astro build` (see Makefile).
//
// Stops with an error, and deletes nothing, when the build looks incomplete:
// the bucket would otherwise lose images that are still needed.
import { readdir, readFile, stat, unlink } from 'node:fs/promises';
import path from 'node:path';

const DIST = path.resolve('dist');
const CDN_DIR = path.resolve(process.env.CDN_OUT_DIR ?? 'cdn');
const CDN_URL = (process.env.CDN_URL ?? 'https://cdn.nulllab.net').replace(/\/$/, '') + '/';

const TEXT = /\.(html|xml|css|js|json|txt|webmanifest)$/;
// Names made by astro-kompressor: cover-640x360.1a2b3c4d.avif, logo.1a2b3c4d.svg.
// Anything else in cdn/ was put there by hand and is kept.
const GENERATED = /(-(\d+x\d+|\d+w)\.[0-9a-f]{8}\.\w+|\.[0-9a-f]{8}\.svg)$/;

const list = async (dir) => (await readdir(dir, { recursive: true, withFileTypes: true }))
  .filter((entry) => entry.isFile())
  .map((entry) => path.relative(dir, path.join(entry.parentPath, entry.name)));

const fail = (message) => {
  console.error(`[prune-cdn] ${message}. Nothing deleted.`);
  process.exit(1);
};

const escaped = CDN_URL.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const link = new RegExp(`${escaped}([^\\s"'<>)\\],&]+)`, 'g');

const used = new Set();
for (const file of (await list(DIST)).filter((name) => TEXT.test(name))) {
  const text = await readFile(path.join(DIST, file), 'utf8');
  for (const [, name] of text.matchAll(link)) used.add(decodeURIComponent(name));
}

const files = await list(CDN_DIR);
const missing = [...used].filter((name) => !files.includes(name));

if (used.size === 0) fail('No CDN images found in the build');
if (missing.length > 0) fail(`${missing.length} image(s) used by the site are missing in cdn/, e.g. ${missing[0]}`);

const unused = files.filter((name) => GENERATED.test(name) && !used.has(name));
let bytes = 0;
for (const name of unused) {
  bytes += (await stat(path.join(CDN_DIR, name))).size;
  await unlink(path.join(CDN_DIR, name));
}

console.log(`[prune-cdn] ${used.size} images in use, ${unused.length} unused deleted (${(bytes / 1024 / 1024).toFixed(1)} MB)`);
