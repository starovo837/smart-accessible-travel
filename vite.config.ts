import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { handleProductApi } from './server/product-api.mjs'
import { handleHuaweiApi } from './server/huawei/api-router.mjs'

export default defineConfig({
  plugins: [
    react(),
    {
      name: 'local-product-and-huawei-api',
      configureServer(server) {
        server.middlewares.use(async (req, res, next) => {
          if (await handleHuaweiApi(req, res)) return
          if (await handleProductApi(req, res)) return
          next()
        })
      },
    },
  ],
  optimizeDeps: { entries: ['index.html'] },
  server: { host: '127.0.0.1', port: 5173, watch: { ignored: ['**/skylens*/**','**/Naiwa/**','**/scientific-figure/**','**/codex-migration/**','**/.studio-upload/**','**/.app-data/**','**/.local-ai/**','**/.huawei-data/**'] } },
})
