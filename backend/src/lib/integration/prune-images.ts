import type {AstroIntegration} from "astro";
import fs from "node:fs/promises";
import path from "node:path";
import {fileURLToPath} from "node:url";

const IMAGE = /\.(avif|gif|jpe?g|png|svg|tiff?|webp)$/i;
const TEXT = /\.(html|xml|css|js|mjs|json|webmanifest|txt)$/i;

/**
 * Deletes original images from `_astro/` that nothing in the build links to.
 *
 * Vite copies every imported image there. Astro removes the unused ones only for
 * local image services (sharp); with the imgproxy service the resized files live
 * on cdn.nulllab.net, so most originals are dead weight. Images still used directly
 * (e.g. `image.src` in og:image) are referenced in the HTML and kept.
 */
export default function pruneImages(): AstroIntegration {
    return {
        name: "prune-images",
        hooks: {
            "astro:build:done": async ({dir, logger}) => {
                const outDir = fileURLToPath(dir);
                const assetsDir = path.join(outDir, "_astro");

                const images = (await fs.readdir(assetsDir).catch(() => [] as string[]))
                    .filter((name) => IMAGE.test(name));
                if (images.length === 0) return;

                let content = "";
                for (const file of await walk(outDir)) {
                    if (TEXT.test(file)) content += await fs.readFile(file, "utf8");
                }

                const unused = images.filter((name) => !content.includes(name));
                await Promise.all(unused.map((name) => fs.unlink(path.join(assetsDir, name))));
                logger.info(`removed ${unused.length} unused original image(s) from _astro/, kept ${images.length - unused.length}`);
            },
        },
    };
}

async function walk(dir: string): Promise<string[]> {
    const entries = await fs.readdir(dir, {withFileTypes: true});
    const files = await Promise.all(entries.map((entry) => {
        const full = path.join(dir, entry.name);
        return entry.isDirectory() ? walk(full) : [full];
    }));
    return files.flat();
}
