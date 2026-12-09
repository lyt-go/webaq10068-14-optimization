.PHONY: install frontend build preview verify-storage verify-vue

install:
	cd frontend && npm ci

frontend:
	cd frontend && npm run dev

build:
	cd frontend && npm run build

# gzip 生产预览（Vite preview 内置 gzip；/storage 由配置指向轻量 storage.html 入口）
preview: build
	cd frontend && npm run preview -- --host 127.0.0.1 --port 4173 --strictPort

# 端到端自检：先在 4173 启动 preview（make preview），再运行脚本
verify-storage:
	PLAYWRIGHT_BROWSERS_PATH=/opt/s11-playwright-browsers node verify/verify-all.cjs

verify-vue:
	PLAYWRIGHT_BROWSERS_PATH=/opt/s11-playwright-browsers node verify/verify-vue.cjs
