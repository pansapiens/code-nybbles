import { copyFileSync, readFileSync } from 'node:fs'
import { fileURLToPath, URL } from 'node:url'

import { defineConfig, type Plugin } from 'vite'
import vue from '@vitejs/plugin-vue'
import vueDevTools from 'vite-plugin-vue-devtools'
import { VitePWA } from 'vite-plugin-pwa'
import { parse } from 'yaml'

/** The build's name, topics and hosts (plans/04 §8.1). `FLAVOUR=<name>` picks flavours/<name>.yaml. */
const flavour = parse(
  readFileSync(new URL(`../flavours/${process.env.FLAVOUR ?? 'brain-nybbles'}.yaml`, import.meta.url), 'utf8'),
) as { name: string; shortName: string; description: string; base: string; connectSrc?: string[] }
// Vite reads VITE_* from process.env: the app sees them in import.meta.env, index.html as %VITE_...%.
Object.assign(process.env, {
  VITE_APP_NAME: flavour.name,
  VITE_APP_DESCRIPTION: flavour.description,
  VITE_CONNECT_SRC: (flavour.connectSrc ?? []).join(' '),
})

// The Capacitor build serves from the WebView origin root (pnpm build:android).
const BASE = process.env.VITE_BASE ?? flavour.base

/** GitHub Pages has no rewrites: serve the SPA shell for cold deep links (plans/01 §5.5). */
function spaFallback(): Plugin {
  let outDir = 'dist'
  return {
    name: 'spa-404-fallback',
    apply: 'build',
    configResolved: (c) => void (outDir = c.build.outDir),
    closeBundle: () => copyFileSync(`${outDir}/index.html`, `${outDir}/404.html`),
  }
}

export default defineConfig({
  base: BASE,
  // Small font subsets would otherwise be inlined as data: URIs, which the CSP's font-src 'self' blocks.
  build: { assetsInlineLimit: (file) => (file.endsWith('.woff2') ? false : undefined) },
  plugins: [
    vue(),
    vueDevTools(),
    VitePWA({
      registerType: 'prompt',
      includeAssets: ['favicon.svg', 'icons/apple-touch-icon.png'],
      manifest: {
        id: BASE,
        name: flavour.name,
        short_name: flavour.shortName,
        description: flavour.description,
        start_url: BASE,
        scope: BASE,
        display: 'standalone',
        orientation: 'portrait',
        theme_color: '#7C4DFF',
        background_color: '#FFFFFF',
        categories: ['education'],
        icons: [
          { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
        shortcuts: [
          { name: 'Continue lesson', url: BASE },
          { name: 'Practice', url: `${BASE}practice` },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,woff2,json}'],
        // Fonts load a subset only when its characters appear; content is English, so precache latin only.
        globIgnores: ['**/*-{cyrillic,cyrillic-ext,greek,greek-ext,vietnamese}-wght-*.woff2'],
        navigateFallback: `${BASE}index.html`,
      },
    }),
    spaFallback(),
  ],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
})
