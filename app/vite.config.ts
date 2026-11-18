import path from "path"
import { readFile } from "node:fs/promises"
import { fileURLToPath } from "node:url"
import react from "@vitejs/plugin-react"
import { defineConfig, type Plugin } from "vite"
import { inspectAttr } from 'kimi-plugin-inspect-react'

// onnxruntime-web 在运行时 import('/ort/xxx.mjs?import') 加载 wasm 胶水层。
// /ort/ 是 public 资源，dev 下会被 Vite 拒绝（"file is in /public ... should not be imported"），
// 这里直接按静态文件返回，绕开模块转换；构建后由 nginx/静态服务器直接提供。
function ortRuntime(): Plugin {
  const publicDir = fileURLToPath(new URL('./public', import.meta.url))
  return {
    name: 'serve-ort-runtime',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const url = req.url ?? ''
        if (!url.startsWith('/ort/')) return next()
        const rel = decodeURIComponent(url.split('?')[0]!.slice('/ort/'.length))
        if (!/^[\w.-]+$/.test(rel)) return next()
        readFile(path.join(publicDir, 'ort', rel)).then(
          (body) => {
            res.setHeader(
              'Content-Type',
              rel.endsWith('.wasm') ? 'application/wasm' : 'text/javascript',
            )
            res.setHeader('Cache-Control', 'no-cache')
            res.end(body)
          },
          () => next(),
        )
      })
    },
  }
}

// https://vite.dev/config/
export default defineConfig({
  base: './',
  plugins: [inspectAttr(), react(), ortRuntime()],
  server: {
    port: 3000,
    proxy: {
      '/api/community': {
        target: 'http://127.0.0.1:3100',
        changeOrigin: true,
      },
      // 豆瓣图片直连代理（导出海报时避免跨域污染画布）
      '/api/img': {
        target: 'https://img1.doubanio.com',
        changeOrigin: true,
        rewrite: (p) => p.replace(/^\/api\/img/, ''),
        headers: { Referer: 'https://www.douban.com/' },
      },
      // 注意：'/api/douban' 是以下两条的前缀，必须排在它们之后，
      // 否则 douban-www / douban-movie 的请求会先命中 douban 规则（已因此报过 404）
      '/api/douban-www': {
        target: 'https://www.douban.com',
        changeOrigin: true,
        rewrite: (p) => p.replace(/^\/api\/douban-www/, ''),
        headers: {
          Referer: 'https://www.douban.com/',
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36',
        },
      },
      '/api/douban-movie': {
        target: 'https://movie.douban.com',
        changeOrigin: true,
        rewrite: (p) => p.replace(/^\/api\/douban-movie/, ''),
        headers: {
          Referer: 'https://movie.douban.com/',
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36',
        },
      },
      // 豆瓣移动端公开接口代理（解决跨域与 Referer 校验）
      '/api/douban': {
        target: 'https://m.douban.com',
        changeOrigin: true,
        rewrite: (p) => p.replace(/^\/api\/douban/, '/rexxar/api/v2'),
        headers: {
          Referer: 'https://m.douban.com/',
          'User-Agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 16_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.6 Mobile/15E148 Safari/604.1',
        },
      },
    },
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
});
