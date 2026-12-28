import { cp, mkdir, readFile, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const projectDirectory = fileURLToPath(new URL('../', import.meta.url))
const outputDirectory = path.join(projectDirectory, 'dist')
const metadata = JSON.parse(await readFile(path.join(projectDirectory, 'src/pageMetadata.json'), 'utf8'))
const faqHtml = await readFile(path.join(projectDirectory, 'src/pages/faq.html'), 'utf8')
const baseHtml = await readFile(path.join(outputDirectory, 'index.html'), 'utf8')
const businessUrl = 'https://integrityglassservices.com'

const priorities = {
  '/': '1.0',
  '/services': '0.9',
  '/pricing': '0.7',
  '/promise': '0.7',
  '/faq': '0.7',
  '/contact': '0.8',
  '/adas-calibration': '0.8',
}

const breadcrumbNames = {
  '/services': 'Services',
  '/pricing': 'Pricing',
  '/promise': 'Our Promise',
  '/faq': 'FAQ',
  '/contact': 'Contact',
  '/adas-calibration': 'ADAS Calibration',
}

function canonicalFor(route) {
  return route === '/' ? `${businessUrl}/` : `${businessUrl}${route}/`
}

function escapeAttribute(value) {
  return value.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;')
}

function updateMeta(html, selector, value) {
  return html.replace(selector, `$1${escapeAttribute(value)}$2`)
}

function jsonLdScript(data) {
  return `<script type="application/ld+json">\n${JSON.stringify(data, null, 2)}\n    </script>\n  `
}

function decodeEntities(text) {
  return text
    .replaceAll('&amp;', '&')
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&quot;', '"')
    .replaceAll('&#39;', "'")
    .replaceAll('&rsquo;', '’')
    .replaceAll('&ldquo;', '“')
    .replaceAll('&rdquo;', '”')
}

function stripTags(html) {
  return decodeEntities(html.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim()
}

function faqSchema() {
  const entries = [...faqHtml.matchAll(/<details[^>]*>\s*<summary>(.*?)<\/summary>\s*<p>(.*?)<\/p>\s*<\/details>/gs)]
  return {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: entries.map(([, question, answer]) => ({
      '@type': 'Question',
      name: stripTags(question.replace(/<span[^>]*>.*?<\/span>/gs, '')),
      acceptedAnswer: { '@type': 'Answer', text: stripTags(answer) },
    })),
  }
}

for (const [route, page] of Object.entries(metadata)) {
  const routeHtml = route === '/' ? baseHtml : (() => {
    let html = baseHtml
    html = html.replace(/(<title>).*?(<\/title>)/, `$1${page.title}$2`)
    html = updateMeta(html, /(<meta name="description" content=")[^"]*("\s*\/?>)/, page.description)
    html = updateMeta(html, /(<meta name="keywords" content=")[^"]*("\s*\/?>)/, page.keywords)
    html = updateMeta(html, /(<meta property="og:title" content=")[^"]*("\s*\/?>)/, page.title)
    html = updateMeta(html, /(<meta property="og:description" content=")[^"]*("\s*\/?>)/, page.description)
    html = updateMeta(html, /(<meta property="og:url" content=")[^"]*("\s*\/?>)/, canonicalFor(route))
    html = updateMeta(html, /(<meta name="twitter:title" content=")[^"]*("\s*\/?>)/, page.title)
    html = updateMeta(html, /(<meta name="twitter:description" content=")[^"]*("\s*\/?>)/, page.description)
    html = updateMeta(html, /(<link rel="canonical" href=")[^"]*("\s*\/?>)/, canonicalFor(route))

    const extraSchemas = [{
      '@context': 'https://schema.org',
      '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'Home', item: `${businessUrl}/` },
        { '@type': 'ListItem', position: 2, name: breadcrumbNames[route], item: canonicalFor(route) },
      ],
    }]
    if (route === '/faq') extraSchemas.push(faqSchema())

    return html.replace('</head>', `${extraSchemas.map(jsonLdScript).join('')}</head>`)
  })()

  const destination = route === '/' ? path.join(outputDirectory, 'index.html') : path.join(outputDirectory, route.slice(1), 'index.html')
  await mkdir(path.dirname(destination), { recursive: true })
  if (route !== '/') await cp(path.join(outputDirectory, 'index.html'), destination)
  await writeFile(destination, routeHtml)
}

// Branded, non-indexable fallback if the host serves this for unknown paths.
let notFoundHtml = baseHtml
notFoundHtml = notFoundHtml.replace(/(<title>).*?(<\/title>)/, '$1Page Not Found | Integrity Glass$2')
notFoundHtml = updateMeta(notFoundHtml, /(<meta name="description" content=")[^"]*("\s*\/?>)/, 'Integrity Glass provides auto glass repair, replacement, calibration, and specialty glass services in Middle Georgia.')
notFoundHtml = updateMeta(notFoundHtml, /(<meta name="robots" content=")[^"]*("\s*\/?>)/, 'noindex, follow')
notFoundHtml = notFoundHtml
  .replace(/\s*<link rel="canonical"[^>]*>/, '')
  .replace(/\s*<meta property="og:url"[^>]*>/, '')
await writeFile(path.join(outputDirectory, '404.html'), notFoundHtml)

// Generate the sitemap from the same metadata so it cannot drift from the routes.
const lastmod = new Date().toISOString().slice(0, 10)
const sitemap = [
  '<?xml version="1.0" encoding="UTF-8"?>',
  '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
  ...Object.keys(metadata).map((route) => `  <url><loc>${canonicalFor(route)}</loc><lastmod>${lastmod}</lastmod><priority>${priorities[route]}</priority></url>`),
  '</urlset>',
  '',
].join('\n')
await writeFile(path.join(outputDirectory, 'sitemap.xml'), sitemap)

console.log('Prepared static route entries and route-specific metadata in dist/.')
