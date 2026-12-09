import { useEffect } from 'react'

/** 앱 이름. 목록 헤더와 문서 제목에 쓴다(manifest의 name과 같게 유지한다) */
export const APP_NAME = '노래방 가사'

/** 문서 제목(브라우저 탭·방문 기록)을 화면에 맞춘다. 화면 제목이 없으면 앱 이름만 쓴다 */
export function useDocumentTitle(pageTitle?: string): void {
  useEffect(() => {
    document.title = pageTitle ? `${pageTitle} - ${APP_NAME}` : APP_NAME
  }, [pageTitle])
}
