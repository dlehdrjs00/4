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
      // 업데이트 정책
      // - 새 버전은 설치 후 대기(waiting)하고, 이 앱의 탭과 설치형 앱 창이 모두 닫히면 다음 실행 때 활성화된다.
      //   예외: 첫 방문(미제어) 페이지만 열려 있으면 새 버전은 대기 없이 바로 활성화되지만, 열린 페이지를 넘겨받지 않으므로
      //   새로고침·스크롤 변화는 없고 다음 실행부터 새 버전이 보인다.
      // - 가사를 읽는 중에는 새로고침도 스크롤 초기화도 없다.
      // - 업데이트 팝업도 skipWaiting 메시지(SKIP_WAITING)도 보내지 않는다(src/main.tsx는 updateSW를 받지도 부르지도 않는다).
      // 'prompt'는 등록 코드의 자동 새로고침(autoUpdate)을 끄는 값이다. onNeedRefresh를 넘기지 않으므로 사용자에게 묻는 화면도 없다.
      registerType: 'prompt',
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
        // 위 업데이트 정책의 서비스 워커 쪽 설정. skipWaiting이 없어 새 버전은 제어 중인 페이지가 있으면 설치 후 대기하고,
        // clientsClaim이 없어 이미 열린 페이지를 넘겨받지 않는다. 열린 페이지의 controller가 바뀌지 않으므로 등록 코드도
        // 새로고침하지 않는다.
        // clientsClaim이 없어 첫 방문 페이지는 제어되지 않는다. 그래도 이미 활성화된 서비스 워커가 이후 탐색
        // (새로고침·재실행)을 처리하므로 오프라인 재실행이 된다.
        // skipWaiting: false이면 workbox가 SKIP_WAITING 메시지 핸들러를 sw.js에 넣지만, 앱은 그 메시지를 보내지 않는다.
        skipWaiting: false,
        clientsClaim: false,
        cleanupOutdatedCaches: true,
      },
    }),
  ],
  test: {
    environment: 'jsdom',
    include: ['tests/**/*.test.{ts,tsx}'],
  },
})
