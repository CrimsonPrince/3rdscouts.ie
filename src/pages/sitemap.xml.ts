import type { APIRoute } from 'astro';
import siteData from '../data/siteData.json';

export const GET: APIRoute = ({ site }) => {
  const origin = site?.origin ?? 'https://test.3rdscouts.ie';
  const paths = [
    '/',
    '/about/',
    '/sections/',
    ...siteData.sections.map((section) => `/sections/${section.slug}/`),
    '/volunteering/',
    '/our-hall/',
    '/join-us/',
    '/contact/',
    '/privacy-policy/',
  ];

  const urls = paths
    .map((p) => `  <url>\n    <loc>${new URL(p, origin).href}</loc>\n  </url>`)
    .join('\n');

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls}
</urlset>
`;

  return new Response(xml, {
    headers: { 'Content-Type': 'application/xml; charset=utf-8' },
  });
};
