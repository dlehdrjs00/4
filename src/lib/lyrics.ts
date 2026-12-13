import { isBlank } from './text.ts'

export type LyricKind = 'blank' | 'pronunciation' | 'original' | 'neutral'

export interface LyricLine {
  text: string
  kind: LyricKind
  ending: string
}

// 한글 음절뿐 아니라 호환 자모, 분해된 자모, 확장·반각 자모까지 인식한다.
// 들여쓰기에 쓰인 보이지 않는 한글 채움 문자는 발음으로 세지 않는다.
const HANGUL = /(?!\p{Default_Ignorable_Code_Point})\p{Script=Hangul}/u
const JAPANESE = /[\u3040-\u309F\u30A0-\u30FF\u31F0-\u31FF\u4E00-\u9FFF\u3400-\u4DBF]/u
const SECTION = /^\s*\[\s*(?:\d+\s*절|후렴)\s*\]\s*$/u

/** 파트 표기만 있는 줄을 제외하면 한글을 먼저 판정해 혼합 줄의 발음을 지킨다. */
export function classifyLyricLine(line: string): LyricKind {
  if (isBlank(line)) return 'blank'
  if (SECTION.test(line)) return 'neutral'
  if (HANGUL.test(line)) return 'pronunciation'
  if (JAPANESE.test(line)) return 'original'
  return 'neutral'
}

/** 줄 끝 문자를 따로 보존한다. 빈 줄 간격 조절과 원문 숨김은 표시 단계에서만 처리한다. */
export function parseLyrics(lyrics: string): LyricLine[] {
  const parts = lyrics.split(/(\r\n?|\n)/)
  const lines: LyricLine[] = []
  for (let i = 0; i < parts.length; i += 2) {
    const text = parts[i]
    lines.push({ text, kind: classifyLyricLine(text), ending: parts[i + 1] ?? '' })
  }
  return lines
}
