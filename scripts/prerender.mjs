import { readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { fileURLToPath, pathToFileURL } from 'node:url'
import path from 'node:path'
import { build } from 'vite'

const projectDirectory = fileURLToPath(new URL('../', import.meta.url))
const outputDirectory = path.join(projectDirectory, 'dist')
const serverOutputDirectory = path.join(projectDirectory, 'dist-server')
const metadata = JSON.parse(await readFile(path.join(projectDirectory, 'src/pageMetadata.json'), 'utf8'))

async function findEntry(directory) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const fullPath = path.join(directory, entry.name)
    if (entry.isDirectory()) {
      const nested = await findEntry(fullPath)
      if (nested) return nested
    } else if (entry.name === 'entry-server.js') {
      return fullPath
    }
  }
  return null
}

try {
  // Bundle the server entry first: going through Rollup handles the
  // CommonJS/ESM interop of react-router-dom that the Vite SSR runner trips on.
  await build({
    root: projectDirectory,
    logLevel: 'warn',
    build: {
      ssr: path.join(projectDirectory, 'src/entry-server.tsx'),
      outDir: serverOutputDirectory,
      emptyOutDir: true,
      rollupOptions: { output: { format: 'es' } },
    },
  })

  const entryFile = await findEntry(serverOutputDirectory)
  if (!entryFile) throw new Error('SSR build did not emit entry-server.js')
  const { render } = await import(pathToFileURL(entryFile).href)

  for (const route of Object.keys(metadata)) {
    const destination = route === '/' ? path.join(outputDirectory, 'index.html') : path.join(outputDirectory, route.slice(1), 'index.html')
    let html = await readFile(destination, 'utf8')

    if (!html.includes('<div id="root"></div>')) {
      throw new Error(`Expected an empty #root in ${destination} before prerendering.`)
    }

    const markup = render(route)
    html = html.replace('<div id="root"></div>', `<div id="root">${markup}</div>`)

    await writeFile(destination, html)
    console.log(`Prerendered ${route} (${Math.round(markup.length / 1024)} KB of markup)`)
  }

  // Prerender the branded 404 fallback written by prepare-deploy so it ships
  // with real markup if the host serves it for unknown paths. Rendering a
  // bogus path selects the catch-all route (src/pages/not-found.html).
  const notFoundDestination = path.join(outputDirectory, '404.html')
  let notFoundHtml = await readFile(notFoundDestination, 'utf8')
  if (!notFoundHtml.includes('<div id="root"></div>')) {
    throw new Error('Expected an empty #root in 404.html before prerendering.')
  }
  const notFoundMarkup = render('/404')
  notFoundHtml = notFoundHtml.replace('<div id="root"></div>', `<div id="root">${notFoundMarkup}</div>`)
  await writeFile(notFoundDestination, notFoundHtml)
  console.log(`Prerendered /404 (${Math.round(notFoundMarkup.length / 1024)} KB of markup)`)
} finally {
  await rm(serverOutputDirectory, { recursive: true, force: true })
}

console.log('Prerendered static HTML for all routes in dist/.')
