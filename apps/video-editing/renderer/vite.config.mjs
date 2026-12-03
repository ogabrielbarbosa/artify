import path from 'node:path'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

// A interface do app (React + Tailwind, os mesmos tokens do apps/web). Sai em src/ui, que a janela carrega.
export default defineConfig({
  root: import.meta.dirname,
  base: './',
  plugins: [
    react(),
    tailwindcss(),
    // Só no `npm run dev`: a CSP do index.html barra o script inline do React Refresh (recarga na hora).
    { name: 'dev-sem-csp', apply: 'serve', transformIndexHtml: (html) => html.replace(/<meta http-equiv="Content-Security-Policy"[^>]*>\s*/, '') },
  ],
  server: { port: 5199, strictPort: true, host: '127.0.0.1' },
  // O documento do Canva é o mesmo do servidor: o módulo puro de packages/render, direto do fonte.
  resolve: {
    alias: {
      '@canvas': path.resolve(import.meta.dirname, '../../../packages/render/src/canvas-entry.ts'),
      '@render-hash': path.resolve(import.meta.dirname, '../../../packages/render/src/hash.ts'),
    },
  },
  build: { outDir: path.resolve(import.meta.dirname, '../src/ui'), emptyOutDir: true, chunkSizeWarningLimit: 2000 },
})
