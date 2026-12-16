/// <reference types="vitest/config" />
import { fileURLToPath } from 'node:url'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// The label face ships with forge-ui; the app uses that file rather than a second copy.
const forgeUIStatic = fileURLToPath(new URL('../../ui/forge_ui/static', import.meta.url))

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
      '@forge-ui-static': forgeUIStatic,
    },
  },
  build: {
    // dist/ keeps its .keep file, so the Go module builds before the page does (scripts/clean.mjs
    // empties the rest first).
    emptyOutDir: false,
    target: 'es2022',
    // Nothing comes from another host, and nothing is inlined as data: a font or script file is a file.
    assetsInlineLimit: 0,
    // The page comes from the binary over loopback, in one piece: no network to split it for.
    chunkSizeWarningLimit: 2000,
  },
  server: {
    // `forge-dash serve --dev http://127.0.0.1:5173` proxies the page to this server.
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
    fs: { allow: ['.', forgeUIStatic] },
  },
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
    css: false,
  },
})
