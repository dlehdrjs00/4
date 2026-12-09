import type { Song } from '../types/song.ts'

/** 샘플 곡 고정 ID. 초기화가 반복돼도 같은 ID라서 곡이 늘어나지 않는다 */
export const SAMPLE_PAPER_MOON_WALK_ID = 'sample-paper-moon-walk'
export const SAMPLE_BLUE_UMBRELLA_ID = 'sample-blue-umbrella'

/**
 * 샘플 1 · 종이달 산책 — 일본어 한 줄 다음에 대응하는 발음 한 줄이 온다.
 * 줄 사이의 빈 줄까지 가사의 일부다(앞뒤에 개행을 덧붙이지 않는다).
 */
const PAPER_MOON_WALK_LYRICS = [
  '紙の月をポケットに',
  '카미노 츠키오 포켓토니',
  '',
  '小さな夜を持ち帰る',
  '치이사나 요루오 모치카에루',
].join('\n')

/** 샘플 2 · 파란 우산 — 가사 본문 전체를 한글 발음으로만 적는다 */
const BLUE_UMBRELLA_LYRICS = ['아오이 카사오 히라이테', '아메노 리즈무데 아루쿠'].join('\n')

/**
 * 첫 실행 때 저장할 샘플 두 곡을 새 객체로 만든다.
 * 첫 곡은 TJ·금영 번호를 모두, 둘째 곡은 TJ 번호 하나만 넣어 배지 조건을 확인할 수 있게 한다.
 * @param now 생성·수정 시각으로 쓸 밀리초 단위 시각
 */
export function createSampleSongs(now: number): Song[] {
  return [
    {
      id: SAMPLE_PAPER_MOON_WALK_ID,
      title: '종이달 산책',
      artist: '테스트 가수 A',
      tjNumber: '00123',
      kyNumber: '45678',
      lyrics: PAPER_MOON_WALK_LYRICS,
      isFavorite: false,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: SAMPLE_BLUE_UMBRELLA_ID,
      title: '파란 우산',
      artist: '테스트 가수 B',
      tjNumber: '98765',
      lyrics: BLUE_UMBRELLA_LYRICS,
      isFavorite: false,
      createdAt: now,
      updatedAt: now,
    },
  ]
}
