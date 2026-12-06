import path, {dirname} from 'path';
import {fileURLToPath} from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

import {defineConfig} from 'astro/config';
import kompressor from '@nulllogic/astro-kompressor';

import add_csh_nonce from './src/lib/utils/add_csh_nonce.ts'
import {indexNow} from './src/lib/integration';

import {unified, rehypeHeadingIds} from '@astrojs/markdown-remark';

import mdx from '@astrojs/mdx';
import sitemap from '@astrojs/sitemap';

// https://astro.build/config
export default defineConfig({
  compressHTML: true,
  outDir: './dist/',
  site: 'https://nulllab.net',
  scopedStyleStrategy: 'where',
  server: {
    host: true,
  },
  integrations: [
    mdx({
      processor: unified({
        rehypePlugins: [rehypeHeadingIds],
      }),
    }),
    sitemap({
      // Keep only canonical, indexable URLs in the sitemap:
      // - /iframe/… are noindex embed fragments
      // - /category/<name>/1/ duplicates /category/<name>/ (canonical points there)
      filter: (page) =>
        !page.includes('/iframe/') && !/\/category\/[^/]+\/1\/?$/.test(page),
    }),
    // Images: imgproxy (live in dev; in build, files in cdn/ for cdn.nulllab.net)
    // SVG: SVGO on the SVG files of the build
    kompressor({
      images: {
        imgproxy: {
          url: process.env.IMGPROXY_URL ?? 'http://imgproxy:8080',
          publicUrl: process.env.IMGPROXY_PUBLIC_URL ?? 'http://localhost:8080',
        },
        cdn: {
          url: process.env.CDN_URL ?? 'https://cdn.nulllab.net',
          outDir: process.env.CDN_OUT_DIR ?? './cdn',
        },
      },
      svg: true,
    }),
    indexNow({
      key: process.env.INDEXNOW_KEY,
      location: 'indexnow',
      // `make html` passes "--blank--": build locally without pinging IndexNow
      enabled: process.env.INDEXNOW_KEY !== '--blank--',
    }),
    // (await import("astro-compress")).default({
    //   Image: false,
    // }),
  ],
  image: {
    // CSS for layout="constrained" / "full-width" images (scale down with the container)
    responsiveStyles: true,
  },
  security: {
    checkOrigin: true,
  },
  vite: {
    resolve: {
      alias: {
        '~': path.resolve(__dirname, './src'),
      },
    },
  }
});