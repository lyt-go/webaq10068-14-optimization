import { fileURLToPath, URL } from 'node:url'
import { defineConfig, type Plugin } from 'vite'
import vue from '@vitejs/plugin-vue'

// 让生产预览里的 /storage 直接打开轻量独立存储审计台（storage.html 入口）。
// 该入口只打包存储采样/违规复查所需的纯 TS 领域层与原生 DOM 视图，
// 不加载 Vue / vue-router / 其它模块，保证 720 条记录下首开查询的 JS 传输预算。
function storageDeskPreviewEntry(): Plugin {
  return {
    name: 'storage-desk-preview-entry',
    configurePreviewServer(server) {
      server.middlewares.use((req, _res, next) => {
        if (!req.url) return next()
        const [pathname, search = ''] = req.url.split('?')
        if (pathname === '/storage' || pathname === '/storage/') {
          req.url = `/storage.html${search ? `?${search}` : ''}`
        }
        next()
      })
    },
  }
}

// 各页面从本地数据服务读取记录，入口位于 src/api/local-service.ts。
export default defineConfig({
  plugins: [vue(), storageDeskPreviewEntry()],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  server: {
    host: '127.0.0.1',
    port: 5173,
    // 关掉自动打开页面：起服务时只打印地址，不拉起浏览器
    open: false,
    strictPort: false,
  },
  build: {
    outDir: 'dist',
    rollupOptions: {
      input: {
        app: 'index.html',
        desk: 'desk.html',
        storage: 'storage.html',
      },
    },
    sourcemap: process.env.INTERNAL_DEBUG === '1' ? 'hidden' : false,
  },
})
