/**
 * Astro image service backed by imgproxy (replaces @unpic/astro).
 *
 * <Image>, <Picture> and getImage() keep working as before; only the URLs change.
 *
 * - `astro dev`: src/srcset point straight at the local imgproxy container, which
 *   resizes and converts on the fly.
 * - `astro build`: each variant is rendered by imgproxy once, saved to CDN_OUT_DIR
 *   under the same folders as its source file, and linked from cdn.nulllab.net:
 *
 *     src/content/blog/2025/spirited-away/spirited-away-chihiro.jpg
 *       → https://cdn.nulllab.net/blog/2025/spirited-away/spirited-away-chihiro-640x360.3f9a2c1d.webp
 *
 *   The hash covers the source bytes and the processing options, so a changed image
 *   gets a new name (the CDN caches files for a year). Files already in CDN_OUT_DIR
 *   are reused, which keeps repeated builds fast.
 *
 * Environment:
 * - IMGPROXY_URL         imgproxy as seen from Astro (build)       http://imgproxy:8080
 * - IMGPROXY_PUBLIC_URL  imgproxy as seen from the browser (dev)   http://localhost:8080
 * - CDN_URL              public base URL of the CDN                https://cdn.nulllab.net
 * - CDN_OUT_DIR          where built variants are written          /cdn
 *
 * imgproxy reads the originals with `local:///<path from project root>`, so its
 * IMGPROXY_LOCAL_FILESYSTEM_ROOT must hold the same `src/` and `public/` folders.
 */
import {createHash} from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';

import type {ExternalImageService, ImageTransform} from 'astro';
import {baseService} from 'astro/assets';

const IMGPROXY_URL = trim(process.env.IMGPROXY_URL ?? 'http://imgproxy:8080');
const IMGPROXY_PUBLIC_URL = trim(process.env.IMGPROXY_PUBLIC_URL ?? 'http://localhost:8080');
const CDN_URL = trim(process.env.CDN_URL ?? 'https://cdn.nulllab.net');
const CDN_OUT_DIR = process.env.CDN_OUT_DIR ?? path.resolve('cdn');

const ROOT = process.cwd();

// Path prefixes dropped from CDN paths: src/content/blog/… → blog/…
const STRIP_PREFIXES = ['src/content/', 'src/', 'public/'];

const QUALITY_PRESETS: Record<string, number> = {low: 25, mid: 50, high: 80, max: 100};

// Astro `fit` → imgproxy resizing type
const RESIZING_TYPES: Record<string, string> = {
  cover: 'fill',
  contain: 'fit',
  fill: 'force',
  inside: 'fit',
  outside: 'fill',
  'scale-down': 'fit',
};

const GRAVITY: Record<string, string> = {
  center: 'ce', centre: 'ce',
  top: 'no', bottom: 'so', left: 'we', right: 'ea',
  'top left': 'nowe', 'left top': 'nowe',
  'top right': 'noea', 'right top': 'noea',
  'bottom left': 'sowe', 'left bottom': 'sowe',
  'bottom right': 'soea', 'right bottom': 'soea',
};

// Built variants, shared by every page that uses them
const pending = new Map<string, Promise<void>>();
const hashes = new Map<string, Promise<string>>();

// Marks images that use `breakpoints` without an Astro `layout` (see validateOptions)
const CONSTRAINED = Symbol('imgproxy:constrained');

const service: ExternalImageService = {
  ...baseService,

  /**
   * `breakpoints={[370, 640, …]}` comes from @unpic/astro and is used across the posts:
   * - without `layout`: srcset widths up to the image width, `sizes` defaults to
   *   "(min-width: Wpx) Wpx, 100vw" and the image scales down with its container,
   *   exactly like @unpic's constrained layout;
   * - with `layout`: replaces Astro's default srcset widths.
   */
  validateOptions(options, imageConfig) {
    const {breakpoints, ...rest} = options as ImageTransform & { breakpoints?: number[] };
    const validated = baseService.validateOptions!(rest as ImageTransform, imageConfig) as ImageTransform;

    if (!Array.isArray(breakpoints) || breakpoints.length === 0 || validated.densities) {
      return validated;
    }

    if (validated['data-astro-image']) {
      validated.widths = [...new Set(breakpoints)];
      return validated;
    }

    const width = validated.width;
    if (!width) return validated;

    validated.widths = [...new Set([...breakpoints.filter((bp) => bp < width), width])];
    validated.sizes ??= `(min-width: ${width}px) ${width}px, 100vw`;
    (validated as Record<symbol, unknown>)[CONSTRAINED] = true;
    return validated;
  },

  getHTMLAttributes(options, imageConfig) {
    const {[CONSTRAINED]: constrained, ...rest} = options as ImageTransform & Record<symbol, unknown>;
    const attributes = baseService.getHTMLAttributes!(rest as ImageTransform, imageConfig) as Record<string, any>;

    if (constrained && attributes.width && attributes.height) {
      const {width, height} = attributes;
      const style: Record<string, string | number> = {
        'object-fit': 'cover',
        'max-width': `${width}px`,
        'max-height': `${height}px`,
        'aspect-ratio': width / height,
        width: '100%',
      };
      // `style` can be a string or an object (style={{…}} in MDX); the user's rules win
      attributes.style = typeof attributes.style === 'object' && attributes.style
        ? {...style, ...attributes.style}
        : Object.entries(style).map(([key, value]) => `${key}:${value}`).join(';')
          + (attributes.style ? `;${attributes.style}` : '');
    }
    return attributes;
  },

  async getURL(options: ImageTransform) {
    const src = options.src;

    // Remote URLs and public/ paths are passed through untouched
    if (typeof src === 'string') return src;

    const fsPath: string | undefined = (src as { fsPath?: string }).fsPath;
    if (!fsPath) return src.src;

    const source = toPosix(path.relative(ROOT, fsPath));
    const format = options.format ?? src.format;
    const isDev = import.meta.env.DEV;

    // SVG is served as is
    if (format === 'svg') {
      if (isDev) return src.src;
      const target = cdnPath(source, '', 'svg', shortHash(await fileHash(fsPath)));
      await once(target, () => copy(fsPath, target));
      return `${CDN_URL}/${target}`;
    }

    const processing = processingOptions(options, format);
    const imgproxyPath = `/insecure/${processing}/plain/local:///${encodeURI(source)}`;

    if (isDev) return IMGPROXY_PUBLIC_URL + imgproxyPath;

    const hash = shortHash(await fileHash(fsPath) + processing);
    const size = options.height ? `${options.width}x${options.height}` : `${options.width}w`;
    const target = cdnPath(source, `-${size}`, format, hash);
    await once(target, () => render(imgproxyPath, target));
    return `${CDN_URL}/${target}`;
  },
};

export default service;

function processingOptions(options: ImageTransform, format: string) {
  const parts: string[] = [];

  const type = (options.fit && RESIZING_TYPES[options.fit]) ?? 'fill';
  parts.push(`rs:${type}:${options.width ?? 0}:${options.height ?? 0}:0`);

  const gravity = options.position && GRAVITY[options.position.trim().toLowerCase()];
  if (gravity && gravity !== 'ce') parts.push(`g:${gravity}`);

  const quality = typeof options.quality === 'string' ? QUALITY_PRESETS[options.quality] : options.quality;
  if (quality) parts.push(`q:${quality}`);

  const background = options.background?.replace(/^#/, '');
  if (background && /^[0-9a-f]{3,8}$/i.test(background)) parts.push(`bg:${background}`);

  parts.push(`f:${format === 'jpg' ? 'jpeg' : format}`);
  return parts.join('/');
}

/** blog/2025/post/name.jpg + "-640x360" → blog/2025/post/name-640x360.<hash>.webp */
function cdnPath(source: string, suffix: string, format: string, hash: string) {
  let relative = source;
  for (const prefix of STRIP_PREFIXES) {
    if (relative.startsWith(prefix)) {
      relative = relative.slice(prefix.length);
      break;
    }
  }
  const {dir, name} = path.posix.parse(relative);
  return path.posix.join(dir, `${name}${suffix}.${hash}.${format}`);
}

async function render(imgproxyPath: string, target: string) {
  const file = path.join(CDN_OUT_DIR, target);
  if (await exists(file)) return;

  const response = await fetch(IMGPROXY_URL + imgproxyPath);
  if (!response.ok) {
    throw new Error(`imgproxy ${response.status} for ${imgproxyPath}: ${await response.text()}`);
  }
  await write(file, new Uint8Array(await response.arrayBuffer()));
}

async function copy(fsPath: string, target: string) {
  const file = path.join(CDN_OUT_DIR, target);
  if (await exists(file)) return;
  await write(file, await fs.readFile(fsPath));
}

async function write(file: string, data: Uint8Array) {
  await fs.mkdir(path.dirname(file), {recursive: true});
  // Write to a temp file first, so an interrupted build never leaves a broken image behind
  const temp = `${file}.${process.pid}.tmp`;
  await fs.writeFile(temp, data);
  await fs.rename(temp, file);
}

function once(key: string, task: () => Promise<void>) {
  let promise = pending.get(key);
  if (!promise) {
    promise = task();
    pending.set(key, promise);
  }
  return promise;
}

function fileHash(fsPath: string) {
  let promise = hashes.get(fsPath);
  if (!promise) {
    promise = fs.readFile(fsPath).then((data) => createHash('sha256').update(data).digest('hex'));
    hashes.set(fsPath, promise);
  }
  return promise;
}

function shortHash(value: string) {
  return createHash('sha256').update(value).digest('hex').slice(0, 8);
}

async function exists(file: string) {
  return fs.access(file).then(() => true, () => false);
}

function toPosix(value: string) {
  return value.split(path.sep).join('/');
}

function trim(url: string) {
  return url.replace(/\/+$/, '');
}
