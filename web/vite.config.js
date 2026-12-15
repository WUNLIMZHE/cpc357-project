import path from 'node:path'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'

// https://vite.dev/config/
export default defineConfig({
  devtools: {
    // Remove this `apply` property to enable devtools for build as well
    apply: 'serve',
  },
  plugins: [
    react(),
    tailwindcss(),
    // Installable app (FloodSense_Setup_Guide.md §11.4)
    VitePWA({
      registerType: 'autoUpdate',
      manifest: {
        name: 'FloodSense',
        short_name: 'FloodSense',
        description: 'Urban drainage monitoring and flash flood early warning',
        theme_color: '#1e3a8a',
        background_color: '#f8fafc',
        display: 'standalone',
        start_url: '/public',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
        ],
      },
    }),
  ],
  resolve: {
    alias: { '@': path.resolve(import.meta.dirname, 'src') },
  },
  // Tests always run against the mock backend, even when CI (or a local .env)
  // sets VITE_DATA_SOURCE=live for the production build.
  test: { environment: 'node', env: { VITE_DATA_SOURCE: 'mock' } },
})
