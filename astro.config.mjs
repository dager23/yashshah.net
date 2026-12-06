import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';

// https://astro.build/config
export default defineConfig({
  site: 'https://yashshah.net',
  trailingSlash: 'never',
  // /writing -> /blog is a real 301 in vercel.json; an Astro redirect here would also
  // emit a meta-refresh HTML page, which is a weaker signal and would rank alongside it
  integrations: [sitemap()],
  build: {
    format: 'directory',
  },
});
