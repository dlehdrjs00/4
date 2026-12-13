import { describe, expect, it } from 'vitest'
import { classifyLyricLine, parseLyrics } from '../src/lib/lyrics.ts'
import type { LyricKind } from '../src/lib/lyrics.ts'

const cases: [string, LyricKind][] = [
  ['', 'blank'],
  [' \t\u3000\u00A0', 'blank'],
  ['\u200B\u3164', 'blank'],
  ['카미노 츠키', 'pronunciation'],
  ['ㄱ', 'pronunciation'],
  ['ㅏ', 'pronunciation'],
  ['가'.normalize('NFD'), 'pronunciation'],
  ['\u11A8', 'pronunciation'],
  ['\uA960', 'pronunciation'],
  ['\uD7CB', 'pronunciation'],
  ['\uFFA1', 'pronunciation'],
  ['愛してる (아이시테루)', 'pronunciation'],
  ['ㄴハナ', 'pronunciation'],
  ['星 abc 123 힣', 'pronunciation'],
  ['[후렴] 空', 'pronunciation'],
  ['[아이시테루]', 'pronunciation'],
  ['[1절] 부르는 부분', 'pronunciation'],
  ['ひらがな', 'original'],
  ['カタカナ', 'original'],
  ['ㇰ', 'original'],
  ['星空', 'original'],
  ['㐀', 'original'],
  ['\u3164  雨 (rain) 123', 'original'],
  ['[間奏]', 'original'],
  ['Good night!', 'neutral'],
  ['123 · 🎶', 'neutral'],
  ['[Chorus]', 'neutral'],
  ['[1절]', 'neutral'],
  [' [ 2절 ] ', 'neutral'],
  ['[후렴]', 'neutral'],
]

describe('가사 줄 판별', () => {
  it.each(cases)('"%s" → %s', (line, expected) => {
    expect(classifyLyricLine(line)).toBe(expected)
  })

  it('지정된 일본어 범위 양쪽 끝을 포함하며 한글 한 자만 섞여도 발음 줄로 본다', () => {
    for (const ch of '\u3040\u309F\u30A0\u30FF\u31F0\u31FF\u4E00\u9FFF\u3400\u4DBF') {
      expect(classifyLyricLine(ch)).toBe('original')
      expect(classifyLyricLine(ch + '가')).toBe('pronunciation')
      expect(classifyLyricLine('ㅅ' + ch)).toBe('pronunciation')
    }
  })
})

describe('가사 줄 분리', () => {
  it('들여쓰기, 혼합 줄바꿈, 연속 빈 줄, 마지막 빈 줄을 모두 보존한다', () => {
    const lyrics = '  星\r\n\t호시  \r\r\n\n[후렴]\n'
    const lines = parseLyrics(lyrics)
    expect(lines).toEqual([
      { text: '  星', kind: 'original', ending: '\r\n' },
      { text: '\t호시  ', kind: 'pronunciation', ending: '\r' },
      { text: '', kind: 'blank', ending: '\r\n' },
      { text: '', kind: 'blank', ending: '\n' },
      { text: '[후렴]', kind: 'neutral', ending: '\n' },
      { text: '', kind: 'blank', ending: '' },
    ])
    expect(lines.map(({ text, ending }) => text + ending).join('')).toBe(lyrics)
  })

  it('한 줄뿐이면 끝에 개행을 붙이지 않는다', () => {
    expect(parseLyrics('風 (카제)')).toEqual([{ text: '風 (카제)', kind: 'pronunciation', ending: '' }])
  })
})
