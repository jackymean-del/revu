import { readFileSync } from 'node:fs'
import { defineConfig, loadEnv, type HtmlTagDescriptor, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

/**
 * Opens the connections the first screen needs while the page is still
 * loading: the API, the sign-in service and the edU pack status. Each new
 * connection costs a round trip or three, so starting them early saves the
 * most on a slow network.
 */
function preconnect(mode: string): Plugin {
  const env = loadEnv(mode, process.cwd(), 'VITE_')
  const origins = new Set<string>(['https://schedu-production.up.railway.app'])
  if (env.VITE_API_URL) origins.add(new URL(env.VITE_API_URL).origin)
  // A publishable key names its sign-in host: pk_live_ + base64("host$").
  const key = env.VITE_CLERK_PUBLISHABLE_KEY ?? ''
  const host = key.startsWith('pk_') ? Buffer.from(key.split('_')[2] ?? '', 'base64').toString().replace(/\$$/, '') : ''
  const tags: HtmlTagDescriptor[] = []
  if (/^[a-z0-9.-]+$/i.test(host)) {
    origins.add(`https://${host}`)
    // Clerk's own script, fetched beside the app's instead of after it. Its
    // address uses the major version @clerk/shared asks for by default.
    const major = /packageVersion = "(\d+)\./.exec(readFileSync('node_modules/@clerk/shared/dist/versionSelector.mjs', 'utf8'))?.[1]
    if (major) tags.push({ tag: 'link', attrs: { rel: 'preload', as: 'script', crossorigin: 'anonymous', href: `https://${host}/npm/@clerk/clerk-js@${major}/dist/clerk.browser.js` }, injectTo: 'head-prepend' })
  }
  for (const href of origins) tags.unshift({ tag: 'link', attrs: { rel: 'preconnect', href, crossorigin: '' }, injectTo: 'head-prepend' })
  return { name: 'revu-preconnect', transformIndexHtml: () => tags }
}

export default defineConfig(({ mode }) => ({
  plugins: [react(), tailwindcss(), preconnect(mode)],
  server: {
    port: 5173,
    proxy: { '/api': 'http://localhost:8080', '/v1': 'http://localhost:8080' },
  },
  preview: { port: 4173, proxy: { '/api': 'http://localhost:8080', '/v1': 'http://localhost:8080' } },
  build: { sourcemap: true },
}))
