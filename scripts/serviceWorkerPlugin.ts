import { createHash } from 'node:crypto'
import { readdir, readFile, writeFile } from 'node:fs/promises'
import { join, relative, resolve, sep } from 'node:path'
import type { Plugin } from 'vite'

/** Text in the service worker that the build replaces with the files to keep. */
const PLACEHOLDER = '__ARBOLADO_SW_BUILD__'
/** Built files the service worker keeps for offline use, relative to the output folder. */
const KEPT_FILES = /^(index\.html|favicon\.ico|manifest\.webmanifest|assets\/.+|imgs\/.+)$/

/**
 * Builds the service worker (`src/serviceWorker/sw.ts`) to `/sw.js`, filling in the files it keeps for offline use:
 * the page, its code and styles, and the images it shows. Each file gets a hash of its contents, so that updates only
 * download what changed, and the service worker gets a version from all of them, so that it changes when any does.
 *
 * @return The plugin.
 */
export default function serviceWorkerPlugin(): Plugin {
  /** Absolute path of the output folder. */
  let outDir: string
  return {
    name: 'arbolado:service-worker',
    apply: 'build',
    config: () => ({
      build: {
        rollupOptions: {
          input: { index: 'index.html', sw: 'src/serviceWorker/sw.ts' },
          // It must keep its name, the one the page registers
          output: { entryFileNames: (chunk) => chunk.name === 'sw' ? 'sw.js' : 'assets/[name]-[hash].js' },
        },
      },
    }),
    configResolved(config) {
      outDir = resolve(config.root, config.build.outDir)
    },
    // Once everything is written, the public folder's files included
    async closeBundle(error?: Error) {
      if (error) return
      const entries = await readdir(outDir, { recursive: true, withFileTypes: true })
      const paths = entries
        .filter((entry) => entry.isFile())
        .map((entry) => relative(outDir, join(entry.parentPath, entry.name)).split(sep).join('/'))
        .filter((path) => KEPT_FILES.test(path))
        .sort()
      const version = createHash('sha256')
      const files: [string, string][] = []
      for (const path of paths) {
        const revision = createHash('sha256').update(await readFile(join(outDir, path))).digest('hex').slice(0, 16)
        files.push([`/${path}`, revision])
        version.update(`${path} ${revision}\n`)
      }
      const build = { version: version.digest('hex').slice(0, 16), files }
      const swPath = join(outDir, 'sw.js')
      const code = await readFile(swPath, 'utf8')
      if (!code.includes(PLACEHOLDER)) throw new Error(`The service worker has no ${PLACEHOLDER} to fill in`)
      // Goes inside a string literal, which the minifier may have made a template one: escaped as JSON, twice, and
      // without template placeholders or ends
      const literal = JSON.stringify(JSON.stringify(build)).slice(1, -1).replace(/[`$]/g, '\\$&')
      await writeFile(swPath, code.replace(PLACEHOLDER, () => literal))
    },
  }
}
