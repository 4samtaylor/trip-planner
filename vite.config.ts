import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

/* A plain static build for GitHub Pages, served from /trip-planner/. */
export default defineConfig({
  base: '/trip-planner/',
  plugins: [react()],
  build: { outDir: 'dist', sourcemap: false, chunkSizeWarningLimit: 900 },
})
