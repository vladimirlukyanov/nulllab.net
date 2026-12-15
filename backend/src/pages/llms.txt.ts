import type {APIRoute} from "astro";
import {getCollection} from "astro:content";
import {SITE_TITLE, SITE_DESCRIPTION} from "~/consts";

// llms.txt (https://llmstxt.org): a Markdown index of the site for AI assistants.
// Built from the content collections, so new posts and categories show up on their own.

const site = import.meta.env.SITE;
const url = (path: string) => new URL(path, site).href;

export const GET: APIRoute = async () => {
  const posts = (await getCollection('blog')).sort(
    (a, b) => b.data.published_date.valueOf() - a.data.published_date.valueOf(),
  );

  // Hidden categories (test content) and their posts stay out
  const categories = (await getCollection('categories')).filter((category) => !category.data.hidden);

  const post_line = (post: (typeof posts)[number]) => {
    const description = post.data.short_description ?? post.data.description;
    return `- [${post.data.title}](${url(`/${post.id.substring(5)}/`)})${description ? `: ${description}` : ''}`;
  };

  const sections = categories
    .map((category) => {
      const list = posts.filter((post) => post.data.categories.some((cat) => cat.id === category.id));
      if (list.length === 0) return null;
      return [
        `## ${category.data.title}`,
        '',
        category.data.description ?? '',
        '',
        ...list.map(post_line),
      ].join('\n');
    })
    .filter(Boolean);

  const body = `
# ${SITE_TITLE}

> ${SITE_DESCRIPTION}

NullLab is a personal blog about development and research, with anime reviews alongside. Posts are written by hand; each one below links to its HTML page.

- [Home](${url('/')}): Latest posts
- [All categories](${url('/category/')}): Every topic, with a short description
${categories.map((category) => `- [${category.data.title}](${url(`/category/${category.id}/`)})${category.data.description ? `: ${category.data.description}` : ''}`).join('\n')}

${sections.join('\n\n')}

## Optional

- [RSS feed](${url('/rss.xml')})
- [Sitemap](${url('/sitemap-index.xml')})
- [Privacy policy](${url('/privacy-policy/')})
- [Terms and conditions](${url('/terms-and-conditions/')})
`.trim() + '\n';

  return new Response(body, {
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
    },
  });
};
