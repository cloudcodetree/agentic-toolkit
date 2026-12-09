import createMDX from '@next/mdx';

const preview = process.env.SITE_PREVIEW === '1';

/** @type {import('next').NextConfig} */
const nextConfig = {
  // Every route is a prerendered file in out/, so any static host can serve it.
  output: 'export',
  // The real page is /x/index.html. Links carry the slash so no click costs a redirect.
  trailingSlash: true,
  pageExtensions: ['ts', 'tsx'],
  images: { unoptimized: true },
  reactStrictMode: true,
  poweredByHeader: false,
  eslint: { ignoreDuringBuilds: true },
  // Always defined, so every check on it folds at build time and a production
  // bundle never carries the preview branch.
  env: { NEXT_PUBLIC_SITE_PREVIEW: preview ? '1' : '0' },
};

// Lessons and project write-ups are MDX under content/. GFM gives tables and
// task lists. rehype-slug gives every heading an id, so in-page links resolve.
const withMDX = createMDX({
  extension: /\.mdx$/,
  options: { remarkPlugins: [['remark-gfm']], rehypePlugins: [['rehype-slug']] },
});

export default withMDX(nextConfig);
