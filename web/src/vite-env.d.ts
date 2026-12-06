/// <reference types="vite/client" />

/** 仅 Android 包构建（CAMPUS_PHONE_AI=1）时注入的内置 AI 配置，其他构建为 null */
declare const __PHONE_AI__: {
  baseURL: string;
  apiKey: string;
  model: string;
  modelDeep: string;
  jsonMode: boolean;
} | null;
