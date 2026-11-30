import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { createRequire } from 'node:module'
import { readFileSync, existsSync } from 'node:fs'
import { dirname, join } from 'node:path'

// Self-host MediaPipe's vision wasm (background blur) at /mediapipe/* so the
// app never depends on a third-party CDN at runtime. Dev: served from
// node_modules. Build: emitted as static assets next to index.html.
/** @returns {import('vite').Plugin} */
function mediapipeWasm() {
  const require = createRequire(import.meta.url)
  const wasmDir = join(dirname(require.resolve('@mediapipe/tasks-vision')), 'wasm')
  const files = ['vision_wasm_internal.js', 'vision_wasm_internal.wasm']
  return {
    name: 'a-meet-mediapipe-wasm',
    configureServer(server) {
      server.middlewares.use('/mediapipe', (req, res, next) => {
        const name = (req.url ?? '').replace(/^\//, '').split('?')[0]
        const file = join(wasmDir, name)
        if (!files.includes(name) || !existsSync(file)) return next()
        res.setHeader('Content-Type', name.endsWith('.wasm') ? 'application/wasm' : 'text/javascript')
        res.end(readFileSync(file))
      })
    },
    generateBundle() {
      for (const name of files) {
        this.emitFile({ type: 'asset', fileName: `mediapipe/${name}`, source: readFileSync(join(wasmDir, name)) })
      }
    },
  }
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), mediapipeWasm()],
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: 'http://localhost:5000',
        changeOrigin: true,
      },
    },
  },
})
