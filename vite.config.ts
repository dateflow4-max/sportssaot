import { homedir } from 'node:os'
import { whop } from '@whop/cli/vite'
import { defineConfig, type Plugin } from 'vite'
import { devtools } from '@tanstack/devtools-vite'

import { tanstackStart } from '@tanstack/react-start/plugin/vite'

import viteReact from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { cloudflare } from '@cloudflare/vite-plugin'

// The build is uploaded to Whop hosting and can be copied into every copy of
// the store, so it carries no path from the computer that built it: the
// project folder becomes `.` and the home folder `~`, in code, source maps
// and assets alike. (TanStack writes each route's absolute file path into its
// server manifest, and source maps carry transformed source.)
function stripLocalPaths(): Plugin {
  let root = ''
  const home = homedir()
  // Only a home folder at least two levels deep (`/Users/name`,
  // `/home/name`) is safe to replace everywhere; `/root` could be part of
  // anything.
  const homeParts = home.split(/[\\/]/).filter(Boolean)
  const replaceHome = homeParts.length >= 2

  function variants(path: string): string[] {
    const back = path.replaceAll('/', '\\')
    return [...new Set([path, back, back.replaceAll('\\', '\\\\')])]
  }

  function scrub(text: string): string {
    let out = text
    for (const path of variants(root)) out = out.replaceAll(path, '.')
    if (replaceHome) {
      for (const path of variants(home)) out = out.replaceAll(path, '~')
    }
    return out
  }

  return {
    name: 'strip-local-paths',
    apply: 'build',
    enforce: 'post',
    configResolved(config) {
      root = config.root.replace(/[\\/]+$/, '')
    },
    generateBundle(_options, bundle) {
      if (!root) return
      for (const file of Object.values(bundle)) {
        if (file.type === 'chunk') {
          file.code = scrub(file.code)
          const map = file.map
          if (map) {
            map.sources = map.sources.map(scrub)
            if (map.sourcesContent) {
              map.sourcesContent = map.sourcesContent.map((source) =>
                typeof source === 'string' ? scrub(source) : source,
              )
            }
            if (typeof map.file === 'string') map.file = scrub(map.file)
          }
        } else if (typeof file.source === 'string') {
          file.source = scrub(file.source)
        } else if (/\.(map|js|mjs|json|css|html|txt)$/.test(file.fileName)) {
          const text = new TextDecoder().decode(file.source)
          const clean = scrub(text)
          if (clean !== text) file.source = new TextEncoder().encode(clean)
        }
      }
    },
  }
}

const config = defineConfig({
  resolve: { tsconfigPaths: true },
  plugins: [
    whop({ disableTanstackDevtools: true }),
    devtools(),
    cloudflare({ viteEnvironment: { name: 'ssr' } }),
    tailwindcss(),
    tanstackStart(),
    viteReact(),
    stripLocalPaths(),
  ],
})

export default config
