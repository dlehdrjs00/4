import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { registerSW } from 'virtual:pwa-register'
import './index.css'
import App from './App.tsx'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)

// 서비스 워커 등록: 앱 셸을 미리 캐시해 오프라인에서도 다시 열 수 있게 한다. 개발 서버(npm run dev)에서는 아무 일도 하지 않는다.
// 업데이트 정책(vite.config.ts: registerType 'prompt', skipWaiting·clientsClaim false):
// - 새 버전은 설치 후 대기하고, 이 앱의 탭과 설치형 앱 창이 모두 닫히면 다음 실행 때 활성화된다.
//   예외: 첫 방문(미제어) 페이지만 열려 있으면 대기 없이 바로 활성화되지만, 열린 페이지를 넘겨받지 않으므로
//   새로고침·스크롤 변화는 없고 다음 실행부터 새 버전이 보인다.
// - 가사를 읽는 중에는 새로고침도 스크롤 초기화도 없다.
// - 업데이트 팝업도 skipWaiting 메시지도 보내지 않는다. 그래서 반환값(updateSW)을 받지도 부르지도 않는다.
// - clientsClaim이 없어 첫 방문 페이지는 제어되지 않는다. 그래도 이미 활성화된 서비스 워커가 이후 탐색
//   (새로고침·재실행)을 처리하므로 오프라인 재실행이 된다.
registerSW({ immediate: true })
