import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    host: '0.0.0.0',
    port: 5173,
    strictPort: true,   // 端口被占时直接报错，不要悄悄换成 5174
    // 依赖目录如果是软链（真实路径在 web 之外），字体等静态资源会被 /@fs 拦截成 403
    fs: { allow: ['..'] },
    proxy: { '/api': { target: 'http://localhost:3001', changeOrigin: true } },
  },
  // 生产构建的单端口预览：手机/手表只访问 4173，/api 仍代理到 3001
  preview: {
    host: '0.0.0.0',
    port: 4173,
    strictPort: true,
    proxy: { '/api': { target: 'http://localhost:3001', changeOrigin: true } },
  },
});
