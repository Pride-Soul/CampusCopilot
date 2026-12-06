import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig(({ mode }) => {
  // 后端端口与根目录 .env 的 API_PORT 保持一致，默认 3001（SPEC 2.2）
  const env = loadEnv(mode, process.cwd(), '');
  const apiPort = env.API_PORT || '3001';
  // 现场演示：只有 Android 包构建（gradle 设置 CAMPUS_PHONE_AI=1）才把 .env 里的 AI 配置打进前端，网页构建永远不带密钥
  const phoneAi = process.env.CAMPUS_PHONE_AI === '1' && env.AI_API_KEY && env.AI_MODEL
    ? {
      baseURL: env.AI_BASE_URL || 'https://api.deepseek.com',
      apiKey: env.AI_API_KEY,
      model: env.AI_MODEL,
      modelDeep: env.AI_MODEL_DEEP || '',
      jsonMode: env.AI_JSON_MODE !== 'false',
    }
    : null;
  const proxy = { '/api': { target: `http://localhost:${apiPort}`, changeOrigin: true } };

  return {
    plugins: [react(), tailwindcss()],
    define: { __PHONE_AI__: JSON.stringify(phoneAi) },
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
