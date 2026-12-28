#!/usr/bin/env node
/**
 * SEO validation for the production build (dist/).
 * Runs after `npm run build` locally and in the GitHub Pages workflow.
 *
 * Checks the static HTML head, structured data, sitemap, robots.txt, 404 page,
 * web manifest, social image, icons and every local link/asset in the built pages.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(ROOT, 'dist');
const SITE = 'https://omaromaryasser6-cyber.github.io/omar-yasser-portfolio/';
const ORIGIN = 'https://omaromaryasser6-cyber.github.io';

let failed = 0;
let passed = 0;
const check = (name, ok, detail = '') => {
  if (ok) passed += 1;
  else failed += 1;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail && !ok ? `  -- ${detail}` : ''}`);
};

const read = (rel) => {
  const file = path.join(DIST, rel);
  return fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
};
const attr = (html, re) => (html.match(re) || [])[1] || '';
const decode = (s) =>
  s
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&rsquo;|&lsquo;/g, "'")
    .replace(/&mdash;/g, '—')
    .replace(/&middot;/g, '·');

if (!fs.existsSync(path.join(DIST, 'index.html'))) {
  console.error('dist/index.html not found — run `npm run build` first.');
  process.exit(1);
}

const index = read('index.html');
const admin = read('admin/index.html');
const notFound = read('404.html');
const base = attr(index, /src="([^"]*?)assets\/main-[^"]+\.js"/) || '/';
const resolveDist = (urlPath) => {
  let rel = urlPath.replace(/^https?:\/\/[^/]+/i, '').split(/[?#]/)[0];
  if (rel.startsWith(base)) rel = rel.slice(base.length);
  else if (rel.startsWith('/')) rel = rel.slice(1);
  else if (urlPath.startsWith('.')) rel = urlPath.replace(/^\.\//, '');
  return path.join(DIST, rel);
};
const localExists = (url) => {
  if (!url || /^(?:https?:|mailto:|tel:|#)/i.test(url)) return true;
  return fs.existsSync(resolveDist(url));
};

/* ---------------------------------------------------------------- 1. head */
const title = decode(attr(index, /<title>([^<]+)<\/title>/));
const desc = decode(attr(index, /<meta\s+name="description"\s+content="([^"]+)"/));
const canonical = attr(index, /<link\s+rel="canonical"\s+href="([^"]+)"/);
const robots = attr(index, /<meta\s+name="robots"\s+content="([^"]+)"/);
const lang = attr(index, /<html[^>]*\blang="([^"]+)"/);
check('index.html: language is set to English', lang === 'en');
check('index.html: title present and 15–65 characters', title.length >= 15 && title.length <= 65, `${title.length} chars: ${title}`);
check('index.html: title names Omar Yasser and his roles', /Omar Yasser/.test(title) && /Video Editor/.test(title) && /Motion Graphics/.test(title));
check('index.html: meta description present and 70–165 characters', desc.length >= 70 && desc.length <= 165, `${desc.length} chars`);
check('index.html: meta description names Omar Yasser and the core services', /Omar Yasser/.test(desc) && /video editor/i.test(desc) && /motion graphics/i.test(desc));
check('index.html: robots allows indexing (index, follow, no noindex)', /(^|,\s*)index/.test(robots) && /follow/.test(robots) && !/noindex/i.test(robots), robots);
check('index.html: canonical URL is the live HTTPS URL', canonical === SITE, canonical);
check('index.html: charset + responsive viewport + theme-color present', /<meta charset="UTF-8"/i.test(index) && /name="viewport"/.test(index) && /name="theme-color"/.test(index));
check('index.html: author meta present', /<meta name="author" content="Omar Yasser"/.test(index));
const gscTag = attr(index, /<meta\s+name="google-site-verification"\s+content="([^"]+)"/);
check('index.html: Google Search Console verification meta tag present in <head>', /^[A-Za-z0-9_-]{20,}$/.test(gscTag) && index.indexOf('google-site-verification') < index.indexOf('</head>'), gscTag);

/* ------------------------------------------------------------- 2. social */
const ogTitle = decode(attr(index, /<meta\s+property="og:title"\s+content="([^"]+)"/));
const ogDesc = decode(attr(index, /<meta\s+property="og:description"\s+content="([^"]+)"/));
const ogUrl = attr(index, /<meta\s+property="og:url"\s+content="([^"]+)"/);
const ogImage = attr(index, /<meta\s+property="og:image"\s+content="([^"]+)"/);
const ogType = attr(index, /<meta\s+property="og:type"\s+content="([^"]+)"/);
const ogW = attr(index, /<meta\s+property="og:image:width"\s+content="([^"]+)"/);
const ogH = attr(index, /<meta\s+property="og:image:height"\s+content="([^"]+)"/);
const twCard = attr(index, /<meta\s+name="twitter:card"\s+content="([^"]+)"/);
const twImage = attr(index, /<meta\s+name="twitter:image"\s+content="([^"]+)"/);
const twTitle = decode(attr(index, /<meta\s+name="twitter:title"\s+content="([^"]+)"/));
check('Open Graph: title, description, type and url are complete', Boolean(ogTitle && ogDesc && ogType && ogUrl === SITE), JSON.stringify({ ogTitle, ogType, ogUrl }));
check('Open Graph: image is an absolute HTTPS 1200×630 JPEG that exists in dist', ogImage.startsWith(`${ORIGIN}/`) && ogW === '1200' && ogH === '630' && /og:image:type" content="image\/jpeg"/.test(index) && localExists(ogImage), ogImage);
check('Open Graph: image alt + site_name + locale present', /og:image:alt/.test(index) && /og:site_name/.test(index) && /og:locale" content="en_US"/.test(index));
check('Open Graph: type is profile with first/last name', ogType === 'profile' && /profile:first_name" content="Omar"/.test(index) && /profile:last_name" content="Yasser"/.test(index));
check('Twitter/X: summary_large_image card with title, description and same absolute image', twCard === 'summary_large_image' && twTitle === title && twImage === ogImage && /name="twitter:description"/.test(index) && /name="twitter:image:alt"/.test(index));

/* -------------------------------------------------------- 3. icons & files */
const manifestHref = attr(index, /<link\s+rel="manifest"\s+href="([^"]+)"/);
check('Favicon metadata: SVG + 32/48/96 PNG + apple-touch-icon all referenced and built', ['favicon.svg', 'icons/favicon-32x32.png', 'icons/favicon-48x48.png', 'icons/favicon-96x96.png', 'icons/apple-touch-icon.png'].every((p) => index.includes(p) && fs.existsSync(path.join(DIST, p))));
check('Web manifest is linked, built and valid JSON with 192 + 512 icons', (() => {
  try {
    const m = JSON.parse(read('site.webmanifest'));
    return manifestHref.endsWith('site.webmanifest') && m.icons.length === 2 && m.icons.every((i) => fs.existsSync(path.join(DIST, i.src))) && m.name.includes('Omar Yasser');
  } catch {
    return false;
  }
})());

/* -------------------------------------------------------- 4. structured data */
let graph = [];
let ldValid = true;
try {
  const blocks = [...index.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => JSON.parse(m[1]));
  ldValid = blocks.length === 1;
  graph = blocks.flatMap((b) => b['@graph'] || [b]);
} catch (error) {
  ldValid = false;
  console.log('  JSON-LD parse error:', error.message);
}
const node = (type) => graph.find((n) => n['@type'] === type) || {};
const person = node('Person');
const website = node('WebSite');
const profile = node('ProfilePage');
check('JSON-LD parses and contains ProfilePage, Person and WebSite', ldValid && Boolean(profile['@type'] && person['@type'] && website['@type']));
check('JSON-LD Person: name, Arabic alternate name, job title, description, portrait', person.name === 'Omar Yasser' && person.alternateName === 'عمر ياسر' && person.jobTitle === 'Video Editor & Motion Graphics Designer' && person.description.length > 60 && person.image?.url === `${SITE}assets/images/profile/omar.webp` && localExists(person.image.url));
check('JSON-LD Person: knowsAbout, occupation, verified phone numbers and profile links', Array.isArray(person.knowsAbout) && person.knowsAbout.includes('Video Editing') && person.knowsAbout.includes('Motion Graphics') && person.hasOccupation?.length === 2 && Array.isArray(person.telephone) && person.telephone.includes('+201140952597') && person.sameAs?.length === 2 && person.sameAs.every((u) => u.startsWith('https://') && !/instagram\.com\/\?/.test(u)));
check('JSON-LD WebSite + ProfilePage reference each other and the Person', website.url === SITE && website.publisher?.['@id'] === person['@id'] && profile.url === SITE && profile.mainEntity?.['@id'] === person['@id'] && profile.isPartOf?.['@id'] === website['@id'] && profile.inLanguage === 'en' && website.inLanguage === 'en');
check('JSON-LD: every @id/url is absolute HTTPS on the live origin', graph.every((n) => !n.url || n.url.startsWith(`${ORIGIN}/`)) && JSON.stringify(graph).indexOf('"url":"/') === -1);

/* -------------------------------------------------- 5. crawlability & fallback */
const noscript = attr(index, /<noscript>([\s\S]*?)<\/noscript>/);
check('index.html: <noscript> fallback contains an H1, real work titles, services and contact links', /<h1>[^<]*Omar Yasser/.test(noscript) && /Rosy Gym/.test(noscript) && /Professional Video Editing/.test(noscript) && /tel:\+201140952597/.test(noscript) && /wa\.me\/201129609053/.test(noscript));
check('index.html: no unresolved %BASE_URL% / %VITE_*% placeholders', !/%[A-Z_]+%/.test(index));
check('index.html: performance hints (hero image preload + Supabase preconnect) present', /rel="preload"[\s\S]{0,160}assets\/images\/profile\/omar\.webp/.test(index) && /rel="preconnect" href="https:\/\/qgdtwwkaaottbinokoqn\.supabase\.co"/.test(index));
check('admin: noindex, nofollow stays in place (not indexed)', /<meta name="robots" content="noindex, nofollow, noarchive"/.test(admin));
check('404.html: built with a noindex directive and working base-aware links', /<meta name="robots" content="noindex, follow"/.test(notFound) && /href="%[A-Z_]+%/.test(notFound) === false && notFound.includes(`href="${base}"`) && notFound.includes(`href="${base}#work"`) && notFound.includes(`href="${base}#contact"`) && !/%[A-Z_]+%/.test(notFound));

/* ------------------------------------------------------------ 6. sitemap/robots */
const sitemap = read('sitemap.xml');
const robotsTxt = read('robots.txt');
check('sitemap.xml exists, is well-formed XML and lists the canonical homepage exactly once', /^<\?xml version="1\.0" encoding="UTF-8"\?>/.test(sitemap.trim()) && /<urlset xmlns="http:\/\/www\.sitemaps\.org\/schemas\/sitemap\/0\.9"/.test(sitemap) && (sitemap.match(/<loc>/g) || []).length === 1 && sitemap.includes(`<loc>${SITE}</loc>`));
check('sitemap.xml: valid lastmod + image entries that resolve to built files', /<lastmod>\d{4}-\d{2}-\d{2}<\/lastmod>/.test(sitemap) && [...sitemap.matchAll(/<image:loc>([^<]+)<\/image:loc>/g)].every((m) => m[1].startsWith(`${ORIGIN}/`) && localExists(m[1]) && fs.statSync(resolveDist(m[1])).size > 1000));
check('sitemap.xml does not list admin or the 404 page', !/\/admin\/|404\.html/.test(sitemap));
check('robots.txt exists, allows crawling and points at the sitemap', /User-agent: \*/.test(robotsTxt) && /Allow: \//.test(robotsTxt) && /Sitemap: https:\/\/omaromaryasser6-cyber\.github\.io\/omar-yasser-portfolio\/sitemap\.xml/.test(robotsTxt) && !/^Disallow:\s*\/\s*$/m.test(robotsTxt));
check('humans.txt + .nojekyll exist in dist', fs.existsSync(path.join(DIST, 'humans.txt')) && fs.existsSync(path.join(DIST, '.nojekyll')));

/* --------------------------------------------------------- 7. local links/assets */
for (const [name, html] of [['index.html', index], ['404.html', notFound], ['admin/index.html', admin]]) {
  const refs = [...html.matchAll(/(?:href|src)="([^"#][^"]*)"/g)].map((m) => m[1]).filter((u) => !/^(?:https?:|mailto:|tel:|data:|#)/i.test(u));
  const missing = [...new Set(refs)].filter((u) => !localExists(u));
  check(`${name}: all ${new Set(refs).size} local links/assets exist in dist`, missing.length === 0, missing.slice(0, 6).join(', '));
}
const noscriptHash = [...noscript.matchAll(/href="#([^"]+)"/g)].map((m) => m[1]);
check('index.html noscript: internal section links point to real ids', noscriptHash.length >= 4 && noscriptHash.every((id) => new RegExp(`id="${id}"`).test(noscript)));

console.log(`\nSUMMARY [seo-check]: ${passed}/${passed + failed} passed`);
process.exit(failed === 0 ? 0 : 1);
