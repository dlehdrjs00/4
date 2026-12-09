/// <reference types="vitest/config" />
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { VitePWA } from 'vite-plugin-pwa'

/** 앱 배경색(src/index.css와 같은 값). manifest의 테마·배경색에도 쓴다 */
const APP_BACKGROUND = '#0F0F12'

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      // 새 버전이 배포되면 사용자 확인 없이 서비스 워커를 교체한다
      registerType: 'autoUpdate',
      // 등록은 src/main.tsx에서 virtual:pwa-register로 직접 한다(index.html 자동 삽입과의 중복 등록 방지)
      injectRegister: false,
      // public/icons의 PNG는 아래 globPatterns가 dist에서 함께 수집하므로 같은 항목을 한 번 더 넣지 않는다
      includeManifestIcons: false,
      manifest: {
        id: '/',
        name: '노래방 가사',
        short_name: '노래방가사',
        description: '일본 노래의 한글 발음 가사를 오프라인에서도 바로 여는 노래방 가사 앱',
        lang: 'ko',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        theme_color: APP_BACKGROUND,
        background_color: APP_BACKGROUND,
        icons: [
          { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          {
            src: '/icons/icon-512-maskable.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ],
      },
      workbox: {
        // 앱 셸(HTML·JS·CSS)과 아이콘 등 로컬 자산을 모두 미리 캐시한다.
        // manifest.webmanifest는 플러그인이 precache 목록에 자동으로 넣으므로 여기서 다시 고르지 않는다(중복 항목 방지).
        // 외부 폰트·CDN을 쓰지 않으므로 런타임 캐시는 두지 않는다.
        globPatterns: ['**/*.{js,css,html,png,svg,ico}'],
        // 해시 라우팅이라 탐색 요청은 '/'뿐이지만, 다른 경로로 열려도 오프라인에서 앱 셸을 돌려준다
        navigateFallback: '/index.html',
        // injectRegister: false이면 플러그인이 아래 두 값을 자동으로 켜지 않으므로 직접 지정한다
        clientsClaim: true,
        skipWaiting: true,
        cleanupOutdatedCaches: true,
      },
    }),
  ],
  test: {
    environment: 'jsdom',
    include: ['tests/**/*.test.{ts,tsx}'],
  },
})
