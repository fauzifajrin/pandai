import { fileURLToPath } from 'node:url'
import tailwindcss from '@tailwindcss/vite'
import { tanstackRouter } from '@tanstack/router-plugin/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'

const apiPort = process.env.PORT ?? '8787'

export default defineConfig({
  plugins: [
    tanstackRouter({ target: 'react', autoCodeSplitting: true }),
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'autoUpdate',
      manifest: {
        name: 'Pandai',
        short_name: 'Pandai',
        lang: 'id',
        display: 'standalone',
        // `/` is the company website on the server; the installed app opens on its dashboard.
        start_url: '/dashboard',
        scope: '/',
        theme_color: '#0F2A44',
        background_color: '#F6F7F9',
        icons: [
          { src: '/icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' },
          { src: '/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          {
            src: '/icon-maskable-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ],
      },
      // Company websites (incl. the home page at `/`) are pages of their own, not the app.
      // `directoryIndex: ''` stops the precache answering `/` with the app's index.html.
      workbox: {
        directoryIndex: '',
        navigateFallbackDenylist: [/^\/api\//, /^\/w\//, /^\/(\?.*)?$/],
      },
    }),
  ],
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  server: {
    port: 5173,
    strictPort: true,
    proxy: {
      '/api': `http://localhost:${apiPort}`,
      '/w/': `http://localhost:${apiPort}`,
    },
  },
})
