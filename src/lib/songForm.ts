/**
 * 곡 추가·수정 폼의 값 처리. 등록과 수정이 같은 폼·같은 검사를 쓰도록 화면 밖의 순수 함수로 둔다.
 * 어느 함수도 입력값을 고치지 않는다(트림한 값을 입력창에 다시 써 넣으면 가사의 들여쓰기·빈 줄이 사라진다).
 */
import type { Song, SongInput } from '../types/song.ts'
import { isBlank } from './text.ts'

/**
 * 폼 입력값. 입력 요소의 값을 문자열 그대로 담는다.
 * 번호는 숫자로 바꾸지 않는다('00123'의 앞자리 0 유지). 없는 선택 필드는 ''.
 */
export interface SongFormValues {
  title: string
  artist: string
  tjNumber: string
  kyNumber: string
  lyrics: string
}

/** 신규 폼의 초기값 */
export const EMPTY_FORM_VALUES: Readonly<SongFormValues> = Object.freeze({
  title: '',
  artist: '',
  tjNumber: '',
  kyNumber: '',
  lyrics: '',
})

/** 폼 필드 이름 */
export type FormField = keyof SongFormValues

/** 폼 필드 순서(화면 위에서 아래로). 충돌한 칸도 이 순서로 돌려준다(planSongUpdate) */
const FORM_FIELDS: readonly FormField[] = [
  'title',
  'artist',
  'tjNumber',
  'kyNumber',
  'lyrics',
]

/** 수정 폼의 초기값. 저장된 원문을 그대로 넣고(트림하지 않음) 없는 번호만 ''로 둔다 */
export function formValuesFromSong(song: Song): SongFormValues {
  return {
    title: song.title,
    artist: song.artist,
    tjNumber: song.tjNumber ?? '',
    kyNumber: song.kyNumber ?? '',
    lyrics: song.lyrics,
  }
}

/** 필드 오류 메시지. 필수값인 제목·가사에만 생긴다 */
export type SongFormErrors = Partial<Record<'title' | 'lyrics', string>>

/**
 * 제출 전 필수값 검사. 오류가 있는 필드만 키로 담는다(통과하면 빈 객체).
 * 저장소(saveSong)와 같은 isBlank 기준이라 폼을 통과한 제목·가사는 저장소도 받아들이고, 공백이나 보이지 않는
 * 문자(제로폭 공백·한글 채움 문자 등)만 있는 값은 둘 다 거부한다. 둘 다 비었으면 오류도 둘 다 돌려준다.
 */
export function validateSongForm(values: SongFormValues): SongFormErrors {
  const errors: SongFormErrors = {}
  if (isBlank(values.title)) errors.title = '곡 제목을 입력해 주세요.'
  if (isBlank(values.lyrics)) errors.lyrics = '가사를 입력해 주세요.'
  return errors
}

/**
 * 한 줄 입력(<input>)에 보이는 값. 브라우저는 input 값에서 줄바꿈(\r, \n)을 지우므로
 * 줄바꿈이 든 저장값도 입력창에는 줄바꿈 없이 들어간다.
 */
function asSingleLine(value: string): string {
  return value.replace(/[\r\n]/g, '')
}

/** 여러 줄 입력(<textarea>)에 보이는 값. textarea는 \r\n과 \r을 \n으로 바꿔 돌려준다 */
function asMultiLine(value: string): string {
  return value.replace(/\r\n?/g, '\n')
}

/** 두 값이 그 필드의 입력 요소에 똑같이 보이는지(가사는 textarea, 나머지는 한 줄 input) */
function sameOnScreen(field: keyof SongFormValues, a: string, b: string): boolean {
  return field === 'lyrics' ? asMultiLine(a) === asMultiLine(b) : asSingleLine(a) === asSingleLine(b)
}

/**
 * 초기값에서 바뀌었는지(이탈 확인 기준). 화면에 같은 값이면 false라서 입력했다가 원래대로 되돌리면 묻지 않는다.
 * 줄바꿈 표기만 다른 값(저장된 CRLF 가사와 textarea가 돌려주는 LF 가사 등)은 사용자가 바꾼 것이 아니므로
 * 같다고 본다. 그 밖의 공백·들여쓰기·빈 줄 차이는 실제 변경이다.
 */
export function isFormDirty(initial: SongFormValues, current: SongFormValues): boolean {
  return FORM_FIELDS.some((field) => !sameOnScreen(field, initial[field], current[field]))
}

/**
 * 폼 값을 saveSong 입력으로 바꾼다. 값은 트림하지 않고 원문 그대로 넘긴다(빈 가수·번호 정규화는 저장소가 한다).
 * 곡 폼은 아래 두 경우에만 쓴다. 저장 직전에 그 곡을 읽은 수정 저장은 planSongUpdate로 만든다(폼을 연 뒤 다른 탭이나
 * 창에서 저장한 값과 칸 단위로 합친다. 이 함수는 폼을 연 시점 값만 보므로 그 변경을 되돌린다).
 * - 신규(editingId 없음): 다섯 필드를 그대로 넘긴다. id가 없으므로 saveSong이 새 곡을 만든다.
 * - 수정인데 저장 직전에 그 곡을 읽지 못함(다른 탭에서 삭제됐거나 저장값이 손상·접근 불가, getSongById가 undefined):
 *   원래 ID와 다섯 필드를 모두 넘겨 saveSong이 not-found·corrupted·unavailable로 거부하게 한다(새 곡을 만들지 않고
 *   저장값을 건드리지 않는다). 합칠 저장값이 없으므로 폼을 연 시점 값(initial)을 기준으로 만든다.
 *   - 화면에서 바뀌지 않은 필드는 초기값 원문을 넘긴다. textarea는 CRLF를 LF로 바꿔 돌려주므로 현재 값을 넘기면
 *     제목만 고쳐도 저장된 가사 원문이 바뀐다.
 *   - 지운 선택 필드는 ''를 넘긴다. saveSong은 수정 입력에서 생략한 필드를 종전 값으로 유지하므로,
 *     생략하면 지운 가수·번호가 되살아난다.
 *   - editingId가 ''여도 수정으로 본다. 빈 ID는 저장소가 not-found로 거부하는데, 신규로 바꾸면 사라진 곡의
 *     주소에서 새 곡이 생긴다.
 * - isFavorite·createdAt·updatedAt은 넣지 않는다. 폼을 연 뒤 바뀐 별 상태를 덮어쓰지 않도록 현재 별은 저장소가
 *   유지하고, 생성·수정 시각도 저장소가 처리한다.
 */
export function toSongInput(
  values: SongFormValues,
  initial: SongFormValues,
  editingId?: string,
): SongInput {
  if (editingId === undefined) {
    const { title, artist, tjNumber, kyNumber, lyrics } = values
    return { title, artist, tjNumber, kyNumber, lyrics }
  }
  const pick = (field: keyof SongFormValues): string =>
    sameOnScreen(field, initial[field], values[field]) ? initial[field] : values[field]
  return {
    id: editingId,
    title: pick('title'),
    artist: pick('artist'),
    tjNumber: pick('tjNumber'),
    kyNumber: pick('kyNumber'),
    lyrics: pick('lyrics'),
  }
}

/** 수정 저장 계획: 저장할 입력, 또는 양쪽에서 다르게 고친 칸(폼 필드 순서) */
export type SongUpdatePlan = { ok: true; input: SongInput } | { ok: false; conflicts: FormField[] }

/**
 * 수정 폼의 저장 입력을 저장 직전의 저장값(current)과 칸 단위로 합쳐 만든다. 폼을 연 뒤 다른 탭이나 창에서 같은 곡을 저장했어도
 * 이 폼이 바꾸지 않은 칸의 그 변경을 지우지 않는다. 같은 칸을 양쪽에서 다르게 고쳤으면 어느 쪽도 고르지 않고 충돌로 돌려준다
 * (먼저 저장된 값을 조용히 덮어쓰지도, 이 폼의 입력을 조용히 버리지도 않는다).
 * - base: 폼을 연 시점 값(formValuesFromSong(그때의 곡)), values: 지금 화면 값, current: 저장 직전에 읽은 곡,
 *   editingId: 경로의 곡 ID.
 * - 바뀌었는지는 모든 비교에서 isFormDirty와 같은 기준(그 칸의 입력 요소에 똑같이 보이는지)으로 본다. 그래서 줄바꿈 표기만 다른
 *   저장값(CRLF와 LF, 한 줄 칸에 든 줄바꿈)은 바뀐 것으로 보지 않는다. 사용자는 그 차이를 화면에서 볼 수도 고칠 수도 없다.
 * - 칸마다(theirs = formValuesFromSong(current)):
 *   - 이 폼이 안 바꿈(base와 values가 화면에 같음): 저장값을 그대로 둔다. 제목·가사는 current 원문을 넣고(SongInput에서 빠뜨릴 수
 *     없다), 가수·번호는 넣지 않는다(saveSong 수정은 생략한 칸을 지금 저장값으로 유지한다). 다른 탭의 변경과 저장된 CRLF 원문이
 *     그대로 남는다.
 *   - 이 폼만 바꿈(저장값은 폼을 연 뒤 화면에 같음): 화면 값 원문을 넣는다. 지운 가수·번호는 ''(생략하면 되살아난다).
 *   - 양쪽이 바꿨고 화면에 같은 값: 충돌이 아니다. 저장값을 그대로 둔다(제목·가사는 current 원문, 가수·번호는 넣지 않음).
 *   - 양쪽이 바꿨고 값이 다름: 충돌. conflicts에 넣고 입력은 만들지 않는다.
 * - input에는 id(editingId 그대로. ''여도 수정이라 저장소가 not-found로 거부한다)와 위 칸만 넣는다. isFavorite·createdAt·updatedAt은
 *   넣지 않는다(폼을 연 뒤 바뀐 별을 덮지 않도록 별은 저장소가 지금 값을 유지하고, 시각도 저장소가 처리한다).
 * 입력 객체를 고치지 않는다.
 */
export function planSongUpdate(
  base: SongFormValues,
  values: SongFormValues,
  current: Song,
  editingId: string,
): SongUpdatePlan {
  const theirs = formValuesFromSong(current)
  const input: SongInput = { id: editingId, title: current.title, lyrics: current.lyrics }
  const conflicts: FormField[] = []
  for (const field of FORM_FIELDS) {
    // 이 폼이 안 바꿨으면 저장값을 그대로 둔다
    if (sameOnScreen(field, base[field], values[field])) continue
    if (sameOnScreen(field, base[field], theirs[field])) {
      // 이 폼만 바꿨다
      input[field] = values[field]
    } else if (!sameOnScreen(field, theirs[field], values[field])) {
      // 양쪽이 다르게 바꿨다(같은 값으로 바꿨으면 저장값을 그대로 둔다)
      conflicts.push(field)
    }
  }
  return conflicts.length === 0 ? { ok: true, input } : { ok: false, conflicts }
}
