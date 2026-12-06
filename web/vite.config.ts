import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig(({ mode }) => {
  // 后端端口与根目录 .env 的 API_PORT 保持一致，默认 3001（SPEC 2.2）
  const apiPort = loadEnv(mode, process.cwd(), '').API_PORT || '3001';
  const proxy = { '/api': { target: `http://localhost:${apiPort}`, changeOrigin: true } };

  return {
    plugins: [react(), tailwindcss()],
    server: {
      host: '0.0.0.0',
      port: 5173,
      strictPort: true,   // 端口被占时直接报错，不要悄悄换成 5174
      // 依赖目录如果是软链（真实路径在 web 之外），字体等静态资源会被 /@fs 拦截成 403
      fs: { allow: ['..'] },
      proxy,
    },
    // 生产构建的单端口预览：手机/手表只访问 4173，/api 仍代理到后端
    preview: {
      host: '0.0.0.0',
      port: 4173,
      strictPort: true,
      proxy,
    },
  };
});
