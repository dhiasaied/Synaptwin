import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

const gateway = process.env.SYNAPTWIN_GATEWAY || 'http://127.0.0.1:5441'
const proxy = {
  '/api': { target: gateway },
  '/ws': { target: gateway, ws: true },
}

// The same policy as docker/nginx.conf, so the browser tests run under it.
const headers = {
  'Content-Security-Policy':
    "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self' blob: data:; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
}

export default defineConfig({
  plugins: [react()],
  server: { port: 5440, strictPort: true, proxy },
  preview: { port: 5440, strictPort: true, proxy, headers },
  build: {
    assetsInlineLimit: 0, // the content security policy allows files, not data: fonts
    chunkSizeWarningLimit: 900,
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            { name: 'three', test: /node_modules[\\/](three|three-stdlib)[\\/]/ },
            { name: 'motion', test: /node_modules[\\/](gsap|lenis)[\\/]/ },
          ],
        },
      },
    },
  },
  test: { environment: 'jsdom', include: ['tests/**/*.test.{js,jsx}'], globals: true },
})
