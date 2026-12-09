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

// 서비스 워커 등록: 앱 셸을 미리 캐시해 오프라인에서도 다시 열 수 있게 한다.
// 새 버전은 자동으로 교체된다(registerType: 'autoUpdate'). 개발 서버(npm run dev)에서는 아무 일도 하지 않는다.
registerSW({ immediate: true })
