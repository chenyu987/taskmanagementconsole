import path from "node:path";
import { lingui } from "@lingui/vite-plugin";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { VitePWA } from "vite-plugin-pwa";

export default defineConfig({
  plugins: [
    react(),
    // 中英双语：Lingui 宏在编译时原生转换，.po 翻译文件导入时即时编译（见 CLAUDE.md「多语言」）
    lingui({ macroTransform: true }),
    tailwindcss(),
    // PWA：可以「添加到主屏幕」，离线时打开也能显示最近的数据（见 CLAUDE.md「PWA」）。
    // 只缓存前端自己的文件；Convex 的请求（另一个域名、WebSocket）一律不缓存，离线时的数据来自 lib/offlineSnapshot.ts。
    VitePWA({
      registerType: "autoUpdate",
      includeAssets: ["apple-touch-icon.png", "favicon-64.png"],
      manifest: {
        name: "LifeOS",
        short_name: "LifeOS",
        description: "LYC 的人生操作系统（LifeOS）：私人和 EverHarvest 的任务、大纲、今日视图",
        lang: "zh-CN",
        start_url: "/",
        scope: "/",
        display: "standalone",
        // manifest 只认颜色值：这两个是 index.css 里 --color-canvas（浅色）换算成的十六进制
        background_color: "#fdfdfd",
        theme_color: "#fdfdfd",
        icons: [
          { src: "/pwa-192.png", sizes: "192x192", type: "image/png" },
          { src: "/pwa-512.png", sizes: "512x512", type: "image/png" },
          { src: "/pwa-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
        ],
      },
      workbox: {
        // 应用外壳预缓存；字体（思源宋体有约 100 个分片）用到哪片缓存哪片
        globPatterns: ["**/*.{js,css,html,png}"],
        // 笔记编辑器表情选择器的各语言数据（每个 100–250KB，共约 5MB）：用到时再从网上取，不进预缓存，手机首次安装不用下载
        globIgnores: [
          "**/assets/emoji-data-*.js",
          "**/assets/{ar,de,en,es,fa,fr,he,hr,is,it,ja,ko,nb,nl,pl,pt,ru,sk,tr,uk,uz,vi,zh,zh-hant}-*.js",
        ],
        navigateFallback: "/index.html",
        runtimeCaching: [
          {
            urlPattern: ({ request, sameOrigin }) => sameOrigin && request.destination === "font",
            handler: "CacheFirst",
            options: { cacheName: "fonts", expiration: { maxEntries: 300, maxAgeSeconds: 60 * 60 * 24 * 365 } },
          },
        ],
      },
    }),
  ],
  resolve: {
    alias: { "@": path.resolve(import.meta.dirname, "./src") },
  },
});
