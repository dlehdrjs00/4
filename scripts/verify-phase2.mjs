#!/usr/bin/env node
/**
 * 노래방 가사 PWA · Phase 2 브라우저(E2E) 검증 스크립트
 * 곡 등록·수정·삭제, 검색, 즐겨찾기를 실제 화면 조작(클릭·탭·키보드·브라우저 뒤로가기·새로고침·오프라인)으로 확인한다.
 *
 * 실행: npm run verify:phase2   (= node scripts/verify-phase2.mjs [옵션])
 *
 * 흐름
 * 1. Vite JS API로 운영 빌드를 이 스크립트가 만든 OS 임시 디렉터리에 만든다(저장소 dist/는 쓰지도 읽지도 않는다).
 *    빌드하는 동안 TMPDIR·TMP·TEMP도 그 임시 디렉터리로 돌려, workbox-build가 남기는 임시 파일까지 함께 지운다.
 * 2. Node http로 정적 서버를 127.0.0.1의 빈 포트에 직접 띄운다. P09는 별도 서버를 띄웠다가 꺼서 오프라인을 교차 확인한다.
 * 3. 헤드리스 Chromium(390x844 모바일 에뮬레이션·터치, deviceScaleFactor 1)에서 항목마다 새 브라우저 컨텍스트(새 프로필)로
 *    실제 화면을 조작한다. 항목마다 통과/실패/미검증과 관찰값을 출력하고, 실패가 하나라도 있으면 종료 코드 1로 끝난다.
 *    요약 끝에는 미검증을 '예상한 미검증'과 '예상 밖 미검증'으로 나눠 세고, 예상 밖 미검증은 한 줄씩 보인다(아래 종료 코드 0).
 *
 * 종료 코드
 *   0    실패 없음(미검증은 실패로 세지 않는다. 이 환경에서는 실기기 항목 R이 늘 미검증이다). 미검증 가운데 실기기 항목 R과
 *        --only로 건너뛴 항목은 '예상한 미검증'이고, 그 밖의 미검증(전제가 맞지 않음·측정 어긋남·연속 입력 미전달·중단 등)은
 *        '예상 밖 미검증: n건'과 목록 줄로 따로 보인다. 예상 밖 미검증이 있어도 실패가 없으면 0이므로 그 목록은 따로 확인한다
 *   1    실패 있음
 *   2    알 수 없는 --only 항목(아무것도 실행하지 않음)
 *   130  중단(SIGINT·SIGTERM·SIGHUP). 정상 정리 경로와 강제 종료 경로 모두 130이다(아래 '중단' 참고)
 *
 * 항목(Phase 2 지시서 5절 3항, QA 판정표 3절 01~09를 그대로 옮기고, 검토에서 나온 지적을 보강 점검으로 더함)
 *   B    운영 빌드(임시 디렉터리)·정적 서버
 *   P01  이전 데이터: 승인 버전 형식({initialized:true,songs:[...]})의 사용자 곡 3개(별 켠 곡, CRLF·들여쓰기 가사 곡,
 *        번호 없는 곡)와 설정 {fontSize:28,showOriginal:false,autoStyleLyrics:true} → 기존 ID·별·가사·설정 원문 유지,
 *        샘플 미혼입, 뷰어 글자 28px. 새 프로필 → 샘플 2곡. 전부 삭제한 프로필 → 0곡 + '첫 번째 곡 등록하기'
 *   P02  등록·수정: '곡 추가' → 가수 없이 TJ 00123·금영 00541·들여쓰기·빈 줄·일한 혼합 가사 저장 → 새 ID 뷰어·새로고침·저장값
 *        원문 일치. 가수·번호를 채워 저장 → 다시 지워 저장(가수 '', 번호 속성 없음), 같은 ID·createdAt·별 유지, updatedAt 증가.
 *        CRLF 가사 곡의 제목만 수정 → 가사 원문 유지. 신규·수정 폼 연속 제출(저장 더블클릭·같은 자리 빠른 두 번 탭·Enter 3회)
 *        → 신규 1건·쓰기 1회, 그리고 두 번째 입력이 바뀐 화면(뷰어)의 같은 자리 버튼을 누르지 않음(대화상자·별 변화 없음).
 *        실제 클립보드 붙여넣기(V5-N2. 이 사례의 검사 줄은 '[붙여넣기]'로 시작): 클립보드 권한을 준 새 컨텍스트에서 '곡 추가' 탭 →
 *        제목 입력 → 줄바꿈 CRLF·CR·LF가 섞이고 앞 공백·탭·전각 공백 들여쓰기, 줄 끝 공백, 연속 빈 줄 2개, 일한 혼합 줄이 든 가사를
 *        클립보드에 쓰고 되읽어 같은지 확인(전제. 아니면 미검증) → 가사 칸 탭 → Ctrl+V → 칸 값 = 원문의 CRLF·CR을 LF로 바꾼 값(브라우저의
 *        textarea 정규화), paste 이벤트 1회·막히지 않음·inputType insertFromPaste, 입력 동안 곡 키 쓰기 0회 → '저장' 탭 → 새 ID 뷰어,
 *        새 곡 1개·곡 키 쓰기 1회·기존 곡 그대로, 저장 가사 = 뷰어 가사 = 칸 값(글자 단위. 빈 줄·들여쓰기·탭·전각 공백 줄 보존),
 *        뷰어 white-space pre-wrap·가로 넘침 없음 → 새로고침 → 같은 뷰어·같은 가사·저장값 그대로·쓰기 0회
 *   P03  검증·이탈: 제목만 비움·가사만 공백·둘 다 비움·보이지 않는 문자만(U+200B·U+3164) → 필드 오류·첫 오류 포커스·쓰기 0회.
 *        일본어·이모지 저장. 신규·수정 × 앱 '취소'·브라우저 뒤로가기 × '머무르기'·'나가기'(+ 거절 뒤 재시도).
 *        원래 값으로 되돌린 폼·저장 성공 뒤 경고 없음, 저장 뒤 뒤로가기로 폼 재진입 없음, 직접 연 #/new·#/edit/<id> 취소.
 *        바꾼 수정 폼을 새로고침하면 beforeunload 확인 1회. 입력(fill)이 끝난 바로 다음에 대기 없이 잰 앱의 beforeunload 리스너가 1개
 *        이상이어야 한다(Z3-N4: 리스너를 늦게 다는 앱을 조건 대기가 가리지 않게). 그 뒤 최대 5초 조건 대기는 원인 기록이다(입력 직후
 *        없던 리스너가 늦게 생김 / 끝내 안 생김, Y3-N4 / 입력 직후 있던 리스너가 사라져 다시 생기지 않음, V2-N3. 마지막 경우는 조건
 *        대기가 거짓이라 원래대로 X다). 원인 문구는 새로고침이 끝난 뒤에 정한다: 조건 대기 바로 뒤에 한 번 더 읽은 리스너 수, 새로고침
 *        때 뜬 확인 대화상자 수, 다시 연 폼까지 보고 X이면 X가 된 까닭을 적으며 '확인'은 그 줄이 통과일 때만 찍힌다(8차, T2-NF2. 갈래는
 *        unloadCauseText). 이 판정의 한계: 입력 처리와 같은 작업 안에서 다는 리스너(이 앱의 React 효과)는 잡히지만, 0ms 타이머로 미뤄
 *        다는 앱은 가르지 못하고(6차 반박 검증 V2의 BU-DELAY0 통과), 한 프레임(requestAnimationFrame) 미뤄 다는 앱은 실행마다 잡히기도
 *        하고 놓치기도 한다(6차 V2-N2: 하네스 20회 중 입력 직후 0개 14회·1개 6회, --only=P03 3회는 모두 X. 7차 T2: P03에서 이 사례만
 *        남긴 스크립트로 10회 중 X 3회, --only=P03 1회는 통과. 8차: 같은 방식으로 10회 중 X 8회, --only=P03 3회 중 X 1회). 달았다가 곧
 *        떼는 앱은 떼는 때에 따라 갈린다(7·8차 실측이며, 이 환경과 이 스크립트의 단계 사이 시간에서 본 결과다): 0ms 타이머로 떼면 입력
 *        직후 읽기에서 이미 0개라 X('5초 안에 생기지 않음'), 1·2·3ms 뒤에 떼면 새로고침 전에 사라져 X(8차: --only=P03 6회와 이
 *        사례만 남긴 스크립트 30회 모두 X), 5ms 뒤에 떼면 실행마다 갈린다(8차: --only=P03 3회 중 X 2회·통과 1회, 이 사례만 남긴
 *        스크립트 10회는 모두 X. --only 세 실행 모두 조건 대기 뒤 읽기에서는 리스너가 1개였고, 새로고침 전에 사라졌는지로 갈렸다).
 *        X일 때 원인 문구는 사라진 때에 따라 '5초 안에 생기지 않음'·'입력 직후에는 있었으나 사라짐(…)'·'조건 대기 뒤 읽을 때
 *        사라짐(…)'·'리스너는 있었으나 새로고침 때 확인 대화상자 0회(…)'로 갈린다. 10ms·50ms 뒤에 떼면 입력 직후 읽기·조건 대기·
 *        새로고침이 그보다 먼저 끝나 통과한다. 새로고침보다 늦게 사라지는 경고는 고정 대기 없이 가르지 못한다.
 *        리스너 수는 아래 '계측'의 한계(onbeforeunload 속성은 세지 않음)도 따른다.
 *        320x568·360x640에서 제목만 채우고 '저장' → 가사 오류 문구가 고정 헤더 아래·화면 안에 보임(검토 R4-1).
 *        세로가 좁은 화면(가로 568x320, 글자 200% = html 32px 320x568, 확대 200% 근사 = CSS 뷰포트 160x284·180x320)에서 제출 →
 *        첫 오류 필드의 레이블·커서 줄·오류 문구가 고정 헤더 아래에 보이고, 이어서 입력한 글자가 보임(빈 줄 40개 가사의 커서 맨 앞·
 *        맨 끝 포함, NF-1). 제출 직전에 커서 줄이 이미 헤더 밑에 가려져 있거나(빈 줄 40개 가사의 21번째 줄을 탭하거나 위 화살표로
 *        옮긴 뒤 그 줄을 헤더 밑으로 밂), 문서가 폼 맨 위(scrollY 0)에 있거나, 커서 앞에 화면 폭에서 접히는 긴 줄(NBSP 1200개)이
 *        있어도 → 커서 줄(줄 상자)이 헤더 아래 보이는 영역에 오고, 레이블·오류 문구는 앱 배치 규칙(헤더 아래 8px부터 한 화면에
 *        들어가면 보임)대로 보이며, 이어서 입력한 글자가 보임(W3-N1·W1-NF1). 커서 줄은 앱 코드 없이 이 스크립트가 따로 잰다.
 *        레이블만 헤더 밑에 가려졌고 레이블~커서 줄이 한 화면에 들어감 → 저장 뒤 레이블 위끝 = 헤더 아래끝 + 8px(s4-labelfit),
 *        레이블·커서 줄·문구가 이미 한 화면 안 → scrollY·보이는 영역 위치 그대로·앱 스크롤 호출 0회(s5-still). 확대 2배(CDP page
 *        scale) 빈 가사에서 제목 칸 Enter·'저장' 탭(z1-zoom), 확대 2배에서 커서를 둔 채 저장(z2-zoom-keep),
 *        field-sizing 미지원 흉내(고정 높이 칸, 칸 안 맨 위)에서 커서를 둔 채 저장(f1-nofs-keep), 폼 피드(U+000C) 줄 뒤 커서
 *        (f2-ff) → 커서 줄·문구가 보이는 영역(visualViewport) 안(X1-N1·X4-NF1·X4-NF2·X4-NF4).
 *        확대 상태(F16 판단 기준 한 화면, Y1·Y3): 휠로 보이는 영역을 내려 레이블이 그 위로 나간 확대 2배(390x844·320x568)에서 커서를
 *        둔 채 저장 → 레이블·커서 줄(z3-zoom-top). 폼 맨 위에서 지킬 범위(레이블~문구 또는 커서 줄, 제목 칸)가 지금 한 화면보다
 *        크지만 보이는 영역을 아래로 옮기면 들어감(확대 2.2배 390x844·데스크톱 1280x800 확대 2배 빈 가사 z4-zoom-room, 가로 568x320
 *        확대 2배 가사 줄바꿈 3개 z5-zoom-resave, 확대 4배 빈 가사·제목 비움 Enter z6-zoom-tiny) → 첫 저장에 다 보임. 보이는 영역을
 *        오른쪽·아래로 옮겨 둔 확대 2배 → 보이는 영역 왼끝 그대로(z7-zoom-pan-x). 브라우저 포커스 스크롤만으로 레이블·칸·문구가 다
 *        보이는 가로 568x320 확대 3배 '저장' 탭 → 앱 스크롤 호출 0회·문구 잘리지 않음(z8-zoom-still). 커서 줄 측정(Y2): (NBSP
 *        150개 + 줄바꿈) 3줄 뒤 폼 피드 줄의 커서(f3-ff-nbsp), 브라우저 글자 크기 110% 흉내(html{font-size:110%} 스타일을 넣음, 줄 높이
 *        28.6px) 빈 줄 2300개의 2000번째 줄 → 커서 줄 위끝 = 헤더 아래끝 + 8px(f4-frac-lh). 일반 경로(확대 없음) 다시 저장
 *        (g1-frac-resave): 390 폭 글자 110%·117%·130% 흉내, 제목만 넣은 빈 가사의 레이블을 헤더 아래끝 5px 위에 가린 채 커서를 둔
 *        저장을, 높이만 큰 폼에서 잰 '레이블~커서 줄 = 한 화면' 경계 높이 둘레의 높이마다 → 커서 줄이 보이고, 앱이 스크롤했으면 레이블이
 *        헤더에 가리지 않고 헤더 아래 8px에 ±1px, '정렬'·'다시 저장 이동 0'('정렬'은 레이블~커서 줄과 한 화면이 1px 안으로 차이 나면 앱과
 *        이 스크립트의 커서 줄 측정 차 때문에 레이블을 넣은 해석과 뺀 해석 중 하나만 맞으면 됨). 시험한 높이에 경계 상태(1px 미만 차이)가
 *        없으면 미검증.
 *        커서를 둔 채 저장은 '저장' 버튼 요소의 click()으로 흉내 내고 출력에 '포커스 유지 흉내'로 적는다.
 *        앱이 스크롤을 불렀으면(window.scrollBy·scrollIntoView 호출 기록) 지킬 범위(F16 배치 규칙: 판단 기준 한 화면 roomMax에 드는
 *        레이블·문구까지)의 위끝이 max(헤더 아래끝, 보이는 영역 위끝) + 8px에, 또는 아래끝이 보이는 영역 아래끝에 ±1px로 맞고,
 *        범위가 앱이 판단할 때의 한 화면보다 크면 두 끝이 다 들어오며, 앱이 판단하던 때 이미 다 보였으면 호출이 없어야 함('정렬'.
 *        문서·보이는 영역이 끝에 막혀 맞춤 자리까지 못 간 경우만 예외). z1·z2·z3~z8·f3·f4·g1은 이어서 같은 상태에서 '저장' click()을
 *        한 번 더 불러 앱 스크롤 호출 0회·scrollY·보이는 영역 위끝 그대로인지 본다('다시 저장 이동 0')
 *   P04  검색·별: QA 2절 데이터(A~D, 가사에 '반딧불')로 검색 예시를 실제 입력으로 재현(카드 순서), X·필터 초기화, 검색 중 쓰기 0회.
 *        카드 별 터치·키보드(Tab 뒤 Enter·Space) → URL 불변·즉시 정렬. 뷰어 별 → 가사 scrollTop 유지.
 *        즐겨찾기만 보기 중 별 끄기 → 카드 빠짐. 목록 복귀·새로고침 뒤 저장된 별과 일치. 동률(updatedAt 같음) → 저장 순서.
 *        320x568에서 30곡 목록을 끝까지 내린 채 검색 → 결과 수 문구·첫 결과가 고정 검색창 아래에 보이고 입력 포커스 유지(R4-3).
 *        입력 전에 끝까지 내려가 결과 수 문구가 검색창 밑에 숨어 있지 않았으면(전제) 결과가 보여도 미검증(V4-I1).
 *        목록 머리 윗부분(결과 수 문구)이 검색창 밑에 들어가게 내린 채 보이는 '즐겨찾기만 보기' 부분을 탭 → 결과 수 문구가 검색창
 *        아래에 보임(R4-3의 토글 경로, V2-NF4. 전제가 성립하지 않으면 미검증).
 *        제목이 같은 두 곡의 별 이름이 '<제목>, <가수> 즐겨찾기'로 구분되고 그 이름으로 누른 곡만 바뀜(R4-5).
 *        검색·필터 줄에는 마지막 입력·click에서 기대 상태를 처음 확인하기까지 걸린 시간(ms)을 함께 적는다(판정에는 쓰지 않음, V2-NF3)
 *   P05  삭제·빈 상태: 삭제 대화상자 취소·Esc → 같은 뷰어·쓰기 0회, 확인 → 그 곡만 삭제·목록. 마지막 곡까지 삭제 → 새로고침
 *        → '첫 번째 곡 등록하기' → #/new. 필터 결과 0건 → '필터 초기화' → 전체. 검색어·즐겨찾기만 보기를 건 채 삭제 → 곡이
 *        남으면 조건 유지, 마지막 곡까지 지우면 0곡 화면 → 첫 곡 등록 → 조건이 비워져 새 곡이 보임(R1-1)
 *   P06  쓰기 실패·재시도: 곡 키 쓰기만 예외인 동안 신규·수정·별(목록·뷰어)·삭제 → 안내(role=alert)·저장 원문·초안·별·카드·화면 유지,
 *        해제 뒤 같은 입력으로 재시도 → 한 번만 반영·안내 사라짐(R2-1). 열린 수정 폼의 곡을 저장값에서 지운 뒤 저장 → not-found
 *        안내·새 곡 없음. 목록 별을 터치해 실패(끝까지 내린 목록의 마지막 카드, 별이 화면 아래끝 230px 위인 카드) → 화면(scrollY)
 *        그대로, 안내가 누른 카드 아래에 보이고 '곡 추가'와 겹치면 '곡 추가'를 숨김 → 원인을 없앤 뒤 600ms 뒤 같은 자리를 다시 탭
 *        → 같은 별이 재시도되어 1회 반영·안내 사라짐·'곡 추가' 다시 보임. 키보드로 누른 별 실패 → 안내가 화면 안에 다 보이고 포커스는
 *        별에 남음. '안내 닫기' 탭 → 안내만 닫힘(R4-4). 끝 카드 별 실패로 '곡 추가'가 숨은 뒤 창 크기를 390x844 → 844x390 →
 *        390x844로 바꾸면 겹침에 따라 보였다 다시 숨고, 손가락으로 목록을 위로 끌어(CDP 터치) 안내가 비키면 다시 보이며 가운데를
 *        탭하면 곡 추가 폼이 열림(W3-N3. 이 사례의 검사 줄은 '[별 실패 뒤 곡 추가 따라가기]'로 시작)
 *   P07  손상 잠금: 깨진 JSON·'정상 곡 + 공백 제목 곡'·'정상 곡 + 공백 가사 곡' 원문 → 목록·직접 주소(#/song·#/new·#/edit)의
 *        손상 안내, 0곡 화면·CTA·검색·곡 추가 없음(주소마다 새 탭). 정상 상태로 화면을 연 뒤 손상 3종 × 동작 5종(신규 저장·수정 저장·
 *        뷰어 별·뷰어 삭제·목록 별) 주입 → 손상 안내(손상 문구 뒤에 동작별 맥락: 원본 보존·별/삭제/입력 그대로, R2-2)·쓰기 0회·
 *        원문 ===. 손상 화면과 실제 0곡 화면 구분. 바꾸지 않은 수정 폼을 저장하기 직전에 그 곡이 지워졌거나(다른 탭) 곡 키가
 *        손상·읽기 예외가 되면 → 폼에 머물러 실패 안내·쓰기 0회·원문 ===. 대조: 곡이 그대로이거나 다른 탭이 제목을 바꾼 뒤라도 이
 *        폼을 바꾸지 않았으면 → 쓰지 않고 뷰어로(R3-2)
 *   P08  이동·접근성: 검색·필터 중 뷰어·폼 왕복 뒤 유지, 직접 연 신규·수정·뷰어 주소 취소·복귀, 없는 ID(#/song/x·#/edit/x),
 *        320x568 배치(검색 바 고정, TJ·금영 한 줄, 저장 버튼, 마지막 카드), 키보드만으로 카드·별·수정·삭제·목록 복귀,
 *        화면을 바꾸는 버튼(뷰어 '곡 수정', 수정 폼 '취소', 삭제·이탈 대화상자의 확인)을 더블클릭·빠른 두 번 탭 → 두 번째 입력이
 *        바뀐 화면의 같은 자리 컨트롤을 누르지 않음(판정표 문구를 넘어선 보강 점검), 높이를 줄인 화면(390x400, 가상 키보드 근사)의 저장 버튼.
 *        컨트롤 경계 대비: 검색창·'즐겨찾기만 보기'(꺼짐·켜짐)·폼 입력칸 4개·가사 칸의 링(바깥쪽 box-shadow) 색을 실제 뒤 배경 위에
 *        합성한 색이 페이지 배경과 WCAG 대비 3:1 이상(R4-6·V2-NF1. 캔버스에 칠해 읽은 색으로 계산, 마우스를 올린 상태면 미검증).
 *        글자 2배(320x568)·확대 200%(160x284)에서 뷰어 헤더 버튼 4개가 화면 안에서 눌리고 제목 폭이 제목 글자 크기의 2.5배 이상,
 *        문서 가로 넘침 없음. 평소 크기(320x568·280x653)·글자 150%(390x844)·글자 200%의 가로 화면(568x320)은 버튼과 제목이 한 줄,
 *        글자 150%의 360x640은 제목 폭만 본다(R4-2·V4-I2). 같은 글자 200%·확대 200%에서 뷰어 별 저장 실패 안내가 가사 영역 안에만
 *        생겨 헤더를 가리지 않고, 헤더 버튼이 눌리며 '안내 닫기'로 닫힘(V1b-N6).
 *        뷰어 '곡 수정'에서 Enter 두 번(간격 없음·250ms)·길게 누름 → 쓰기 0회·updatedAt·목록 순서 그대로, 고친 값 Enter → 쓰기 1회
 *        (R3-2). 두 번째 Enter keydown이 수정 폼 '곡 제목'에 전달되지 않았으면 연속 입력을 시험하지 못한 것이라 미검증(V2-NF2).
 *        빗나간 첫 탭 바로 뒤 고쳐 누른 버튼(즐겨찾기·저장·나가기)은 전달, 빗나간 탭 → '곡 수정' → 바뀐 화면 같은 자리 탭은 버림(R3-1)
 *   P09  오프라인 회귀: 온라인 첫 방문(서비스 워커 activated, 제어되지 않으면 온라인 새로고침 1회) → 오프라인 전환·서버 종료
 *        → 실제 UI로 신규 저장 → 새로고침 → 수정 → 새로고침 → 별 → 새로고침 → 검색 → 삭제 → 새로고침(단계마다 저장값·화면 확인.
 *        신규·수정·별·삭제는 새로고침 전 곡 키 setItem 횟수를 적고 1회인지, 검색은 X(지우기) 뒤까지 곡 키 쓰기 0회인지 본다).
 *        A/B 업데이트(열람 중 업데이트 대기·창을 닫은 뒤 오프라인 재실행)는 npm run verify:update가 맡는다(정보로만 출력)
 *   P10  다른 탭 동시 수정(9차, 독립 검수 지적 1의 회귀): 같은 브라우저 컨텍스트의 실제 탭 두 개(A·B, 같은 localStorage)에서
 *        목록 → 카드 → '곡 수정'으로 같은 곡의 수정 폼을 열고 탭마다 입력·'저장' 탭(사례마다 새 컨텍스트, 출력 줄은 '[두 탭]'으로
 *        시작). B가 먼저 저장하고, A에서 읽은 곡 키 원문이 그 값이 될 때까지 조건 대기한 뒤(시간 안에 안 되면 미검증) A를 저장한다.
 *        검수 순서(B 가사 → 이미 열려 있던 A에서 제목만 저장): 전제로 B가 저장한 뒤에도 A의 가사 칸이 폼을 연 시점 가사인지 본다(A가
 *        오래된 가사를 함께 보내는 경우여야 검수 순서다. 아니면 미검증이고 나머지 판정은 그대로 해서 틀리면 실패. 9차 검증 V1-N7). 저장값 =
 *        A 제목 + B 가사, A는 B 가사를 보여 주는 뷰어로 이동, 안내 없음, A 곡 키 쓰기 1회, 끝으로 B 새로고침 → 두 변경이 함께 보임.
 *        같은 칸 충돌(가사·제목 각각): 먼저 저장한 값 유지, A 쓰기 0회, 충돌 안내 전문(role=alert), 초안·주소 그대로, '취소' → 이탈
 *        확인 → '머무르기'로 폼 유지, 다시 '저장'도 거절(가사 사례는 문서를 맨 아래로 내린 채 저장해 폼 앞 안내가 고정 헤더 아래 화면
 *        안에 보이는지도 본다). 선택 칸 지움 양방향(A 가수 지움 + B 가사 → 가수 ''·B 가사, B TJ 지움 + A 제목 → tjNumber 속성 없음·A
 *        제목), CRLF 가사 곡(B 가수·A 제목 → 가사 원문 ===), 즐겨찾기(B 뷰어 별 → A 제목 저장 → 별 유지·createdAt 그대로·updatedAt
 *        증가), 같은 값 양쪽(저장·안내 없음), 다른 탭 삭제(not-found 안내·새 곡 없음·쓰기 0회)
 *   P11  같은 주소 기록 항목 이동(독립 인수 검수 지적 2. 이 항목의 검사 줄은 '[기록 이동]'으로 시작): 목록 → '곡 추가' → 같은 탭
 *        주소 '#/' 열기 → '곡 추가'로 '#/new' 기록 항목이 둘인 신규 폼, 목록 → 곡 → '곡 수정' → '#/' → 같은 곡 → '곡 수정'으로 같은
 *        '#/edit/<ID>' 항목이 둘인 수정 폼(초안을 쓴 뒤 같은 프로필의 다른 탭이 그 곡 가사를 고쳐 저장해 둠) 각각에서 기록 목록의 앞
 *        항목을 고름 → 이탈 확인 → '머무르기': 초안·location.hash·history.state·history.length·CDP 현재 위치 그대로, 곡 키 쓰기 0회.
 *        같은 항목을 다시 골라 '나가기': 고른 항목(CDP 현재 위치·history.state.idx)에 도착, 대화상자 닫힘, 폼은 목적지 값(신규는 빈
 *        값, 수정은 그때 저장된 곡이며 버린 초안도 폼을 처음 연 때 값도 아님). 도착한 폼에 입력 → beforeunload 리스너 생김 → 뒤로가기
 *        → 다시 물음 → '머무르기'(초안 그대로) → 다시 뒤로가기 → '나가기' → 목록(수정은 원래 뷰어), 곡 키 쓰기 0회. 회귀: 바꾼
 *        신규·수정 폼의 일반 뒤로가기(머무르기·나가기), 뷰어에서 연 수정 폼 저장 → 원래 뷰어 항목 → 뒤로 → 목록, 신규 저장 → 새 곡
 *        뷰어(폼 항목을 바꿈) → 뒤로 → 목록(폼 재진입 없음).
 *        바쁜 두 번 뒤로(10차, 9차 검증 V3-N1·V3-N2. 줄은 '[기록 이동] 바쁜 두 번 뒤로 — '로 시작): 신규 같은 주소(목록 → '곡 추가'
 *        → 주소 '#/' → '곡 추가'), 수정 같은 곡(목록 → 곡 → '곡 수정' → 주소 '#/song/<ID>' → '곡 수정'), 뷰어→수정 다른 주소(목록
 *        → 곡 → '곡 수정') 각각 초안을 쓴 뒤, 페이지 안 반복이 주 스레드를 붙잡은 동안(P11_BUSY_MS) 기록 목록의 한 칸 앞·두 칸 앞
 *        항목으로 차례로 이동을 보낸다(뒤로 버튼 두 번과 같은 목적지). 전제: 두 이동을 반복이 끝나기 전에 보냈고 페이지에 처음 도착한
 *        두 popstate가 한 칸 앞 → 두 칸 앞 차례다(아니면 미검증). a 이탈 확인이 원래 폼 항목에서 한 번 열림(showModal 1회, 초안·CDP
 *        위치·beforeunload 리스너 그대로, 쓰기 0회) → '머무르기'(초안·주소·history.state·기록 그대로), b 같은 경쟁을 다시 만들어 다시
 *        물음 → '나가기' → 두 칸 앞 항목 도착(다른 주소는 목록, 여기까지), 같은 주소는 목적지 값으로 새 폼(신규 빈 값·수정은 저장된
 *        곡), c 그 폼에 입력 → 뒤로가기 → 다시 물음(입력한 초안·주소·순번·CDP 위치 그대로).
 *        같은 순번 중복(9차 검증 V2-NF1. 줄은 '[기록 이동] 같은 순번 중복 — 신규 폼: '으로 시작): 같은 탭에서 지금 주소를 주소창으로
 *        다시 열어(CDP typed) history.state.idx가 겹친 기록(순번 0·1·2·3·3·4·4·5)을 만들고 앞쪽 '#/new'(순번 1)에 초안 → 기록
 *        목록으로 끝 '#/new'(순번 5) 고름 → 이탈 확인이 원래 항목에서 열림(초안·CDP 위치 그대로, showModal 1회) → '머무르기'. 이
 *        기록에서 '나가기'가 닿는 항목은 판정하지 않는다(고른 끝 항목이 아니라 되돌리기가 닿은 가운데 '#/new'다. 10차 탐침).
 *        같은 순번 목록 중복(10차 보강, 9차 검증 V2-NF4 h4. 줄은 '[기록 이동] 같은 순번 목록 중복 — 신규 폼: '으로 시작): 목록
 *        '#/' → '곡 추가' → 같은 탭 주소 '#/'(A) → 같은 주소 '#/'(B)로 순번이 같은(2) 목록 항목 둘이 끝에 나란한 기록(순번 0·1·2·2)을
 *        만들고 기록 목록으로 '#/new'(순번 1)를 골라 초안(가사에 줄바꿈·들여쓴 줄·빈 줄) → 뒤쪽 목록 항목 B 고름 → a 이탈 확인이
 *        열리고 초안·beforeunload 리스너 그대로, 주소·순번·CDP 위치가 원래 폼 항목(주소 = 화면) → b '머무르기'(초안·주소·기록 위치
 *        그대로) → 뒤로가기 → 원래 항목에서 다시 물음 → '머무르기' → c 다시 B 고름 → 원래 항목에서 물음 → '나가기' → 목록(주소 '#/',
 *        폼 없음). 단계마다 곡 키 쓰기 0회. '나가기'가 닿는 목록 항목이 A·B 중 어느 쪽인지는 판정하지 않고 CDP 위치·순번만 적는다.
 *        되돌리기가 닿은 A 도착을 B 도착의 짝 이벤트로 버리는 앱(10차 라우터 보강 F36 전)은 대화상자는 열려도 주소가 목록 '#/'(A)에
 *        남고(a 주소 = 화면 X), 머무르기 뒤 뒤로가기에 묻지 않으며, '나가기'를 골라도 폼이 남는다(c X. 대조 실행은 아래 소요 문장).
 *        사례마다 단계(전제·a·b·c)별 OK 줄 수를 기대 표 P11_STAGE_OKS와 견주어, 실패·미검증 줄 없이 끝났는데 다르면 통과로 보지 않고
 *        미검증으로 남긴다(9차 검증 V3-N8). 소요(10차 보강 F37 실측, 2026-12-12 UTC 03:51~03:55. 실행끼리 겹치지 않게 차례로
 *        돌렸고 같은 기계의 다른 작업은 부하 평균으로만 적는다): fc7970f에 10차 수정(라우터 F32·시험과 주석 F33)과 10차 라우터
 *        보강(F36)을 얹은 앱 --only=P11 3회 17.9~18.4초(모두 통과), F36 없이 F32·F33만 얹은 앱 1회 38.0초(이 사례의 a 주소 = 화면·
 *        b·c 줄 X), fc7970f 앱 1회 54.8초(이 사례는 앞 앱과 같은 줄이 X, 바쁜 두 번 뒤로 세 사례·같은 순번 중복은 a X·뒤 단계
 *        미검증). 옛 앱은 끝내 맞지 않는 조건 대기가 최대 5초씩 걸린다. 부하 평균(실행 시작·끝에 읽은 /proc/loadavg의 1분 값)은
 *        차례로 0.14~0.54, 0.20~0.39, 0.25~0.39. 이 사례를 넣기 전(10차 F34 실측)은 F32·F33을 얹은 앱 6회 16.5~16.7초, fc7970f 앱
 *        2회 33.8·33.8초, 8c1b5c6 앱 2회 52.9·53.0초였다(부하 차례로 0.00~0.50, 0.02~0.42, 0.25~0.42)
 *   N    모든 단계: 외부 요청 0건, 콘솔 에러 0건(의도한 쓰기·읽기 실패와 손상 주입 구간은 따로 표시), 잡히지 않은 예외 0건,
 *        앱이 띄우는 alert·confirm 0건
 *   R    실기기·설치본(Android Chrome·iOS Safari 홈 화면): 이 환경에서 확인할 수 없어 미검증으로 남긴다
 *   C    정리: 서버 포트 닫힘·브라우저 종료·임시 디렉터리 삭제
 *
 * 고정 데이터·실패 주입·계측은 이 스크립트 안에서만 한다(앱 코드에는 테스트용 훅이 없다).
 * - 고정 데이터: browser.newContext({ storageState })로 앱이 처음 열리기 전에 localStorage에 넣는다.
 *   화면을 연 뒤의 손상·삭제 주입은 아래 계측을 거치지 않는 원래 setItem(window.__p2.rawSet)으로 한다.
 * - 실패 주입: Storage.prototype.setItem·getItem을 감싸, 스위치(window.__p2.failSongWrites·failSongReads)가 켜진 동안 곡 키
 *   (karaoke.songs.v1)의 쓰기(QuotaExceededError)·읽기(SecurityError)만 실패시킨다. 다른 키와 스위치가 꺼진 동안은 그대로다.
 *   판정에 쓰는 저장 원문은 주입을 거치지 않는 원래 getItem(window.__p2.rawGet)으로 읽는다.
 * - 계측: localStorage setItem·removeItem·clear 호출(키·값·주입 실패 여부), HTMLDialogElement.prototype.showModal 호출 수,
 *   문서에 전달된 click(버튼 이름·event.detail·그때 주소·시각)과 Enter keydown(받은 요소·그때 주소), 마지막 input 이벤트 시각,
 *   beforeunload 대화상자 수(Playwright dialog 이벤트. 수락해 이동을 이어 간다), window의 beforeunload 리스너 등록·해제 수
 *   (window.addEventListener·removeEventListener를 감쌈). window.onbeforeunload 속성 대입은 세지 않는다(V2-N4): 이 앱은
 *   src/useLeaveGuard.ts에서 addEventListener로 달아 지금은 빠지는 것이 없지만, 속성으로 거는 앱이면 경고가 떠도 리스너 0개로 읽혀
 *   P03 beforeunload 줄이 X가 된다(놓치는 쪽이 아니라 잘못 실패하는 쪽이다). 기록은 문서 단위라 새로고침하면 비워진다.
 *   P02 붙여넣기 사례는 붙여넣기 바로 앞에 document 캡처 단계의 paste·input 기록기(paste의 대상·전달이 끝난 뒤 defaultPrevented·
 *   clipboardData 글, input의 inputType)를 따로 단다. 헤드리스 Chromium은 같은 브라우저의 컨텍스트끼리 클립보드를 함께 쓰므로(7차
 *   실측) 클립보드를 쓰는 사례는 이것 하나로 두고, 붙여넣기 바로 앞에 되읽어 확인하며, 끝나면 비운다.
 *   P03 1-4~1-6은 window.scrollBy·scrollTo·scroll과 Element.prototype.scrollIntoView 호출(인자, 전후 scrollY·보이는 영역 위치)도
 *   기록한다(SCROLL_CALLS_INIT. 기록만 하고 원래 함수를 그대로 부른다).
 * - 연속 입력 점검(P02 연속 제출·P08 더블클릭·빠른 두 번 탭)은 두 번째 click이 문서에 전달됐을 때(event.detail 2 이상)만
 *   판정한다(Enter 연타는 Enter keydown 2회 이상, P08 '곡 수정' Enter는 두 번째 keydown이 수정 폼에 닿았을 때). 전달되지 않았으면
 *   두 번째 입력을 시험하지 못한 것이므로 미검증으로 남긴다(조건이 거짓이면 그대로 실패). Enter 연타는 결과(새 곡·쓰기 수)만 본다:
 *   Playwright의 연속 Enter는 화면이 바뀐 뒤 들어가 저장 중 재제출 가드(savingRef)를 직접 시험하지 못하므로, 그 가드는 단위 시험과
 *   수정 폼 저장 더블클릭이 맡는다.
 * - 시작 상태가 전제인 점검(P04 내린 채 검색·내린 채 즐겨찾기만 보기, P03 커서 줄 사례, P06 '곡 추가' 따라가기, P10 검수 순서,
 *   P11 바쁜 두 번 뒤로·같은 순번 중복·같은 순번 목록 중복)은 전제(입력 전에 결과 수 문구가 고정 검색창 밑에 숨어 있음,
 *   제출 직전 커서 줄이 헤더에 가려짐, 창 크기 변경·끌기로 겹침이 바뀜, B 저장 뒤 A의 가사 칸이 폼을 연 시점 가사, 두 뒤로 이동이
 *   주 스레드가 바쁜 동안 요청되어 한 칸 앞 → 두 칸 앞 차례로 도착, 기록에 같은 순번 항목이 겹침 등)를 함께 확인해, 전제 없이
 *   결과만 맞으면 통과가 아니라 미검증으로 남긴다(결과가 틀리면 그대로 실패). P03 확대 사례가 마우스 휠로 보이는
 *   영역을 옮겨 만드는 시작 상태(z1 탭·z3·z7·z8)도 같다: 휠 뒤 움직임을 조건 대기하다 시간 안에 움직이지 않으면 그 사실을 출력 줄에
 *   남기고, 판정은 옮긴 자리를 다시 재는 전제 검사가 정한다(Z4-NF8).
 * - 화면 상태 판정(P03 필수 입력 오류·첫 오류 필드, P04·P05·P08·P09 검색·필터, P06·P08 실패 안내)은 고정 시간을 기다리지 않고
 *   기대 상태(카드 순서·검색 입력값·즐겨찾기만 보기·결과 수 문구, 오류 표시·포커스, 안내 표시)가 될 때까지 조건 대기한다(목록은
 *   최대 LIST_WAIT_MS). 시간 안에 되지 않으면 실패로 세고 그때 읽은 실제 상태를 남긴다. 스크롤 위치는 연속 프레임에서 scrollY가
 *   멈출 때까지 기다린 뒤 읽는다. 남은 고정 대기는 판정 기준이 아니다: 측정 매개변수(Enter 250ms 간격, 별 재탭·'안내 닫기' 탭
 *   600ms 간격. P11 바쁜 두 번 뒤로의 P11_BUSY_MS 600ms·P11_BACK_GAP_MS 100ms는 Node 쪽 기다림이 아니라 페이지 안 반복이 주
 *   스레드를 붙잡는 길이와, 그 반복이 둘째 뒤로를 보내라고 신호하는 시각이다), 조건이 참이 된 뒤 렌더 직후 효과(포커스 이동 등)를
 *   위한 150ms, 일어나지 않아야 할 일을 지켜보는 관찰 창(두 번째
 *   제출 300ms, P09 수정 저장 뒤 추가 쓰기 150ms)이다. P03 1-4~1-6은 연속 프레임에서 scrollY와 보이는 영역(visualViewport) 위치·
 *   배율이 멈출 때까지 기다린 뒤 잰다. 예외로 P04 뷰어 가사 scrollTop 설정 뒤 150ms, P08 320x568 배치·390x400 저장 버튼 단계의
 *   스크롤 뒤 200ms는 이전부터 있던 고정 대기로, 아직 조건 대기로 바꾸지 않았다.
 *
 * 전제 조건: scripts/verify-e2e.mjs·verify-sw-update.mjs와 같다. Node 20 이상, 프로젝트 의존성 설치(npm ci), 전역 Playwright와
 * 미리 설치된 Chromium(이 스크립트는 `playwright install`을 실행하지 않는다). 외부 네트워크는 필요 없다. 전체 약 3분 44초 걸린다(P11
 * 같은 순번 목록 중복까지 넣은 F37 실측, 이 단락 끝). P10·P11을 넣기 전에는 약 3분~3분 20초였다(P03 1-6 g1까지 넣은 이 환경 실측
 * 3분 5초~3분 23초, 그중 P03 90~99초. 3분 5초는 기계가 새로 뜬 뒤 다른 검증 없이 돈 실행이다). 같은 기계에서 다른 검증이 함께
 * 돌면 늘어 3분 34초~3분 42초, P03 101~114초였다(부하 평균 10~21에서 잰 실행이 3분 38초·3분 42초). P02 붙여넣기 사례(7차)가
 * P02에 더한 시간은 실행 사이 흔들림 안이라 따로 가르지 못했다(8차 재집계: 이 사례를 넣기 전 스크립트(5·6차, N 요청 2277건)의
 * 전체 실행 12건 P02 8.7~10.0초·중앙 9.3초, 넣은 스크립트(7·8차, N 요청 2297건)의 전체 실행 8건 P02 9.1~9.8초·중앙 9.2초).
 * 9차 실측: P10은 18.2~18.7초(--only=P10 3회 18.5~18.7초, P10을 넣은 전체 실행 2회의 P10 18.4·18.2초), 바쁜 두 번 뒤로·같은
 * 순번 중복을 넣기 전의 P11은 약 8초(fc7970f 깨끗한 clone 전체 실행 로그의 P11 7.9초)였다. P10만 넣은 전체 실행은 3분 22초(결과
 * JSON의 시작~끝, 그중 P03 89.2초, 시작·끝의 1분 부하 평균 1.37·0.57), P11만 넣은 전체 실행은 3분 15초(1분 부하 평균 0.27·0.61),
 * 둘 다 넣은 전체 실행(N 요청 2581건)은 3분 31초였다(결과 JSON의 시작~끝 211.3초, 그중 P03 90.2초·P10 18.2초·P11 7.6초. 이
 * 실행의 부하 평균은 적어 두지 않았다).
 * 10차 실측(F34. 실행끼리 겹치지 않게 차례로 돌렸고, 부하 평균은 실행 시작·끝에 읽은 /proc/loadavg의 1분 값): --only=P11
 * 6회의 P11 16.5~16.7초(부하 0.00~0.50), --only=P10 3회의 P10 모두 18.4초(부하 0.07~0.51), 전체 실행 1회 3분 39초(결과 JSON의
 * 시작~끝 219.2초, 그중 P03 89.6초·P10 18.3초·P11 16.5초, N 요청 2645건, 부하 0.40·0.35).
 * 10차 보강 실측(F37, P11 같은 순번 목록 중복을 넣은 뒤. 2026-12-12 UTC 03:51~03:59에 실행끼리 겹치지 않게 차례로 돌렸고,
 * 부하 평균은 실행 시작·끝에 읽은 /proc/loadavg의 1분 값): --only=P11 3회의 P11 17.9~18.4초(부하 0.14~0.54), --only=P10
 * 1회의 P10 18.8초(부하 0.35~0.50), 전체 실행 1회 3분 44초(결과 JSON의 시작~끝 223.7초, 그중 P03 91.3초·P10 18.6초·P11
 * 18.2초, N 요청 2661건, 부하 0.16·0.83).
 * - 브라우저 뒤로가기는 page.goBack()(CDP 히스토리 이동 = 브라우저 주도 이동)으로, 주소 직접 입력은 page.goto()로 대신한다.
 *   P11만은 같은 탭에서 주소 열기를 CDP Page.navigate(transitionType 'typed')로, 기록 목록에서 항목 고르기를
 *   Page.getNavigationHistory로 찾은 항목 ID의 Page.navigateToHistoryEntry로 한다(같은 문서 안 해시 이동이라 기록 항목이 쌓인다.
 *   뒤로 버튼을 길게 눌러 여는 기록 목록 메뉴 자체는 누르지 않고 이 CDP 호출로 대신한다). 바쁜 두 번 뒤로도 주 스레드가 바쁜 동안
 *   지금 항목의 한 칸 앞·두 칸 앞 항목 ID로 Page.navigateToHistoryEntry를 차례로 보낸다(브라우저는 아직 도착하지 않은 첫 이동 항목을
 *   기준으로 다음 뒤로를 정하므로 뒤로 버튼 두 번과 목적지가 같다. 10차 탐침에서 CDP 현재 위치로 확인). 같은 순번 중복·같은 순번 목록
 *   중복의 같은 주소 다시 열기도 Page.navigate(transitionType 'typed')다.
 *   실제 휴대폰의 시스템 뒤로가기·스와이프 제스처, 화면 키보드는 이 환경에서 재현하지 못한다(390x400 뷰포트는 근사).
 * - 끝나면(실패·Ctrl+C 포함) 브라우저·서버를 닫고 임시 디렉터리(빌드)를 지운다. 스크린샷 디렉터리는 남긴다.
 * - 중단(SIGINT·SIGTERM·SIGHUP): 브라우저·서버를 닫은 뒤 진행 중이던 단계와 남은 항목을 '중단(신호)으로 미검증'으로 기록하고,
 *   정리(C)·요약·결과 JSON(interrupted: 신호 이름)을 남긴 뒤 종료 코드 130으로 끝난다. 그러지 못하고 멈추면
 *   FORCE_EXIT_MS 뒤에(또는 신호를 한 번 더 받으면 바로) 강제로 끝낸다. 강제 종료 때는 exit 처리기가 진행 중이던 단계와 남은 항목을
 *   미검증으로(--only로 고르지 않은 항목은 '--only 옵션으로 건너뜀'으로) 적어 결과 JSON을 쓰고, 쓰기에 실패해도 그 사실을 stderr에
 *   남긴 뒤 임시 디렉터리를 지운다. 이 처리기는 예외를 밖으로 던지지 않아, Playwright가 브라우저를 띄울 때 등록한 정리(브라우저
 *   프로필·산출물 임시 디렉터리 삭제)도 이어서 실행된다.
 *
 * 옵션
 *   --only=P02,P04  지정한 항목만 실행한다(나머지 P 항목은 '--only 옵션으로 건너뜀' 미검증으로 남고, 예상한 미검증으로 센다)
 * 환경 변수
 *   E2E_SHOTS_DIR     스크린샷 디렉터리(기본: <OS 임시 디렉터리>/karaoke-phase2-shots). deviceScaleFactor 1
 *   E2E_RESULTS_JSON  결과를 JSON으로도 저장할 파일 경로(선택). 옵션을 확인한 뒤 이전 실행의 결과 파일을 먼저 지운다
 *                     (중단된 실행이 이전 결과를 남겨 두지 않게). interrupted는 중단 신호 이름, 끝까지 실행했으면 false다.
 *                     unexpectedBlocked는 예상 밖 미검증 목록({ id, text })이고, 예상한 미검증 줄에는 expected(까닭)가 붙는다
 */
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import http from 'node:http'
import { createRequire } from 'node:module'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

// ───────────────────────── 설정 ─────────────────────────

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const HOST = '127.0.0.1'
const ARGS = process.argv.slice(2)
const ALL_SCENARIOS = ['P01', 'P02', 'P03', 'P04', 'P05', 'P06', 'P07', 'P08', 'P09', 'P10', 'P11']
const ONLY = (() => {
  const arg = ARGS.find((a) => a.startsWith('--only='))
  return arg ? arg.slice('--only='.length).split(',').map((s) => s.trim().toUpperCase()).filter(Boolean) : null
})()
const SHOTS_DIR = path.resolve(process.env.E2E_SHOTS_DIR || path.join(os.tmpdir(), 'karaoke-phase2-shots'))
const RESULTS_JSON = process.env.E2E_RESULTS_JSON ? path.resolve(process.env.E2E_RESULTS_JSON) : null

/** 앱의 저장 키(src/storage/songStorage.ts의 SONGS_STORAGE_KEY·SETTINGS_STORAGE_KEY와 같아야 한다) */
const SONGS_KEY = 'karaoke.songs.v1'
const SETTINGS_KEY = 'karaoke.settings.v1'
/** 목록 제목(src/documentTitle.ts의 APP_NAME) */
const APP_NAME = '노래방 가사'
const EMPTY_STORE_RAW = '{"initialized":true,"songs":[]}'

// 화면 문구·접근 가능한 이름(팀 설계 계약 D와 같아야 한다)
const T = {
  empty: '저장된 곡이 없어요',
  firstCta: '첫 번째 곡 등록하기',
  noMatch: '일치하는 곡이 없습니다',
  resetFilter: '필터 초기화',
  addSong: '곡 추가',
  search: '곡 검색',
  clearSearch: '검색어 지우기',
  favoritesOnly: '즐겨찾기만 보기',
  back: '목록으로 돌아가기',
  favorite: '즐겨찾기',
  edit: '곡 수정',
  delete: '곡 삭제',
  deleteConfirm: '이 곡을 삭제할까요? 삭제 후에는 복구할 수 없습니다.',
  deleteOk: '삭제',
  leaveConfirm: '작성 중인 내용이 사라집니다. 나가시겠습니까?',
  stay: '머무르기',
  leave: '나가기',
  save: '저장',
  cancel: '취소',
  newHeading: '곡 추가',
  editHeading: '곡 수정',
  titleError: '곡 제목을 입력해 주세요.',
  lyricsError: '가사를 입력해 주세요.',
  notFound: '곡을 찾을 수 없어요',
  loadProblem: '저장된 곡을 불러오지 못했어요',
  dismiss: '안내 닫기',
}
/** 폼 필드 레이블 */
const LABELS = { title: '곡 제목', artist: '가수', tj: 'TJ 번호', ky: '금영(KY) 번호', lyrics: '가사' }
/** 저장소가 돌려주는 실패 안내(src/storage/songStorage.ts의 FAILURE_MESSAGES). 화면 안내가 이 문구를 재사용하는지 본다 */
const STORAGE_MESSAGE = {
  'write-failed': '저장 공간이 부족하거나 저장하지 못했어요.',
  'not-found': '곡을 찾을 수 없어요.',
  corrupted: '저장된 곡 데이터가 손상돼 변경 내용을 저장하지 않았어요.',
  unavailable: '이 브라우저에서는 저장소를 사용할 수 없어요.',
}
/**
 * 손상(corrupted) 실패 안내에서 저장소 안내 뒤에 화면이 덧붙이는 맥락(동작마다 다르다). 무엇이 그대로인지와 원본 보존을 알린다.
 * 곡 폼은 src/components/SongSaveFailureNotice.tsx, 즐겨찾기(목록 별·뷰어 별)·삭제는 src/lib/songActionFailureText.ts와 같아야 한다
 */
const CORRUPTED_NEXT = {
  form: '원본 데이터는 지우지 않고 그대로 보존하고 있어요. 입력한 내용은 화면에 그대로 있으니 필요하면 복사해 두세요.',
  favorite: '별 표시는 바뀌지 않았어요. 원본 데이터는 지우지 않고 그대로 보존하고 있어요.',
  delete: '곡은 삭제되지 않았어요. 원본 데이터는 지우지 않고 그대로 보존하고 있어요.',
}
/** 공백·보이지 않는 문자뿐인지(src/lib/text.ts의 isBlank와 같은 기준) */
const isBlankText = (value) => !/[^\s\p{Default_Ignorable_Code_Point}]/u.test(value)
/**
 * 목록 카드 별 버튼 이름(src/components/SongCard.tsx): '<곡 제목>, <가수> 즐겨찾기', 가수가 없으면 '<곡 제목> 즐겨찾기'.
 * 제목이 같은 곡도 구분되게 가수를 넣는다. song은 저장값 형식의 곡({ title, artist })이다
 */
const starName = (song) =>
  isBlankText(song.artist ?? '') ? `${song.title.trim()} 즐겨찾기` : `${song.title.trim()}, ${song.artist.trim()} 즐겨찾기`
const songHash = (id) => `#/song/${encodeURIComponent(id)}`
const editHash = (id) => `#/edit/${encodeURIComponent(id)}`
/** 목록 주소. 첫 로드 항목은 해시가 비어 있고, 앱이 바꾼 목록 주소는 '#/'다 */
const isListHash = (hash) => hash === '' || hash === '#' || hash === '#/'

/** 휴대폰 화면(390x844, deviceScaleFactor 1, 터치). verify-e2e.mjs와 같다 */
const MOBILE = {
  viewport: { width: 390, height: 844 },
  deviceScaleFactor: 1,
  isMobile: true,
  hasTouch: true,
  locale: 'ko-KR',
}

// ───────────────────────── 고정 데이터 ─────────────────────────

/**
 * P01·P02·P03·P06: 승인 버전(46c686b) 형식으로 저장돼 있던 사용자 곡 3개. 별 켠 곡, CRLF·들여쓰기·탭 가사 곡,
 * 번호 없는 곡(ID에 공백·'/'·'#'·한글이 들어가 주소 인코딩도 확인한다). 저장 순서와 표시 순서가 다르다.
 */
const LEGACY_SONGS = [
  {
    id: 'legacy-0001-fav',
    title: '별빛 정류장',
    artist: 'Haru',
    tjNumber: '00777',
    kyNumber: '01234',
    lyrics: '星の停留所で\n호시노 테이류우조데\n\n반짝이는 밤',
    isFavorite: true,
    createdAt: 1735689600000,
    updatedAt: 1735689605000,
  },
  {
    id: 'legacy-0002-crlf',
    title: '줄바꿈 원문',
    artist: '미오',
    tjNumber: '12345',
    lyrics: '  夜の街を歩く\r\n  요루노 마치오 아루쿠\r\n\r\n\t들여쓴 줄  \r\n마지막 줄 ',
    isFavorite: false,
    createdAt: 1735689601000,
    updatedAt: 1735689602000,
  },
  {
    id: 'legacy 0003/번호#없음',
    title: '번호 없는 곡',
    artist: '',
    lyrics: '번호가 없어요\n  둘째 줄',
    isFavorite: false,
    createdAt: 1735689603000,
    updatedAt: 1735689604000,
  },
]
const LEGACY_SONGS_RAW = JSON.stringify({ initialized: true, songs: LEGACY_SONGS })
const LEGACY_SETTINGS_RAW = JSON.stringify({ fontSize: 28, showOriginal: false, autoStyleLyrics: true })
/** 즐겨찾기 먼저, 각 그룹은 updatedAt 내림차순 */
const LEGACY_ORDER = ['legacy-0001-fav', 'legacy 0003/번호#없음', 'legacy-0002-crlf']

/** 첫 실행 때 앱이 넣는 샘플 두 곡(src/data/sampleSongs.ts) */
const SAMPLES = [
  { id: 'sample-paper-moon-walk', title: '종이달 산책' },
  { id: 'sample-blue-umbrella', title: '파란 우산' },
]

/** P04·P08: QA 판정표 2절 데이터. 저장 배열 순서 A, B, C, D. 모든 가사에 검색 제외를 확인할 '반딧불'이 있다 */
function qaSong(id, title, artist, tjNumber, kyNumber, isFavorite, updatedAt, lyrics) {
  return {
    id,
    title,
    artist,
    ...(tjNumber ? { tjNumber } : {}),
    ...(kyNumber ? { kyNumber } : {}),
    lyrics,
    isFavorite,
    createdAt: 10,
    updatedAt,
  }
}
const D_LONG_LINES = Array.from({ length: 120 }, (_, i) =>
  i % 2 === 0 ? `${i + 1}行目 夜明けの道を歩く` : `${i + 1}번째 줄 요아케노 미치오 아루쿠`,
)
const QA_SONGS = [
  qaSong('A', '유리별', 'Haru', '00123', '53001', true, 100, '유리 같은 밤\n반딧불이 날아요'),
  qaSong('B', 'Glass Moon', '하루', '10020', '00541', false, 400, 'glass night\n반딧불 하나'),
  qaSong('C', '종이별', 'Haru', '', '72009', true, 300, '종이 접는 밤\n반딧불 둘'),
  // D의 가사(120줄 넘음)에는 다른 곡의 검색어(별·moon·Haru·0012·0054)를 넣었다. 가사가 검색 대상이면 D가 결과에 끼어든다
  qaSong('D', '새벽길', '미오', '81128', '', false, 200, ['별빛 moon Haru 0012 0054 반딧불', ...D_LONG_LINES].join('\n')),
]
const QA_RAW = JSON.stringify({ initialized: true, songs: QA_SONGS })
const qaSongById = (id) => QA_SONGS.find((s) => s.id === id)
/** QA 2절 마지막 행: C와 A의 수정 시각을 같게 하면 원래 상대 순서 A, C */
const QA_TIE_RAW = JSON.stringify({
  initialized: true,
  songs: QA_SONGS.map((s) => (s.id === 'A' || s.id === 'C' ? { ...s, updatedAt: 300 } : s)),
})
/** P08 좁은 화면: 목록이 스크롤되도록 곡을 더 넣는다 */
const LAYOUT_RAW = JSON.stringify({
  initialized: true,
  songs: [
    ...QA_SONGS,
    ...Array.from({ length: 10 }, (_, i) =>
      qaSong(`E${String(i + 1).padStart(2, '0')}`, `추가 곡 ${i + 1}`, '테스트', `9000${i}`, '', false, 50 + i, `추가 곡 ${i + 1} 가사\n둘째 줄`),
    ),
  ],
})
/** P08 뷰어 실패 안내: 제목이 긴 곡(좁은 화면에서 헤더가 여러 줄이 된다)과 화면보다 긴 가사 80줄 */
const LONG_TITLE_SONG = qaSong(
  'LT',
  '아주 긴 제목이 들어간 노래 제목 시험입니다 정말로 길어요 끝까지',
  '미오',
  '81128',
  '',
  false,
  2,
  Array.from({ length: 80 }, (_, k) => `가사 ${k + 1}번째 줄 반딧불 노래`).join('\n'),
)
const LONG_TITLE_RAW = JSON.stringify({ initialized: true, songs: [LONG_TITLE_SONG] })
/**
 * P04·P06: 목록이 화면 여러 장 길이가 되는 30곡(별 없음). 제목 's1 노래 1'~'s30 노래 30', updatedAt 1001~1030(뒤 곡일수록 위).
 * 검색어 's2'는 제목의 s2·s20~s29 11곡에만 맞는다(가수 '가수N'·TJ 10001~10030·가사에는 없다)
 */
const MANY_SONGS = Array.from({ length: 30 }, (_, i) =>
  qaSong(`s${i + 1}`, `s${i + 1} 노래 ${i + 1}`, `가수${(i + 1) % 7}`, String(10001 + i), '', false, 1001 + i, `s${i + 1} 가사 첫 줄\n둘째 줄`),
)
const MANY_RAW = JSON.stringify({ initialized: true, songs: MANY_SONGS })
/**
 * P04: MANY_SONGS 중 20곡(세 곡마다 두 곡)에 별을 켠 목록. '즐겨찾기만 보기'로 20곡이 남아도 문서가 화면보다 충분히 길어서,
 * 결과가 줄어 브라우저가 스크롤을 자르는 일 없이 앱이 목록 머리를 올리는지만 볼 수 있다
 */
const MANY_FAV_SONGS = MANY_SONGS.map((song, i) => ({ ...song, isFavorite: i % 3 !== 0 }))
const MANY_FAV_RAW = JSON.stringify({ initialized: true, songs: MANY_FAV_SONGS })
/** P04: 제목이 같은 곡 두 개(원곡·커버, 가수 다름)와 가수 없는 곡 하나. 별 버튼 이름이 서로 구분되는지 본다 */
const DUP_TITLE_SONGS = [
  qaSong('L1', 'Lemon', '米津玄師', '68100', '50001', true, 300, 'Lemon 원곡 가사'),
  qaSong('L2', 'Lemon', '커버 가수', '99999', '50002', false, 200, 'Lemon 커버 가사'),
  qaSong('X1', '다른 곡', '', '', '', false, 100, '다른 곡 가사'),
]
const DUP_TITLE_RAW = JSON.stringify({ initialized: true, songs: DUP_TITLE_SONGS })
/** P05: 둘 다 별 켠 곡 두 개(제목에 '별 곡'). 검색어·즐겨찾기만 보기를 건 채 하나씩 지운다 */
const FILTERED_SONGS = [
  qaSong('F1', '첫째 별 곡', '하루', '', '', true, 200, '첫째 가사'),
  qaSong('F2', '둘째 별 곡', '', '', '', true, 100, '둘째 가사'),
]
const FILTERED_RAW = JSON.stringify({ initialized: true, songs: FILTERED_SONGS })

/** P02: 폼으로 등록하는 곡(가수 없음, 선행 0 번호, 들여쓰기·연속 빈 줄·일한 혼합·앞뒤 공백·끝 줄바꿈) */
const NEW_SONG = {
  title: '夜に駆ける 요루니 카케루',
  tj: '00123',
  ky: '00541',
  lyrics:
    '  沈むように溶けてゆくように\n  시즈무 요오니 토케테 유쿠 요오니\n\n\n二人だけの空が広がる夜に\n후타리다케노 소라가 히로가루 요루니  \n',
}
/**
 * P02 붙여넣기 사례(V5-N2): 메모 앱·웹 페이지에서 복사한 가사를 흉내 낸 클립보드 원문. 줄바꿈에 LF·CRLF·CR(옛 Mac)이 섞여 있고,
 * 앞 공백 들여쓰기(2칸·4칸), 탭 하나, 전각 공백(U+3000)이 든 줄, 줄 끝 공백, 연속 빈 줄 2개, 일한 혼합 줄이 있다. 첫 줄은 앞 공백으로
 * 시작하고 원문은 줄 끝 공백 뒤 CRLF로 끝나, 저장할 때 앞뒤를 다듬는(trim) 앱이면 값이 달라진다. 가사 칸에 들어갈 기대 값은
 * newlineNorm(원문)이다(아래 pasteCase 설명)
 */
const PASTE_SONG = {
  title: '붙여넣은 가사 夜明けの駅',
  lyrics:
    '  夜明けの駅で 君を待つ\r\n' +
    '  요아케노 에키데 키미오 마츠\r\n' +
    '\r\n' +
    '\n' +
    '\t탭으로 들여쓴 줄\r\n' +
    '朝が来る 아사가 쿠루   \r' +
    '\u3000ひかりの中へ\u3000빛 속으로\r\n' +
    '\n' +
    '    후렴 4칸 들여쓰기  \r\n',
}
/** 줄바꿈 정규화: CRLF·CR을 LF로 바꾼다(textarea가 사용자 편집으로 들어온 값에 하는 것과 같은 규칙. pasteCase 참고) */
const newlineNorm = (text) => text.replace(/\r\n?/g, '\n')
/** P03: 일본어·이모지가 든 유효 입력 */
const EMOJI_SONG = { title: '夜明け 🎤 새벽', lyrics: '朝が来る 🌅\n아사가 쿠루 ✨\n\n  들여쓴 줄 🎶' }
/** P09: 오프라인에서 등록·수정하는 곡 */
const OFFLINE_SONG = { title: '오프라인 등록 곡', tj: '04321', lyrics: 'オフライン\n오후라인\n\n  비행기 모드에서 저장' }
const OFFLINE_EDIT = { title: '오프라인 수정 곡', lyrics: 'オフライン 修正\n오후라인 슈우세이' }

/** P07: 정상 곡 두 개와 손상 원문 세 가지(원문을 문자열 그대로 보존해야 한다) */
const P07_OK = { id: 'p07-ok', title: '정상 곡', artist: '', lyrics: '정상 가사', isFavorite: false, createdAt: 1, updatedAt: 1 }
const P07_OK2 = { id: 'p07-ok2', title: '정상 곡 둘', artist: '하루', tjNumber: '01111', lyrics: '정상 가사 둘', isFavorite: true, createdAt: 2, updatedAt: 2 }
const P07_NORMAL_RAW = JSON.stringify({ initialized: true, songs: [P07_OK, P07_OK2] })
const CORRUPT_CASES = [
  { slug: 'syntax', label: '깨진 JSON', raw: '{"initialized":true,"songs":[{"id":"p07-ok","title":"정상 곡"' },
  {
    slug: 'blank-title',
    label: '정상 곡 + 공백 제목 곡',
    raw: JSON.stringify({ initialized: true, songs: [P07_OK, { ...P07_OK2, title: ' \u{3000}\t' }] }),
  },
  {
    slug: 'blank-lyrics',
    label: '정상 곡 + 공백 가사 곡',
    raw: JSON.stringify({ initialized: true, songs: [P07_OK, { ...P07_OK2, lyrics: '\n \u{200B}\n' }] }),
  },
]
const corruptCase = (slug) => CORRUPT_CASES.find((c) => c.slug === slug)

/**
 * 모든 문서에 앱보다 먼저 넣는 계측·실패 주입 스크립트(window.__p2).
 * - writes: localStorage setItem·removeItem·clear 호출. failed는 주입한 예외로 실패한 호출이다
 * - failSongWrites: true인 동안 곡 키 setItem만 QuotaExceededError로 실패시킨다(읽기·다른 키는 그대로)
 * - failSongReads: true인 동안 곡 키 getItem만 SecurityError로 실패시킨다(쓰기·다른 키는 그대로). 화면을 연 뒤 저장소를
 *   읽을 수 없게 된 상태(사이트 데이터 차단 등)의 근사다. 앱은 읽기 예외를 접근 불가(unavailable)로 다룬다
 * - rawSet: 기록·주입을 거치지 않는 원래 setItem(화면을 연 뒤 저장값을 바꾸는 시험 준비용)
 * - rawGet: 읽기 실패 주입을 거치지 않는 원래 getItem(readScreen이 저장 원문을 읽을 때 쓴다)
 * - showModal: HTMLDialogElement.prototype.showModal 호출(대화상자 문구)
 * - clicks: 문서에 전달된 click 이벤트(눌린 버튼·링크 이름, event.detail, 그때 주소, 시각 at = performance.now()). 연속 제출 증거용
 * - keys: 문서에 전달된 Enter keydown(받은 요소 이름, 자동 반복 여부, 그때 주소). Enter 연타 증거용
 *   (clicks·keys 모두 window 캡처 단계에서 앱의 처리기보다 먼저 기록하므로, 앱이 버린 입력도 전달된 것으로 남는다)
 * - lastInputAt: 마지막 input 이벤트(검색어 입력 등) 시각(performance.now()). 입력에서 목록이 기대 상태가 되기까지 걸린 시간을 잰다
 * - beforeUnload(): window에 지금 등록된 beforeunload 리스너 수와 등록·해제 호출 수({ listeners, adds, removes }).
 *   window.addEventListener·removeEventListener를 감싸 센다. window.onbeforeunload 속성 대입은 세지 않는다(V2-N4, 머리말 '계측').
 *   P03은 입력 직후 대기 없이 한 번 읽어 앱이 경고를 이미 걸었는지 보고(판정), 이어 조건 대기로 늦게라도 생기는지·사라졌는지
 *   기록한다(원인 기록). 한 번 읽기라 입력 처리보다 늦게 끝나는 등록(0ms 타이머·한 프레임 미룸)은 그 읽기 전에 끝나 잡히지 않을
 *   수 있다(V2-N2, 머리말 P03)
 * - reset(): 기록을 비운다(시험할 동작 직전에 부른다)
 */
const INIT_SCRIPT = `(() => {
  const SONGS_KEY = ${JSON.stringify(SONGS_KEY)};
  const t = { writes: [], showModal: [], failSongWrites: false, failSongReads: false };
  const proto = Storage.prototype;
  const get = proto.getItem, set = proto.setItem, remove = proto.removeItem, clear = proto.clear;
  const isLocal = (s) => { try { return s === window.localStorage; } catch { return false; } };
  proto.setItem = function (k, v) {
    if (isLocal(this)) {
      const key = String(k);
      const failed = key === SONGS_KEY && t.failSongWrites;
      t.writes.push({ op: 'setItem', key, value: String(v), failed });
      if (failed) throw new DOMException('verify-phase2: 의도한 쓰기 실패', 'QuotaExceededError');
    }
    return set.call(this, k, v);
  };
  proto.removeItem = function (k) {
    if (isLocal(this)) t.writes.push({ op: 'removeItem', key: String(k), failed: false });
    return remove.call(this, k);
  };
  proto.clear = function () {
    if (isLocal(this)) t.writes.push({ op: 'clear', key: null, failed: false });
    return clear.call(this);
  };
  proto.getItem = function (k) {
    if (t.failSongReads && isLocal(this) && String(k) === SONGS_KEY) throw new DOMException('verify-phase2: 의도한 읽기 실패', 'SecurityError');
    return get.call(this, k);
  };
  t.rawSet = (k, v) => set.call(window.localStorage, k, v);
  t.rawGet = (k) => get.call(window.localStorage, k);
  t.clicks = [];
  window.addEventListener('click', (e) => {
    const el = e.target instanceof Element ? e.target.closest('button, a') : null;
    const name = el ? (el.getAttribute('aria-label') || el.textContent.replace(/\\s+/g, ' ').trim().slice(0, 20)) : String(e.target && e.target.nodeName);
    t.clicks.push({ name, detail: e.detail, hash: location.hash, at: performance.now() });
  }, true);
  t.lastInputAt = null;
  window.addEventListener('input', () => { t.lastInputAt = performance.now(); }, true);
  t.keys = [];
  window.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    const el = e.target instanceof Element ? e.target : null;
    const label = el && el.labels && el.labels[0] ? el.labels[0].textContent.replace(/\\s+/g, ' ').trim() : '';
    const name = el ? (el.getAttribute('aria-label') || label || el.nodeName) : String(e.target && e.target.nodeName);
    t.keys.push({ name, repeat: e.repeat, hash: location.hash });
  }, true);
  t.reset = () => { t.writes.length = 0; t.showModal.length = 0; t.clicks.length = 0; t.keys.length = 0; };
  // beforeunload 리스너 계측: window에 등록·해제된 beforeunload 리스너를 센다. 같은 리스너·capture를 두 번 등록해도
  // 브라우저처럼 하나로 보고, signal로 해제된 것도 뺀다. 입력 직후 앱이 경고를 걸었는지 보는 데 쓴다(P03).
  // 문서 단위라 새로고침하면 새로 센다(reset()으로 비우지 않는다)
  const unload = { adds: 0, removes: 0, entries: [] };
  const winAdd = window.addEventListener, winRemove = window.removeEventListener;
  const captureOf = (o) => (typeof o === 'boolean' ? o : Boolean(o && o.capture));
  const dropUnload = (fn, capture) => {
    const i = unload.entries.findIndex((e) => e.fn === fn && e.capture === capture);
    if (i >= 0) unload.entries.splice(i, 1);
  };
  window.addEventListener = function (type, fn, options) {
    if (this === window && type === 'beforeunload' && fn) {
      const capture = captureOf(options);
      unload.adds += 1;
      if (!unload.entries.some((e) => e.fn === fn && e.capture === capture)) unload.entries.push({ fn, capture });
      if (options && typeof options === 'object' && options.signal) options.signal.addEventListener('abort', () => dropUnload(fn, capture));
    }
    return winAdd.call(this, type, fn, options);
  };
  window.removeEventListener = function (type, fn, options) {
    if (this === window && type === 'beforeunload' && fn) {
      unload.removes += 1;
      dropUnload(fn, captureOf(options));
    }
    return winRemove.call(this, type, fn, options);
  };
  t.beforeUnload = () => ({ listeners: unload.entries.length, adds: unload.adds, removes: unload.removes });
  if (typeof HTMLDialogElement !== 'undefined') {
    const showModal = HTMLDialogElement.prototype.showModal;
    HTMLDialogElement.prototype.showModal = function (...args) {
      t.showModal.push(String(this.textContent).replace(/\\s+/g, ' ').trim());
      return showModal.apply(this, args);
    };
  }
  Object.defineProperty(window, '__p2', { value: t });
})();`

// ───────────────────────── 결과 기록 ─────────────────────────

/** @type {Map<string, {id: string, name: string, parts: {ok: boolean|null|'blocked', text: string}[]}>} */
const checks = new Map()
const screenshots = []
/** 받은 중단 신호 이름(SIGINT·SIGTERM·SIGHUP). null이면 중단되지 않았다 */
let interrupted = null
/** 지금 실행 중인 항목(P01~P11). 강제 종료할 때 이 항목에 중단 표시를 남긴다 */
let currentScenario = null
let startedAt = null
/** 결과(요약 뒤 JSON)를 이미 남겼는지. 강제 종료 경로에서 두 번 쓰지 않는다 */
let resultsWritten = false

function defineCheck(id, name) {
  checks.set(id, { id, name, parts: [] })
}
defineCheck('B', '운영 빌드(Vite JS API, OS 임시 디렉터리)·Node 정적 서버')
defineCheck('P01', '이전 데이터: 승인 버전 사용자 곡·설정 원문 유지(ID·별·가사·설정, 샘플 미혼입, 뷰어 28px) / 새 프로필 샘플 2곡 / 전부 삭제한 프로필 0곡')
defineCheck('P02', '등록·수정: 폼 등록 → 새 ID 뷰어·새로고침·저장값 원문, 채움→지움 수정(ID·createdAt·별 유지, updatedAt 증가), CRLF 원문 보존, 연속 제출 1건, 클립보드 붙여넣기(Ctrl+V) → 저장 → 뷰어·새로고침(빈 줄·들여쓰기·탭·전각 공백 보존)')
defineCheck('P03', '검증·이탈: 필수값 오류(쓰기 0회)·일본어·이모지 저장, 신규·수정 × 취소·브라우저 뒤로 × 머무르기·나가기, 거절 뒤 재시도, 원복·저장 뒤 경고 없음, 직접 연 폼 취소, 작은 화면 가사 오류 문구 보임, 가로·글자 200%·확대 근사에서 첫 오류 필드 레이블·커서 줄·문구 보임, 커서 줄이 헤더 밑·폼 맨 위·접힌 긴 줄 뒤에 있어도 제출 뒤 커서 줄 보임, 레이블 맞춤·이미 보이면 그대로·확대 2배·고정 높이 칸·폼 피드 줄에서도 보임과 스크롤 정렬')
defineCheck('P04', '검색·별: QA 2절 검색 예시(실제 입력), X·필터 초기화, 검색 중 쓰기 0회, 카드 별 터치·키보드(URL 불변·즉시 정렬), 뷰어 별 스크롤 유지, 즐겨찾기만 보기에서 끄기, 복귀·새로고침 일치, 동률, 내린 채 검색 결과 보임, 내린 채 즐겨찾기만 보기 결과 수 보임, 같은 제목 별 이름 구분')
defineCheck('P05', '삭제·빈 상태: 삭제 취소·Esc(쓰기 0회)·확인(그 곡만), 마지막 곡 삭제 → 새로고침 0곡 CTA → #/new, 필터 결과 0건 → 필터 초기화, 조건 건 채 마지막 곡 삭제 → 첫 곡 등록 때 조건 비움')
defineCheck('P06', '쓰기 실패·재시도: 곡 키 쓰기 예외 중 신규·수정·별(목록·뷰어)·삭제 안내와 원문·화면 유지, 해제 뒤 재시도 1회 반영·안내 사라짐, 사라진 곡 수정 → not-found·새 곡 없음, 목록 별 터치 실패 때 화면 그대로·겹치면 곡 추가 숨김·같은 자리 재탭 재시도, 키보드 실패 안내 보임, 창 크기 변경·끌기에 곡 추가가 따라옴')
defineCheck('P07', '손상 잠금: 깨진 JSON·공백 제목·공백 가사 → 목록·직접 주소 손상 안내(0곡·CTA·검색·곡 추가 없음), 연 뒤 손상 주입 → 저장·별·삭제 실패(동작별 맥락 문구)·원문 ===, 0곡 화면과 구분, 변경 없는 수정 저장 직전 곡 삭제·손상·읽기 예외 → 폼에 머묾')
defineCheck('P08', '이동·접근성: 검색·필터 유지 왕복, 직접 연 주소 취소·복귀, 없는 ID, 320x568 배치, 컨트롤 경계 대비 3:1(검색창·즐겨찾기만 보기 꺼짐·켜짐·폼 입력칸·가사 칸), 키보드만으로 카드·별·수정·삭제·목록 복귀, 낮은 화면(390x400) 저장 버튼, 글자 2배·확대 200% 뷰어 헤더(한 줄 조건·제목 폭·가로 넘침), 뷰어 실패 안내가 헤더를 가리지 않음, 곡 수정 Enter 연타 쓰기 0회, 빗나간 탭 뒤 고쳐 누름')
defineCheck('P09', '오프라인 회귀: 온라인 준비 → 오프라인·서버 종료 → 실제 UI로 신규·수정·별·검색·삭제와 단계별 새로고침')
defineCheck('P10', '다른 탭 동시 수정: 실제 탭 두 개(같은 저장소)로 검수 순서(전제: B 저장 뒤 A 가사 칸이 연 시점 가사. B 가사 → A 제목만 저장: 두 변경 보존·안내 없음·A 쓰기 1회·B 새로고침), 같은 칸(가사·제목) 충돌 → 먼저 저장한 값 유지·쓰기 0회·충돌 안내 전문·초안·이탈 확인 유지·다시 저장도 거절, 선택 칸 지움 양방향, CRLF 가사 원문, 즐겨찾기·createdAt 유지, 같은 값 양쪽 저장, 다른 탭 삭제 → not-found')
defineCheck('P11', '같은 주소 기록 항목 이동: 신규 폼·같은 곡 수정 폼의 기록 항목 둘에서 기록 목록으로 앞 항목 고르기(CDP) → 머무르기(초안·주소·history.state·기록 위치 그대로, 쓰기 0회)·나가기(고른 항목 도착, 목적지 값으로 새 폼: 신규 빈 값·수정은 그때 저장된 곡), 도착한 폼에 입력 뒤 뒤로가기에 다시 물음, 회귀: 일반 뒤로가기·저장 직후 뷰어 복귀·신규 저장 뒤 뒤로, 바쁜 두 번 뒤로(신규 같은 주소·수정 같은 곡·뷰어→수정 다른 주소: 원래 폼 항목에서 한 번 물음·머무르기·나가기 → 두 칸 앞, 같은 주소는 새 폼에서 다시 물음), 같은 순번 중복(원래 항목에서 물음·머무르기), 같은 순번 목록 중복(뒤쪽 목록 항목 고름: 원래 폼 항목에서 물음·주소 = 화면·머무르기·뒤로가기에 다시 물음·나가기 → 목록), 사례별 단계 OK 개수')
defineCheck('N', '모든 단계: 외부 요청 0건, 콘솔 에러 0건(주입 구간 제외)·잡히지 않은 예외 0건, 앱이 띄운 alert·confirm 0건')
defineCheck('R', '실기기·홈 화면 설치본(Android Chrome·iOS Safari): 저장 직후 앱 전환·재실행·강제 종료')
defineCheck('C', '정리: 서버 포트 닫힘·브라우저 종료·임시 디렉터리 삭제')

/** 미리 알고 있는 미검증의 까닭. 이 까닭이 붙은 미검증만 '예상한 미검증'으로 세고, 나머지 미검증은 '예상 밖 미검증'이다(X2-N3) */
const EXPECTED_DEVICE = '실기기 항목'
const EXPECTED_ONLY = '--only로 건너뛴 항목'
function addPart(id, ok, text, expected = null) {
  // 중단 신호를 받은 뒤의 실패 판정은 신호 처리기가 닫은 브라우저·서버 때문일 수 있어 믿을 수 없으므로 미검증으로 남긴다.
  // 신호 전에 나온 판정과 정리(C) 판정은 그대로 둔다
  if (ok === false && interrupted && id !== 'C') {
    ok = 'blocked'
    text = `중단(${interrupted}) 뒤 판정이라 미검증: ${text}`
  }
  checks.get(id).parts.push(expected ? { ok, text, expected } : { ok, text })
  const mark = ok === true ? 'OK' : ok === false ? 'X ' : ok === 'blocked' ? '--' : '··'
  console.log(`  [${id}][${mark}] ${text}`)
}
const info = (id, text) => addPart(id, null, text)
/**
 * 미검증 기록. expected(EXPECTED_DEVICE·EXPECTED_ONLY)는 실행 전부터 미검증일 줄 아는 것(이 환경에 없는 실기기, --only로 고르지 않은
 * 항목)이다. 그 밖의 미검증(전제가 맞지 않음·측정 어긋남·연속 입력 미전달·중단 등)은 결과가 맞아도 시험하지 못한 것이라 요약에서
 * '예상 밖 미검증'으로 따로 세어 목록으로 보인다. 종료 코드 규칙은 같다(미검증은 실패로 세지 않는다)
 */
const blocked = (id, text, expected = null) => addPart(id, 'blocked', text, expected)
function expectThat(id, cond, text) {
  addPart(id, Boolean(cond), text)
  return Boolean(cond)
}
/**
 * 연속 입력(더블클릭·빠른 두 번 탭·Enter 연타) 점검의 판정. 조건이 참이어도 두 번째 입력이 문서에 전달되지 않았으면
 * (delivered false) 연속 입력을 시험하지 못한 것이므로 통과가 아니라 미검증으로 기록한다. 조건이 거짓이면 전달 여부와 관계없이 실패다
 */
function expectRapid(id, delivered, cond, text) {
  if (cond && !delivered) {
    blocked(id, `${text} → 두 번째 입력이 문서에 전달되지 않아 연속 입력을 시험하지 못함(미검증)`)
    return false
  }
  return expectThat(id, cond, text)
}
function statusOf(check) {
  if (check.parts.some((p) => p.ok === false)) return '실패'
  if (check.parts.some((p) => p.ok === 'blocked')) return '미검증'
  if (check.parts.some((p) => p.ok === true)) return '통과'
  return '미검증'
}
/**
 * 단계 하나를 실행한다. 예외는 그 항목의 실패로 기록하고 false를 돌려준다(다음 단계로 넘어간다).
 * 중단 신호를 받은 뒤의 예외(신호 처리기가 브라우저·서버를 닫아 생긴다)는 실패가 아니라 '중단으로 미검증'으로 기록한다
 */
async function guard(id, fn, label = null) {
  try {
    const value = await fn()
    return value === undefined ? true : value
  } catch (err) {
    if (interrupted) blocked(id, `${label ? `[${label}] ` : ''}중단(${interrupted})으로 미검증: ${errMsg(err)}`)
    else addPart(id, false, `${label ? `[${label}] ` : ''}예외: ${errMsg(err)}`)
    return false
  }
}

// ───────────────────────── 공통 도구 ─────────────────────────

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const fmt = (value) => JSON.stringify(value)
const short = (text, n = 28) => (text === null || text === undefined ? String(text) : fmt(text.length > n ? `${text.slice(0, n)}…` : text))
const secs = (ms) => `${(ms / 1000).toFixed(1)}s`
const stripAnsi = (text) => text.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '')
const sameArray = (a, b) => Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((v, i) => v === b[i])

function errMsg(err) {
  return stripAnsi(String(err?.message ?? err))
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .slice(0, 4)
    .join(' | ')
}

function parseStore(raw) {
  try {
    const value = JSON.parse(raw)
    return value && typeof value === 'object' && Array.isArray(value.songs) ? value : null
  } catch {
    return null
  }
}
const songsOf = (raw) => parseStore(raw)?.songs ?? []
const idsOf = (raw) => songsOf(raw).map((s) => s.id)
const findSong = (raw, id) => songsOf(raw).find((s) => s.id === id) ?? null

/** 목록 표시 순서(스크립트가 따로 계산하는 기대값): 즐겨찾기 먼저, 각 그룹은 updatedAt 내림차순, 동률은 저장 순서 */
function expectedOrder(songs) {
  return songs
    .map((song, index) => ({ song, index }))
    .sort(
      (a, b) =>
        (a.song.isFavorite === b.song.isFavorite ? 0 : a.song.isFavorite ? -1 : 1) ||
        b.song.updatedAt - a.song.updatedAt ||
        a.index - b.index,
    )
    .map(({ song }) => song.id)
}

/** 곡 키 setItem 호출(성공·주입 실패 모두) / 성공한 호출 / 주입으로 실패한 호출 */
const songSets = (s) => (s.writes ?? []).filter((w) => w.op === 'setItem' && w.key === SONGS_KEY)
const okSets = (s) => songSets(s).filter((w) => !w.failed)
const failedSets = (s) => songSets(s).filter((w) => w.failed)
/** 곡 키에 영향을 주는 모든 쓰기 호출(setItem·removeItem·clear) */
const songTouches = (s) => (s.writes ?? []).filter((w) => w.key === SONGS_KEY || w.op === 'clear')
const describeWrites = (s) => `곡 키 setItem ${songSets(s).length}회(성공 ${okSets(s).length}, 주입 실패 ${failedSets(s).length})`
/** 주소로 본 화면 이름 */
const screenOf = (hash) => (hash.startsWith('#/song/') ? '뷰어' : hash.startsWith('#/edit/') ? '수정 폼' : hash === '#/new' ? '신규 폼' : hash || '목록')
/** 기록된 click 순서: 이름(detail, 그때 화면) */
const describeClicks = (s) =>
  s.clicks.length === 0 ? 'click 없음' : s.clicks.map((c) => `'${c.name}'(detail ${c.detail}, ${screenOf(c.hash)})`).join(' → ')
/** 기록된 Enter keydown: 횟수와 받은 요소(그때 화면) */
const describeKeys = (s) =>
  `Enter keydown 전달 ${s.keys.length}회${s.keys.length ? `: ${s.keys.map((k) => `'${k.name}'(${screenOf(k.hash)}${k.repeat ? '·자동 반복' : ''})`).join(' → ')}` : ''}`
/** 연속 입력의 두 번째 click이 문서에 전달됐는지: click이 2개 이상이고 두 번째가 연속 click(event.detail 2 이상)이다 */
const secondClickDelivered = (s) => s.clicks.length >= 2 && s.clicks[1].detail >= 2
/** 연속 제출의 두 번째 입력이 문서에 전달됐는지: 포인터는 secondClickDelivered, Enter 연타는 Enter keydown 2회 이상 */
const rapidDelivered = (s, key) => (key === 'enter' ? s.keys.length >= 2 : secondClickDelivered(s))

/** CSS 속성 선택자 값(큰따옴표 안)에 넣을 수 있게 이스케이프한다 */
const attr = (value) => value.replace(/\\/g, '\\\\').replace(/"/g, '\\"')
const cardSelector = (id) => `a[data-song-id="${attr(id)}"]`

/** 전역 Playwright를 불러온다(scripts/verify-e2e.mjs와 같은 순서로 찾는다) */
function loadPlaywright() {
  const require = createRequire(import.meta.url)
  const tried = []
  try {
    return require('playwright')
  } catch (err) {
    tried.push(`require('playwright'): ${err.code ?? err.message}`)
  }
  const dirs = (process.env.NODE_PATH ?? '').split(path.delimiter).filter(Boolean)
  try {
    dirs.push(execFileSync('npm', ['root', '-g'], { encoding: 'utf8' }).trim())
  } catch (err) {
    tried.push(`npm root -g: ${err.message}`)
  }
  for (const dir of dirs) {
    const candidate = path.join(dir, 'playwright')
    try {
      return require(candidate)
    } catch (err) {
      tried.push(`${candidate}: ${err.code ?? err.message}`)
    }
  }
  throw new Error(
    `Playwright를 찾지 못했습니다. 전역 설치(npm i -g playwright)와 NODE_PATH를 확인하세요.\n  ${tried.join('\n  ')}`,
  )
}

function getFreePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer()
    server.on('error', reject)
    server.listen(0, HOST, () => {
      const { port } = server.address()
      server.close(() => resolve(port))
    })
  })
}

function isPortOpen(port) {
  return new Promise((resolve) => {
    const socket = net.connect({ host: HOST, port })
    socket.setTimeout(1000)
    socket.once('connect', () => {
      socket.destroy()
      resolve(true)
    })
    socket.once('timeout', () => {
      socket.destroy()
      resolve(false)
    })
    socket.once('error', () => resolve(false))
  })
}

function listFiles(dir, prefix = '') {
  return readdirSync(dir).flatMap((name) => {
    const rel = prefix ? `${prefix}/${name}` : name
    return statSync(path.join(dir, name)).isDirectory() ? listFiles(path.join(dir, name), rel) : [rel]
  })
}

// ───────────────────────── 임시 디렉터리·정리 ─────────────────────────

/** 빌드와 workbox 임시 파일을 담는 임시 디렉터리. 어떤 식으로 끝나든 지운다 */
let TMP_ROOT = null
const servers = []
const openContexts = new Set()
let browser = null

function removeTempSync() {
  if (TMP_ROOT && existsSync(TMP_ROOT)) rmSync(TMP_ROOT, { recursive: true, force: true })
}
/** 중단 신호를 받은 뒤 main이 정리·요약·결과 JSON을 마치기를 기다리는 최대 시간. 넘으면 결과 JSON만 남기고 강제로 끝낸다 */
const FORCE_EXIT_MS = 15_000
process.on('exit', () => {
  // 이 처리기는 예외를 밖으로 던지지 않는다. exit 처리기가 던지면 Node가 그 뒤에 등록된 exit 처리기를 건너뛰어, 임시 디렉터리와
  // Playwright가 브라우저를 띄울 때 등록한 정리(브라우저 프로필·산출물 임시 디렉터리 삭제)가 실행되지 않는다(V4-S1)
  try {
    // main이 결과를 남기기 전에 끝나는 중단(강제 종료 타이머·두 번째 신호): 진행 중·남은 항목에 중단 표시를 하고 결과 JSON을 남긴다
    if (interrupted && !resultsWritten) {
      const note = `중단(${interrupted}) 뒤 강제 종료`
      if (currentScenario) blocked(currentScenario, `${note}로 진행 중이던 단계를 마치지 못함(미검증)`)
      for (const check of checks.values()) {
        if (check.parts.length > 0) continue
        // --only로 고르지 않은 항목은 중단 때문이 아니라 옵션으로 건너뛴 것이다(main의 실행 반복이 남기는 표시와 같게 적는다, V4-S2)
        if (ONLY !== null && ALL_SCENARIOS.includes(check.id) && !ONLY.includes(check.id)) blocked(check.id, '--only 옵션으로 건너뜀', EXPECTED_ONLY)
        // R은 이 환경에서 늘 미검증이라 중단과 관계없이 예상한 미검증으로 센다
        else blocked(check.id, `${note}로 실행·확인하지 못함(미검증)`, check.id === 'R' ? EXPECTED_DEVICE : null)
      }
      printBlockedTally(console.error)
      console.error(`\n결과: ${note} — 진행 중·남은 항목은 미검증`)
      writeResults()
    }
  } catch (err) {
    // 결과 JSON 경로에 쓸 수 없는 경우(디렉터리·권한 없음 등): 알리고 정리는 이어 간다. 종료 코드는 중단(130) 그대로다
    console.error(`\n결과 JSON을 쓰지 못함${RESULTS_JSON ? `(${RESULTS_JSON})` : ''}: ${errMsg(err)}`)
  } finally {
    try {
      removeTempSync()
    } catch (err) {
      console.error(`임시 디렉터리를 지우지 못함(${TMP_ROOT}): ${errMsg(err)}`)
    }
  }
})
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
  process.on(signal, () => {
    // 결과를 모두 남긴 뒤(프로세스가 끝나기 직전)에 받은 신호는 결과를 바꾸지 않는다
    if (resultsWritten) process.exit(process.exitCode ?? 0)
    // 두 번째 신호: 기다리지 않고 끝낸다(위 exit 처리기가 결과 JSON을 남기고 임시 디렉터리를 지운다)
    if (interrupted) {
      console.error(`\n${signal} 다시 수신: 기다리지 않고 종료합니다`)
      process.exit(130)
    }
    interrupted = signal
    process.exitCode = 130
    console.error(`\n${signal} 수신: 브라우저·서버를 닫고, 진행 중·남은 항목을 '중단으로 미검증'으로 기록한 뒤 끝냅니다`)
    // 자원만 닫고 main은 계속 진행시킨다. 진행 중인 단계는 닫힌 브라우저 때문에 예외로 끝나고(guard가 미검증으로 기록),
    // main이 남은 항목·집계를 미검증으로 남긴 뒤 정리(C)·요약·결과 JSON을 쓰고 130으로 끝난다
    for (const context of openContexts) context.close().catch(() => {})
    browser?.close().catch(() => {})
    for (const server of servers) server.stop()
    // main이 멈추면(빌드 도구·닫히지 않는 핸들) 더 기다리지 않는다. 위 exit 처리기가 결과 JSON을 남긴다
    setTimeout(() => {
      console.error(`\n중단 뒤 ${secs(FORCE_EXIT_MS)} 안에 끝나지 않아 강제로 종료합니다`)
      process.exit(130)
    }, FORCE_EXIT_MS).unref()
  })
}

/**
 * fn을 실행하는 동안 OS 임시 디렉터리(os.tmpdir())를 dir로 바꾼다. workbox-build(generateSW)는 sw.js를 묶을 때
 * 임시 디렉터리에 파일을 만들고 지우지 않으므로, TMP_ROOT 안을 쓰게 해 이 스크립트가 끝날 때 함께 지운다.
 */
async function withTempDirInside(dir, fn) {
  mkdirSync(dir, { recursive: true })
  const names = ['TMPDIR', 'TMP', 'TEMP']
  const saved = names.map((name) => [name, process.env[name]])
  for (const name of names) process.env[name] = dir
  try {
    return await fn()
  } finally {
    for (const [name, value] of saved) {
      if (value === undefined) delete process.env[name]
      else process.env[name] = value
    }
  }
}

// ───────────────────────── 빌드·정적 서버 ─────────────────────────

/** 저장소 설정 파일 그대로 임시 디렉터리에 운영 빌드를 만든다 */
async function buildApp(outDir) {
  const { build } = await import('vite')
  const started = Date.now()
  await build({
    root: ROOT,
    configFile: path.join(ROOT, 'vite.config.ts'),
    build: { outDir, emptyOutDir: true },
    logLevel: 'warn',
  })
  const files = listFiles(outDir)
  const sw = readFileSync(path.join(outDir, 'sw.js'), 'utf8')
  return {
    ms: Date.now() - started,
    files,
    js: files.filter((f) => f.endsWith('.js') && f.startsWith('assets/')),
    precacheEntries: (sw.match(/\{url:"[^"]+"/g) ?? []).length,
  }
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json',
  '.json': 'application/json; charset=utf-8',
}

/** 127.0.0.1의 빈 포트에 정적 서버를 띄운다. '/'는 index.html, 모든 응답은 Cache-Control: no-cache */
async function startStaticServer(label, root) {
  const port = await getFreePort()
  const sockets = new Set()
  const state = { label, port, origin: `http://${HOST}:${port}`, root, log: [], stopped: null }
  const server = http.createServer(async (req, res) => {
    let pathname
    try {
      pathname = decodeURIComponent(new URL(req.url, state.origin).pathname)
    } catch {
      res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-cache' }).end('Bad Request')
      return
    }
    if (pathname.endsWith('/')) pathname += 'index.html'
    const file = path.resolve(state.root, `.${pathname}`)
    const inside = file.startsWith(state.root + path.sep)
    const body = inside && (req.method === 'GET' || req.method === 'HEAD') ? await readFile(file).catch(() => null) : null
    state.log.push({ method: req.method, path: pathname, status: body ? 200 : 404 })
    if (!body) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-cache' }).end('Not Found')
      return
    }
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(file)] ?? 'application/octet-stream',
      'Content-Length': body.length,
      'Cache-Control': 'no-cache',
    })
    res.end(req.method === 'HEAD' ? undefined : body)
  })
  server.on('connection', (socket) => {
    sockets.add(socket)
    socket.on('close', () => sockets.delete(socket))
  })
  await new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(port, HOST, resolve)
  })
  state.stop = async () => {
    if (!state.stopped) {
      state.stopped = new Promise((resolve) => {
        server.close(() => resolve())
        server.closeAllConnections?.()
        for (const socket of sockets) socket.destroy()
      }).then(async () => ({ portOpen: await isPortOpen(port) }))
    }
    return state.stopped
  }
  servers.push(state)
  return state
}

// ───────────────────────── 브라우저 도구 ─────────────────────────

/**
 * 모든 컨텍스트의 요청(페이지·서비스 워커)과 페이지 콘솔·예외·대화상자를 단계(phase)별로 모은다.
 * injecting은 의도한 쓰기·읽기 실패를 주입하고 있는 구간이다(그 구간의 콘솔 에러는 따로 센다).
 */
const monitor = {
  phase: 'init',
  injecting: false,
  origins: new Set(),
  requests: [],
  failedRequests: [],
  console: [],
  pageErrors: [],
  dialogs: [],
  attachContext(context) {
    context.on('request', (req) =>
      monitor.requests.push({ phase: monitor.phase, url: req.url(), fromServiceWorker: Boolean(req.serviceWorker?.()) }),
    )
    context.on('requestfailed', (req) =>
      monitor.failedRequests.push({ phase: monitor.phase, url: req.url(), error: req.failure()?.errorText ?? '' }),
    )
    context.on('page', (page) => monitor.attachPage(page))
  },
  attachPage(page) {
    page.__p2dialogs = []
    page.on('console', (msg) => {
      if (msg.type() === 'error' || msg.type() === 'warning') {
        monitor.console.push({ phase: monitor.phase, injecting: monitor.injecting, type: msg.type(), text: msg.text() })
      }
    })
    page.on('pageerror', (err) =>
      monitor.pageErrors.push({ phase: monitor.phase, injecting: monitor.injecting, text: String(err?.message ?? err) }),
    )
    page.on('dialog', async (dialog) => {
      const entry = { phase: monitor.phase, type: dialog.type(), message: dialog.message() }
      monitor.dialogs.push(entry)
      page.__p2dialogs.push(entry)
      // beforeunload는 수락해 이동을 이어 간다(브라우저 기본 확인이 떴다는 사실만 센다). 앱은 다른 대화상자를 띄우지 않아야 한다
      if (dialog.type() === 'beforeunload') await dialog.accept().catch(() => {})
      else await dialog.dismiss().catch(() => {})
    })
  },
}
const beforeUnloadCount = (page) => page.__p2dialogs.filter((d) => d.type === 'beforeunload').length

function isExternal(url) {
  if (/^(data|blob|about|chrome|chrome-extension|devtools):/.test(url)) return false
  try {
    return !monitor.origins.has(new URL(url).origin)
  } catch {
    return true
  }
}

/**
 * 새 브라우저 컨텍스트(새 프로필). songsRaw·settingsRaw를 주면 앱이 처음 열리기 전에 localStorage에 원문 그대로 넣는다.
 * 기본은 휴대폰 흉내(MOBILE)이고, device로 isMobile·hasTouch 등을 덮어쓸 수 있다(P03 데스크톱 1280x800 조건: 마우스·터치 없음)
 */
async function openContext(origin, { songsRaw, settingsRaw, viewport, device } = {}) {
  const localStorage = []
  if (songsRaw !== undefined) localStorage.push({ name: SONGS_KEY, value: songsRaw })
  if (settingsRaw !== undefined) localStorage.push({ name: SETTINGS_KEY, value: settingsRaw })
  const context = await browser.newContext({
    ...MOBILE,
    ...(viewport ? { viewport } : {}),
    ...(device ?? {}),
    ...(localStorage.length > 0 ? { storageState: { cookies: [], origins: [{ origin, localStorage }] } } : {}),
  })
  openContexts.add(context)
  context.on('close', () => openContexts.delete(context))
  context.setDefaultTimeout(10_000)
  context.setDefaultNavigationTimeout(30_000)
  await context.addInitScript(INIT_SCRIPT)
  monitor.attachContext(context)
  return context
}

/** 컨텍스트 하나·탭 하나로 fn을 실행하고 컨텍스트를 닫는다 */
async function withPage(origin, options, fn) {
  const context = await openContext(origin, options)
  try {
    const page = await context.newPage()
    return await fn(page, context)
  } finally {
    await context.close().catch(() => {})
  }
}

async function shot(page, name) {
  const file = path.join(SHOTS_DIR, name)
  await page.screenshot({ path: file })
  screenshots.push(file)
  return file
}

/** 화면·저장값·계측을 한 번에 읽는다 */
async function readScreen(page) {
  return page.evaluate(
    ({ songsKey, settingsKey, labels }) => {
      const clean = (s) => String(s ?? '').replace(/\s+/g, ' ').trim()
      const nameOf = (el) => {
        if (!el) return null
        const aria = el.getAttribute('aria-label')
        if (aria) return aria
        const labelledBy = el.getAttribute('aria-labelledby')
        if (labelledBy) {
          return clean(labelledBy.split(/\s+/).map((id) => document.getElementById(id)?.textContent ?? '').join(' '))
        }
        if (el.id) {
          const label = document.querySelector(`label[for="${CSS.escape(el.id)}"]`)
          if (label) return clean(label.textContent)
        }
        return clean(el.textContent)
      }
      const active = document.activeElement
      const activeInfo =
        !active || active === document.body || active === document.documentElement
          ? { tag: 'body', name: null, songId: null, inDialog: false }
          : {
              tag: active.tagName.toLowerCase(),
              name: nameOf(active),
              songId: active.dataset?.songId ?? null,
              inDialog: active.closest('dialog') !== null,
            }
      const fieldOf = (labelText) => {
        const label = Array.from(document.querySelectorAll('label')).find((l) => clean(l.textContent) === labelText)
        const el = label?.control ?? null
        if (!el) return null
        const ids = (el.getAttribute('aria-describedby') ?? '').split(/\s+/).filter(Boolean)
        return {
          tag: el.tagName.toLowerCase(),
          type: el.getAttribute('type'),
          inputMode: el.getAttribute('inputmode'),
          value: el.value,
          invalid: el.getAttribute('aria-invalid'),
          required: el.getAttribute('aria-required'),
          describedBy: ids.length > 0 ? ids.map((id) => clean(document.getElementById(id)?.textContent)).join(' | ') : null,
          focused: active === el,
        }
      }
      const fields = {}
      for (const [key, labelText] of Object.entries(labels)) fields[key] = fieldOf(labelText)
      const cards = Array.from(document.querySelectorAll('a[data-song-id]')).map((a) => {
        const star = Array.from(a.parentElement?.children ?? []).find((el) => el !== a && el.tagName === 'BUTTON') ?? null
        return {
          id: a.dataset.songId,
          href: a.getAttribute('href'),
          text: clean(a.innerText),
          starName: star?.getAttribute('aria-label') ?? null,
          pressed: star?.getAttribute('aria-pressed') ?? null,
          nestedInteractive: a.querySelector('button, a, input, [role="button"]') !== null,
        }
      })
      const search = document.querySelector('input[type="search"]')
      const buttons = Array.from(document.querySelectorAll('button')).filter((b) => !b.closest('dialog'))
      const favoritesOnly = buttons.find((b) => clean(b.textContent) === '즐겨찾기만 보기') ?? null
      const dialog = document.querySelector('dialog[open]')
      const main = document.querySelector('main[aria-label="가사"]')
      let viewer = null
      if (main) {
        const holder = Array.from(main.querySelectorAll('*')).filter((el) => el.textContent === main.textContent).at(-1) ?? main
        const style = getComputedStyle(holder)
        viewer = {
          text: main.textContent,
          fontSize: style.fontSize,
          whiteSpace: style.whiteSpace,
          plain: holder.children.length === 0,
          tabIndex: main.tabIndex,
          scrollTop: Math.round(main.scrollTop),
          scrollMax: main.scrollHeight - main.clientHeight,
          mark: main.__p2mark ?? null,
        }
      }
      const t = window.__p2 ?? null
      let raw = null
      let settingsRaw = null
      try {
        // 읽기 실패 주입(failSongReads) 중에도 저장 원문을 확인할 수 있게 주입을 거치지 않는 원래 getItem으로 읽는다
        raw = t?.rawGet ? t.rawGet(songsKey) : localStorage.getItem(songsKey)
        settingsRaw = localStorage.getItem(settingsKey)
      } catch (err) {
        raw = `(읽기 실패: ${err})`
      }
      return {
        hash: location.hash,
        state: history.state,
        length: history.length,
        title: document.title,
        h1s: Array.from(document.querySelectorAll('h1')).map((h) => clean(h.textContent)),
        firstH1InHeader: document.querySelector('h1')?.closest('header') != null,
        headerH1: clean(document.querySelector('header h1')?.textContent) || null,
        text: clean(document.body.innerText),
        cards,
        search: search ? { value: search.value, name: nameOf(search), focused: active === search } : null,
        favoritesOnly: favoritesOnly?.getAttribute('aria-pressed') ?? null,
        // 목록의 결과 수 문구(role="status": '전체 N곡' 또는 'N곡 중 M곡')
        resultStatus: clean(document.querySelector('main [role="status"]')?.textContent) || null,
        buttons: buttons.map((b) => nameOf(b)),
        headerButtons: Array.from(document.querySelectorAll('header button')).map((b) => ({
          name: nameOf(b),
          pressed: b.getAttribute('aria-pressed'),
        })),
        alerts: Array.from(document.querySelectorAll('[role="alert"]')).map((a) => clean(a.innerText)),
        dialog: dialog
          ? {
              role: dialog.getAttribute('role'),
              modal: dialog.getAttribute('aria-modal'),
              name: nameOf(dialog),
              buttons: Array.from(dialog.querySelectorAll('button')).map((b) => clean(b.textContent)),
            }
          : null,
        openDialogs: document.querySelectorAll('dialog[open]').length,
        form: document.querySelector('form') !== null,
        inputs: document.querySelectorAll('input, textarea, select').length,
        fields,
        viewer,
        active: activeInfo,
        raw,
        settingsRaw,
        writes: t ? t.writes.map((w) => ({ ...w })) : [],
        showModal: t ? t.showModal.length : null,
        showModalTexts: t ? t.showModal.slice() : [],
        clicks: t ? t.clicks.map((c) => ({ ...c })) : [],
        keys: t ? t.keys.map((k) => ({ ...k })) : [],
      }
    },
    { songsKey: SONGS_KEY, settingsKey: SETTINGS_KEY, labels: LABELS },
  )
}

/** 지금 포커스된 요소(이름·카드 ID·aria-pressed) */
async function activeInfo(page) {
  return page.evaluate(() => {
    const el = document.activeElement
    if (!el || el === document.body || el === document.documentElement) return { tag: 'body', name: null, songId: null, pressed: null, inDialog: false }
    const clean = (s) => String(s ?? '').replace(/\s+/g, ' ').trim()
    let name = el.getAttribute('aria-label')
    if (!name && el.id) name = clean(document.querySelector(`label[for="${CSS.escape(el.id)}"]`)?.textContent) || null
    if (!name) name = clean(el.textContent).slice(0, 40)
    return {
      tag: el.tagName.toLowerCase(),
      name,
      songId: el.dataset?.songId ?? null,
      pressed: el.getAttribute('aria-pressed'),
      inDialog: el.closest('dialog') !== null,
    }
  })
}
const describeActive = (a) => (a.tag === 'body' ? 'BODY' : `${a.tag}${a.songId !== null ? `[카드 ${a.songId}]` : ''} "${a.name}"`)

/** 조건이 참이 될 때까지 기다린 뒤, 렌더 직후 효과(effect: 포커스 이동 등)가 끝나도록 잠시 더 기다린다 */
async function waitFor(page, fn, arg, timeout = 10_000) {
  await page.waitForFunction(fn, arg, { timeout })
  await sleep(150)
}
/** 목록 화면(첫 h1이 header 안의 앱 이름 + 카드·빈 목록·결과 없음·안내 중 하나) */
async function waitList(page, timeout = 10_000) {
  await waitFor(
    page,
    ({ appName, empty, noMatch }) => {
      const h1 = document.querySelector('h1')
      if (!h1 || h1.textContent.trim() !== appName || !h1.closest('header')) return false
      const text = document.body.innerText
      return (
        document.querySelector('a[data-song-id]') !== null ||
        text.includes(empty) ||
        text.includes(noMatch) ||
        document.querySelector('[role="alert"]') !== null
      )
    },
    { appName: APP_NAME, empty: T.empty, noMatch: T.noMatch },
    timeout,
  )
}
/** 그 곡의 뷰어(주소 + 가사 본문, 폼 없음) */
async function waitViewer(page, id, timeout = 10_000) {
  await waitFor(
    page,
    (hash) => location.hash === hash && document.querySelector('main[aria-label="가사"]') !== null && document.querySelector('form') === null,
    songHash(id),
    timeout,
  )
}
/** 곡 추가·수정 폼(헤더 h1 + form) */
async function waitForm(page, heading) {
  await waitFor(page, (h) => document.querySelector('header h1')?.textContent.trim() === h && document.querySelector('form') !== null, heading)
}
async function waitHash(page, hash) {
  await waitFor(page, (h) => location.hash === h, hash)
}
/** 열린 대화상자(이름 = aria-labelledby 문구) */
async function waitDialog(page, name) {
  await waitFor(
    page,
    (n) => {
      const d = document.querySelector('dialog[open]')
      const id = d?.getAttribute('aria-labelledby')
      return Boolean(d && id && document.getElementById(id)?.textContent.trim() === n)
    },
    name,
  )
}
async function waitNoDialog(page) {
  await waitFor(page, () => document.querySelector('dialog[open]') === null)
}
async function waitAlert(page, includes) {
  await waitFor(page, (text) => Array.from(document.querySelectorAll('[role="alert"]')).some((a) => a.innerText.includes(text)), includes)
}

const button = (page, name) => page.getByRole('button', { name, exact: true })
const field = (page, key) => page.getByLabel(LABELS[key], { exact: true })
const dialogButton = (page, name) => page.locator('dialog[open]').getByRole('button', { name, exact: true })

async function resetCounters(page) {
  await page.evaluate(() => window.__p2.reset())
}
async function setFailSongWrites(page, on) {
  monitor.injecting = on
  await page.evaluate((value) => {
    window.__p2.failSongWrites = value
  }, on)
}
/** 곡 키 읽기(getItem) 실패 주입 스위치. 주입 중 콘솔 에러는 쓰기 실패 주입과 같이 따로 센다 */
async function setFailSongReads(page, on) {
  monitor.injecting = on
  await page.evaluate((value) => {
    window.__p2.failSongReads = value
  }, on)
}
/** 기록·실패 주입을 거치지 않고 곡 키 원문을 바꾼다(화면을 연 뒤 손상·삭제 상태를 만드는 시험 준비) */
async function injectSongsRaw(page, raw) {
  await page.evaluate(([key, value]) => window.__p2.rawSet(key, value), [SONGS_KEY, raw])
}
async function fillForm(page, values) {
  for (const key of Object.keys(LABELS)) {
    if (values[key] !== undefined) await field(page, key).fill(values[key])
  }
}
const formValues = (s) => Object.fromEntries(Object.entries(s.fields).map(([k, f]) => [k, f?.value ?? null]))
/** 목록 카드를 눌러 그 곡의 뷰어를 연다 */
async function openCard(page, id) {
  await page.locator(cardSelector(id)).click()
  await waitViewer(page, id)
}
async function openNewFromList(page) {
  await button(page, T.addSong).click()
  await waitForm(page, T.newHeading)
}
async function openEditFromViewer(page) {
  await button(page, T.edit).click()
  await waitForm(page, T.editHeading)
}
/** 뷰어 헤더의 '목록으로 돌아가기' */
async function backToList(page) {
  await page.locator('header').getByRole('button', { name: T.back, exact: true }).click()
  await waitList(page)
}
/** 브라우저 뒤로가기(CDP 히스토리 이동). 막힌 이동은 앱이 곧바로 되돌리므로 결과는 호출한 쪽이 기다린다 */
async function browserBack(page) {
  await page.goBack({ waitUntil: 'commit', timeout: 5000 }).catch(() => null)
}
/** 검색·필터 단계에서 기대 상태를 기다리는 최대 시간(조건 대기의 상한. 동기로 다시 그리는 지금 앱은 곧바로 풀린다) */
const LIST_WAIT_MS = 5000
/** 목록 결과 수 문구(SongListPage의 role="status"): 검색어나 즐겨찾기만 보기가 걸려 있으면 'N곡 중 M곡', 아니면 '전체 N곡' */
const resultStatus = (total, shown, filtered) => (filtered ? `${total}곡 중 ${shown}곡` : `전체 ${total}곡`)
/**
 * 목록이 기대 상태가 될 때까지 기다린다(조건 대기). want에 준 값만 본다:
 * ids(카드 순서) · count(카드 수) · query(검색 입력값) · favoritesOnly(토글 aria-pressed 'true'|'false') · status(결과 수 문구).
 * 시간 안에 되면 true, 아니면 false를 돌려준다. 시간 초과는 부르는 쪽이 실패로 세고, 판정 메시지에는 readScreen으로 그때 읽은 실제 목록을 남긴다
 */
async function waitListState(page, want, timeout = LIST_WAIT_MS) {
  return (await waitListStateTimed(page, want, timeout)).settled
}
/**
 * waitListState와 같은 조건 대기를 하고, 기대 상태를 처음 확인한 때가 마지막 입력(input 이벤트)·마지막 click 뒤 몇 ms였는지도
 * 돌려준다(V2-NF3). 판정 기준(최대 LIST_WAIT_MS)은 그대로 두고 걸린 시간은 메시지에만 남겨, 결과 반영이 늦어지는 퇴행을 로그로 본다.
 * 시각은 페이지 안 performance.now()로 잰다. 조건은 대기를 시작할 때와 그 뒤 프레임마다 확인하므로 값은 '이 시간 안에는 기대
 * 상태가 됐다'는 상한이다(명령 왕복·한 프레임만큼 클 수 있다). 돌려주는 값: { settled, inputMs, clickMs }(기록이 없거나 시간 초과면 null)
 */
async function waitListStateTimed(page, want, timeout = LIST_WAIT_MS) {
  try {
    const handle = await page.waitForFunction(
      (w) => {
        const clean = (s) => String(s ?? '').replace(/\s+/g, ' ').trim()
        const ids = Array.from(document.querySelectorAll('a[data-song-id]'), (a) => a.dataset.songId)
        const search = document.querySelector('input[type="search"]')
        const toggle = Array.from(document.querySelectorAll('button')).find((b) => !b.closest('dialog') && clean(b.textContent) === '즐겨찾기만 보기')
        const status = clean(document.querySelector('main [role="status"]')?.textContent)
        const matched =
          (w.ids == null || (ids.length === w.ids.length && ids.every((v, i) => v === w.ids[i]))) &&
          (w.count == null || ids.length === w.count) &&
          (w.query == null || search?.value === w.query) &&
          (w.favoritesOnly == null || toggle?.getAttribute('aria-pressed') === w.favoritesOnly) &&
          (w.status == null || status === w.status)
        if (!matched) return false
        const t = window.__p2
        const now = performance.now()
        const lastClick = t?.clicks?.at(-1)
        return {
          inputMs: t?.lastInputAt == null ? null : now - t.lastInputAt,
          clickMs: lastClick?.at == null ? null : now - lastClick.at,
        }
      },
      want,
      { timeout },
    )
    const timing = await handle.jsonValue()
    await handle.dispose()
    // waitFor와 같이 렌더 직후 효과(포커스 이동 등)가 끝나도록 잠시 더 기다린다
    await sleep(150)
    return { settled: true, ...timing }
  } catch {
    return { settled: false, inputMs: null, clickMs: null }
  }
}
/** 조건 대기 결과를 메시지에 붙일 꼬리말(시간 초과일 때만) */
const waitNote = (settled) => (settled ? '' : ` [기대 상태가 ${secs(LIST_WAIT_MS)} 안에 나오지 않음]`)
/** 입력·click에서 기대 상태 확인까지 걸린 시간 꼬리말(V2-NF3, 판정에는 쓰지 않는다). from: 무엇부터 쟀는지 */
const tookNote = (ms, from) => (ms == null ? '' : `, ${from} → 기대 상태 ${Math.round(ms)}ms`)
/**
 * 검색어를 실제 입력(한 글자씩)으로 넣는다. 결과를 기다리는 일은 부르는 쪽이 한다(waitListState).
 * - 기본: 입력창을 비운다(fill('')). clearedWant를 주면 목록이 그 상태(검색어 없는 목록)로 돌아온 것을 기다린 뒤 입력한다.
 *   직전 단계와 기대 결과가 같은 단계(예: ' 별 ' → C·A 다음의 'hARu' → C·A)도 '검색어 없는 목록 → 기대 결과'로 화면이
 *   실제로 바뀌어야 통과하게 하려는 것이다(화면이 늦거나 바뀌지 않아 직전 결과를 읽고 통과하는 일을 막는다).
 * - replace: 비우지 않고 지금 검색어를 모두 선택한 채 입력해 바꾼다. 기대 결과가 검색어 없는 목록과 같은 단계(공백뿐)를
 *   결과가 다른 직전 상태에서 시험할 때 쓴다.
 * 돌려주는 값: clearedWant를 기다린 결과(true·false). 기다리지 않았으면 null
 */
async function typeQuery(page, query, { replace = false, clearedWant = null } = {}) {
  const box = page.getByRole('searchbox', { name: T.search })
  let cleared = null
  if (replace) {
    await box.selectText()
  } else {
    await box.fill('')
    if (clearedWant) cleared = await waitListState(page, clearedWant)
  }
  if (query !== '') await box.pressSequentially(query, { delay: 15 })
  return cleared
}
/** 열려 있는 대화상자가 있으면 Esc로 닫는다(앞 단계가 남긴 대화상자 정리) */
async function closeStrayDialog(page) {
  if ((await page.locator('dialog[open]').count()) > 0) {
    await page.keyboard.press('Escape')
    await waitNoDialog(page).catch(() => {})
  }
}
/** Tab(또는 Shift+Tab)을 눌러 조건에 맞는 요소에 포커스가 갈 때까지 이동한다(고정 횟수에 기대지 않는다) */
async function tabTo(page, matches, { shift = false, max = 40 } = {}) {
  const seen = []
  for (let i = 0; i < max; i += 1) {
    await page.keyboard.press(shift ? 'Shift+Tab' : 'Tab')
    const a = await activeInfo(page)
    seen.push(describeActive(a))
    if (matches(a)) return { ok: true, presses: i + 1, seen, active: a }
  }
  return { ok: false, presses: max, seen, active: null }
}
/** 요소 가운데 좌표에서 실제로 눌리는 요소가 그 요소(또는 그 안)인지와 위치 */
async function hitTest(locator) {
  return locator.evaluate((el) => {
    const r = el.getBoundingClientRect()
    const x = r.left + r.width / 2
    const y = r.top + r.height / 2
    const hit = document.elementFromPoint(x, y)
    return {
      hitSelf: hit === el || el.contains(hit),
      hit: hit ? `${hit.tagName.toLowerCase()}${hit.getAttribute('aria-label') ? `[${hit.getAttribute('aria-label')}]` : ''}` : null,
      top: Math.round(r.top),
      bottom: Math.round(r.bottom),
      left: Math.round(r.left),
      right: Math.round(r.right),
      width: Math.round(r.width),
      height: Math.round(r.height),
      viewportW: window.innerWidth,
      viewportH: window.innerHeight,
    }
  })
}
/** 요소 위치(모달 대화상자가 열려 접근성 트리에서 빠진 요소도 읽는다) */
async function rectOf(locator) {
  return locator.evaluate((el) => {
    const r = el.getBoundingClientRect()
    return { left: Math.round(r.left), right: Math.round(r.right), top: Math.round(r.top), bottom: Math.round(r.bottom) }
  })
}
const rectText = (r) => `x ${r.left}~${r.right}·y ${r.top}~${r.bottom}`
const inViewport = (r) => r.top >= 0 && r.left >= 0 && r.bottom <= r.viewportH && r.right <= r.viewportW
/**
 * 컨트롤 경계(링 = 바깥쪽 box-shadow, 없으면 테두리)의 WCAG 비텍스트 대비(R4-6, V2-NF1). 링은 요소 테두리 상자 바깥에 그려지므로
 * 실제로 그 뒤에 있는 배경(루트부터 부모까지의 배경색을 차례로 겹친 색) 위에 링 색을 합성한 색과, 그 배경(링 바깥에 맞닿은 페이지
 * 배경) 사이의 대비를 잰다. 색 계산은 1x1 캔버스에 계산된 CSS 색 문자열을 그대로 칠해 읽은 픽셀로 한다: Tailwind v4의 반투명 색
 * (color-mix → oklab(… / a))을 문자열로 해석하지 않아도 브라우저가 화면에 그릴 때와 같은 sRGB 합성 결과를 얻는다.
 * 돌려주는 값: kind('ring'|'border'|null), color(경계 색 문자열), backdrop·boundary·fill(요소 자신의 바탕) [r,g,b],
 * ratio(경계 대 배경, 판정용), fillRatio(경계 대 요소 바탕, 참고), hover(:hover 상태: 마우스를 올린 색이면 평소 색이 아니다),
 * canvasOk(캔버스가 그 색 문자열을 받았는지. 받지 못하면 잴 수 없음)
 */
async function boundaryContrast(locator) {
  return locator.evaluate((el) => {
    const ctx = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', { willReadFrequently: true })
    // 흰 바탕에서 시작해 colors를 차례로 덮어 칠한(source-over) 픽셀. 루트 배경이 불투명하면 흰 바탕은 남지 않는다
    const paint = (colors) => {
      ctx.clearRect(0, 0, 1, 1)
      ctx.fillStyle = '#ffffff'
      ctx.fillRect(0, 0, 1, 1)
      for (const color of colors) {
        ctx.fillStyle = color
        ctx.fillRect(0, 0, 1, 1)
      }
      const d = ctx.getImageData(0, 0, 1, 1).data
      return [d[0], d[1], d[2]]
    }
    // 캔버스가 해석하지 못한 색 문자열은 fillStyle을 바꾸지 못한다(앞에 넣어 둔 표시 색이 남는다)
    const accepts = (color) => {
      ctx.fillStyle = '#010203'
      ctx.fillStyle = color
      return String(ctx.fillStyle).toLowerCase() !== '#010203'
    }
    const transparent = (color) => paint(['#000000', color]).every((v) => v === 0) && paint([color]).every((v) => v === 255)
    const lum = (rgb) => {
      const [r, g, b] = rgb.map((v) => {
        const c = v / 255
        return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
      })
      return 0.2126 * r + 0.7152 * g + 0.0722 * b
    }
    const contrast = (a, b) => {
      const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x)
      return (hi + 0.05) / (lo + 0.05)
    }
    // box-shadow 목록을 괄호 밖 쉼표로 나누고, 각 그림자의 색(앞의 함수·이름)과 길이(px)·inset을 읽는다
    const split = (text) => {
      const out = []
      let depth = 0
      let cur = ''
      for (const ch of text) {
        if (ch === '(') depth += 1
        if (ch === ')') depth -= 1
        if (ch === ',' && depth === 0) {
          out.push(cur.trim())
          cur = ''
        } else cur += ch
      }
      if (cur.trim()) out.push(cur.trim())
      return out
    }
    const parseShadow = (part) => {
      let color = part.match(/^[a-z-]+\(/i) ? null : part.split(/\s+/)[0]
      if (color === null) {
        let depth = 0
        for (let i = 0; i < part.length; i += 1) {
          if (part[i] === '(') depth += 1
          if (part[i] === ')' && --depth === 0) {
            color = part.slice(0, i + 1)
            break
          }
        }
      }
      const rest = part.slice(color.length).trim().split(/\s+/)
      const px = rest.filter((t) => /^-?[\d.]+px$/.test(t)).map((t) => parseFloat(t))
      return { color, x: px[0] ?? 0, y: px[1] ?? 0, blur: px[2] ?? 0, spread: px[3] ?? 0, inset: rest.includes('inset') }
    }
    const style = getComputedStyle(el)
    const chain = []
    for (let a = el.parentElement; a; a = a.parentElement) chain.unshift(getComputedStyle(a).backgroundColor)
    // 캔버스가 해석하지 못한 색은 투명처럼 칠해진다. 그런 색을 '경계 없음'(실패)으로 세지 않고 경계로 둔 채 canvasOk로 알려 미검증이
    // 되게 한다(Tailwind가 쓰지 않는 자리에 넣는 투명 그림자 0 0 #0000은 퍼짐 0이라 링 후보가 아니다)
    const visible = (color) => !accepts(color) || !transparent(color)
    const shadows = style.boxShadow === 'none' ? [] : split(style.boxShadow).map(parseShadow)
    const ring = shadows.find((sh) => !sh.inset && sh.x === 0 && sh.y === 0 && sh.blur === 0 && sh.spread > 0 && visible(sh.color))
    const border = parseFloat(style.borderTopWidth) >= 1 && visible(style.borderTopColor) ? style.borderTopColor : null
    const kind = ring ? 'ring' : border ? 'border' : null
    const color = ring ? ring.color : border
    const canvasOk = color === null || accepts(color)
    const backdrop = paint(chain)
    const fill = paint([...chain, style.backgroundColor])
    // 테두리는 요소 바탕 위에 그려지고, 바깥쪽 링은 요소 밖 배경 위에 그려진다
    const boundary = kind === 'ring' ? paint([...chain, color]) : kind === 'border' ? paint([...chain, style.backgroundColor, color]) : null
    return {
      kind,
      color,
      canvasOk,
      backdrop,
      fill,
      boundary,
      ratio: boundary ? contrast(boundary, backdrop) : null,
      fillRatio: boundary ? contrast(boundary, fill) : null,
      hover: el.matches(':hover'),
    }
  })
}
const rgbText = (rgb) => (rgb ? `rgb(${rgb.join(',')})` : '없음')
const ratioText = (ratio) => (ratio === null ? '없음' : `${ratio.toFixed(2)}:1`)
const noHorizontalOverflow = (page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)
/** 두 사각형(rectOf·hitTest 형식)이 겹치는지(변만 맞닿으면 겹치지 않음) */
const rectsOverlap = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom
/**
 * 문서 스크롤이 멈출 때까지(연속 세 프레임 동안 scrollY가 같음) 기다린다(조건 대기). limit 안에 멈추지 않으면 false를 돌려준다.
 * 판정은 부르는 쪽이 그 뒤에 잰 위치로 한다. 앱은 부드러운 스크롤을 쓰지 않아 보통 몇 프레임 안에 멈춘다
 */
async function waitScrollSettled(page, limit = 2000) {
  return page.evaluate(
    (ms) =>
      new Promise((resolve) => {
        const start = performance.now()
        let last = window.scrollY
        let same = 0
        const tick = () => {
          if (window.scrollY === last) {
            same += 1
          } else {
            same = 0
            last = window.scrollY
          }
          if (same >= 3) resolve(true)
          else if (performance.now() - start > ms) resolve(false)
          else requestAnimationFrame(tick)
        }
        requestAnimationFrame(tick)
      }),
    limit,
  )
}
/** (x, y)에서 실제로 눌리는 요소와 그 요소를 감싼 버튼·링크의 이름(버튼·링크 밖이면 control null = 빗나간 탭) */
async function describePoint(page, x, y) {
  return page.evaluate(
    ([px, py]) => {
      const el = document.elementFromPoint(px, py)
      if (!el) return { desc: '없음', control: null }
      const control = el.closest('a[href], button, summary, [role="button"]')
      const nameOf = (e) => e.getAttribute('aria-label') || e.textContent.replace(/\s+/g, ' ').trim().slice(0, 20)
      const tag = el.tagName.toLowerCase()
      const label = el.getAttribute('aria-label')
      return { desc: control ? `${tag}('${nameOf(control)}' 안)` : `${tag}${label ? `[${label}]` : ''}`, control: control ? nameOf(control) : null }
    },
    [x, y],
  )
}
/**
 * 폼 필드(레이블 문구)의 오류 문구(aria-describedby) 위치와 고정 헤더 아래끝·화면 높이.
 * 오류 문구가 헤더 아래끝과 화면 아래끝 사이에 있으면 사용자가 스크롤하지 않고 읽을 수 있다
 */
async function errorPlacement(page, labelText) {
  return page.evaluate((text) => {
    const label = Array.from(document.querySelectorAll('label')).find((l) => l.textContent.replace(/\s+/g, ' ').trim() === text)
    const control = label?.control ?? null
    const errorId = control?.getAttribute('aria-describedby') ?? null
    const error = errorId ? document.getElementById(errorId) : null
    const header = document.querySelector('header')
    if (!error || !header) return { found: false, scrollY: Math.round(window.scrollY), viewportH: window.innerHeight }
    const r = error.getBoundingClientRect()
    return {
      found: true,
      text: error.textContent.replace(/\s+/g, ' ').trim(),
      top: Math.round(r.top),
      bottom: Math.round(r.bottom),
      headerBottom: Math.round(header.getBoundingClientRect().bottom),
      viewportH: window.innerHeight,
      scrollY: Math.round(window.scrollY),
      focused: document.activeElement === control,
    }
  }, labelText)
}
const placementText = (m) =>
  m.found ? `오류 문구 ${fmt(m.text)} y ${m.top}~${m.bottom}(헤더 아래끝 ${m.headerBottom}, 화면 높이 ${m.viewportH}, scrollY ${m.scrollY})` : `오류 문구 없음(scrollY ${m.scrollY})`
const placementVisible = (m) => m.found && m.top >= m.headerBottom && m.bottom <= m.viewportH
/**
 * 문서 글자 크기(html font-size)를 px로 고정하는 초기화 스크립트(OS·브라우저 글자 크기 키우기의 근사). 앱보다 먼저 실행되고,
 * 문서 요소가 아직 없으면 DOMContentLoaded에서 건다. 앱의 크기 단위(rem)가 함께 커진다
 */
const rootFontSizeInit = (px) =>
  `(() => { const apply = () => { if (document.documentElement) document.documentElement.style.setProperty('font-size', '${px}px', 'important'); };` +
  ` apply(); document.addEventListener('DOMContentLoaded', apply); })();`
/**
 * 폼 필드(레이블 문구)가 사용자에게 보이는지 재는 값(NF-1). 고정 헤더 아래끝과 화면(visualViewport) 아래끝 사이가 보이는 영역이다.
 * - label: 그 필드의 레이블, control: 입력 칸 전체, error: aria-describedby가 가리키는 오류 문구(message와 글자가 같은 것)
 * - 가사 칸(textarea)은 firstLine(내용 첫 줄)과 caret(커서가 있는 줄의 줄 상자: 줄 높이 전체)도 잰다. 커서 줄은 앱 코드를 쓰지 않고
 *   이 스크립트가 따로 잰다: 칸과 같은 클래스·글꼴·폭·여백·줄바꿈 규칙의 숨긴 textarea 복제를 높이 0으로 잘라 커서 앞까지의 값에
 *   줄바꿈 하나를 붙여 넣으면 scrollHeight가 위 여백 + 커서 줄까지의 내용 높이 + 붙인 빈 줄(줄 높이) + 아래 여백이므로, 거기서 아래
 *   여백과 줄 높이를 뺀 자리가 커서 줄 아래끝이고 줄 높이를 더 뺀 자리가 위끝이다(칸 안 스크롤 scrollTop은 뺀다). 화면 폭에서 접히는
 *   긴 줄(NBSP 줄 포함)도 브라우저가 칸과 똑같이 접는다. 줄바꿈을 붙이는 이유: 실제 칸에서 커서 줄은 뒤에 줄바꿈이 이어지는 줄일 수
 *   있는데, 커서 앞 글자만 넣으면 복제 칸에서는 커서 줄이 줄바꿈 없이 끝나는 마지막 줄이 된다. 그 줄에 폼 피드(U+000C)처럼 줄 높이를
 *   만들지 않는 글자만 있으면 높이 0인 줄이 되어 커서 줄을 1줄 위로 잰다(f2-ff 사례). 줄바꿈으로 끝나는 줄은 실제 칸처럼 줄 높이를
 *   갖고, 값 끝의 줄바꿈 뒤 빈 줄은 textarea가 늘 줄 높이 하나로 그린다. 그 밖의 경우 두 방법의 값은 같다. 커서 앞 글자만 넣어 잰 값도
 *   naiveCaret으로 돌려준다(f2-ff의 전제 확인용).
 *   복제 칸(과 아래 거울)의 줄 높이는 칸의 '계산 줄 높이 / 계산 글자 크기' 비율(단위 없는 수, normal이면 그대로)로 주고, 옮기는 스타일은
 *   모두 important로 준다. 계산 줄 높이(px)를 그대로 옮기면 Chromium이 단위 없는 줄 높이와 다르게 반올림해, 글자 크기가 소수일 때(html
 *   글자 110% 등) 줄마다 1/64px씩 커져 긴 가사에서 커서 줄을 수십 px 아래로 잰다(빈 줄 2000개·글자 110%에서 약 +31px, f4-frac-lh 사례).
 *   important는 작성자 스타일시트의 important 규칙이 복제에 직접 준 값을 이기지 못하게 하려는 것이다. 앱(F16 inputPosition)도 같은
 *   방법으로 재지만 이 스크립트는 앱 코드를 쓰지 않고 따로 잰다. 비교용으로 px 줄 높이로 잰 커서 줄 아래끝과의 차(lineHeightPxShift)와,
 *   커서 앞 줄바꿈 수로 어림한 내용 높이(caretLine × 줄 높이, lineCountDepth)와 잰 내용 높이(caretDepth)도 돌려준다(f3·f4 전제 확인용).
 *   교차 확인으로 같은 글꼴·폭·여백·줄바꿈 규칙의 거울 div 끝에 둔 폭 0 글자(U+200B)의 글자 상자(caretGlyph)도 재고, 글자 상자가
 *   줄 상자 안(1px 허용)에 있는지(caretAgree)를 돌려준다. 어긋나면 두 측정 중 하나가 틀린 것이라 판정을 믿을 수 없다.
 *   caretLine은 커서가 있는 논리 줄 번호(줄바꿈 문자 수 + 1)다. 한 줄 입력 칸(input)은 첫 줄·커서 줄이 칸 자체다
 * - rule: 앱이 지키기로 한 배치 규칙(F16 revealInvalidField)을 이 값들로 다시 계산한 것. 한 화면 위끝 top = 보이는 영역 위끝 + 8,
 *   room = 보이는 영역 아래끝 - top(지금 한 화면 높이). movable = 보이는 영역을 옮길 수 있음(visualViewport 높이가 layout viewport
 *   높이보다 1px 이상 작음: 확대·화면 키보드). roomMax(판단 기준 한 화면 높이) = movable이면 min(보이는 영역 높이, layout viewport 높이 -
 *   헤더 아래끝) - 8(보이는 영역을 맨 아래 쪽으로 옮겨 헤더를 최대한 벗어나게 했을 때의 한 화면), 아니면 room.
 *   labelFits = 커서 줄 아래끝 - 레이블 위끝 ≤ roomMax(레이블부터 커서 줄까지 한 화면에 들어감), keepTop = labelFits ? 레이블 위끝 : 커서 줄 위끝,
 *   errorFits = 오류 문구 아래끝 - keepTop ≤ roomMax. 들어가는 것은 보여야 한다. 반올림하기 전 값으로 계산해 경계에서도 규칙대로 판정한다.
 *   roomMax·labelSpan·errorSpan은 스크롤 위치에 따라 바뀌지 않으므로 저장 뒤 값으로 계산해도 앱이 판단하던 때와 같다
 * - 보이는 영역·문서: headerBottom(헤더 아래끝), vv(visualViewport 위끝·왼끝·폭·높이·배율), layoutHeight(layout viewport 높이 =
 *   html clientHeight), scrollMax(문서 세로 스크롤 최대값). 가사 칸은 inner(칸 안에서 내용이 보이는 부분 = 테두리 안쪽 clientHeight),
 *   boxScrollTop·boxScrollMax(칸 안 스크롤), fieldSizing(계산된 field-sizing 값), lineHeight도 돌려준다. rootFontSize는 html 계산 글자 크기다
 */
async function fieldView(page, key, message, at = null) {
  return page.evaluate(
    ({ labelText, message: text, at: atPos }) => {
      const clean = (s) => String(s ?? '').replace(/\s+/g, ' ').trim()
      const label = Array.from(document.querySelectorAll('label')).find((l) => clean(l.textContent) === labelText) ?? null
      const control = label?.control ?? null
      const header = document.querySelector('header')
      if (!control || !header) return { found: false, scrollY: Math.round(window.scrollY) }
      const ids = (control.getAttribute('aria-describedby') ?? '').split(/\s+/).filter(Boolean)
      const error = ids.map((x) => document.getElementById(x)).find((el) => el !== null && clean(el.textContent) === text) ?? null
      const round = (v) => Math.round(v * 10) / 10
      const span = (top, bottom) => ({ top: round(top), bottom: round(bottom) })
      const px = (v) => Number.parseFloat(v) || 0
      const box = control.getBoundingClientRect()
      const cs = getComputedStyle(control)
      // at을 주면 커서 대신 그 글자 위치의 줄을 잰다(탭할 줄 찾기)
      const before = control.value.slice(0, atPos ?? control.selectionStart)
      let firstLine = span(box.top, box.bottom)
      // 커서 줄 줄 상자(반올림 전 값. 아래 배치 규칙 계산에 그대로 쓴다)
      let caretTop = box.top
      let caretBottom = box.bottom
      let caretGlyph = null
      let caretAgree = true
      let naiveCaret = null
      let lineHeight = null
      let inner = null
      let lineHeightPxShift = null
      let caretDepth = null
      let lineCountDepth = null
      if (control.tagName === 'TEXTAREA') {
        lineHeight = px(cs.lineHeight) || px(cs.fontSize) * 1.2
        const borderTop = px(cs.borderTopWidth)
        const contentTop = box.top + borderTop + px(cs.paddingTop) - control.scrollTop
        firstLine = span(contentTop, contentTop + lineHeight)
        const copied = ['box-sizing', 'padding-top', 'padding-right', 'padding-bottom', 'padding-left', 'border-top-width', 'border-right-width',
          'border-bottom-width', 'border-left-width', 'border-style', 'font-family', 'font-size', 'font-weight', 'letter-spacing', 'white-space',
          'word-break', 'overflow-wrap', 'tab-size', 'text-indent']
        // 줄 높이는 비율(단위 없는 수)로 옮긴다. normal이면 그대로(위 설명 참고)
        const fontPx = px(cs.fontSize)
        const lineHeightRatio = px(cs.lineHeight) > 0 && fontPx > 0 ? String(px(cs.lineHeight) / fontPx) : cs.lineHeight
        const copyStyle = (el, names) => {
          for (const name of names) el.style.setProperty(name, cs.getPropertyValue(name), 'important')
          el.style.setProperty('line-height', lineHeightRatio, 'important')
        }
        const setImportant = (el, values) => {
          for (const [name, value] of Object.entries(values)) el.style.setProperty(name, value, 'important')
        }
        // (1) 줄 상자: 칸의 textarea 복제. 높이를 0으로 잘라(내용 크기 맞춤 field-sizing도 끔) scrollHeight만 남긴다
        const clone = document.createElement('textarea')
        clone.className = control.className
        copyStyle(clone, copied)
        // 폭은 칸의 테두리 상자 폭 그대로(box-sizing border-box)라 여백·테두리를 뺀 내용 폭이 칸과 같다
        setImportant(clone, { position: 'absolute', visibility: 'hidden', left: '0', top: '0', 'box-sizing': 'border-box', width: `${box.width}px`,
          height: '0', 'min-height': '0', 'max-height': 'none', overflow: 'hidden', resize: 'none', 'field-sizing': 'fixed' })
        // 커서 줄 뒤에 줄바꿈 하나를 붙여 재고, 붙인 빈 줄(줄 높이)을 뺀다(위 설명 참고)
        clone.value = `${before}\n`
        document.body.appendChild(clone)
        const measured = clone.scrollHeight
        caretBottom = box.top + borderTop + measured - px(cs.paddingBottom) - lineHeight - control.scrollTop
        caretTop = caretBottom - lineHeight
        // 비교용: 계산 줄 높이(px)를 그대로 옮겨 잰 값과의 차(f4 전제)
        clone.style.setProperty('line-height', cs.lineHeight, 'important')
        lineHeightPxShift = clone.scrollHeight - measured
        clone.style.setProperty('line-height', lineHeightRatio, 'important')
        clone.value = before
        const naiveBottom = box.top + borderTop + clone.scrollHeight - px(cs.paddingBottom) - control.scrollTop
        naiveCaret = span(naiveBottom - lineHeight, naiveBottom)
        clone.remove()
        // 커서 줄 아래끝까지의 내용 높이(위아래 여백 제외)와 줄바꿈 수로 어림한 값(커서 앞 줄바꿈 수 + 1줄)
        caretDepth = caretBottom - contentTop
        lineCountDepth = before.split('\n').length * lineHeight
        // 칸 안에서 내용이 보이는 부분(테두리 안쪽). field-sizing을 지원하지 않아 칸 높이가 고정되면 내용이 이 안에서 스크롤된다
        inner = span(box.top + borderTop, box.top + borderTop + control.clientHeight)
        // (2) 교차 확인: 거울 div 끝의 폭 0 글자(U+200B). 줄바꿈 위치를 바꾸지 않고 커서 자리의 글자 상자를 갖는다
        const mirror = document.createElement('div')
        copyStyle(mirror, ['width', ...copied])
        setImportant(mirror, { position: 'absolute', visibility: 'hidden', top: '0', left: '0' })
        mirror.textContent = before
        const mark = document.createElement('span')
        mark.textContent = '\u200b'
        mirror.appendChild(mark)
        document.body.appendChild(mirror)
        // offsetTop은 거울 요소의 테두리 안쪽(패딩 경계)부터 잰 값이라 칸 위 테두리 두께를 더한다
        const glyphTop = box.top + borderTop + mark.offsetTop - control.scrollTop
        const glyphBottom = glyphTop + mark.offsetHeight
        mirror.remove()
        caretGlyph = span(glyphTop, glyphBottom)
        // 거울을 문서에서 빼면 offsetHeight가 0이 되므로 빼기 전에 잰 값(glyphBottom)으로 본다
        caretAgree = glyphBottom > glyphTop && glyphTop >= caretTop - 1 && glyphBottom <= caretBottom + 1
      }
      const vv = window.visualViewport
      const headerBottom = header.getBoundingClientRect().bottom
      const viewTop = Math.max(headerBottom, vv ? vv.offsetTop : 0)
      const viewBottom = vv ? vv.offsetTop + vv.height : window.innerHeight
      const labelRect = label.getBoundingClientRect()
      const errorRect = error ? error.getBoundingClientRect() : null
      const layoutHeight = document.documentElement.clientHeight
      // 앱 배치 규칙(헤더 아래 8px부터 한 화면 = room, 판단 기준 한 화면 = roomMax. 위 설명 참고)
      const room = viewBottom - (viewTop + 8)
      const movable = vv !== null && layoutHeight - vv.height >= 1
      const roomMax = movable ? Math.min(vv.height, layoutHeight - headerBottom) - 8 : room
      const labelSpan = caretBottom - labelRect.top
      const labelFits = labelSpan <= roomMax
      const keepTop = labelFits ? labelRect.top : caretTop
      const errorSpan = errorRect ? errorRect.bottom - keepTop : null
      return {
        found: true,
        tag: control.tagName.toLowerCase(),
        viewTop: round(viewTop),
        viewBottom: round(viewBottom),
        scrollY: Math.round(window.scrollY),
        scrollYRaw: window.scrollY,
        label: span(labelRect.top, labelRect.bottom),
        control: span(box.top, box.bottom),
        firstLine,
        caret: span(caretTop, caretBottom),
        caretGlyph,
        caretAgree,
        caretPos: control.selectionStart,
        caretCollapsed: control.selectionStart === control.selectionEnd,
        caretLine: before.split('\n').length,
        error: errorRect ? span(errorRect.top, errorRect.bottom) : null,
        naiveCaret,
        lineHeight,
        lineHeightPxShift,
        caretDepth: caretDepth === null ? null : round(caretDepth),
        lineCountDepth: lineCountDepth === null ? null : round(lineCountDepth),
        inner,
        boxScrollTop: Math.round(control.scrollTop),
        boxScrollMax: Math.max(0, control.scrollHeight - control.clientHeight),
        fieldSizing: cs.getPropertyValue('field-sizing') || null,
        rootFontSize: px(getComputedStyle(document.documentElement).fontSize),
        headerBottom: round(headerBottom),
        vv: vv ? { top: vv.offsetTop, left: vv.offsetLeft, width: vv.width, height: vv.height, scale: vv.scale } : null,
        layoutHeight,
        scrollMax: document.documentElement.scrollHeight - layoutHeight,
        rule: {
          room: round(room),
          movable,
          roomMax: round(roomMax),
          labelSpan: round(labelSpan),
          labelFits,
          errorSpan: errorSpan === null ? null : round(errorSpan),
          errorFits: errorSpan !== null && errorSpan <= roomMax,
        },
        focused: document.activeElement === control,
        invalid: control.getAttribute('aria-invalid') === 'true',
        value: control.value,
      }
    },
    { labelText: LABELS[key], message, at },
  )
}
/**
 * fieldView의 한 부분(label·control·firstLine·caret·error)이 보이는 영역(헤더 아래끝~화면 아래끝) 안에 온전히 있는지(기본 0.5px 허용.
 * g1-frac-resave의 커서 줄은 caretLineSlack 폭을 준다: runCaretCase의 caretSlack 설명 참고)
 */
const fieldPartVisible = (v, part, tol = 0.5) =>
  v.found && v[part] !== null && v[part].top >= v.viewTop - tol && v[part].bottom <= v.viewBottom + tol
const FIELD_PART_NAMES = { label: '레이블', control: '칸', firstLine: '첫 줄', caret: '커서 줄', error: '오류 문구' }
/** 부분 이름. 한 줄 입력 칸(input)의 입력 위치(caret)는 칸 전체다 */
const fieldPartName = (v, part) => (part === 'caret' && v.tag === 'input' ? '칸' : FIELD_PART_NAMES[part])
const fieldPartText = (v, part, tol = 0.5) =>
  `${fieldPartName(v, part)} ${v.found && v[part] ? `${Math.round(v[part].top)}~${Math.round(v[part].bottom)}${fieldPartVisible(v, part, tol) ? '' : '(안 보임)'}` : '없음'}`
/** waitFor 조건: 레이블 문구의 필드가 포커스·aria-invalid이고 그 필드의 오류 문구(aria-describedby)가 message다 */
const fieldErrorShown = ({ labelText, message }) => {
  const clean = (s) => String(s ?? '').replace(/\s+/g, ' ').trim()
  const control = Array.from(document.querySelectorAll('label')).find((l) => clean(l.textContent) === labelText)?.control ?? null
  if (!control || document.activeElement !== control || control.getAttribute('aria-invalid') !== 'true') return false
  return (control.getAttribute('aria-describedby') ?? '').split(/\s+/).some((x) => x !== '' && clean(document.getElementById(x)?.textContent) === message)
}
/** waitFor 조건: 그 필드 값에 typed가 들어갔고 오류 문구(message)가 사라졌다 */
const fieldErrorCleared = ({ labelText, message, typed }) => {
  const clean = (s) => String(s ?? '').replace(/\s+/g, ' ').trim()
  const control = Array.from(document.querySelectorAll('label')).find((l) => clean(l.textContent) === labelText)?.control ?? null
  if (!control || !control.value.includes(typed)) return false
  return !(control.getAttribute('aria-describedby') ?? '').split(/\s+/).some((x) => x !== '' && clean(document.getElementById(x)?.textContent) === message)
}
/** 앱 배치 규칙에서 한 화면 위끝을 헤더 아래끝(헤더가 보이는 영역 위로 벗어났으면 보이는 영역 위끝)에서 띄우는 여백(px) */
const REVEAL_GAP = 8
/** 화면 좌표를 0.1px로 반올림해 출력한다(없으면 '-') */
const r1 = (x) => (x === null || x === undefined || Number.isNaN(x) ? '-' : Math.round(x * 10) / 10)
/**
 * 앱 스크롤 호출 기록(P03 커서 줄 사례의 '정렬'·'움직이지 않음' 판정용). window.scrollBy·scrollTo·scroll과
 * Element.prototype.scrollIntoView를 감싸 호출마다 종류·인자와 호출 직전·직후의 scrollY·보이는 영역(visualViewport) 위끝·왼끝을
 * 남기고 원래 함수를 그대로 부른다(기록만 하고 동작은 바꾸지 않는다). 앱 코드에는 훅이 없고 이 스크립트가 page.addInitScript로
 * 문서마다 넣는다. Playwright 자신의 스크롤(탭하기 전에 요소를 드러내기 등)은 격리된 실행 환경이나 CDP로 하므로 여기에 남지 않는다.
 * 이 스크립트가 준비 단계에서 부르는 스크롤은 남으므로, 시험할 동작 직전에 window.__p2scroll.reset()으로 비운다
 */
const SCROLL_CALLS_INIT = `(() => {
  const log = [];
  const snap = () => {
    const v = window.visualViewport;
    return { scrollY: window.scrollY, vvTop: v ? v.offsetTop : null, vvLeft: v ? v.offsetLeft : null };
  };
  const wrap = (owner, name, describe) => {
    const original = owner[name];
    if (typeof original !== 'function') return;
    owner[name] = function (...args) {
      const entry = { kind: name, arg: describe(this, args), before: snap(), after: null };
      log.push(entry);
      try {
        return original.apply(this, args);
      } finally {
        entry.after = snap();
      }
    };
  };
  const num = (x) => (x === undefined || x === null ? null : Number(x));
  const onWindow = (self, args) =>
    args.length === 1 && args[0] !== null && typeof args[0] === 'object'
      ? { left: num(args[0].left), top: num(args[0].top), behavior: args[0].behavior ?? null }
      : { left: num(args[0]), top: num(args[1]), behavior: null };
  for (const name of ['scrollBy', 'scrollTo', 'scroll']) wrap(window, name, onWindow);
  wrap(Element.prototype, 'scrollIntoView', (el, args) => ({
    tag: el.tagName.toLowerCase(),
    block: args[0] !== null && typeof args[0] === 'object' ? args[0].block ?? 'start' : args[0] === false ? 'end' : 'start',
  }));
  Object.defineProperty(window, '__p2scroll', { value: { log, reset: () => { log.length = 0; } } });
})();`
/** 앱 스크롤 호출 기록(SCROLL_CALLS_INIT). 기록 장치가 없으면 null */
const readScrollCalls = (page) => page.evaluate(() => (window.__p2scroll ? JSON.parse(JSON.stringify(window.__p2scroll.log)) : null))
const resetScrollCalls = (page) => page.evaluate(() => window.__p2scroll?.reset())
function describeScrollCalls(calls) {
  if (calls.length === 0) return '없음'
  return calls
    .map((c) => {
      const arg =
        c.kind === 'scrollIntoView'
          ? `${c.arg.tag} ${c.arg.block}`
          : [c.arg.left !== null ? `left ${r1(c.arg.left)}` : null, c.arg.top !== null ? `top ${r1(c.arg.top)}` : null].filter(Boolean).join(' ')
      const vv = c.before.vvTop === null ? '' : `·보이는 영역 위끝 ${r1(c.before.vvTop)}→${r1(c.after?.vvTop)}`
      return `${c.kind}(${arg}) scrollY ${r1(c.before.scrollY)}→${r1(c.after?.scrollY)}${vv}`
    })
    .join('; ')
}
/**
 * 문서 스크롤과 보이는 영역(visualViewport 위끝·왼끝·배율)이 연속 세 프레임 같을 때까지 기다린다(조건 대기). waitScrollSettled에
 * 보이는 영역을 더한 것이다(확대 상태에서는 앱·브라우저가 문서 대신 보이는 영역만 옮길 수 있다). limit 안에 멈추지 않으면 false
 */
async function waitViewSettled(page, limit = 2000) {
  return page.evaluate(
    (ms) =>
      new Promise((resolve) => {
        const start = performance.now()
        const key = () => {
          const v = window.visualViewport
          return v ? `${window.scrollY}:${v.offsetTop}:${v.offsetLeft}:${v.scale}` : `${window.scrollY}`
        }
        let last = key()
        let same = 0
        const tick = () => {
          const k = key()
          if (k === last) same += 1
          else {
            same = 0
            last = k
          }
          if (same >= 3) resolve(true)
          else if (performance.now() - start > ms) resolve(false)
          else requestAnimationFrame(tick)
        }
        requestAnimationFrame(tick)
      }),
    limit,
  )
}
/** 커서 줄 끝에 더 허용하는 폭(px). 가사 칸 줄 높이가 소수 px이면 1, 아니면(한 줄 입력 칸 포함) 0.5(아래 alignCheck 설명 참고) */
function caretLineSlack(v) {
  return v.tag === 'textarea' && !Number.isInteger(v.lineHeight) ? 1 : 0.5
}
/**
 * '정렬' 단언(P03 커서 줄 사례). 앱 배치 규칙(F16 revealInvalidField)을 이 스크립트의 측정(fieldView)으로 다시 계산해 저장 뒤 지킬
 * 범위가 규칙대로 놓였는지 본다. 맞춤 없이 그냥 보이게만 하면(예: 늘 커서 줄 위끝에 맞추거나 덜·더 움직임) 레이블·문구가 규칙대로
 * 놓이지 않으므로 '보임'과 따로 본다.
 * - 지킬 범위: 레이블~커서 줄이 판단 기준 한 화면(fieldView rule.roomMax)에 들면 위끝은 레이블 위끝, 아니면 커서 줄 위끝. 그 위끝부터
 *   문구 아래끝까지 roomMax에 들면 아래끝은 커서 줄·문구 중 아래쪽, 아니면 커서 줄 아래끝(한 줄 입력 칸은 커서 줄 대신 칸 전체).
 *   roomMax는 보이는 영역을 옮길 수 있으면(rule.movable) 보이는 영역을 맨 아래 쪽으로 옮겼을 때의 한 화면 높이, 아니면 지금 한 화면
 *   높이다. fieldView는 0.1px로 반올림한 값을 돌려주므로 경계에서 0.1px 여유를 둔다.
 * - 저장 뒤 한 화면: 위끝 = max(헤더 아래끝, 보이는 영역 위끝) + 8, 아래끝 = 보이는 영역 아래끝(fieldView viewTop·viewBottom).
 *   허용 오차(앱이 1px 이하 어긋남을 고치지 않는 폭)는 보이는 영역을 옮길 수 있으면 1px, 아니면 0이다.
 * - 끝이 커서 줄이면 그 끝에 0.5px를 더 허용한다. 커서 줄은 복제 칸 scrollHeight(정수)로 재므로 0.5px 남짓 어긋날 수 있다.
 *   줄 높이가 소수 px이면(글자 110% 흉내 f4-frac-lh: 28.6px, 칸 여백도 소수) 0.5px 대신 1px를 더 허용한다(caretLineSlack). 앱과 이
 *   스크립트가 서로 다른 복제 칸(앱은 위아래 여백 0, 이 스크립트는 여백 포함)의 scrollHeight를 각각 정수로 반올림해 재므로 두 값이
 *   1px 가까이 어긋나고, 앱이 문서 스크롤 양을 바깥쪽 정수로 올리는 몫(1px 미만)이 더해진다(F16 실측 위끝 차 1.3px).
 * - 앱 스크롤 호출 0회: 이미 보였거나 어긋남이 허용 오차 안이라 움직이지 않은 것이다. 지킬 범위가 지금 보이는 영역(여백 없이
 *   max(헤더 아래끝, 보이는 영역 위끝) ~ 보이는 영역 아래끝 + 허용 오차) 안이어야 한다. 범위가 한 화면(옮길 수 있으면 roomMax, 아니면
 *   지금 한 화면)보다 크면 위끝만 본다.
 * - 앱 스크롤 호출 1회 이상: 다음 중 하나여야 한다.
 *   위끝 맞춤: 위끝 차(지킬 범위 위끝 - 한 화면 위끝)가 -1 이상 1 이하(범위가 roomMax보다 크면 -1 이상 2 미만: 보이는 영역은 정수 자리
 *   floor(위끝 - 8)로 옮기고 1px 이하 어긋남은 고치지 않으며, Chromium은 요청한 자리보다 1px 아래에 맞추기도 한다).
 *   아래끝 맞춤: 아래끝 차(지킬 범위 아래끝 - 보이는 영역 아래끝)가 일반 경로는 -1 초과 0 이하(문서 스크롤 양을 바깥쪽 정수로 올림),
 *   옮길 수 있으면 -2 초과 1 이하(ceil 자리로 옮기고 1px 아래에 맞추기도 하며 1px 이하 넘침은 고치지 않음)이면서 위끝 차 -1 이상
 *   (아래끝을 맞추며 위끝을 잃지 않음).
 *   끝에 막힘: 문서와 보이는 영역이 모두 끝(맨 아래·맨 위)에 닿아 맞춤 자리까지 못 간 경우. 아래 끝에 막혔으면 위끝이 한 화면 안이고
 *   아래끝이 한 화면 아래끝보다 1px 넘게 위로 올라오지 않았어야 하며(더 위면 아래끝 맞춤보다 더 내린, 또는 내리려 한 지나친 스크롤),
 *   맨 위에 막혔으면 아래끝이 한 화면 안이고 위끝이 맞춤 자리보다 1px 넘게 아래로 내려가지 않았어야 한다. 남는 쪽 끝이 맞춤 자리를
 *   넘지 않았는지 보지 않으면 늘 위끝에 맞추는 지나친 스크롤(문서 끝에서 멈춤)이, 끝이 한 화면 안인지 보지 않으면 한 화면 밖 범위
 *   (고정 높이 칸 안에 가려진 커서 줄)가 통과한다.
 * - 범위가 앱이 판단할 때의 한 화면(첫 스크롤 호출 직전 보이는 영역 위끝 V로 (V + 보이는 영역 높이) - (max(헤더 아래끝, V) + 8))보다
 *   크고 roomMax 이하이면 보이는 영역을 헤더 아래로 옮겨 두 끝을 다 넣어야 하므로, 위끝 맞춤이어도 두 끝이 모두 한 화면 안(위끝 차
 *   -1 이상, 아래끝 차 허용 오차 이하)이어야 한다. 맨 위에 막힌 경우는 위 예외대로 본다.
 * - 이미 보였는데 움직임: 첫 스크롤 호출 직전(앱이 판단하던 때)에 레이블·입력 위치(가사 칸은 커서 줄, 한 줄 입력은 칸)·문구가 모두
 *   그때 보이는 영역(max(헤더 아래끝, V) ~ V + 보이는 영역 높이, 여백 없이) 안에 0.5px 넘게 들어와 있었으면 앱은 아무것도 하지 않아야
 *   한다(규칙: 이미 보이면 움직이지 않음). 저장 뒤 위치를 첫 호출 직전 scrollY만큼 되돌려 비교한다(보이는 영역을 옮겨도 화면 좌표는
 *   그대로다. 문구는 제출 처리 중 스크롤 전에 이미 그려져 있다). 그런데 호출이 있으면 정렬 실패다.
 * - 레이블 경계(opts.labelSlack, 기본 0 = 쓰지 않음. g1-frac-resave만 caretLineSlack 폭을 준다): 레이블을 지킬 범위에 넣을지는 이
 *   스크립트가 잰 레이블~커서 줄로 정하는데, 앱은 다른 복제 칸으로 커서 줄을 재므로(위 caretLineSlack 설명) 두 값이 1px 가까이
 *   어긋나고 그 부호도 글꼴마다 다르다(글자 110% 390x143은 이 스크립트가 커서 줄을 0.5px 넘게 아래로, 115% 390x149는 위로 잼). 그래서
 *   레이블~커서 줄과 roomMax의 차가 labelSlack보다 작으면 앱이 어느 쪽으로 판단했는지 이 측정으로 가릴 수 없는 경계(측정 차 안)로 보고,
 *   레이블을 넣은 해석과 뺀 해석을 모두 판정해 하나라도 맞으면 맞음으로 한다. 레이블~커서 줄이 한 화면보다 길면 커서 줄이 우선이고
 *   레이블은 헤더 밑에 남을 수 있으므로(점검표 10절 X1-N2) 경계 안에서는 어느 해석도 사양 위반이 아니다. 경계가 아니면(labelSlack 0
 *   포함) 위 규칙 그대로 한 번만 판정하고 출력도 같다
 */
function alignCheck(v, calls, { labelSlack = 0 } = {}) {
  const { roomMax } = v.rule
  const labelSpan = v.caret.bottom - v.label.top
  const diff = labelSpan - roomMax
  if (!(labelSlack > 0 && Math.abs(diff) < labelSlack)) return alignJudge(v, calls, labelSpan <= roomMax + 0.1)
  const fit = alignJudge(v, calls, true)
  const cut = alignJudge(v, calls, false)
  const ok = fit.ok || cut.ok
  const what = v.tag === 'textarea' ? '커서 줄' : '칸'
  return {
    judged: true,
    ok,
    text:
      `앱 스크롤 호출 ${calls.length}회${calls.length > 0 ? `[${describeScrollCalls(calls)}]` : ''} → 레이블 경계(측정 차 안): 레이블~${what} ` +
      `${r1(labelSpan)} - 판단 기준 한 화면 ${r1(roomMax)} = ${r1(diff)}px가 ${labelSlack}px 안이라 앱이 레이블을 넣었는지 가릴 수 없음, ` +
      `저장 뒤 한 화면 ${r1(v.viewTop + REVEAL_GAP)}~${r1(v.viewBottom)} → 레이블을 넣은 해석 ${fit.brief}, 뺀 해석 ${cut.brief} → 정렬=${ok}`,
  }
}
/** '정렬' 한 번 판정(alignCheck 설명). labelFits는 레이블을 지킬 범위에 넣는 해석인지. brief는 레이블 경계에서 두 해석을 함께 적을 짧은 결과 */
function alignJudge(v, calls, labelFits) {
  const { movable, roomMax } = v.rule
  const tol = movable ? 1 : 0
  const keepTop = labelFits ? v.label.top : v.caret.top
  const errorFits = v.error !== null && v.error.bottom - keepTop <= roomMax + 0.1
  const errorEnds = errorFits && v.error.bottom > v.caret.bottom
  const keepBottom = errorEnds ? v.error.bottom : v.caret.bottom
  // 끝이 커서 줄이면 0.5px(줄 높이가 소수 px이면 1px) 더 허용(위 설명)
  const caretSlack = caretLineSlack(v)
  const eTop = labelFits ? 0 : caretSlack
  const eBottom = errorEnds ? 0 : caretSlack
  const range = keepBottom - keepTop
  const top = v.viewTop + REVEAL_GAP
  const bottom = v.viewBottom
  const dTop = keepTop - top
  const dBottom = keepBottom - bottom
  const what = v.tag === 'textarea' ? '커서 줄' : '칸'
  const rangeText =
    `${labelFits ? '레이블' : what} 위끝 ${r1(keepTop)}~${errorEnds ? '문구' : what} 아래끝 ${r1(keepBottom)}(${r1(range)}px, ` +
    `판단 기준 한 화면 ${r1(roomMax)}${movable ? '·보이는 영역을 옮길 수 있음' : ''})`
  if (calls.length === 0) {
    const topOnly = range > (movable ? roomMax : bottom - top) + 0.1
    const ok = keepTop >= v.viewTop - 0.1 - eTop && (topOnly || keepBottom <= bottom + tol + 0.1 + eBottom)
    return {
      judged: true,
      ok,
      text:
        `앱 스크롤 호출 0회 → 지킬 범위 ${rangeText}가 보이는 영역 ${r1(v.viewTop)}~${r1(bottom)}${tol ? `(+${tol})` : ''} 안` +
        `${topOnly ? '(범위가 한 화면보다 커 위끝만 봄)' : ''}=${ok} → 정렬=${ok}`,
      brief: `지킬 범위 ${r1(keepTop)}~${r1(keepBottom)}가 보이는 영역 안${topOnly ? '(위끝만 봄)' : ''}=${ok}`,
    }
  }
  const first = calls[0].before
  const V = first.vvTop ?? 0
  const height = v.vv ? v.vv.height : v.viewBottom
  const roomThen = V + height - (Math.max(v.headerBottom, V) + REVEAL_GAP)
  const topOnly = range > roomMax + 0.1
  const midRange = !topOnly && range > roomThen + 0.1
  const topAligned = dTop >= -1 - eTop && (topOnly ? dTop < 2 + eTop : dTop <= 1 + eTop)
  const bottomAligned = movable
    ? dBottom > -2 - eBottom && dBottom <= 1 + eBottom && dTop >= -1 - eTop
    : dBottom > -1 - eBottom && dBottom <= eBottom
  const bothIn = dTop >= -1 - eTop && dBottom <= tol + eBottom
  const atTop = v.scrollY <= 0 && (!v.vv || v.vv.top <= 0.5)
  const atEnd = v.scrollY >= v.scrollMax - 1 && (!v.vv || v.vv.top >= v.layoutHeight - v.vv.height - 1)
  // 끝에 막힌 예외에서 남는 쪽 끝이 한 화면 안인지(맞춤 자리 ±1px 여유)
  const topInView = dTop >= -1 - eTop && keepTop <= bottom
  const bottomInView = dBottom <= 1 + eBottom && keepBottom >= top
  let how = null
  let note = ''
  if (topAligned && (!midRange || bothIn)) how = `위끝 맞춤(차 ${r1(dTop)}px)`
  else if (bottomAligned) how = `아래끝 맞춤(차 ${r1(dBottom)}px${movable ? `, 위끝 차 ${r1(dTop)}px` : ''})`
  else if (atEnd && topInView && dBottom >= -1 - eBottom)
    how =
      `문서·보이는 영역이 아래 끝에 막힘(scrollY ${v.scrollY} = 최대 ${v.scrollMax}), 위끝이 한 화면 안·아래끝이 아직 한 화면 ` +
      `아래끝 아래(위끝 차 ${r1(dTop)}px·아래끝 차 ${r1(dBottom)}px)`
  else if (atTop && bottomInView && dTop <= 1 + eTop)
    how = `문서·보이는 영역이 맨 위에 막힘, 아래끝이 한 화면 안·위끝이 아직 맞춤 자리 위(위끝 차 ${r1(dTop)}px·아래끝 차 ${r1(dBottom)}px)`
  else if (topAligned && midRange) note = '(위끝은 맞지만 두 끝이 다 들어가야 하는 범위인데 아래끝이 한 화면 밖)'
  else if (atEnd)
    note = topInView
      ? `(아래 끝에 막혔지만 아래끝이 한 화면 아래끝보다 ${r1(-dBottom)}px 위 — 아래끝 맞춤보다 더 내리려 한 스크롤)`
      : '(아래 끝에 막혔지만 위끝이 한 화면 밖)'
  else if (atTop)
    note = bottomInView
      ? `(맨 위에 막혔지만 위끝이 맞춤 자리보다 ${r1(dTop)}px 아래 — 위끝 맞춤보다 더 올리려 한 스크롤)`
      : '(맨 위에 막혔지만 아래끝이 한 화면 밖)'
  // 이미 보였는데 움직임(위 설명). 저장 뒤 화면 좌표를 첫 호출 직전 문서 스크롤 기준으로 되돌린다
  const shift = v.scrollYRaw - first.scrollY
  const visTop = Math.max(v.headerBottom, V)
  const visBottom = V + height
  const clearly = (s) => s !== null && s.top + shift >= visTop + 0.5 && s.bottom + shift <= visBottom - 0.5
  const wasShown = clearly(v.label) && clearly(v.caret) && (v.error === null || clearly(v.error))
  const ok = how !== null && !wasShown
  const shownText = wasShown
    ? `; 앱이 판단하던 때(첫 호출 직전 scrollY ${r1(first.scrollY)}·보이는 영역 위끝 ${r1(V)}) 레이블·${what}·문구가 이미 보이는 영역 ` +
      `${r1(visTop)}~${r1(visBottom)} 안이었는데 스크롤함(이미 보이면 움직이지 않아야 함)`
    : ''
  return {
    judged: true,
    ok,
    text:
      `앱 스크롤 호출 ${calls.length}회[${describeScrollCalls(calls)}] → 지킬 범위 ${rangeText}, 앱이 판단할 때 한 화면 ${r1(roomThen)}` +
      `${midRange ? '(범위가 이보다 커 두 끝 모두 들어가야 함)' : ''}, 저장 뒤 한 화면 ${r1(top)}~${r1(bottom)} → ` +
      `${how ?? `위끝 차 ${r1(dTop)}px·아래끝 차 ${r1(dBottom)}px${note}`}${shownText} → 정렬=${ok}`,
    brief:
      `지킬 범위 ${r1(keepTop)}~${r1(keepBottom)} → ${how ?? `위끝 차 ${r1(dTop)}px·아래끝 차 ${r1(dBottom)}px${note}`}` +
      `${wasShown ? '(이미 보였는데 스크롤함)' : ''}=${ok}`,
  }
}
/** CDP로 손가락 확대 배율(page scale)을 정하고 visualViewport 배율이 그 값이 될 때까지 기다린다(조건 대기). 됐으면 true */
async function pinchZoom(page, cdp, scale) {
  await cdp.send('Emulation.setPageScaleFactor', { pageScaleFactor: scale })
  return page
    .waitForFunction((s) => window.visualViewport !== null && Math.abs(window.visualViewport.scale - s) < 0.01, scale, { timeout: LIST_WAIT_MS })
    .then(
      () => true,
      () => false,
    )
}
/**
 * 포커스 유지 흉내: 헤더 '저장' 버튼 요소의 click()을 부른다. 누르는 입력(포인터·터치)이 없어 포커스가 가사 칸에 남은 채 제출된다.
 * 버튼을 눌러도 포커스가 버튼으로 옮겨 가지 않는 브라우저(iOS Safari 등)의 근사다. 그때는 앱의 focus()가 아무것도 하지 않아 브라우저
 * 포커스 스크롤도 없으므로 앱 스크롤만으로 보여야 한다. 제출 처리는 click() 안에서 동기로 끝난다
 */
const clickSaveKeepingFocus = (page) =>
  page.evaluate((name) => {
    const target = Array.from(document.querySelectorAll('header button')).find((b) => b.textContent.replace(/\s+/g, ' ').trim() === name)
    if (!target) return false
    target.click()
    return true
  }, T.save)
/**
 * 가사 칸 k번째 논리 줄(1부터)의 처음을 손가락으로 탭해 커서를 둔다(P03 1-4 s1). 그 줄의 줄 상자(fieldView의 at)가 보이는 영역
 * 가운데쯤에 오게 문서를 스크롤하고 멈춘 뒤, 칸 가로 가운데·그 줄 가운데를 탭한다. 커서가 그 줄 처음에 오고 칸에 포커스가 있게
 * 될 때까지 조건 대기한 결과(true·false)를 돌려준다
 */
async function tapLyricsLine(page, k) {
  const lyrics = field(page, 'lyrics')
  const pos = await lyrics.evaluate((el, n) => (n <= 1 ? 0 : el.value.split('\n').slice(0, n - 1).join('\n').length + 1), k)
  let v = await fieldView(page, 'lyrics', T.lyricsError, pos)
  await page.evaluate((dy) => window.scrollBy(0, dy), Math.round((v.caret.top + v.caret.bottom) / 2 - (v.viewTop + v.viewBottom) / 2))
  await waitScrollSettled(page)
  v = await fieldView(page, 'lyrics', T.lyricsError, pos)
  const box = await lyrics.boundingBox()
  await page.touchscreen.tap(Math.round(box.x + box.width / 2), Math.round((v.caret.top + v.caret.bottom) / 2))
  return waitFor(
    page,
    ({ labelText, at }) => {
      const control = Array.from(document.querySelectorAll('label')).find((l) => l.textContent.replace(/\s+/g, ' ').trim() === labelText)?.control ?? null
      return control !== null && document.activeElement === control && control.selectionStart === at && control.selectionEnd === at
    },
    { labelText: LABELS.lyrics, at: pos },
    LIST_WAIT_MS,
  ).then(
    () => true,
    () => false,
  )
}
/** 선택자의 첫 요소 위치(top·bottom)가 연속 세 프레임 같을 때까지 기다린다(조건 대기). limit 안에 멈추지 않거나 요소가 없으면 false */
async function waitRectStable(page, selector, limit = 2000) {
  return page.evaluate(
    ([sel, ms]) =>
      new Promise((resolve) => {
        const start = performance.now()
        let last = null
        let same = 0
        const tick = () => {
          const el = document.querySelector(sel)
          const r = el ? el.getBoundingClientRect() : null
          const key = r ? `${Math.round(r.top)}:${Math.round(r.bottom)}` : null
          if (key !== null && key === last) same += 1
          else same = 0
          last = key
          if (same >= 3) resolve(true)
          else if (performance.now() - start > ms) resolve(false)
          else requestAnimationFrame(tick)
        }
        requestAnimationFrame(tick)
      }),
    [selector, limit],
  )
}
/**
 * 뷰어 실패 안내 배치: 헤더 위·아래끝, 보이는 안내 상자(role=alert에서 위로 올라가며 누를 수 있는 요소 중 부모가 누름을 통과시키는
 * 첫 요소. 버전마다 클래스가 달라도 같은 기준), 헤더 버튼(names) 가운데·'안내 닫기' 가운데가 화면 안이고 elementFromPoint가 자기 자신인지,
 * 본문 첫 글자가 본문 영역·화면 안에 보이는지, 본문 넘침(scrollHeight/clientHeight)
 */
async function viewerNoticeLayout(page, names, dismiss) {
  return page.evaluate(
    ([buttonNames, closeName]) => {
      const alert = document.querySelector('[role="alert"]')
      const header = document.querySelector('header')
      if (!alert || !header) return { found: false }
      const vw = document.documentElement.clientWidth
      const vh = window.innerHeight
      let box = alert
      while (box.parentElement && !(getComputedStyle(box).pointerEvents !== 'none' && getComputedStyle(box.parentElement).pointerEvents === 'none')) {
        box = box.parentElement
      }
      const describe = (hit) => {
        if (!hit) return null
        // 버튼 안 아이콘(svg path 등)이 잡히면 그 버튼으로 적는다
        const el = hit.closest('button, a[href]') ?? hit
        const name = el.getAttribute('aria-label') ? `[${el.getAttribute('aria-label')}]` : el.getAttribute('role') ? `[${el.getAttribute('role')}]` : ''
        return `${el.tagName.toLowerCase()}${name}`
      }
      const hitInfo = (el) => {
        if (!el) return { found: false, inView: false, hitSelf: false, hit: null, center: { x: -1, y: -1 } }
        const r = el.getBoundingClientRect()
        const center = { x: r.left + r.width / 2, y: r.top + r.height / 2 }
        const inView = center.x >= 0 && center.x < vw && center.y >= 0 && center.y < vh
        const hit = inView ? document.elementFromPoint(center.x, center.y) : null
        return { found: true, inView, hitSelf: hit !== null && (hit === el || el.contains(hit)), hit: describe(hit), center }
      }
      const headerButtons = buttonNames.map((name) => ({
        name,
        ...hitInfo(Array.from(header.querySelectorAll('button')).find((b) => b.getAttribute('aria-label') === name) ?? null),
      }))
      const close = Array.from(document.querySelectorAll('button')).find((b) => b.getAttribute('aria-label') === closeName) ?? null
      const walker = document.createTreeWalker(alert, NodeFilter.SHOW_TEXT)
      let firstNode = null
      while (walker.nextNode()) {
        if (walker.currentNode.textContent.trim() !== '') {
          firstNode = walker.currentNode
          break
        }
      }
      let firstCharVisible = false
      if (firstNode) {
        const i = firstNode.textContent.search(/\S/)
        const range = document.createRange()
        range.setStart(firstNode, i)
        range.setEnd(firstNode, i + 1)
        const c = range.getBoundingClientRect()
        const a = alert.getBoundingClientRect()
        firstCharVisible = c.top >= Math.max(a.top, 0) - 0.5 && c.bottom <= Math.min(a.bottom, vh) + 0.5 && c.left >= -0.5 && c.right <= vw + 0.5
      }
      const hr = header.getBoundingClientRect()
      const br = box.getBoundingClientRect()
      return {
        found: true,
        headerTop: Math.round(hr.top),
        headerBottom: Math.round(hr.bottom),
        boxTop: Math.round(br.top),
        boxBottom: Math.round(br.bottom),
        headerButtons,
        close: hitInfo(close),
        firstCharVisible,
        alertScrollH: alert.scrollHeight,
        alertClientH: alert.clientHeight,
        alertOverflowY: getComputedStyle(alert).overflowY,
      }
    },
    [names, dismiss],
  )
}
/**
 * 안내 본문(role=alert)을 안에서 끝까지 내린 뒤(넘치지 않으면 그대로) 마지막 글자가 본문 영역·화면 안에 보이는지와,
 * 그 글자 가운데에 실제로 그려진 요소가 본문 안인지(헤더 등에 가리지 않음). scrollTop 대입은 동기로 배치에 반영된다
 */
async function scrollAlertToEnd(page) {
  return page.evaluate(() => {
    const alert = document.querySelector('[role="alert"]')
    if (!alert) return null
    alert.scrollTop = alert.scrollHeight
    const vw = document.documentElement.clientWidth
    const vh = window.innerHeight
    const nodes = []
    const walker = document.createTreeWalker(alert, NodeFilter.SHOW_TEXT)
    while (walker.nextNode()) if (walker.currentNode.textContent.trim() !== '') nodes.push(walker.currentNode)
    const node = nodes.at(-1)
    if (!node) return null
    const text = node.textContent
    let i = text.length - 1
    while (i > 0 && /\s/.test(text[i])) i -= 1
    const range = document.createRange()
    range.setStart(node, i)
    range.setEnd(node, i + 1)
    const r = range.getBoundingClientRect()
    const a = alert.getBoundingClientRect()
    const cx = r.left + r.width / 2
    const cy = r.top + r.height / 2
    const hit = cx >= 0 && cx < vw && cy >= 0 && cy < vh ? document.elementFromPoint(cx, cy) : null
    return {
      scrollTop: Math.round(alert.scrollTop),
      lastTop: Math.round(r.top),
      lastBottom: Math.round(r.bottom),
      visible: r.top >= Math.max(a.top, 0) - 0.5 && r.bottom <= Math.min(a.bottom, vh) + 0.5,
      hitInAlert: hit !== null && alert.contains(hit),
    }
  })
}

/** 목록의 별·순서가 저장값과 같은지(별 = 저장된 isFavorite, 순서 = 스크립트가 따로 계산한 표시 순서) */
function listMatchesStore(s) {
  const songs = songsOf(s.raw)
  const order = expectedOrder(songs)
  const starsOk = s.cards.every((c) => c.pressed === String(songs.find((x) => x.id === c.id)?.isFavorite))
  return { ok: sameArray(s.cards.map((c) => c.id), order) && starsOk, order, starsOk }
}
const cardIds = (s) => s.cards.map((c) => c.id)
const pressedOf = (s, id) => s.cards.find((c) => c.id === id)?.pressed ?? null
const headerPressed = (s) => s.headerButtons.find((b) => b.name === T.favorite)?.pressed ?? null

// ───────────────────────── P01 이전 데이터 ─────────────────────────

async function scenarioP01(origin) {
  const id = 'P01'
  monitor.phase = 'P01-legacy'
  await guard(
    id,
    () =>
      withPage(origin, { songsRaw: LEGACY_SONGS_RAW, settingsRaw: LEGACY_SETTINGS_RAW }, async (page) => {
        await page.goto(`${origin}/`)
        await waitList(page)
        let s = await readScreen(page)
        expectThat(
          id,
          s.firstH1InHeader && s.h1s[0] === APP_NAME && sameArray(cardIds(s), LEGACY_ORDER),
          `승인 버전 프로필로 새 빌드 열기 → 첫 h1 "${s.h1s[0]}"(header 안=${s.firstH1InHeader}), 카드 ${fmt(cardIds(s))}` +
            `(기대: 즐겨찾기 먼저·updatedAt 내림차순 ${fmt(LEGACY_ORDER)}), 샘플 카드 ${s.cards.filter((c) => c.id.startsWith('sample-')).length}개`,
        )
        expectThat(
          id,
          s.cards.every((c) => c.pressed === String(LEGACY_SONGS.find((x) => x.id === c.id)?.isFavorite)) &&
            s.cards.every((c) => c.href === songHash(c.id) && !c.nestedInteractive),
          `별 ${fmt(s.cards.map((c) => `${c.id}:${c.pressed}`))}(저장값 isFavorite와 같음), 카드 href = #/song/<encodeURIComponent(id)>, 링크 안 버튼 없음`,
        )
        const fresh = s.writes.length === 0 && s.raw === LEGACY_SONGS_RAW && s.settingsRaw === LEGACY_SETTINGS_RAW
        expectThat(
          id,
          fresh,
          `목록을 연 뒤 localStorage 쓰기 ${s.writes.length}회, 곡 키 원문 그대로=${s.raw === LEGACY_SONGS_RAW}, 설정 키 원문 그대로=${s.settingsRaw === LEGACY_SETTINGS_RAW}`,
        )
        await shot(page, 'P01-1-legacy-list.png')

        for (const song of LEGACY_SONGS) {
          await openCard(page, song.id)
          const v = await readScreen(page)
          expectThat(
            id,
            v.headerH1 === song.title.trim() &&
              v.viewer?.text === song.lyrics &&
              v.viewer?.plain &&
              v.viewer?.fontSize === '28px' &&
              v.viewer?.whiteSpace === 'pre-wrap' &&
              headerPressed(v) === String(song.isFavorite) &&
              v.title === `${song.title.trim()} - ${APP_NAME}`,
            `뷰어 ${v.hash}: 제목 "${v.headerH1}", 가사 원문과 같음=${v.viewer?.text === song.lyrics}` +
              `${song.lyrics.includes('\r\n') ? '(CRLF 포함)' : ''}, 글자 ${v.viewer?.fontSize}(설정 28px), white-space ${v.viewer?.whiteSpace}, ` +
              `헤더 '즐겨찾기' aria-pressed ${headerPressed(v)}, 문서 제목 "${v.title}"`,
          )
          if (song.id === LEGACY_SONGS[1].id) await shot(page, 'P01-2-legacy-crlf-viewer-28px.png')
          await backToList(page)
        }
        await page.reload()
        await waitList(page)
        s = await readScreen(page)
        expectThat(
          id,
          s.raw === LEGACY_SONGS_RAW && s.settingsRaw === LEGACY_SETTINGS_RAW && s.writes.length === 0 && sameArray(cardIds(s), LEGACY_ORDER),
          `세 곡을 열고 돌아와 새로고침한 뒤: 곡 키 원문 ===${s.raw === LEGACY_SONGS_RAW}, 설정 키 원문 ===${s.settingsRaw === LEGACY_SETTINGS_RAW}, ` +
            `이번 문서 쓰기 ${s.writes.length}회, 카드 ${fmt(cardIds(s))}`,
        )
      }),
    '승인 버전 프로필',
  )

  monitor.phase = 'P01-new-profile'
  await guard(
    id,
    () =>
      withPage(origin, {}, async (page) => {
        await page.goto(`${origin}/`)
        await waitList(page)
        const s = await readScreen(page)
        const store = parseStore(s.raw)
        expectThat(
          id,
          sameArray(cardIds(s), SAMPLES.map((x) => x.id)) &&
            store?.initialized === true &&
            sameArray(idsOf(s.raw), SAMPLES.map((x) => x.id)) &&
            okSets(s).length === 1,
          `새 프로필 → 카드 ${fmt(cardIds(s))}, 저장값 initialized=${store?.initialized}·ID ${fmt(idsOf(s.raw))}, 첫 실행 기록 ${describeWrites(s)}`,
        )
      }),
    '새 프로필',
  )

  monitor.phase = 'P01-emptied'
  await guard(
    id,
    () =>
      withPage(origin, { songsRaw: EMPTY_STORE_RAW }, async (page) => {
        await page.goto(`${origin}/`)
        await waitList(page)
        const s = await readScreen(page)
        expectThat(
          id,
          s.cards.length === 0 &&
            s.text.includes(T.empty) &&
            s.buttons.includes(T.firstCta) &&
            s.alerts.length === 0 &&
            s.search === null &&
            !s.buttons.includes(T.addSong) &&
            s.raw === EMPTY_STORE_RAW &&
            s.writes.length === 0,
          `전부 삭제한 프로필(${EMPTY_STORE_RAW}) → 카드 ${s.cards.length}개, '${T.empty}' ${s.text.includes(T.empty)}, ` +
            `'${T.firstCta}' ${s.buttons.includes(T.firstCta)}, 안내(alert) ${s.alerts.length}개, 검색창 ${s.search !== null}, ` +
            `곡 추가 버튼 ${s.buttons.includes(T.addSong)}, 샘플 재주입 없음(원문 그대로=${s.raw === EMPTY_STORE_RAW}, 쓰기 ${s.writes.length}회)`,
        )
        await shot(page, 'P01-3-emptied-profile.png')
      }),
    '전부 삭제한 프로필',
  )
}

// ───────────────────────── P02 등록·수정 ─────────────────────────

async function scenarioP02(origin) {
  const id = 'P02'
  monitor.phase = 'P02'
  await guard(
    id,
    () =>
      withPage(origin, { songsRaw: LEGACY_SONGS_RAW, settingsRaw: LEGACY_SETTINGS_RAW }, async (page) => {
        await page.goto(`${origin}/`)
        await waitList(page)

        // 1. 등록
        await openNewFromList(page)
        let s = await readScreen(page)
        const f = s.fields
        expectThat(
          id,
          s.hash === '#/new' &&
            s.state?.fromList === true &&
            s.title === `${T.newHeading} - ${APP_NAME}` &&
            f.title?.tag === 'input' &&
            f.artist?.tag === 'input' &&
            f.tj?.type === 'text' &&
            f.tj?.inputMode === 'numeric' &&
            f.ky?.type === 'text' &&
            f.ky?.inputMode === 'numeric' &&
            f.lyrics?.tag === 'textarea',
          `'${T.addSong}' → ${s.hash}(history.state ${fmt(s.state)}), 문서 제목 "${s.title}", 레이블 5개 ` +
            `${fmt(Object.fromEntries(Object.entries(f).map(([k, v]) => [k, v ? `${v.tag}${v.type ? `:${v.type}` : ''}${v.inputMode ? `/${v.inputMode}` : ''}` : null])))}`,
        )
        const before = songsOf(s.raw)
        const lengthAtForm = s.length
        await resetCounters(page)
        await fillForm(page, { title: NEW_SONG.title, tj: NEW_SONG.tj, ky: NEW_SONG.ky, lyrics: NEW_SONG.lyrics })
        s = await readScreen(page)
        expectThat(
          id,
          s.fields.lyrics.value === NEW_SONG.lyrics && s.fields.tj.value === '00123' && songTouches(s).length === 0,
          `입력(가수 비움, TJ "${s.fields.tj.value}", 금영 "${s.fields.ky.value}", 가사 ${NEW_SONG.lyrics.split('\n').length}줄) 동안 ${describeWrites(s)}`,
        )
        await shot(page, 'P02-1-new-form-filled.png')
        await button(page, T.save).click()
        await waitFor(page, () => location.hash.startsWith('#/song/') && document.querySelector('main[aria-label="가사"]') !== null)
        s = await readScreen(page)
        const after = songsOf(s.raw)
        const created = after.filter((x) => !before.some((b) => b.id === x.id))
        const song = created[0] ?? null
        expectThat(
          id,
          created.length === 1 &&
            after.length === before.length + 1 &&
            song.title === NEW_SONG.title &&
            song.artist === '' &&
            song.tjNumber === '00123' &&
            song.kyNumber === '00541' &&
            song.lyrics === NEW_SONG.lyrics &&
            song.isFavorite === false &&
            song.createdAt === song.updatedAt &&
            okSets(s).length === 1,
          `저장 → 새 곡 ${created.length}개(곡 수 ${before.length} → ${after.length}), ${describeWrites(s)}, 저장값 ` +
            `${song ? fmt({ ...song, lyrics: `${song.lyrics === NEW_SONG.lyrics ? '입력과 같음' : '다름'}(${song.lyrics.length}자)` }) : '없음'}`,
        )
        if (!song) return
        expectThat(
          id,
          before.every((b) => fmt(after.find((a) => a.id === b.id)) === fmt(b)),
          `기존 곡 ${before.length}개의 저장값 그대로(필드 단위 비교)`,
        )
        expectThat(
          id,
          s.hash === songHash(song.id) &&
            s.headerH1 === NEW_SONG.title.trim() &&
            s.viewer?.text === NEW_SONG.lyrics &&
            s.state?.fromList === true &&
            s.length === lengthAtForm,
          `저장 직후 뷰어 ${s.hash}(반환된 새 ID), 제목 "${s.headerH1}", 가사 원문과 같음=${s.viewer?.text === NEW_SONG.lyrics}, ` +
            `history.state ${fmt(s.state)}, history.length ${lengthAtForm} → ${s.length}(폼 항목을 뷰어로 바꿈)`,
        )
        await shot(page, 'P02-2-viewer-after-save.png')
        // 참고 관찰(판정 아님): 들여쓴 긴 일본어 첫 줄이 화면에서 어떻게 줄바꿈되는지(앞 공백과 첫 글자의 줄 위치)
        const firstLine = await page.evaluate(() => {
          const main = document.querySelector('main[aria-label="가사"]')
          const node = document.createTreeWalker(main, NodeFilter.SHOW_TEXT).nextNode()
          if (!node) return null
          const lead = node.data.match(/^[ \t]*/)[0].length
          const box = (start, end) => {
            const range = document.createRange()
            range.setStart(node, start)
            range.setEnd(node, end)
            const r = range.getClientRects()[0]
            return r ? { top: Math.round(r.top), left: Math.round(r.left) } : null
          }
          return { lead, space: lead > 0 ? box(0, 1) : null, first: box(lead, lead + 1), textLeft: Math.round(node.parentElement.getBoundingClientRect().left) }
        })
        if (firstLine?.space && firstLine.first) {
          info(
            id,
            `참고(판정 아님): 들여쓴 긴 일본어 첫 줄 ${short(NEW_SONG.lyrics.split('\n')[0], 16)}(앞 공백 ${firstLine.lead}개, 글자 ${s.viewer?.fontSize}) — ` +
              `앞 공백 top ${firstLine.space.top}, 첫 글자 top ${firstLine.first.top}·left ${firstLine.first.left}(본문 왼쪽 ${firstLine.textLeft}) → ` +
              `${firstLine.first.top > firstLine.space.top ? '공백만 있는 빈 줄 뒤에 들여쓰기 없이 표시됨' : '같은 줄에 들여쓰기 유지'}`,
          )
        }
        const rawAfterSave = s.raw
        await page.reload()
        await waitViewer(page, song.id)
        s = await readScreen(page)
        expectThat(
          id,
          s.viewer?.text === NEW_SONG.lyrics && s.headerH1 === NEW_SONG.title.trim() && s.raw === rawAfterSave && s.writes.length === 0,
          `새로고침 → 같은 뷰어, 가사 원문과 같음=${s.viewer?.text === NEW_SONG.lyrics}, 저장값 문자열 그대로=${s.raw === rawAfterSave}, 쓰기 ${s.writes.length}회`,
        )
        await browserBack(page)
        await waitList(page)
        s = await readScreen(page)
        expectThat(
          id,
          isListHash(s.hash) && !s.form && s.cards.some((c) => c.id === song.id),
          `뷰어에서 브라우저 뒤로가기 → 목록(주소 "${s.hash}", 폼 ${s.form}), 새 곡 카드 있음=${s.cards.some((c) => c.id === song.id)}`,
        )

        // 2. 수정: 별 켜기 → 가수·번호 채우기 → 다시 지우기
        await openCard(page, song.id)
        await resetCounters(page)
        await button(page, T.favorite).click()
        await waitFor(page, () => document.querySelector('header button[aria-pressed="true"]') !== null)
        s = await readScreen(page)
        const starred = findSong(s.raw, song.id)
        expectThat(
          id,
          starred?.isFavorite === true && starred.updatedAt > song.updatedAt && okSets(s).length === 1,
          `뷰어 '즐겨찾기' → 저장값 isFavorite ${starred?.isFavorite}, updatedAt ${song.updatedAt} → ${starred?.updatedAt}`,
        )
        await openEditFromViewer(page)
        s = await readScreen(page)
        expectThat(
          id,
          s.hash === editHash(song.id) &&
            s.state?.fromViewer === true &&
            s.title === `${T.editHeading} - ${APP_NAME}` &&
            s.fields.title.value === NEW_SONG.title &&
            s.fields.artist.value === '' &&
            s.fields.tj.value === '00123' &&
            s.fields.ky.value === '00541' &&
            s.fields.lyrics.value === NEW_SONG.lyrics,
          `'곡 수정' → ${s.hash}(history.state ${fmt(s.state)}), 문서 제목 "${s.title}", 저장값으로 채움 ${fmt({ ...formValues(s), lyrics: s.fields.lyrics.value === NEW_SONG.lyrics ? '저장값과 같음' : '다름' })}`,
        )
        await resetCounters(page)
        await fillForm(page, { artist: 'Haru', tj: '11111', ky: '022222' })
        await button(page, T.save).click()
        await waitViewer(page, song.id)
        s = await readScreen(page)
        const filled = findSong(s.raw, song.id)
        expectThat(
          id,
          filled?.artist === 'Haru' &&
            filled.tjNumber === '11111' &&
            filled.kyNumber === '022222' &&
            filled.title === NEW_SONG.title &&
            filled.lyrics === NEW_SONG.lyrics &&
            filled.createdAt === song.createdAt &&
            filled.isFavorite === true &&
            filled.updatedAt > starred.updatedAt &&
            okSets(s).length === 1 &&
            songsOf(s.raw).length === after.length,
          `가수·번호 채워 저장 → ${fmt({ ...filled, lyrics: '(그대로)' })}, ${describeWrites(s)}, 곡 수 ${songsOf(s.raw).length}`,
        )
        expectThat(
          id,
          s.hash === songHash(song.id) && s.state?.fromList === true && s.headerH1 === NEW_SONG.title.trim() && !s.form,
          `수정 저장 뒤 원래 뷰어 항목으로 돌아옴: ${s.hash} "${s.headerH1}", history.state ${fmt(s.state)}(목록에서 연 뷰어 항목)`,
        )
        await openEditFromViewer(page)
        await resetCounters(page)
        await fillForm(page, { artist: '', tj: '', ky: '' })
        await button(page, T.save).click()
        await waitViewer(page, song.id)
        s = await readScreen(page)
        const cleared = findSong(s.raw, song.id)
        expectThat(
          id,
          cleared?.artist === '' &&
            !('tjNumber' in cleared) &&
            !('kyNumber' in cleared) &&
            cleared.id === song.id &&
            cleared.createdAt === song.createdAt &&
            cleared.isFavorite === true &&
            cleared.updatedAt > filled.updatedAt &&
            cleared.title === NEW_SONG.title &&
            cleared.lyrics === NEW_SONG.lyrics &&
            songsOf(s.raw).length === after.length &&
            okSets(s).length === 1,
          `다시 지워 저장 → 가수 ${fmt(cleared?.artist)}, tjNumber 속성 ${cleared ? 'tjNumber' in cleared : '?'}, kyNumber 속성 ${cleared ? 'kyNumber' in cleared : '?'}, ` +
            `같은 ID·createdAt ${cleared?.createdAt === song.createdAt}, 별 ${cleared?.isFavorite}, updatedAt ${filled.updatedAt} → ${cleared?.updatedAt}, 곡 수 ${songsOf(s.raw).length}`,
        )
        await browserBack(page)
        await waitList(page)
        s = await readScreen(page)
        expectThat(
          id,
          isListHash(s.hash) && !s.form && s.openDialogs === 0,
          `수정 저장 뒤 브라우저 뒤로가기 → 목록(주소 "${s.hash}"), 방금 제출한 폼으로 재진입 없음(폼 ${s.form}, 대화상자 ${s.openDialogs}개)`,
        )

        // 3. CRLF 가사 곡의 제목만 수정 → 가사 원문(CRLF) 그대로
        const crlf = LEGACY_SONGS[1]
        await openCard(page, crlf.id)
        await openEditFromViewer(page)
        s = await readScreen(page)
        const shownLyrics = s.fields.lyrics.value
        await resetCounters(page)
        await fillForm(page, { title: `${crlf.title} (제목만 수정)` })
        await button(page, T.save).click()
        await waitViewer(page, crlf.id)
        s = await readScreen(page)
        const crlfSaved = findSong(s.raw, crlf.id)
        expectThat(
          id,
          crlfSaved?.lyrics === crlf.lyrics &&
            crlfSaved.title === `${crlf.title} (제목만 수정)` &&
            s.raw.includes(JSON.stringify(crlf.lyrics)) &&
            s.viewer?.text === crlf.lyrics &&
            okSets(s).length === 1,
          `CRLF 가사 곡 제목만 수정: 폼의 가사(textarea는 LF로 표시) ${shownLyrics === crlf.lyrics.replace(/\r\n/g, '\n') ? 'LF 표시' : '예상과 다름'}, ` +
            `저장 가사 원문(CRLF ${crlf.lyrics.split('\r\n').length - 1}개) 그대로=${crlfSaved?.lyrics === crlf.lyrics}, 저장 JSON에 원문 이스케이프 그대로=${s.raw.includes(JSON.stringify(crlf.lyrics))}, ` +
            `제목 "${crlfSaved?.title}", 뷰어 가사 원문과 같음=${s.viewer?.text === crlf.lyrics}`,
        )
        await backToList(page)

        // 4. 연속 제출: 저장 버튼 더블클릭 / 빠른 두 번 탭 / 제목에서 Enter 연타 → 신규 1건
        const rapid = [
          { key: 'dblclick', label: '저장 버튼 더블클릭', title: '연속 제출 더블클릭' },
          { key: 'tap', label: '저장 버튼 빠른 두 번 탭', title: '연속 제출 두 번 탭' },
          { key: 'enter', label: '제목 입력에서 Enter 3회 연타', title: '연속 제출 Enter' },
        ]
        for (const r of rapid) {
          await openNewFromList(page)
          await fillForm(page, { title: r.title, lyrics: `${r.title} 가사\n둘째 줄` })
          s = await readScreen(page)
          const ids0 = idsOf(s.raw)
          const saveRect = await rectOf(button(page, T.save))
          await resetCounters(page)
          await rapidSubmit(page, r.key)
          await waitFor(page, () => location.hash.startsWith('#/song/') && document.querySelector('main[aria-label="가사"]') !== null)
          await settleRapid(page, r.key)
          s = await readScreen(page)
          const added = songsOf(s.raw).filter((x) => !ids0.includes(x.id))
          const resultOk = added.length === 1 && added[0].title === r.title && okSets(s).length === 1 && s.hash === songHash(added[0].id)
          const resultText = `${r.label} → 새 곡 ${added.length}건, ${describeWrites(s)}, 화면 ${s.hash}`
          expectRapid(
            id,
            rapidDelivered(s, r.key),
            resultOk,
            r.key === 'enter'
              ? `${resultText}, ${describeKeys(s)} — 결과(신규 1건·쓰기 1회)만 보는 검사다. 저장 중 다시 제출을 막는 가드(savingRef)는 ` +
                  `단위 시험(tests/songFormPage.test.tsx '연속 제출…은 신규 1건')과 아래 수정 폼 저장 더블클릭이 맡는다`
              : `${resultText}, click 순서 ${describeClicks(s)}`,
          )
          const deleteRect = await rectOf(page.locator('header button[aria-label="곡 삭제"]'))
          const strayOk = s.openDialogs === 0 && s.showModal === 0 && added[0]?.isFavorite === false && headerPressed(s) === 'false'
          const strayText =
            `${r.label} 뒤 새 곡 뷰어에 의도하지 않은 동작 없음: 열린 대화상자 ${s.openDialogs}개(showModal ${s.showModal}회${s.showModalTexts.length ? `: ${short(s.showModalTexts[0], 40)}` : ''}), ` +
            `새 곡 별 ${added[0]?.isFavorite}, 헤더 '즐겨찾기' aria-pressed ${headerPressed(s)}, click 순서 ${describeClicks(s)}` +
            `${r.key === 'enter' ? `, ${describeKeys(s)}` : ''} (폼 '${T.save}' ${rectText(saveRect)}, 뷰어 '${T.delete}' ${rectText(deleteRect)})`
          expectRapid(id, rapidDelivered(s, r.key), strayOk, strayText)
          if (s.openDialogs > 0) await shot(page, `P02-3-rapid-${r.key}-stray-dialog.png`)
          await closeStrayDialog(page)
          await backToList(page)
        }

        // 5. 수정 폼 연속 제출(저장 뒤 history.back()으로 원래 뷰어에 돌아가는 동안 다시 제출되지 않음)
        for (const r of rapid) {
          await openCard(page, song.id)
          await openEditFromViewer(page)
          const newTitle = `${NEW_SONG.title} ${r.key}`
          await fillForm(page, { title: newTitle })
          s = await readScreen(page)
          const count0 = songsOf(s.raw).length
          const fav0 = findSong(s.raw, song.id)?.isFavorite
          const saveRect = await rectOf(button(page, T.save))
          await resetCounters(page)
          await rapidSubmit(page, r.key)
          await waitViewer(page, song.id)
          await settleRapid(page, r.key)
          s = await readScreen(page)
          const deleteRect = await rectOf(page.locator('header button[aria-label="곡 삭제"]'))
          const resultOk = okSets(s).length === 1 && findSong(s.raw, song.id)?.title === newTitle && songsOf(s.raw).length === count0
          const resultText = `수정 폼 ${r.label} → ${describeWrites(s)}, 같은 곡 제목 반영=${findSong(s.raw, song.id)?.title === newTitle}, 곡 수 ${count0} → ${songsOf(s.raw).length}(새 곡 없음)`
          expectRapid(
            id,
            rapidDelivered(s, r.key),
            resultOk,
            r.key === 'enter'
              ? `${resultText}, ${describeKeys(s)} — 결과(쓰기 1회·새 곡 없음)만 보는 검사다. 저장 중 다시 제출을 막는 가드(savingRef)는 ` +
                  `단위 시험(tests/songFormPage.test.tsx '연속 제출…은 신규 1건')과 수정 폼 저장 더블클릭이 맡는다`
              : `${resultText}, click 순서 ${describeClicks(s)}`,
          )
          const strayOk = s.openDialogs === 0 && s.showModal === 0 && findSong(s.raw, song.id)?.isFavorite === fav0 && headerPressed(s) === String(fav0)
          const strayText =
            `수정 폼 ${r.label} 뒤 뷰어에 의도하지 않은 동작 없음: 열린 대화상자 ${s.openDialogs}개(showModal ${s.showModal}회${s.showModalTexts.length ? `: ${short(s.showModalTexts[0], 40)}` : ''}), ` +
            `별 ${fav0} → ${findSong(s.raw, song.id)?.isFavorite}, click 순서 ${describeClicks(s)}${r.key === 'enter' ? `, ${describeKeys(s)}` : ''} ` +
            `(폼 '${T.save}' ${rectText(saveRect)}, 뷰어 '${T.delete}' ${rectText(deleteRect)})`
          expectRapid(id, rapidDelivered(s, r.key), strayOk, strayText)
          if (s.openDialogs > 0) await shot(page, `P02-4-edit-rapid-${r.key}-stray-dialog.png`)
          await closeStrayDialog(page)
          await backToList(page)
        }
      }),
    '등록·수정',
  )

  // 6. 실제 클립보드 붙여넣기(V5-N2). 지시서가 가장 중요하다고 한 흐름(휴대폰에서 가사를 붙여넣고 저장한 즉시 뷰어에서 읽기)을
  //    위의 fill(값 대입)이 아니라 브라우저의 붙여넣기 경로로 시험한다. 새 컨텍스트(기본 MOBILE 390x844 터치)에서 한다
  monitor.phase = 'P02-paste'
  await guard(
    id,
    () =>
      withPage(origin, { songsRaw: LEGACY_SONGS_RAW, settingsRaw: LEGACY_SETTINGS_RAW }, (page, context) =>
        pasteCase(id, origin, page, context),
      ),
    '붙여넣기',
  )
}

/** 두 문자열이 처음 달라지는 위치(UTF-16 단위). 같으면 -1 */
function firstDiff(a, b) {
  if (a === b) return -1
  const n = Math.min(a.length, b.length)
  for (let i = 0; i < n; i += 1) if (a[i] !== b[i]) return i
  return n
}
/** 글자 단위 비교 결과 문구: '같음' 또는 처음 달라지는 위치와 그 뒤 몇 글자 */
function diffText(actual, want) {
  const i = firstDiff(actual, want)
  return i < 0 ? '같음' : `다름(${i}번째 글자부터 ${fmt(actual.slice(i, i + 12))} ≠ 기대 ${fmt(want.slice(i, i + 12))})`
}
/** 가사 줄 모양(출력과 P02 붙여넣기 뷰어 줄의 줄 모양 비교에 쓴다). 끝 줄바꿈 뒤의 빈 조각은 줄로 세지 않고 '끝 줄바꿈'으로 따로 적는다 */
function lyricsShape(text) {
  const endsWithNewline = text.endsWith('\n')
  const lines = (endsWithNewline ? text.slice(0, -1) : text).split('\n')
  let run = 0
  let maxBlankRun = 0
  for (const line of lines) {
    run = line === '' ? run + 1 : 0
    maxBlankRun = Math.max(maxBlankRun, run)
  }
  return {
    lines: lines.length,
    blank: lines.filter((line) => line === '').length,
    maxBlankRun,
    indented: lines.filter((line) => /^[ \t\u3000]/.test(line)).length,
    tab: lines.filter((line) => line.includes('\t')).length,
    ideographicSpace: lines.filter((line) => line.includes('\u3000')).length,
    trailingSpace: lines.filter((line) => / $/.test(line)).length,
    endsWithNewline,
    cr: (text.match(/\r/g) ?? []).length,
  }
}
const describeShape = (v) =>
  `줄 ${v.lines}개(빈 줄 ${v.blank}·연속 빈 줄 최대 ${v.maxBlankRun}, 앞 공백·탭·전각 공백으로 들여쓴 줄 ${v.indented}, 탭 든 줄 ${v.tab}, ` +
  `전각 공백 든 줄 ${v.ideographicSpace}, 줄 끝 공백 줄 ${v.trailingSpace}, 끝 줄바꿈 ${v.endsWithNewline ? '있음' : '없음'}, CR ${v.cr}개)`

/**
 * P02 붙여넣기 사례(V5-N2). 출력 줄은 모두 '[붙여넣기] '로 시작하고 스크린샷 이름은 'P02-6-paste-'로 시작한다(점검표가 이 이름으로
 * 이 사례를 가리킨다).
 * - 클립보드: 컨텍스트에 clipboard-read·clipboard-write 권한을 주고, 페이지에서 navigator.clipboard.writeText(원문)로 쓴 뒤
 *   readText()로 되읽어 같은지 본다(전제). 다르거나 권한 오류면 미검증으로 남기고 끝낸다(붙여넣은 글이 무엇인지 모르면 결과가 맞아도
 *   통과가 아니다). 이 환경의 헤드리스 Chromium은 클립보드를 브라우저 프로세스마다 하나 두어 같은 브라우저의 컨텍스트끼리 함께 쓴다
 *   (7차 실측: 한 컨텍스트가 쓴 글을 다른 컨텍스트가 readText·Ctrl+V로 읽었고, 따로 띄운 브라우저 프로세스는 읽지 못했다). 이 스크립트의
 *   사례는 차례로 돌고 클립보드를 쓰거나 붙여넣는 사례는 이것뿐이라 섞이지 않는다. 그래도 붙여넣기 바로 앞에서 되읽어 확인하고, 끝나면
 *   클립보드를 비워 뒤 사례에 남기지 않는다.
 * - 붙여넣기: 제목은 fill로 넣고(붙여넣기 대상은 가사), 가사 칸을 손가락으로 탭(locator.tap)해 포커스가 칸에 온 뒤, document 캡처
 *   단계에 paste·input 기록기를 달고 Ctrl+V를 누른다. 붙여넣기 경로였다는 증거로 paste 이벤트 1회(대상 가사 칸, 이벤트가 다 전달된
 *   뒤 읽은 defaultPrevented false = 앱이 막거나 대신 넣지 않음)와 가사 칸 input 이벤트의 inputType 'insertFromPaste'를 본다(fill로
 *   넣으면 paste 이벤트가 없고 inputType은 insertText다). 기록기는 앱(React는 #root에서 듣는다)보다 먼저 이벤트를 받으므로
 *   defaultPrevented는 받을 때가 아니라 이벤트 객체를 남겨 두었다가 전달이 끝난 뒤 읽는다.
 * - 기대 칸 값: 원문의 CRLF·CR을 LF로 바꾼 값(newlineNorm). 이 정규화는 앱이 아니라 브라우저가 한다: 가사 칸에는 붙여넣기 처리기가
 *   없고(src/pages/SongFormPage.tsx의 textarea는 onChange만 단다), paste 이벤트의 clipboardData에는 CR이 든 원문이 그대로 오며(출력의
 *   'clipboardData 글 = 원문'), textarea는 사용자 편집으로 들어온 값의 줄바꿈을 LF로 바꾼다(HTML 표준의 textarea 줄바꿈 정규화.
 *   6차 반박 검증 V6: 가사 11종을 붙여넣어 모두 원문에서 CRLF·CR만 LF로 바뀜). 앱은 칸 값을 고치지 않고 저장하므로 저장값·뷰어
 *   가사는 칸 값과 글자 단위로 같아야 한다.
 * - 고정 시간을 기다리지 않는다. '곡 추가' 탭은 Playwright 자동 대기, 폼·포커스·칸 값 길이(최대 5초)·뷰어 주소와 가사 요소는 조건
 *   대기다(waitFor처럼 조건 뒤 150ms를 더 두지도 않는다).
 */
async function pasteCase(id, origin, page, context) {
  const tag = '[붙여넣기]'
  const src = PASTE_SONG.lyrics
  const expected = newlineNorm(src)
  // 원문의 줄바꿈 구성(출력용)
  const srcText =
    `원문 ${src.length}자, 줄바꿈 CRLF ${(src.match(/\r\n/g) ?? []).length}개·CR만 ${(src.match(/\r(?!\n)/g) ?? []).length}개·` +
    `LF만 ${(src.match(/(?<!\r)\n/g) ?? []).length}개`
  try {
    await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin })
    await page.goto(`${origin}/`)
    await button(page, T.addSong).tap()
    await page.waitForFunction(
      (heading) =>
        location.hash === '#/new' &&
        document.querySelector('header h1')?.textContent.trim() === heading &&
        document.querySelector('form textarea') !== null,
      T.newHeading,
    )
    let s = await readScreen(page)
    const before = songsOf(s.raw)
    await resetCounters(page)
    await field(page, 'title').fill(PASTE_SONG.title)

    // 전제: 클립보드에 원문을 쓰고 되읽어 같은지. 실패(권한 거부 등)는 페이지 안에서 잡아 문구로 돌려준다
    const clip = await page.evaluate(async (text) => {
      try {
        await navigator.clipboard.writeText(text)
        const back = await navigator.clipboard.readText()
        return { ok: true, same: back === text, backLength: back.length }
      } catch (err) {
        return { ok: false, error: `${err?.name}: ${err?.message}` }
      }
    }, src)
    if (!clip.ok || !clip.same) {
      blocked(
        id,
        `${tag} 전제(클립보드에 원문을 쓰고 되읽어 같음)가 성립하지 않아 붙여넣기를 시험하지 못함(미검증): ` +
          `${clip.ok ? `되읽은 글 ${clip.backLength}자가 원문과 다름(${srcText})` : `클립보드 오류 ${clip.error}`}`,
      )
      return
    }
    info(id, `${tag} 전제: 클립보드 권한(clipboard-read·clipboard-write)을 준 컨텍스트에서 writeText → readText가 원문과 같음(${srcText})`)

    await field(page, 'lyrics').tap()
    await page.waitForFunction(() => document.activeElement === document.querySelector('form textarea'))
    const beforePaste = await page.evaluate(() => document.querySelector('form textarea').value)
    await page.evaluate((text) => {
      const lyrics = document.querySelector('form textarea')
      const log = { pastes: [], inputs: [] }
      document.addEventListener(
        'paste',
        (e) => log.pastes.push({ event: e, onLyrics: e.target === lyrics, dataSame: e.clipboardData ? e.clipboardData.getData('text/plain') === text : null }),
        true,
      )
      document.addEventListener('input', (e) => log.inputs.push({ inputType: e.inputType ?? null, onLyrics: e.target === lyrics }), true)
      window.__p2.pasteLog = log
    }, src)
    await page.keyboard.press('Control+V')
    const arrived = await page
      .waitForFunction((n) => document.querySelector('form textarea')?.value.length === n, expected.length, { timeout: 5000 })
      .then(
        () => true,
        () => false,
      )
    const pasted = await page.evaluate(() => ({
      value: document.querySelector('form textarea')?.value ?? null,
      pastes: window.__p2.pasteLog.pastes.map((p) => ({ defaultPrevented: p.event.defaultPrevented, onLyrics: p.onLyrics, dataSame: p.dataSame })),
      inputs: window.__p2.pasteLog.inputs.slice(),
    }))
    const value = pasted.value ?? ''
    expectThat(
      id,
      value === expected,
      `${tag} 가사 칸 탭 → Ctrl+V → 칸 값 ${value.length}자, 기대 값(원문의 CRLF·CR을 LF로 바꾼 값. 브라우저 정규화) ${expected.length}자와 ` +
        `${diffText(value, expected)}${arrived ? '' : '(5초 조건 대기 안에 칸 값이 기대 길이가 되지 않음)'}, 붙여넣기 전 칸 ${fmt(beforePaste)}, ${srcText}`,
    )
    const paste = pasted.pastes[0] ?? null
    const fromPaste = pasted.inputs.filter((e) => e.onLyrics && e.inputType === 'insertFromPaste')
    expectThat(
      id,
      pasted.pastes.length === 1 && paste.onLyrics && paste.defaultPrevented === false && fromPaste.length >= 1,
      `${tag} 붙여넣기 경로: paste 이벤트 ${pasted.pastes.length}회` +
        `${paste ? `(대상 가사 칸 ${paste.onLyrics}, 전달이 끝난 뒤 defaultPrevented ${paste.defaultPrevented}, clipboardData 글 = 원문(CR 포함) ${paste.dataSame})` : ''}, ` +
        `input 이벤트 ${pasted.inputs.length}회 inputType ${fmt([...new Set(pasted.inputs.map((e) => e.inputType))])} 중 가사 칸 insertFromPaste ${fromPaste.length}회`,
    )
    s = await readScreen(page)
    expectThat(id, songTouches(s).length === 0, `${tag} 입력(제목 fill·가사 붙여넣기) 동안 ${describeWrites(s)}, 곡 키에 닿은 쓰기 ${songTouches(s).length}회`)
    await shot(page, 'P02-6-paste-form.png')
    if (isBlankText(value)) {
      blocked(id, `${tag} 붙여넣은 뒤 가사 칸이 비어 있어 저장·뷰어·새로고침 단계를 시험하지 못함(미검증)`)
      return
    }

    // 저장: '저장' 버튼을 손가락으로 탭 → 반환된 새 ID의 뷰어
    await resetCounters(page)
    await button(page, T.save).tap()
    await page.waitForFunction(
      () => location.hash.startsWith('#/song/') && document.querySelector('main[aria-label="가사"]') !== null && document.querySelector('form') === null,
    )
    s = await readScreen(page)
    const after = songsOf(s.raw)
    const created = after.filter((x) => !before.some((b) => b.id === x.id))
    const song = created[0] ?? null
    expectThat(
      id,
      created.length === 1 &&
        after.length === before.length + 1 &&
        songTouches(s).length === 1 &&
        okSets(s).length === 1 &&
        s.hash === songHash(song.id) &&
        song.title === PASTE_SONG.title &&
        song.lyrics === value,
      `${tag} '${T.save}' 탭 → 뷰어 ${s.hash}(반환된 새 ID의 뷰어 ${song ? s.hash === songHash(song.id) : '?'}), 새 곡 ${created.length}개` +
        `(곡 수 ${before.length} → ${after.length}), ${describeWrites(s)}·곡 키에 닿은 쓰기 ${songTouches(s).length}회, ` +
        `저장 가사 ${song ? `${song.lyrics.length}자, 칸 값과 글자 단위로 ${diffText(song.lyrics, value)}, 원문(CR 포함)과 같음=${song.lyrics === src}` : '없음'}, ` +
        `제목 ${fmt(song?.title)}`,
    )
    if (!song) return
    expectThat(id, before.every((b) => fmt(after.find((a) => a.id === b.id)) === fmt(b)), `${tag} 기존 곡 ${before.length}개의 저장값 그대로(필드 단위 비교)`)
    // 뷰어 가사는 칸 값과 글자 단위로 같아야 하고, 줄 모양(빈 줄·연속 빈 줄·들여쓰기·탭·전각 공백·줄 끝 공백)은 붙여넣은 원문의
    // 기대 값과 같아야 한다(칸 값이 이미 바뀌었으면 위 첫 줄과 함께 여기서도 X)
    const viewerText = s.viewer?.text ?? ''
    const shape = lyricsShape(viewerText)
    const shapeSame = fmt(shape) === fmt(lyricsShape(expected))
    expectThat(
      id,
      viewerText === value && shapeSame && s.viewer.plain && s.viewer.whiteSpace === 'pre-wrap' && s.headerH1 === PASTE_SONG.title,
      `${tag} 뷰어 가사 글자(textContent) ${viewerText.length}자, 칸 값과 ${diffText(viewerText, value)}, white-space ${s.viewer?.whiteSpace}, ` +
        `글자 ${s.viewer?.fontSize}, 일반 텍스트(자식 요소 없음) ${s.viewer?.plain}, ${describeShape(shape)}(기대 값의 줄 모양과 같음=${shapeSame}), ` +
        `제목 "${s.headerH1}"`,
    )
    const overflow = await page.evaluate(() => {
      const main = document.querySelector('main[aria-label="가사"]')
      const holder = Array.from(main.querySelectorAll('*')).filter((el) => el.textContent === main.textContent).at(-1) ?? main
      const doc = document.documentElement
      return { doc: doc.scrollWidth - doc.clientWidth, main: main.scrollWidth - main.clientWidth, text: holder.scrollWidth - holder.clientWidth }
    })
    expectThat(
      id,
      overflow.doc <= 0 && overflow.main <= 0 && overflow.text <= 0,
      `${tag} 뷰어 가로 넘침 없음: 문서 scrollWidth−clientWidth ${overflow.doc}px, 가사 영역 ${overflow.main}px, 가사 글 ${overflow.text}px`,
    )
    await shot(page, 'P02-6-paste-viewer.png')

    const rawAfterSave = s.raw
    await page.reload()
    await page.waitForFunction(
      (hash) => location.hash === hash && document.querySelector('main[aria-label="가사"]') !== null && document.querySelector('form') === null,
      songHash(song.id),
    )
    s = await readScreen(page)
    expectThat(
      id,
      s.viewer?.text === value && s.headerH1 === PASTE_SONG.title && s.raw === rawAfterSave && s.writes.length === 0,
      `${tag} 새로고침 → 같은 뷰어 ${s.hash}, 가사 칸 값과 ${diffText(s.viewer?.text ?? '', value)}, 저장값 문자열 그대로=${s.raw === rawAfterSave}, 쓰기 ${s.writes.length}회`,
    )
  } finally {
    // 같은 브라우저의 컨텍스트끼리 클립보드를 함께 쓰므로(위 설명) 뒤 사례에 이 글을 남기지 않는다. 권한이 없으면 실패해도 그대로 둔다
    await page.evaluate(() => navigator.clipboard.writeText('')).catch(() => {})
  }
}

/** 저장을 연속으로 제출한다: 저장 버튼 더블클릭 / 같은 자리 빠른 두 번 탭 / 제목 입력에서 Enter 3회 */
async function rapidSubmit(page, key) {
  if (key === 'enter') {
    await field(page, 'title').focus()
    await page.keyboard.press('Enter')
    await page.keyboard.press('Enter')
    await page.keyboard.press('Enter')
  } else {
    await doubleActivate(page, button(page, T.save), key)
  }
}

/** 요소 가운데를 빠르게 두 번 누른다: 'dblclick'은 마우스 더블클릭, 'tap'은 같은 자리 터치 두 번 */
async function doubleActivate(page, locator, kind) {
  if (kind === 'dblclick') {
    await locator.dblclick()
    return
  }
  const box = await locator.boundingBox()
  const x = box.x + box.width / 2
  const y = box.y + box.height / 2
  await page.touchscreen.tap(x, y)
  await page.touchscreen.tap(x, y)
}
/**
 * 두 번째 click까지 문서에 전달되기를 기다린 뒤(최대 2초) 300ms를 더 지켜본다.
 * 300ms는 판정을 기다리는 시간이 아니라 '두 번째 입력이 아무 일도 일으키지 않음'(대화상자·이동·쓰기 없음)을 보는 관찰 창이다.
 * 일어나지 않아야 할 일은 조건으로 기다릴 수 없어 짧게 지켜본다.
 * 돌려주는 값: 기다리던 수만큼 click이 기록됐는지(전달되지 않았으면 false). 판정은 secondClickDelivered로 detail까지 본다
 */
async function settleClicks(page, count = 2) {
  const arrived = await page.waitForFunction((n) => window.__p2.clicks.length >= n, count, { timeout: 2000 }).then(
    () => true,
    () => false,
  )
  await sleep(300)
  return arrived
}
/**
 * 연속 제출 뒤 판정 전에 둘 대기. 포인터(더블클릭·두 번 탭)는 두 번째 click을 기다린 뒤 관찰 창을 둔다(settleClicks).
 * Enter 연타는 세 번의 keydown이 page.keyboard.press가 끝날 때 이미 전달돼 있으므로(keys 기록) 관찰 창(300ms)만 둔다
 */
async function settleRapid(page, key) {
  if (key === 'enter') await sleep(300)
  else await settleClicks(page)
}
/**
 * '빗나간 첫 탭 → 버튼 고쳐 누르기'의 판정. 첫 탭이 버튼·링크 밖에 떨어졌고(missAt.control null) 두 번째 click이 그 버튼에
 * 연속 click(event.detail 2 이상)으로 전달됐을 때만 판정한다. 그렇지 않으면 시험 조건이 성립하지 않은 것이므로 통과가 아니라
 * 미검증으로 남긴다(expectRapid와 같은 규칙: 조건이 거짓이면 그대로 실패)
 */
function expectMissedTap(id, where, missAt, s, target, cond, text) {
  const second = s.clicks[1] ?? null
  const sequenced = s.clicks.length >= 2 && second.detail >= 2 && second.name === target
  const full = `[${where}] 첫 탭 ${missAt.desc} → '${target}' 고쳐 누름 → ${text}, click 순서 ${describeClicks(s)}`
  if (cond && missAt.control !== null) {
    blocked(id, `${full} → 첫 탭이 버튼·링크('${missAt.control}')에 떨어져 빗나간 탭을 시험하지 못함(미검증)`)
    return false
  }
  if (cond && !sequenced) {
    blocked(id, `${full} → 고쳐 누른 탭이 '${target}'에 연속 click(detail 2 이상)으로 전달되지 않아 시험하지 못함(미검증)`)
    return false
  }
  return expectThat(id, cond, full)
}

// ───────────────────────── P03 검증·이탈 ─────────────────────────

async function scenarioP03(origin) {
  const id = 'P03'
  const target = LEGACY_SONGS[0]

  // 1. 필수값 검사와 유효 입력(일본어·이모지)
  monitor.phase = 'P03-validate'
  await guard(
    id,
    () =>
      withPage(origin, { songsRaw: LEGACY_SONGS_RAW }, async (page) => {
        await page.goto(`${origin}/`)
        await waitList(page)
        await openNewFromList(page)
        const baseRaw = (await readScreen(page)).raw
        await resetCounters(page)
        const cases = [
          { label: '제목만 비움', title: '', lyrics: '가사 한 줄', errors: ['title'], focus: 'title' },
          { label: '가사만 공백', title: '제목 있음', lyrics: '   \n\t  \n', errors: ['lyrics'], focus: 'lyrics' },
          { label: '둘 다 비움', title: '', lyrics: '', errors: ['title', 'lyrics'], focus: 'title' },
          {
            label: '보이지 않는 문자만(제목 U+200B·U+3164, 가사 U+3164·U+200B)',
            title: '\u{200B}\u{3164}',
            lyrics: '\u{3164}\n\u{200B}',
            errors: ['title', 'lyrics'],
            focus: 'title',
          },
          { label: '가사만 보이지 않는 문자(U+200B)', title: '제목 있음', lyrics: '\u{200B}', errors: ['lyrics'], focus: 'lyrics' },
        ]
        for (const c of cases) {
          await fillForm(page, { title: c.title, artist: '', tj: '', ky: '', lyrics: c.lyrics })
          const want = { title: c.errors.includes('title'), lyrics: c.errors.includes('lyrics') }
          // 제출 전에 포커스를 빼 둔다. 제출 뒤 첫 오류 필드에 포커스가 있으면 이번 제출의 결과다
          // (앞 단계가 남긴 오류 표시·포커스가 이미 기대와 같아도 제출 없이 통과하지 않게 한다)
          await page.evaluate(() => document.activeElement?.blur())
          await button(page, T.save).click()
          // 고정 시간을 기다리지 않고, 필드별 aria-invalid와 첫 오류 필드 포커스가 기대대로 될 때까지 조건 대기한다(시간 초과는 실패)
          const settled = await waitFor(
            page,
            ({ want: w, focus, labels }) => {
              const control = (text) => Array.from(document.querySelectorAll('label')).find((l) => l.textContent.replace(/\s+/g, ' ').trim() === text)?.control ?? null
              const title = control(labels.title)
              const lyrics = control(labels.lyrics)
              if (!title || !lyrics) return false
              const invalid = (el) => el.getAttribute('aria-invalid') === 'true'
              return invalid(title) === w.title && invalid(lyrics) === w.lyrics && document.activeElement === (focus === 'title' ? title : lyrics)
            },
            { want, focus: c.focus, labels: { title: LABELS.title, lyrics: LABELS.lyrics } },
            LIST_WAIT_MS,
          ).then(
            () => true,
            () => false,
          )
          const s = await readScreen(page)
          const fieldOk = (key, message) =>
            want[key]
              ? s.fields[key].invalid === 'true' && s.fields[key].describedBy === message
              : s.fields[key].invalid !== 'true' && !s.text.includes(message)
          const ok =
            fieldOk('title', T.titleError) &&
            fieldOk('lyrics', T.lyricsError) &&
            s.fields[c.focus].focused &&
            s.hash === '#/new' &&
            s.form &&
            songTouches(s).length === 0 &&
            s.raw === baseRaw &&
            s.fields.title.value === c.title &&
            s.fields.lyrics.value === c.lyrics
          expectThat(
            id,
            settled && ok,
            `${c.label} → 제목 aria-invalid ${s.fields.title.invalid}·설명 ${fmt(s.fields.title.describedBy)}, 가사 aria-invalid ${s.fields.lyrics.invalid}·설명 ${fmt(s.fields.lyrics.describedBy)}, ` +
              `포커스 ${describeActive(s.active)}, 주소 ${s.hash}, 입력값 그대로=${s.fields.title.value === c.title && s.fields.lyrics.value === c.lyrics}, ${describeWrites(s)}, 원문 그대로=${s.raw === baseRaw}${waitNote(settled)}`,
          )
          if (c.errors.length === 2 && c.title === '') await shot(page, 'P03-1-required-errors.png')
        }
        // 오류를 고친 뒤 일본어·이모지 입력 저장
        await fillForm(page, { title: EMOJI_SONG.title, lyrics: EMOJI_SONG.lyrics })
        await resetCounters(page)
        await button(page, T.save).click()
        await waitFor(page, () => location.hash.startsWith('#/song/') && document.querySelector('main[aria-label="가사"]') !== null)
        const s = await readScreen(page)
        const added = songsOf(s.raw).filter((x) => !LEGACY_SONGS.some((l) => l.id === x.id))
        expectThat(
          id,
          added.length === 1 &&
            added[0].title === EMOJI_SONG.title &&
            added[0].lyrics === EMOJI_SONG.lyrics &&
            s.viewer?.text === EMOJI_SONG.lyrics &&
            s.headerH1 === EMOJI_SONG.title &&
            okSets(s).length === 1,
          `일본어·이모지 유효 입력 → 저장 ${added.length}건(제목 ${fmt(added[0]?.title)}, 가사 원문과 같음=${added[0]?.lyrics === EMOJI_SONG.lyrics}), 뷰어 ${s.hash}, ${describeWrites(s)}`,
        )
      }),
    '필수값',
  )

  // 1-2. 작은 화면(320x568·360x640)에서 제목만 채우고 저장 → 가사 오류 문구가 고정 헤더 아래·화면 안에 보임(R4-1).
  //      가사 칸(최소 288px)은 위쪽만 보여도 포커스로는 스크롤되지 않아, 칸 아래의 오류 문구가 화면 밖에 남으면 이유를 읽지 못한다.
  //      휴대폰처럼 제목을 입력하던 상태(제목 포커스)에서 헤더 '저장'을 탭한다. 실제 화면 키보드가 화면을 가리는 경우는 실기기 항목이다
  monitor.phase = 'P03-error-in-view'
  for (const viewport of [
    { width: 320, height: 568 },
    { width: 360, height: 640 },
  ]) {
    const size = `${viewport.width}x${viewport.height}`
    await guard(
      id,
      () =>
        withPage(origin, { songsRaw: LEGACY_SONGS_RAW, viewport }, async (page) => {
          await page.goto(`${origin}/`)
          await waitList(page)
          await openNewFromList(page)
          await fillForm(page, { title: '제목만 있음' })
          await field(page, 'title').focus()
          const baseRaw = (await readScreen(page)).raw
          await resetCounters(page)
          await button(page, T.save).tap()
          // 가사 칸이 오류 표시·포커스가 될 때까지, 이어서 스크롤이 멈출 때까지 조건 대기한다
          const shown = await waitFor(
            page,
            () => document.activeElement?.tagName === 'TEXTAREA' && document.activeElement.getAttribute('aria-invalid') === 'true',
            undefined,
            LIST_WAIT_MS,
          ).then(
            () => true,
            () => false,
          )
          const still = await waitScrollSettled(page)
          const m = await errorPlacement(page, LABELS.lyrics)
          const s = await readScreen(page)
          expectThat(
            id,
            shown && still && placementVisible(m) && m.text === T.lyricsError && m.focused && songTouches(s).length === 0 && s.raw === baseRaw && s.hash === '#/new',
            `${size} 제목만 채우고 '${T.save}' 탭 → 가사 칸 오류·포커스 ${shown}, ${placementText(m)} → 헤더 아래·화면 안=${placementVisible(m)}, ` +
              `${describeWrites(s)}, 주소 ${s.hash}${still ? '' : ' [스크롤이 멈추지 않음]'}${waitNote(shown)}`,
          )
          await shot(page, `P03-3-lyrics-error-${size}.png`)
        }),
      `오류 위치 ${size}`,
    )
  }

  // 1-3. 첫 오류 필드 보이기(NF-1): 제출하면 첫 오류 필드로 포커스가 가고, 그 필드의 레이블·입력 위치(가사 칸은 첫 줄과 커서 줄)·
  //      오류 문구가 고정 헤더 아래 보이는 영역에 있어야 사용자가 무엇을 고칠지 알고 바로 입력한다. 세로가 좁은 화면(가로 568x320,
  //      글자 200% = html 32px 320x568, 확대 200% 근사 = CSS 뷰포트 160x284·180x320)에서는 가사 칸 아래 오류 문구에만 맞춰 스크롤해
  //      레이블과 커서 줄이 헤더 밑으로 들어갔다(R4-1 수정이 다루지 못한 경우).
  //      - L1: 제목만 입력(제목 칸 포커스) → 헤더 '저장' 탭 → 가사 레이블·첫 줄·커서 줄·오류 문구 보임, '가' 입력 → 그 글자(커서 줄) 보임
  //      - L3: 가사에 빈 줄 40개, 커서 맨 앞 → 레이블·커서 줄 보임('가' 입력 뒤도). 칸 아래 오류 문구는 한 화면에 함께 들어가지
  //        않으므로 보이지 않아도 된다
  //      - L2: 빈 줄 40개, 커서 맨 끝 → 커서 줄·오류 문구 보임('가' 입력 뒤도). 레이블은 화면 위로 나가도 된다(퇴행 방지. e5c8f2f도 통과)
  //      - B: 둘 다 비움 → 제목 칸 포커스, '곡 제목' 레이블·칸·오류 문구 보임(퇴행 방지. e5c8f2f도 통과)
  //      화면 키보드가 보이는 높이를 줄이는 경우는 실기기 항목이다(여기서는 visualViewport가 화면 전체다)
  monitor.phase = 'P03-field-in-view'
  const fieldViewConditions = [
    { slug: 'land-568x320', label: '가로 568x320', viewport: { width: 568, height: 320 }, font: null },
    { slug: 'font200-320x568', label: '글자 200%(html 32px) 320x568', viewport: { width: 320, height: 568 }, font: 32 },
    { slug: 'zoom200-160x284', label: '확대 200% 근사(CSS 뷰포트 160x284)', viewport: { width: 160, height: 284 }, font: null },
    { slug: 'zoom200-180x320', label: '확대 200% 근사(CSS 뷰포트 180x320)', viewport: { width: 180, height: 320 }, font: null },
  ]
  const fieldViewScenarios = [
    {
      key: 'L1',
      label: '제목만 입력·제목 칸 포커스',
      field: 'lyrics',
      need: ['label', 'firstLine', 'caret', 'error'],
      typed: true,
      shot: true,
      async prepare(page) {
        await field(page, 'title').fill('제목만 있음')
        await field(page, 'title').focus()
      },
    },
    {
      key: 'L3',
      label: '가사 빈 줄 40개·커서 맨 앞',
      field: 'lyrics',
      need: ['label', 'caret'],
      typed: true,
      shot: true,
      async prepare(page) {
        await field(page, 'title').fill('제목')
        await field(page, 'lyrics').fill('\n'.repeat(40))
        await field(page, 'lyrics').evaluate((el) => el.setSelectionRange(0, 0))
      },
    },
    {
      key: 'L2',
      label: '가사 빈 줄 40개·커서 맨 끝(퇴행 방지)',
      field: 'lyrics',
      need: ['caret', 'error'],
      typed: true,
      shot: false,
      async prepare(page) {
        await field(page, 'title').fill('제목')
        await field(page, 'lyrics').fill('\n'.repeat(40))
      },
    },
    {
      key: 'B',
      label: '둘 다 비움(퇴행 방지)',
      field: 'title',
      need: ['label', 'control', 'error'],
      typed: false,
      shot: false,
      async prepare() {},
    },
  ]
  for (const cond of fieldViewConditions) {
    for (const sc of fieldViewScenarios) {
      await guard(
        id,
        async () => {
          const context = await openContext(origin, { songsRaw: LEGACY_SONGS_RAW, viewport: cond.viewport })
          try {
            if (cond.font) await context.addInitScript(rootFontSizeInit(cond.font))
            const page = await context.newPage()
            await page.goto(`${origin}/`)
            await waitList(page)
            await openNewFromList(page)
            const fontOk = await waitFor(page, (px) => getComputedStyle(document.documentElement).fontSize === `${px}px`, cond.font ?? 16, LIST_WAIT_MS).then(
              () => true,
              () => false,
            )
            await sc.prepare(page)
            const baseRaw = (await readScreen(page)).raw
            await resetCounters(page)
            await button(page, T.save).tap()
            const message = sc.field === 'title' ? T.titleError : T.lyricsError
            const arg = { labelText: LABELS[sc.field], message, typed: '가' }
            // 첫 오류 필드가 포커스·오류 표시가 될 때까지, 이어서 스크롤이 멈출 때까지 조건 대기한 뒤 잰다
            const shown = await waitFor(page, fieldErrorShown, arg, LIST_WAIT_MS).then(
              () => true,
              () => false,
            )
            const still = await waitScrollSettled(page)
            const v = await fieldView(page, sc.field, message)
            if (sc.shot) await shot(page, `P03-4-${sc.key}-${cond.slug}.png`)
            let typed = null
            if (sc.typed) {
              // 한 글자 입력: 값이 유효해져 오류 문구가 사라질 때까지, 이어서 스크롤이 멈출 때까지 조건 대기한 뒤 커서 줄을 잰다
              await page.keyboard.type(arg.typed)
              const cleared = await waitFor(page, fieldErrorCleared, arg, LIST_WAIT_MS).then(
                () => true,
                () => false,
              )
              const typedStill = await waitScrollSettled(page)
              typed = { cleared, still: typedStill, view: await fieldView(page, sc.field, message) }
            }
            const s = await readScreen(page)
            const needOk = sc.need.every((part) => fieldPartVisible(v, part))
            const typedOk =
              typed === null || (typed.cleared && typed.still && typed.view.value.includes(arg.typed) && fieldPartVisible(typed.view, 'caret'))
            const parts = v.tag === 'textarea' ? ['label', 'firstLine', 'caret', 'error'] : ['label', 'control', 'error']
            const ok = fontOk && shown && still && v.focused && v.invalid && needOk && typedOk && songTouches(s).length === 0 && s.raw === baseRaw && s.hash === '#/new'
            const text =
              `${cond.label} ${sc.key}(${sc.label}) → '${T.save}' 탭 → '${LABELS[sc.field]}' 칸 포커스 ${v.focused}·오류 표시 ${v.invalid}, ` +
                `보이는 영역 y ${v.viewTop}~${v.viewBottom}(scrollY ${v.scrollY}): ${parts.map((part) => fieldPartText(v, part)).join(', ')}` +
                `${v.tag === 'textarea' ? `(커서 위치 ${v.caretPos})` : ''} → ${sc.need.map((part) => FIELD_PART_NAMES[part]).join('·')} 모두 보임=${needOk}` +
                (typed
                  ? `; '${arg.typed}' 입력 → 오류 문구 사라짐 ${typed.cleared}, ${fieldPartText(typed.view, 'caret')}(scrollY ${typed.view.scrollY}) 보임=${fieldPartVisible(typed.view, 'caret')}`
                  : '') +
                `, ${describeWrites(s)}, 주소 ${s.hash}${fontOk ? '' : ' [글자 크기가 적용되지 않음]'}${still && (typed === null || typed.still) ? '' : ' [스크롤이 멈추지 않음]'}${waitNote(shown)}`
            // 커서 줄의 두 측정(줄 상자·거울 글자 상자, fieldView)이 어긋나면 측정을 믿을 수 없어 통과로 세지 않는다
            if (ok && !(v.caretAgree && (typed === null || typed.view.caretAgree))) {
              blocked(id, `${text} → 커서 줄 줄 상자와 거울 글자 상자가 어긋나 측정을 믿을 수 없음(미검증)`)
            } else expectThat(id, ok, text)
          } finally {
            await context.close().catch(() => {})
          }
        },
        `오류 필드 보이기 ${cond.slug} ${sc.key}`,
      )
    }
  }

  // 1-4. 커서 줄이 헤더 밑·화면 밖에 있을 때의 제출(W3-N1·W1-NF1). 1-3은 제출 직전에 화면이 커서 근처에 있는 경우만 봤다.
  //      여기서는 제출 직전 상태를 바꾼다.
  //      - s1-tap: 가사 빈 줄 40개의 21번째 줄을 탭해 커서를 두고, 문서를 밀어 그 줄 아래끝을 헤더 아래끝 2px 위에 둔다(커서 줄이
  //        헤더에 가려짐). 브라우저의 포커스·커서 스크롤은 고정 헤더를 모르므로 앱이 직접 재서 내려야 보인다
  //      - s1-arrow: 빈 줄 40개(커서 끝)에서 위 화살표 20번. 브라우저가 커서 줄을 화면 맨 위(헤더 밑)로 올려 둔 상태다
  //      - s2-L3top·s2-L2top: 빈 줄 40개, 커서 맨 앞·맨 끝으로 두고 window.scrollTo(0, 0)으로 폼 맨 위에서 제출한다. 브라우저 포커스
  //        스크롤에 기대는 구현(85103ca)도 통과하지만, 포커스 스크롤을 끈(focus({ preventScroll: true })) 채 스스로 내리지 못하는
  //        구현은 떨어진다
  //      - s3: 가사 = NBSP(U+00A0) 1200개 + 줄바꿈 10개(커서 끝). 긴 줄이 화면 폭에서 여러 줄로 접혀, 줄바꿈 수로 어림한 자리보다
  //        커서 줄이 훨씬 아래다
  //      - s4-labelfit(X2-N2): 빈 줄 40개, 커서를 11번째 줄(320x568)·21번째 줄(390x844)에 두고 레이블을 헤더 밑(y 30·20)에 가린다.
  //        레이블~커서 줄이 한 화면에 들어가므로 저장 뒤 레이블 위끝이 헤더 아래끝 + 8px에 와야 한다. 지킬 범위 위끝을 늘 커서 줄
  //        위끝으로 잡는 구현은 커서 줄이 이미 보여 움직이지 않고 레이블이 가려진 채 남는다
  //      - s5-still(X2-N2): 빈 줄 3개·커서 끝, 레이블·커서 줄·(제출 뒤 나타날) 문구가 이미 한 화면 안(390x844 폼 맨 위, 320x568은
  //        문서 끝까지 내림). 저장 전후 scrollY·보이는 영역 위치가 같고 앱 스크롤 호출이 0이어야 한다. 늘 위끝에 맞추는 구현은
  //        스크롤을 부른다(390x844는 문서 스크롤 범위가 0이라 위치는 그대로지만 호출이 남는다)
  //      판정: 가사 칸 포커스·오류 표시, 커서 줄(줄 상자, fieldView)이 보이는 영역 안(0.5px 허용), 레이블·오류 문구는 앱 배치 규칙
  //      (fieldView의 rule: 헤더 아래 8px부터 한 화면에 들어가면 보임. 경계도 규칙대로)대로 보임('보임'), 앱이 스크롤을 불렀으면 지킬
  //      범위의 위끝 또는 아래끝이 한 화면 끝에 ±1px로 맞음('정렬', alignCheck. 브라우저 포커스 스크롤만 일어나고 앱이 스크롤하지
  //      않았으면 '보임'만 판정), '가' 입력 뒤에도 커서 줄 보임, 곡 키 쓰기 0회·저장 원문 그대로·주소 #/new. 앱 스크롤 호출은
  //      SCROLL_CALLS_INIT이 기록한다. 제출 직전 상태(전제)가 다르거나 커서 줄의 두 측정(줄 상자·거울 글자 상자)이 어긋나거나 스크롤
  //      호출 기록이 없으면 결과가 맞아도 미검증이다(결과가 틀리면 그대로 실패). 전제: s1은 커서가 21번째 줄 처음이고 그 줄 상자가
  //      헤더에 다 가려짐(아래끝 ≤ 보이는 영역 위끝 + 0.5, 아래끝 > 0), s2는 scrollY 0, s3은 커서 줄이 첫 줄에서 (줄바꿈 수 + 2)줄
  //      이상 아래, s4는 레이블이 헤더에 다 가려지고 레이블~커서 줄이 room에 들며 커서 줄은 보임, s5는 레이블 위끝·커서 줄·문구 자리가
  //      한 화면(헤더 아래 8px ~ 보이는 영역 아래끝) 안(문구 자리는 제출 뒤 나타난 문구를 제출 직전 스크롤로 환산해 본다).
  //      s4의 '헤더 아래 8px에 옴'과 s5의 '움직이지 않음'은 전제가 있어야 맞는 기대라 전제가 맞을 때만 센다(전제가 틀리면 맞는 앱도
  //      어기므로 그 판정을 빼고 나머지로 미검증·실패를 가른다)
  monitor.phase = 'P03-caret-line'
  const caretConditions = {
    ...Object.fromEntries(fieldViewConditions.map((c) => [c.slug, c])),
    '320x568': { slug: '320x568', label: '320x568', viewport: { width: 320, height: 568 }, font: null },
    '390x844': { slug: '390x844', label: '390x844', viewport: { width: 390, height: 844 }, font: null },
    // 데스크톱(마우스, 터치 없음): z4-zoom-room
    '1280x800': {
      slug: '1280x800',
      label: '데스크톱 1280x800',
      viewport: { width: 1280, height: 800 },
      device: { isMobile: false, hasTouch: false },
      font: null,
    },
  }
  const BLANK40 = '\n'.repeat(40)
  const NBSP_NEWLINES = 10
  const fillBlank40 = async (page) => {
    await field(page, 'title').fill('제목')
    await field(page, 'lyrics').fill(BLANK40)
  }
  /** 레이블 위끝을 화면 좌표 y에 두도록 문서를 스크롤한다(멈출 때까지 기다린 뒤 재서 민다) */
  const placeLabelAt = async (page, y) => {
    await waitViewSettled(page)
    const v = await fieldView(page, 'lyrics', T.lyricsError)
    await page.evaluate((dy) => window.scrollBy(0, dy), Math.round(v.label.top - y))
  }
  // 제출 직전 상태(v0)가 그 사례의 전제인지와 그 설명. env는 사례 준비 값, v는 제출 뒤에 잰 값(제출 뒤에만 알 수 있는 것을 볼 때)
  const underHeader = (v0) => ({
    ok: v0.focused && v0.caretCollapsed && v0.caretLine === 21 && v0.caretPos === 20 && v0.caret.bottom <= v0.viewTop + 0.5 && v0.caret.bottom > 0,
    text: `커서 ${v0.caretLine}번째 줄(위치 ${v0.caretPos}) 줄 상자 ${v0.caret.top}~${v0.caret.bottom}, 보이는 영역 위끝 ${v0.viewTop}(scrollY ${v0.scrollY})`,
  })
  const atTop = (want) => (v0) => ({
    ok: v0.scrollY === 0 && v0.caretCollapsed && v0.caretPos === want,
    text: `scrollY ${v0.scrollY}, 커서 위치 ${v0.caretPos}, ${fieldPartText(v0, 'caret')}`,
  })
  const wrapped = (v0) => {
    const rows = Math.round((v0.caret.top - v0.firstLine.top) / (v0.caret.bottom - v0.caret.top))
    return {
      ok: v0.caretCollapsed && rows >= NBSP_NEWLINES + 2,
      text: `커서 줄이 첫 줄에서 ${rows}줄 아래(줄바꿈 ${NBSP_NEWLINES}개 → 긴 줄이 ${rows - NBSP_NEWLINES + 1}줄로 접힘), ${fieldPartText(v0, 'caret')}(scrollY ${v0.scrollY})`,
    }
  }
  const labelHidden = (v0, env) => {
    const hidden = v0.label.bottom <= v0.viewTop + 0.5
    return {
      ok: v0.caretCollapsed && v0.caretPos === env.at && hidden && v0.rule.labelFits && fieldPartVisible(v0, 'caret'),
      text:
        `커서 ${v0.caretLine}번째 줄(위치 ${v0.caretPos}), 레이블 ${r1(v0.label.top)}~${r1(v0.label.bottom)}(헤더 아래끝 ${v0.viewTop}에 다 가려짐 ${hidden}), ` +
        `${fieldPartText(v0, 'caret')}, 레이블~커서 줄 ${v0.rule.labelSpan} ≤ room ${v0.rule.room} ${v0.rule.labelFits}(scrollY ${v0.scrollY})`,
    }
  }
  const allInView = (v0, env, v) => {
    // 문구는 제출 뒤에 생긴다. 문구가 생겨도 위쪽 배치는 그대로이므로 제출 뒤 문구 자리를 제출 전후 문서 스크롤 차이만큼 되돌려 본다
    const shift = v.scrollY - v0.scrollY
    const error = v.error ? { top: v.error.top + shift, bottom: v.error.bottom + shift } : null
    const top = v0.viewTop + REVEAL_GAP
    const ok = v0.caretCollapsed && v0.label.top >= top - 0.5 && v0.caret.bottom <= v0.viewBottom + 0.5 && error !== null && error.bottom <= v0.viewBottom + 0.5
    return {
      ok,
      text:
        `한 화면 ${r1(top)}~${v0.viewBottom}(scrollY ${v0.scrollY}): 레이블 위끝 ${r1(v0.label.top)}, ${fieldPartText(v0, 'caret')}, ` +
        `문구 자리 ${error ? `${r1(error.top)}~${r1(error.bottom)}` : '없음'}(제출 뒤 문구를 제출 직전 스크롤로 환산) → 셋 다 한 화면 안 ${ok}`,
    }
  }
  // 사례별 추가 판정(판정 = 다른 판정과 함께 ok에 들어간다)
  const labelAtGap = (v) => {
    const d = v.label.top - (v.viewTop + REVEAL_GAP)
    return { ok: Math.abs(d) <= 1, text: `레이블 위끝 ${r1(v.label.top)} ↔ 헤더 아래끝 ${v.viewTop} + ${REVEAL_GAP}(차 ${r1(d)}px) → 헤더 아래 8px에 옴=${Math.abs(d) <= 1}` }
  }
  const unchanged = (v, v0, calls) => {
    const same =
      v.scrollY === v0.scrollY && Math.abs((v.vv?.top ?? 0) - (v0.vv?.top ?? 0)) < 0.5 && Math.abs((v.vv?.left ?? 0) - (v0.vv?.left ?? 0)) < 0.5
    return {
      ok: same && calls.length === 0,
      text: `저장 전후 scrollY ${v0.scrollY}→${v.scrollY}, 보이는 영역 위끝 ${r1(v0.vv?.top)}→${r1(v.vv?.top)}·왼끝 ${r1(v0.vv?.left)}→${r1(v.vv?.left)}, 앱 스크롤 호출 ${calls.length}회 → 움직이지 않음=${same && calls.length === 0}`,
    }
  }
  const caretScenarios = [
    {
      key: 's1-tap',
      label: '빈 줄 40개의 21번째 줄을 탭해 커서를 두고 그 줄을 헤더 밑으로 밂',
      conds: ['320x568', 'land-568x320', 'font200-320x568', 'zoom200-160x284'],
      shot: 'typed',
      pre: underHeader,
      async prepare(page) {
        await fillBlank40(page)
        if (!(await tapLyricsLine(page, 21))) return
        // 커서 줄 아래끝이 헤더 아래끝 2px 위에 오게 문서를 민다
        const v = await fieldView(page, 'lyrics', T.lyricsError)
        await page.evaluate((dy) => window.scrollBy(0, dy), Math.round(v.caret.bottom - (v.viewTop - 2)))
      },
    },
    {
      key: 's1-arrow',
      label: '빈 줄 40개(커서 끝)에서 위 화살표 20번',
      conds: ['320x568', 'land-568x320'],
      shot: 'typed',
      pre: underHeader,
      async prepare(page) {
        await fillBlank40(page)
        for (let i = 0; i < 20; i += 1) await page.keyboard.press('ArrowUp')
      },
    },
    {
      key: 's2-L3top',
      label: '빈 줄 40개·커서 맨 앞, 폼 맨 위(scrollTo(0, 0))',
      conds: ['land-568x320', 'zoom200-160x284', 'font200-320x568', '390x844'],
      shot: 'saved',
      pre: atTop(0),
      async prepare(page) {
        await fillBlank40(page)
        await field(page, 'lyrics').evaluate((el) => el.setSelectionRange(0, 0))
        await page.evaluate(() => window.scrollTo(0, 0))
      },
    },
    {
      key: 's2-L2top',
      label: '빈 줄 40개·커서 맨 끝, 폼 맨 위(scrollTo(0, 0))',
      conds: ['land-568x320', 'zoom200-160x284', 'font200-320x568', '390x844'],
      shot: 'saved',
      pre: atTop(BLANK40.length),
      async prepare(page) {
        await fillBlank40(page)
        await page.evaluate(() => window.scrollTo(0, 0))
      },
    },
    {
      key: 's3',
      label: `NBSP 1200개 + 줄바꿈 ${NBSP_NEWLINES}개·커서 끝`,
      conds: ['320x568', 'land-568x320'],
      shot: 'saved',
      pre: wrapped,
      async prepare(page) {
        await field(page, 'title').fill('제목')
        await field(page, 'lyrics').fill(`${'\u00a0'.repeat(1200)}${'\n'.repeat(NBSP_NEWLINES)}`)
      },
    },
    {
      key: 's4-labelfit',
      label: '빈 줄 40개, 레이블이 헤더 밑에 가려 있고 레이블~커서 줄이 한 화면에 들어감',
      conds: ['320x568', '390x844'],
      shot: 'saved',
      pre: labelHidden,
      check: labelAtGap,
      checkNeedsPremise: true,
      async prepare(page, env, cond) {
        // 커서 위치(줄바꿈 수)와 레이블을 둘 화면 좌표 y. 레이블~커서 줄이 room보다 넉넉히 작다(320x568 약 330 ≤ 503, 390x844 약 590 ≤ 779)
        const place = { '320x568': { at: 10, labelY: 30 }, '390x844': { at: 20, labelY: 20 } }[cond.slug]
        env.at = place.at
        await fillBlank40(page)
        await field(page, 'lyrics').evaluate((el, n) => el.setSelectionRange(n, n), place.at)
        await placeLabelAt(page, place.labelY)
      },
    },
    {
      key: 's5-still',
      label: '빈 줄 3개·커서 끝, 레이블·커서 줄·문구가 이미 한 화면 안',
      conds: ['390x844', '320x568'],
      shot: 'saved',
      needs: () => ['label', 'caret', 'error'],
      pre: allInView,
      check: unchanged,
      checkNeedsPremise: true,
      async prepare(page, env, cond) {
        await field(page, 'title').fill('제목')
        await field(page, 'lyrics').fill('\n\n\n')
        // 320x568은 폼 맨 위에서는 문구 자리(약 669~688)가 화면 아래로 나가므로 문서 끝까지 내린다(실측 scrollY 141: 레이블 위끝
        // 236, 커서 줄 354~380, 문구 자리 528~547로 셋 다 한 화면 안). 레이블을 특정 y에 두려 해도 문서 끝에 막혀 같은 자리가 된다
        await page.evaluate((toEnd) => window.scrollTo(0, toEnd ? document.documentElement.scrollHeight : 0), cond.slug === '320x568')
      },
    },
  ]

  // 1-5. 보이는 영역이 layout viewport와 다르거나 포커스·칸 크기·글자 크기가 보통과 다른 제출(X1-N1·X4-NF1·X4-NF2·X4-NF4·Y1·Y2·Y3).
  //      1-4와 같은 판정에 사례별 조건을 더한다. 확대는 CDP Emulation.setPageScaleFactor(손가락 확대와 같은 page scale)로, 보이는 영역은
  //      visualViewport(위끝 offsetTop·왼끝 offsetLeft·높이 height)로 잰다. 보이는 영역 밖으로 나간 고정 헤더는 한 화면 위끝 계산에서
  //      빠진다(fieldView viewTop). '포커스 유지 흉내'는 칸에 focus({ preventScroll: true })로 포커스를 둔 채 '저장' 버튼 요소의 click()을
  //      부르는 것이다(버튼을 눌러도 포커스가 버튼으로 옮겨 가지 않는 브라우저의 근사, clickSaveKeepingFocus). 실제 손가락·마우스 입력이 아니다.
  //      - z1-zoom: 390x844 확대 2배, 빈 가사(문서 스크롤 범위 0). 제목 칸에서 Enter, 또는 보이는 영역을 오른쪽으로 옮겨(마우스 휠)
  //        '저장'을 탭(CDP 터치 좌표는 보이는 영역 왼쪽 위 기준 CSS px). 문서가 움직일 수 없어 앱이 보이는 영역 자체를 옮겨야
  //        레이블·커서 줄·문구가 보인다(문구는 칸 아래라 제출 전에는 보이는 영역 밖)
  //      - z2-zoom-keep: 390x844 확대 2배, 빈 줄 40개·커서 맨 끝, 폼 맨 위, 포커스 유지 흉내. 문서를 끝까지 내려도 커서 줄이 보이는
  //        영역 아래라 보이는 영역도 옮겨야 한다
  //      - z3-zoom-top(Y3): 390x844·320x568 확대 2배, 빈 줄 40개·커서 3(4번째 줄), 폼 맨 위에서 마우스 휠(아래로 450)로 보이는 영역(남는
  //        몫은 문서)을 내려 레이블을 보이는 영역 위로 내보낸 뒤 포커스 유지 흉내. 레이블~커서 줄이 판단 기준 한 화면에 들어가므로 앱은
  //        문서와 보이는 영역을 위로 옮겨 레이블 위끝을 한 화면 위끝에 맞춰야 한다. 레이블이 보이는 영역 밖이라 '이미 보임'(움직이지
  //        않음)에 걸리지 않는다. 390x844는 보이는 영역 단계에서 위끝을 커서 줄로 잡는 구현(Y14)과 보이는 영역 위끝을 헤더 아래끝으로만
  //        잡는 구현(Y20)이, 320x568은 Y20이 레이블을 가린 채 남긴다
  //      - z4-zoom-room(Y1): 390x844 확대 2.2배·데스크톱 1280x800(마우스, 터치 없음) 확대 2배, 제목만 쓰고 빈 가사, 폼 맨 위(헤더가
  //        보임), 포커스 유지 흉내. 레이블~문구가 지금 한 화면(헤더 아래)보다 크고 판단 기준 한 화면(보이는 영역을 헤더 아래로 옮겼을 때)
  //        이하라 첫 저장에 레이블·커서 줄·문구가 다 보여야 한다. 지금 한 화면으로 판단하면 문구를 버린다
  //      - z5-zoom-resave(Y1): 가로 568x320 확대 2배, 가사 = 줄바꿈 3개·커서 3(4번째 줄), 폼 맨 위, 포커스 유지 흉내. 레이블~커서 줄이
  //        지금 한 화면보다 크고 판단 기준 한 화면 이하라 첫 저장에 레이블·커서 줄이 보여야 한다(지금 한 화면으로 판단하면 레이블을 버리고,
  //        다시 저장하면 큰 한 화면으로 다시 판단해 또 움직였다)
  //      - z6-zoom-tiny(Y1): 가로 568x320 확대 4배. lyrics: 빈 가사·포커스 유지 흉내 → 레이블·커서 줄이 보여야 한다. title: 제목은 비우고
  //        가사만 쓴 채 제목 칸에서 Enter → 제목 칸 전체가 보여야 한다(칸 높이가 지금 한 화면보다 크고 판단 기준 한 화면 이하)
  //      - z7-zoom-pan-x(Y1·Y3): 390x844 확대 2배, 빈 가사, 마우스 휠로 보이는 영역을 오른쪽·아래로 옮겨 둔 채 포커스 유지 흉내. 앱이
  //        보이는 영역을 세로로 옮길 때 가로 위치(offsetLeft)는 그대로여야 한다(표지의 가로 자리를 offsetLeft 없이 잡는 구현 Y10은 보이는
  //        영역을 왼쪽으로 끌어간다)
  //      - z8-zoom-still(Y1 FU0997): 가로 568x320 확대 3배, 제목 비움·가사 2줄, 보이는 영역을 오른쪽으로 옮겨 '저장' 탭. 앱이 제목 칸에
  //        포커스를 주면 브라우저 포커스 스크롤만으로 레이블·칸·문구가 다 보인다(전제: 앱이 판단하던 때 셋 다 보이는 영역 안. 저장 뒤 위치를
  //        첫 앱 스크롤 호출 직전 scrollY로 되돌려 본다). 그때 앱은 스크롤을 부르지 않아야 하고(0회) 문구가 잘리지 않아야 한다. 여백을
  //        맞추려고 움직이면 문구 아래가 잘렸다
  //      - f1-nofs-keep: 568x320, field-sizing 미지원 흉내(폼의 가사 칸에만 field-sizing: fixed·height 12rem을 넣어 칸 높이를 고정하고
  //        칸 안에서 스크롤되게 함. 이 스크립트·앱이 body에 붙이는 복제 칸에는 걸리지 않는다), 빈 줄 40개·커서 맨 끝, 칸 안 스크롤 맨 위·
  //        폼 맨 위, 포커스 유지 흉내. 커서 줄이 칸 안에서도 보이고(칸 안 스크롤) 화면에도 보여야 하며 레이블·문구는 규칙대로
  //      - f2-ff: 390x844, 빈 줄 60개 + 폼 피드(U+000C) 한 줄 + 빈 줄 60개, 커서는 폼 피드 바로 뒤, 커서 줄을 보이는 영역 아래끝 40px
  //        밖에 두고 포커스 유지 흉내. 커서 앞 글자만 넣은 복제 칸은 폼 피드 줄을 높이 0으로 재 커서 줄을 1줄 위로 잡는다(전제로 확인).
  //        이 스크립트의 커서 줄은 줄바꿈을 붙인 복제 칸(줄 상자)과 거울 글자 상자 두 방법으로 재며 둘이 어긋나면 미검증이다
  //      - f3-ff-nbsp(Y2): 가로 568x320, (NBSP 150개 + 줄바꿈) 3번 + 폼 피드 + 빈 줄 60개, 커서는 폼 피드 바로 뒤, 커서 줄을 보이는 영역
  //        아래끝 40px 밖에 두고 포커스 유지 흉내. NBSP 줄이 칸 폭에서 접혀, 줄바꿈 수로 어림한 아래 한계((줄바꿈 수 + 1) × 줄 높이)가 1줄
  //        짧게 잰 커서 줄보다도 위다. 그래서 f2와 달리 그 어림이 1줄 짧은 측정을 가려 주지 못한다(전제로 확인)
  //      - f4-frac-lh(Y2): 390x844, 브라우저 글자 크기 설정 흉내(page.addStyleTag로 html{font-size:110%}를 넣어 글자 17.6px. 실제 설정
  //        메뉴를 쓴 것이 아니다), 빈 줄 2300개·커서 2000(2001번째 줄), 커서 줄을 헤더 아래끝 200px 위(화면 밖)에 두고 포커스 유지 흉내.
  //        앱이 위로 옮겨 커서 줄 위끝이 헤더 아래 8px에 와야 한다. 복제 칸에 계산 줄 높이(px)를 그대로 주거나 줄바꿈 수 × 줄 높이를 아래
  //        한계로 쓰면 소수 줄 높이가 2000줄 동안 쌓여 커서 줄을 수십 px 아래로 잡는다(전제로 그 차이를 확인)
  //      '다시 저장 이동 0'(z1·z2·z3~z8·f3·f4, 1-6의 g1): 첫 저장을 잰 뒤 같은 상태에서 '저장' 버튼 요소의 click()을 한 번 더 부른다(포커스 유지
  //      흉내). 앱 스크롤 호출 0회이고 scrollY·보이는 영역 위끝이 그대로여야 한다(보이는 영역 왼끝의 흔들림은 보지 않는다).
  //      전제가 다르면(확대가 걸리지 않음, 탭이 '저장'에 닿을 자리가 아님, 포커스가 칸에 없음, 칸 높이가 고정되지 않음 등) 미검증이다.
  //      '가' 입력은 f3·f4만 이어서 한다(빈 줄·NBSP 줄은 화면에 보이는 것이 없어, 입력한 글자로 커서 줄 자리를 스크린샷에 남기고 입력 뒤
  //      커서 줄이 보이는지도 본다). 나머지는 하지 않는다(다시 저장을 보고, 확대·고정 칸에서의 입력 뒤 위치는 이 사례들이 보는 것이 아니다)
  const NOFS_CSS = 'form textarea{field-sizing:fixed!important;height:12rem!important}'
  const FF_TEXT = `${'\n'.repeat(60)}\f${'\n'.repeat(60)}`
  const FF_AT = 61
  // f3: (NBSP 150개 + 줄바꿈) × 3 + 폼 피드 + 빈 줄 60개. 커서는 폼 피드 바로 뒤
  const FF_NBSP_TEXT = `${`${' '.repeat(150)}\n`.repeat(3)}\f${'\n'.repeat(60)}`
  const FF_NBSP_AT = 454
  // f4: 빈 줄 2300개·커서 2000, 브라우저 글자 크기 110% 흉내(html 글자 17.6px)
  const FRAC_TEXT = '\n'.repeat(2300)
  const FRAC_AT = 2000
  const FONT_110_CSS = 'html{font-size:110%}'
  /** 칸(key)에 포커스를 두되 브라우저가 스크롤하지 않게 하고(preventScroll) 커서를 at에 둔다. boxTop이면 칸 안 스크롤을 맨 위로 */
  const keepFocusAt = (page, at, boxTop = false, key = 'lyrics') =>
    field(page, key).evaluate(
      (el, [n, top]) => {
        el.focus({ preventScroll: true })
        el.setSelectionRange(n, n)
        if (top) el.scrollTop = 0
      },
      [at, boxTop],
    )
  /** 가사를 값 설정자와 input 이벤트로 넣는다(폼 피드처럼 키 입력으로 넣기 어려운 글자, 긴 값). React가 바뀐 값으로 받는다 */
  const setLyrics = (page, text) =>
    field(page, 'lyrics').evaluate((el, value) => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(el, value)
      el.dispatchEvent(new Event('input', { bubbles: true }))
    }, text)
  /**
   * 마우스 휠로 보이는 영역을 옮긴다(확대 상태에서는 보이는 영역이 먼저 움직이고 남는 몫이 문서 스크롤로 간다). 무엇이든 움직일 때까지
   * 조건 대기한 뒤 멈춤을 기다린다. 휠을 굴리는 자리 (100, 300)은 보이는 영역 기준 좌표다.
   * 움직였는지(LIST_WAIT_MS 안에 scrollY·보이는 영역 위끝·왼끝 중 하나라도 바뀜)를 돌려준다. 시간 초과를 삼키지 않고 돌려주는 까닭은
   * 휠이 먹지 않았을 때 그 사실이 사례 출력 줄에 남게 하려는 것이다(Z4-NF8. 부르는 쪽이 env.wheelMoved에 두고 runCaretCase가 적는다).
   * 판정은 이것으로 바꾸지 않는다. 이 함수를 쓰는 사례는 모두 옮긴 결과 자리를 제출 직전 전제로 다시 잰다: z1 탭·z8은 '저장'이 보이는
   * 영역 안인지(panToSave의 env.ready), z3은 레이블이 보이는 영역 위로 다 나갔는지(zoomTop), z7은 보이는 영역이 오른쪽·아래로 1px 넘게
   * 옮겨졌는지(pannedX). 그래서 움직이지 않았으면 전제가 깨져 미검증(결과가 맞음)이나 실패(결과가 틀림)가 되고 통과로 세지 않는다.
   * 처음부터 그 자리라 움직일 몫이 없었다면(전제는 맞음) 같은 표시가 붙더라도 판정은 전제대로다
   */
  const wheelPan = async (page, dx, dy) => {
    const at = await page.evaluate(() => [window.scrollY, window.visualViewport.offsetTop, window.visualViewport.offsetLeft])
    await page.mouse.move(100, 300)
    await page.mouse.wheel(dx, dy)
    const moved = await page
      .waitForFunction((b) => window.scrollY !== b[0] || window.visualViewport.offsetTop !== b[1] || window.visualViewport.offsetLeft !== b[2], at, {
        timeout: LIST_WAIT_MS,
      })
      .then(
        () => true,
        () => false,
      )
    await waitViewSettled(page)
    return moved
  }
  /**
   * 확대한 뒤 보이는 영역을 오른쪽으로 dx만큼(휠 dx는 보이는 영역 이동량과 같은 CSS px였다) 옮겨 헤더 오른쪽 '저장'이 보이게 하고 탭할
   * 좌표를 env에 둔다(z1-zoom tap·z8). 확대하면 보이는 영역이 화면 왼쪽 위만 보여 '저장'이 밖에 있다. 문서는 가로로 스크롤되지 않으므로
   * 보이는 영역만 옮겨진다. 기본 400은 오른쪽 끝까지다. 오른쪽 끝 자리가 소수(가로 568 확대 3배: 568 - 568/3 = 378.67)이면 Chromium이
   * visualViewport.offsetLeft를 378.67과 378로 프레임마다 번갈아 알려(실측) 멈춤 대기가 끝나지 않으므로 z8은 끝 앞으로 옮긴다
   */
  const panToSave = async (page, env, dx = 400) => {
    env.wheelMoved = await wheelPan(page, dx, 0)
    const st = await page.evaluate((name) => {
      const target = Array.from(document.querySelectorAll('header button')).find((b) => b.textContent.replace(/\s+/g, ' ').trim() === name)
      const r = target.getBoundingClientRect()
      const v = window.visualViewport
      return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, vl: v.offsetLeft, vt: v.offsetTop, vw: v.width, vh: v.height }
    }, T.save)
    env.ready = st.left >= st.vl - 0.5 && st.right <= st.vl + st.vw + 0.5 && st.top >= st.vt - 0.5 && st.bottom <= st.vt + st.vh + 0.5
    env.readyText = `'${T.save}' x ${r1(st.left)}~${r1(st.right)}가 보이는 영역 왼끝 ${r1(st.vl)}~${r1(st.vl + st.vw)} 안 ${env.ready}`
    // CDP 터치 좌표는 보이는 영역 왼쪽 위 기준 CSS px다(화면 좌표 - 보이는 영역 위치, 배율은 곱하지 않음)
    env.tapPoint = { x: Math.round((st.left + st.right) / 2 - st.vl), y: Math.round((st.top + st.bottom) / 2 - st.vt) }
  }
  const spanText = (s) => (s ? `${r1(s.top)}~${r1(s.bottom)}` : '없음')
  const zoomed = (v0, env) => v0.vv !== null && Math.abs(v0.vv.scale - env.zoom) < 0.01
  const zoomState = (v0, env) =>
    `확대 ${r1(v0.vv?.scale)}배(요청 ${env.zoom}배)·보이는 영역 위끝 ${r1(v0.vv?.top)}·왼끝 ${r1(v0.vv?.left)}~아래끝 ${v0.viewBottom}`
  /**
   * 저장 뒤 잰 위치(v)를 앱이 판단하던 때(첫 앱 스크롤 호출 직전. 호출이 없으면 저장 뒤 그대로)의 화면 좌표로 되돌리고 그때 보이는
   * 영역(여백 없이 max(헤더 아래끝, 보이는 영역 위끝) ~ 보이는 영역 아래끝)을 함께 준다. 보이는 영역을 옮겨도 화면 좌표는 그대로라
   * 문서 스크롤 차만 되돌린다. 문구는 제출 처리 중 스크롤 전에 이미 그려져 있다
   */
  const handlerView = (v, calls) => {
    const first = calls.length > 0 ? calls[0].before : null
    const shift = first ? v.scrollYRaw - first.scrollY : 0
    const V = first ? (first.vvTop ?? 0) : (v.vv?.top ?? 0)
    const move = (s) => (s ? { top: s.top + shift, bottom: s.bottom + shift } : null)
    return { label: move(v.label), caret: move(v.caret), error: move(v.error), top: Math.max(v.headerBottom, V), bottom: V + (v.vv ? v.vv.height : v.viewBottom) }
  }
  const zoomEmpty = (v0, env) => {
    const below = v0.control.bottom > v0.viewBottom + 0.5
    return {
      ok: zoomed(v0, env) && v0.scrollMax <= 0 && v0.value === '' && below,
      text:
        `${zoomState(v0, env)}, 문서 스크롤 범위 ${v0.scrollMax}, ` +
        `${fieldPartText(v0, 'label')}, 가사 칸 ${r1(v0.control.top)}~${r1(v0.control.bottom)}(칸 아래 문구 자리가 보이는 영역 밖 ${below})`,
    }
  }
  const zoomBeyondDoc = (v0, env) => {
    // 문서를 끝까지 내렸을 때의 커서 줄 아래끝. 이것도 보이는 영역 아래면 문서 스크롤만으로는 보일 수 없다
    const reach = v0.caret.bottom - v0.scrollMax
    const beyond = reach > v0.viewBottom + 0.5
    return {
      ok: zoomed(v0, env) && v0.scrollY === 0 && v0.vv.top <= 0.5 && v0.caretCollapsed && v0.caretPos === BLANK40.length && beyond,
      text:
        `확대 ${r1(v0.vv?.scale)}배, scrollY ${v0.scrollY}·보이는 영역 위끝 ${r1(v0.vv?.top)}~아래끝 ${v0.viewBottom}, 커서 위치 ${v0.caretPos}, ` +
        `${fieldPartText(v0, 'caret')}, 문서 스크롤 범위 ${v0.scrollMax} → 문서를 끝까지 내려도 커서 줄 아래끝 ${r1(reach)} > 보이는 영역 아래끝 ${beyond}`,
    }
  }
  // z3: 레이블이 보이는 영역 위로 다 나갔고(보이는 영역 위끝이 헤더 아래로 옮겨진 확대 상태) 레이블~커서 줄은 판단 기준 한 화면에 든다
  const zoomTop = (v0, env) => {
    const above = v0.label.bottom <= v0.viewTop + 0.5
    return {
      ok: zoomed(v0, env) && v0.caretCollapsed && v0.caretPos === 3 && above && v0.rule.labelFits,
      text:
        `${zoomState(v0, env)}(휠로 내림, scrollY ${v0.scrollY}), 커서 위치 ${v0.caretPos}, 레이블 ${spanText(v0.label)}(보이는 영역 위끝 ` +
        `${v0.viewTop} 위로 다 나감 ${above}), ${fieldPartText(v0, 'caret')}, 레이블~커서 줄 ${v0.rule.labelSpan} ≤ 판단 기준 한 화면 ` +
        `${v0.rule.roomMax} ${v0.rule.labelFits}`,
    }
  }
  // z4·z5·z6 lyrics: 폼 맨 위(헤더가 보임)에서 레이블 위끝~to 아래끝이 지금 한 화면보다 크고 판단 기준 한 화면 이하. 문구는 제출 뒤에
  // 생기므로 거리(스크롤과 무관)는 저장 뒤 값으로 잰다
  const roomBand = (to, value, at) => (v0, env, v) => {
    const end = to === 'error' ? (v.error?.bottom ?? null) : v.caret.bottom
    const span = end === null ? null : end - v.label.top
    const top = v0.scrollY === 0 && v0.vv !== null && v0.vv.top <= 0.5
    const band = span !== null && span > v0.rule.room + 0.1 && span <= v0.rule.roomMax - 0.1
    return {
      ok: zoomed(v0, env) && top && band && v0.value === value && v0.caretCollapsed && v0.caretPos === at,
      text:
        `${zoomState(v0, env)}, scrollY ${v0.scrollY}(폼 맨 위·헤더 아래끝 ${v0.headerBottom}), 가사 ${JSON.stringify(v0.value)}·커서 ${v0.caretPos}, ` +
        `레이블 위끝~${to === 'error' ? '문구' : '커서 줄'} 아래끝 ${r1(span)}px: 지금 한 화면 ${v0.rule.room} < 이것 ≤ 판단 기준 한 화면 ${v0.rule.roomMax} ${band}`,
    }
  }
  // z6 title: 제목 칸 높이가 지금 한 화면보다 크고 판단 기준 한 화면 이하, 칸이 보이는 영역 아래로 나가 있음
  const titleBand = (v0, env) => {
    const height = v0.control.bottom - v0.control.top
    const band = height > v0.rule.room + 0.1 && height <= v0.rule.roomMax - 0.1
    const hidden = v0.control.bottom > v0.viewBottom + 0.5
    return {
      ok: zoomed(v0, env) && v0.scrollY === 0 && v0.vv.top <= 0.5 && v0.value === '' && hidden && band,
      text:
        `${zoomState(v0, env)}, scrollY ${v0.scrollY}, 제목 ${JSON.stringify(v0.value)}, 제목 칸 ${spanText(v0.control)}(${r1(height)}px, ` +
        `보이는 영역 아래로 나감 ${hidden}): 지금 한 화면 ${v0.rule.room} < 칸 높이 ≤ 판단 기준 한 화면 ${v0.rule.roomMax} ${band}(레이블~칸 ${v0.rule.labelSpan})`,
    }
  }
  // z7: 보이는 영역이 오른쪽·아래로 옮겨져 있고 문서는 스크롤할 수 없으며, 앱이 판단하던 때 문구 자리가 보이는 영역 밖(앱이 보이는
  // 영역을 세로로 옮겨야 함)
  const pannedX = (v0, env, v, calls) => {
    const hv = handlerView(v, calls)
    const moved = v0.vv !== null && v0.vv.left >= 1 && v0.vv.top >= 1
    const hidden = hv.error !== null && hv.error.bottom > hv.bottom + 0.5
    return {
      ok: zoomed(v0, env) && v0.scrollMax <= 0 && v0.value === '' && moved && hidden,
      text:
        `${zoomState(v0, env)}(휠로 오른쪽·아래로 옮김 ${moved}), 문서 스크롤 범위 ${v0.scrollMax}, 앱이 판단하던 때 보이는 영역 ` +
        `${r1(hv.top)}~${r1(hv.bottom)}·문구 자리 ${spanText(hv.error)}(보이는 영역 밖 ${hidden})`,
    }
  }
  // z8: 앱이 판단하던 때(브라우저 포커스 스크롤 뒤) 레이블·칸·문구가 모두 보이는 영역 안에 0.5px 넘게 들어와 있음
  const alreadyShown = (v0, env, v, calls) => {
    const hv = handlerView(v, calls)
    const inside = (s) => s !== null && s.top >= hv.top + 0.5 && s.bottom <= hv.bottom - 0.5
    const all = inside(hv.label) && inside(hv.caret) && inside(hv.error)
    return {
      ok: zoomed(v0, env) && v0.value === '' && all,
      text:
        `${zoomState(v0, env)}, 제목 ${JSON.stringify(v0.value)}, 앱이 판단하던 때(브라우저 포커스 스크롤 뒤·첫 앱 스크롤 호출 직전) 보이는 영역 ` +
        `${r1(hv.top)}~${r1(hv.bottom)}: 레이블 ${spanText(hv.label)}·칸 ${spanText(hv.caret)}·문구 ${spanText(hv.error)} → 셋 다 안 ${all}`,
    }
  }
  const hiddenInBox = (v0) => {
    const height = v0.control.bottom - v0.control.top
    const fixed = v0.fieldSizing === 'fixed' && Math.abs(height - 192) < 1
    const hidden = v0.inner !== null && v0.caret.top >= v0.inner.bottom - 0.5
    return {
      ok: fixed && v0.boxScrollMax > 0 && v0.boxScrollTop === 0 && v0.caretCollapsed && v0.caretPos === BLANK40.length && hidden && v0.scrollY === 0,
      text:
        `가사 칸 field-sizing ${v0.fieldSizing}·높이 ${r1(height)}px, 칸 안 스크롤 ${v0.boxScrollTop}/${v0.boxScrollMax}, 커서 위치 ${v0.caretPos}, ` +
        `커서 줄 ${r1(v0.caret.top)}~${r1(v0.caret.bottom)} · 칸 안 보이는 부분 ${r1(v0.inner?.top)}~${r1(v0.inner?.bottom)} → 칸 안에서 가려짐 ${hidden}, scrollY ${v0.scrollY}`,
    }
  }
  const formFeedBelow = (v0) => {
    const ff = v0.value[FF_AT - 1] === '\f' && v0.value[FF_AT] === '\n'
    const short = v0.naiveCaret ? v0.caret.bottom - v0.naiveCaret.bottom : null
    const below = v0.caret.top >= v0.viewBottom - 0.5
    return {
      ok: ff && v0.caretCollapsed && v0.caretPos === FF_AT && short !== null && Math.abs(short - v0.lineHeight) < 1 && below,
      text:
        `커서 위치 ${v0.caretPos}(바로 앞 글자 U+000C·뒤 글자 줄바꿈 ${ff})·${v0.caretLine}번째 줄, ${fieldPartText(v0, 'caret')}, 커서 앞 글자만 넣은 복제 칸으로 재면 ` +
        `${r1(v0.naiveCaret?.top)}~${r1(v0.naiveCaret?.bottom)}(${r1(short)}px 위, 줄 높이 ${v0.lineHeight}), 보이는 영역 아래끝 ${v0.viewBottom} → 커서 줄이 보이는 영역 밖 ${below}`,
    }
  }
  // f3: f2의 전제에 더해, 줄바꿈 수로 어림한 아래 한계((줄바꿈 수 + 1) × 줄 높이)가 1줄 짧게 잰 값(실제 내용 높이 - 줄 높이) 이하라
  // 그 어림으로는 짧은 측정이 가려지지 않는다(NBSP 줄이 접혀 줄바꿈 수보다 줄이 많음)
  const formFeedNbsp = (v0) => {
    const ff = v0.value[FF_NBSP_AT - 1] === '\f' && v0.value[FF_NBSP_AT] === '\n'
    const short = v0.naiveCaret ? v0.caret.bottom - v0.naiveCaret.bottom : null
    const noRescue = v0.lineCountDepth !== null && v0.lineCountDepth <= v0.caretDepth - v0.lineHeight + 0.5
    const below = v0.caret.top >= v0.viewBottom - 0.5
    return {
      ok: ff && v0.caretCollapsed && v0.caretPos === FF_NBSP_AT && short !== null && Math.abs(short - v0.lineHeight) < 1 && noRescue && below,
      text:
        `커서 위치 ${v0.caretPos}(바로 앞 글자 U+000C·뒤 글자 줄바꿈 ${ff})·${v0.caretLine}번째 줄, ${fieldPartText(v0, 'caret')}, 커서 앞 글자만 넣은 ` +
        `복제 칸으로 재면 ${r1(short)}px 위(줄 높이 ${v0.lineHeight}), 커서 줄까지 내용 높이 ${v0.caretDepth} · 줄바꿈 수 어림 ${v0.lineCountDepth}` +
        `(어림이 1줄 짧은 측정을 가리지 못함 ${noRescue}), 보이는 영역 아래끝 ${v0.viewBottom} → 커서 줄이 보이는 영역 밖 ${below}`,
    }
  }
  // f4: 글자 17.6px(110%)이 걸렸고 커서 줄이 보이는 영역 위로 나갔으며, px 줄 높이 측정과 줄바꿈 수 어림이 각각 10px 넘게 아래로 잰다
  const fracLine = (v0) => {
    const above = v0.caret.bottom <= v0.viewTop + 0.5
    const countShift = v0.lineCountDepth - v0.caretDepth
    return {
      ok: v0.rootFontSize === 17.6 && v0.caretCollapsed && v0.caretPos === FRAC_AT && above && v0.lineHeightPxShift >= 10 && countShift >= 10,
      text:
        `html 글자 ${v0.rootFontSize}px·가사 줄 높이 ${v0.lineHeight}px, 커서 위치 ${v0.caretPos}(${v0.caretLine}번째 줄), ${fieldPartText(v0, 'caret')}, ` +
        `보이는 영역 위끝 ${v0.viewTop}(커서 줄이 위로 나감 ${above}), 계산 줄 높이(px)를 그대로 옮겨 재면 ${v0.lineHeightPxShift}px 아래·` +
        `줄바꿈 수 × 줄 높이로 어림하면 ${r1(countShift)}px 아래`,
    }
  }
  const inBox = (v, v0) => {
    const ok = v.inner !== null && v.caret.top >= v.inner.top - 0.5 && v.caret.bottom <= v.inner.bottom + 0.5
    return {
      ok,
      text: `칸 안 스크롤 ${v0.boxScrollTop}→${v.boxScrollTop}(최대 ${v.boxScrollMax}), 칸 안 보이는 부분 ${r1(v.inner?.top)}~${r1(v.inner?.bottom)} → 커서 줄 칸 안에 보임=${ok}`,
    }
  }
  // z7: 보이는 영역의 가로 위치가 그대로
  const leftKept = (v, v0) => {
    const ok = v.vv !== null && v0.vv !== null && Math.abs(v.vv.left - v0.vv.left) < 0.5
    return { ok, text: `보이는 영역 왼끝 ${r1(v0.vv?.left)}→${r1(v.vv?.left)}(위끝 ${r1(v0.vv?.top)}→${r1(v.vv?.top)}) → 가로 위치 그대로=${ok}` }
  }
  // z8: 앱 스크롤 호출 0회이고 레이블·칸·문구가 다 보임(문구가 잘리지 않음)
  const stillShown = (v, v0, calls) => {
    const all = ['label', 'caret', 'error'].every((part) => fieldPartVisible(v, part))
    const ok = calls.length === 0 && all
    return {
      ok,
      text: `앱 스크롤 호출 ${calls.length}회(0이어야 함), 문구 ${spanText(v.error)}·보이는 영역 아래끝 ${v.viewBottom}(문구 잘리지 않음 ${fieldPartVisible(v, 'error')}) → 움직이지 않고 다 보임=${ok}`,
    }
  }
  // f4: 커서 줄 위끝이 헤더 아래 8px(±1px에 커서 줄 측정 폭 caretLineSlack을 더함. 줄 높이 28.6px라 ±2px). px 줄 높이로 잰
  // 앱(약 31px 아래)·줄바꿈 수 어림(약 44px 아래)과는 크게 다르다
  const caretAtGap = (v) => {
    const d = v.caret.top - (v.viewTop + REVEAL_GAP)
    const limit = 1 + caretLineSlack(v)
    const ok = d >= -limit && d <= limit
    return {
      ok,
      text: `커서 줄 위끝 ${r1(v.caret.top)} ↔ 헤더 아래끝 ${v.viewTop} + ${REVEAL_GAP}(차 ${r1(d)}px, 허용 ±${limit}) → 헤더 아래 8px에 옴=${ok}`,
    }
  }
  /**
   * '다시 저장 이동 0': 같은 상태에서 '저장' 버튼 요소의 click()을 한 번 더 부른다(포커스 유지 흉내. 제출 처리는 click() 안에서 동기로
   * 끝난다). 앱 스크롤 호출 0회이고 scrollY·보이는 영역 위끝이 그대로여야 한다. 보이는 영역 왼끝은 보지 않는다(가로 흔들림). 앱은 같은
   * 상태에서 다시 판단해도 같은 결론(이미 맞춤 → 움직이지 않음)을 내야 한다. 기록 장치가 없으면 measured false
   */
  const resaveMove = async (page, key, message, v) => {
    await resetScrollCalls(page)
    const clicked = await clickSaveKeepingFocus(page)
    const still = await waitViewSettled(page)
    const v2 = await fieldView(page, key, message)
    const calls = await readScrollCalls(page)
    const same = v2.scrollY === v.scrollY && Math.abs((v2.vv?.top ?? 0) - (v.vv?.top ?? 0)) < 0.5
    const ok = clicked && still && calls !== null && calls.length === 0 && same && v2.focused && v2.invalid
    return {
      ok,
      measured: calls !== null,
      text:
        `다시 저장(같은 상태에서 '${T.save}' 버튼 요소의 click() 한 번 더, 포커스 유지 흉내) → 앱 스크롤 호출 ` +
        `${calls === null ? '기록 없음' : `${calls.length}회`}${calls !== null && calls.length > 0 ? `[${describeScrollCalls(calls)}]` : ''}, ` +
        `scrollY ${v.scrollY}→${v2.scrollY}, 보이는 영역 위끝 ${r1(v.vv?.top)}→${r1(v2.vv?.top)}(왼끝 ${r1(v.vv?.left)}→${r1(v2.vv?.left)}은 보지 않음), ` +
        `포커스 ${v2.focused}·오류 표시 ${v2.invalid} → 다시 저장 이동 0=${ok}${still ? '' : ' [스크롤이 멈추지 않음]'}`,
    }
  }
  const viewScenarios = [
    {
      key: 'z1-zoom',
      variant: 'enter',
      label: '확대 2배, 빈 가사(문서 스크롤 범위 0), 제목 칸에서 Enter',
      conds: ['390x844'],
      zoom: 2,
      submit: 'enter',
      typed: false,
      shot: 'saved',
      resave: true,
      needs: () => ['label', 'caret', 'error'],
      pre: zoomEmpty,
      async prepare(page) {
        await field(page, 'title').fill('제목')
        await field(page, 'title').focus()
        await page.evaluate(() => window.scrollTo(0, 0))
      },
    },
    {
      key: 'z1-zoom',
      variant: 'tap',
      label: `확대 2배, 빈 가사(문서 스크롤 범위 0), 보이는 영역을 오른쪽 끝으로 옮겨 '${T.save}' 탭`,
      conds: ['390x844'],
      zoom: 2,
      submit: 'zoomTap',
      typed: false,
      shot: 'saved',
      resave: true,
      needs: () => ['label', 'caret', 'error'],
      pre: zoomEmpty,
      async prepare(page) {
        await field(page, 'title').fill('제목')
        await page.evaluate(() => window.scrollTo(0, 0))
      },
      afterZoom: panToSave,
    },
    {
      key: 'z2-zoom-keep',
      label: '확대 2배, 빈 줄 40개·커서 맨 끝, 폼 맨 위, 포커스 유지 흉내',
      conds: ['390x844'],
      zoom: 2,
      submit: 'keep',
      typed: false,
      shot: 'saved',
      resave: true,
      needs: () => ['caret', 'error'],
      pre: zoomBeyondDoc,
      async prepare(page) {
        await fillBlank40(page)
        await keepFocusAt(page, BLANK40.length)
        await page.evaluate(() => window.scrollTo(0, 0))
      },
    },
    {
      key: 'z3-zoom-top',
      label: '확대 2배, 빈 줄 40개·커서 3, 폼 맨 위에서 휠로 보이는 영역을 내려 레이블을 보이는 영역 위로 내보냄, 포커스 유지 흉내',
      conds: ['390x844', '320x568'],
      zoom: 2,
      submit: 'keep',
      typed: false,
      shot: 'saved',
      resave: true,
      pre: zoomTop,
      async prepare(page) {
        await fillBlank40(page)
        await keepFocusAt(page, 3)
        await page.evaluate(() => window.scrollTo(0, 0))
      },
      async afterZoom(page, env) {
        env.wheelMoved = await wheelPan(page, 0, 450)
      },
    },
    {
      key: 'z4-zoom-room',
      label: '제목만 쓰고 빈 가사, 폼 맨 위(헤더가 보임), 포커스 유지 흉내(레이블~문구가 지금 한 화면보다 크고 판단 기준 한 화면 이하)',
      conds: ['390x844', '1280x800'],
      zoom: { '390x844': 2.2, '1280x800': 2 },
      submit: 'keep',
      typed: false,
      shot: 'saved',
      resave: true,
      needs: () => ['label', 'caret', 'error'],
      pre: roomBand('error', '', 0),
      async prepare(page) {
        await field(page, 'title').fill('제목')
        await keepFocusAt(page, 0)
        await page.evaluate(() => window.scrollTo(0, 0))
      },
    },
    {
      key: 'z5-zoom-resave',
      label: '확대 2배, 가사 = 줄바꿈 3개·커서 3, 폼 맨 위, 포커스 유지 흉내(레이블~커서 줄이 지금 한 화면보다 크고 판단 기준 한 화면 이하)',
      conds: ['land-568x320'],
      zoom: 2,
      submit: 'keep',
      typed: false,
      shot: 'saved',
      resave: true,
      needs: () => ['label', 'caret'],
      pre: roomBand('caret', '\n\n\n', 3),
      async prepare(page) {
        await field(page, 'title').fill('제목')
        await field(page, 'lyrics').fill('\n\n\n')
        await keepFocusAt(page, 3)
        await page.evaluate(() => window.scrollTo(0, 0))
      },
    },
    {
      key: 'z6-zoom-tiny',
      variant: 'lyrics',
      label: '확대 4배, 빈 가사, 폼 맨 위, 포커스 유지 흉내(레이블~커서 줄이 지금 한 화면보다 크고 판단 기준 한 화면 이하)',
      conds: ['land-568x320'],
      zoom: 4,
      submit: 'keep',
      typed: false,
      shot: 'saved',
      resave: true,
      needs: () => ['label', 'caret'],
      pre: roomBand('caret', '', 0),
      async prepare(page) {
        await field(page, 'title').fill('제목')
        await keepFocusAt(page, 0)
        await page.evaluate(() => window.scrollTo(0, 0))
      },
    },
    {
      key: 'z6-zoom-tiny',
      variant: 'title',
      label: '확대 4배, 제목 비움·가사 씀, 폼 맨 위, 제목 칸에서 Enter(제목 칸 높이가 지금 한 화면보다 크고 판단 기준 한 화면 이하)',
      conds: ['land-568x320'],
      field: 'title',
      zoom: 4,
      submit: 'enter',
      typed: false,
      shot: 'saved',
      resave: true,
      pre: titleBand,
      async prepare(page) {
        await field(page, 'lyrics').fill('가사')
        await keepFocusAt(page, 0, false, 'title')
        await page.evaluate(() => window.scrollTo(0, 0))
      },
    },
    {
      key: 'z7-zoom-pan-x',
      label: '확대 2배, 빈 가사, 휠로 보이는 영역을 오른쪽·아래로 옮겨 둠, 포커스 유지 흉내',
      conds: ['390x844'],
      zoom: 2,
      submit: 'keep',
      typed: false,
      shot: 'saved',
      resave: true,
      needs: () => ['label', 'caret', 'error'],
      pre: pannedX,
      check: leftKept,
      async prepare(page) {
        await field(page, 'title').fill('제목')
        await keepFocusAt(page, 0)
        await page.evaluate(() => window.scrollTo(0, 0))
      },
      async afterZoom(page, env) {
        env.wheelMoved = await wheelPan(page, 400, 150)
      },
    },
    {
      key: 'z8-zoom-still',
      label: `확대 3배, 제목 비움·가사 2줄, 보이는 영역을 오른쪽으로 옮겨 '${T.save}' 탭(브라우저 포커스 스크롤만으로 레이블·칸·문구가 보임)`,
      conds: ['land-568x320'],
      field: 'title',
      zoom: 3,
      submit: 'zoomTap',
      typed: false,
      shot: 'saved',
      resave: true,
      needs: () => ['label', 'caret', 'error'],
      pre: alreadyShown,
      check: stillShown,
      checkNeedsPremise: true,
      async prepare(page) {
        await field(page, 'lyrics').fill('가사 첫 줄\n  둘째 줄')
        await page.evaluate(() => window.scrollTo(0, 0))
      },
      // 보이는 영역 왼끝 340(오른쪽 끝 378.67 앞, panToSave 설명). '저장'(x 428~500)은 340~529.3 안이다
      afterZoom: (page, env) => panToSave(page, env, 340),
    },
    {
      key: 'f1-nofs-keep',
      label: 'field-sizing 미지원 흉내(가사 칸 높이 12rem 고정), 빈 줄 40개·커서 맨 끝, 칸 안 맨 위·폼 맨 위, 포커스 유지 흉내',
      conds: ['land-568x320'],
      submit: 'keep',
      typed: false,
      shot: 'saved',
      pre: hiddenInBox,
      check: inBox,
      async prepare(page) {
        await page.addStyleTag({ content: NOFS_CSS })
        await fillBlank40(page)
        await keepFocusAt(page, BLANK40.length, true)
        await page.evaluate(() => window.scrollTo(0, 0))
      },
    },
    {
      key: 'f2-ff',
      label: '빈 줄 60개 + 폼 피드(U+000C) 한 줄 + 빈 줄 60개·커서는 폼 피드 뒤, 커서 줄을 보이는 영역 아래 40px 밖에 둠, 포커스 유지 흉내',
      conds: ['390x844'],
      submit: 'keep',
      typed: false,
      shot: 'saved',
      pre: formFeedBelow,
      async prepare(page) {
        await field(page, 'title').fill('제목')
        await setLyrics(page, FF_TEXT)
        await keepFocusAt(page, FF_AT)
        await waitViewSettled(page)
        // 커서 줄 아래끝이 보이는 영역 아래끝 40px 밑에 오게 문서를 민다(1줄 짧게 재는 구현은 덜 내려 커서 줄이 1줄 가려진 채 남는다)
        const v = await fieldView(page, 'lyrics', T.lyricsError)
        await page.evaluate((dy) => window.scrollBy(0, dy), Math.round(v.caret.bottom - v.viewBottom - 40))
      },
    },
    {
      key: 'f3-ff-nbsp',
      label: '(NBSP 150개 + 줄바꿈) 3번 + 폼 피드 + 빈 줄 60개·커서는 폼 피드 뒤, 커서 줄을 보이는 영역 아래 40px 밖에 둠, 포커스 유지 흉내',
      conds: ['land-568x320'],
      submit: 'keep',
      // 빈 줄·NBSP 줄은 화면에 보이는 것이 없어, 이어서 입력한 글자로 커서 줄 자리를 스크린샷에 남긴다
      shot: 'typed',
      resave: true,
      pre: formFeedNbsp,
      async prepare(page) {
        await field(page, 'title').fill('제목')
        await setLyrics(page, FF_NBSP_TEXT)
        await keepFocusAt(page, FF_NBSP_AT)
        await waitViewSettled(page)
        // f2와 같이 커서 줄 아래끝을 보이는 영역 아래끝 40px 밑에 둔다
        const v = await fieldView(page, 'lyrics', T.lyricsError)
        await page.evaluate((dy) => window.scrollBy(0, dy), Math.round(v.caret.bottom - v.viewBottom - 40))
      },
    },
    {
      key: 'f4-frac-lh',
      label: '브라우저 글자 크기 설정 흉내(html{font-size:110%} 스타일을 넣음), 빈 줄 2300개·커서 2000, 커서 줄을 헤더 아래끝 200px 위에 둠, 포커스 유지 흉내',
      conds: ['390x844'],
      style: FONT_110_CSS,
      fontPx: 17.6,
      submit: 'keep',
      // 빈 줄·NBSP 줄은 화면에 보이는 것이 없어, 이어서 입력한 글자로 커서 줄 자리를 스크린샷에 남긴다
      shot: 'typed',
      resave: true,
      pre: fracLine,
      check: caretAtGap,
      async prepare(page) {
        await field(page, 'title').fill('제목')
        await setLyrics(page, FRAC_TEXT)
        await keepFocusAt(page, FRAC_AT)
        await waitViewSettled(page)
        // 커서 줄 아래끝을 헤더 아래끝(보이는 영역 위끝) 200px 위에 둔다(앱이 위로 옮겨 위끝을 맞춰야 함)
        const v = await fieldView(page, 'lyrics', T.lyricsError)
        await page.evaluate((dy) => window.scrollBy(0, dy), Math.round(v.caret.bottom - (v.viewTop - 200)))
      },
    },
  ]

  // 사례 하나(1-4·1-5·1-6 공통). submit: 'tap'(헤더 '저장'을 손가락으로 탭, 기본), 'enter'(제목 칸에서 Enter), 'keep'(포커스 유지 흉내),
  // 'zoomTap'(확대 상태에서 보이는 영역 기준 좌표로 '저장' 탭). field는 첫 오류 필드(기본 가사), zoom은 배율(조건별로 다르면 조건 slug를
  // 키로 한 객체), style은 폼을 연 뒤 넣는 스타일(f4·g1 글자 크기 흉내)과 그때 기대하는 html 글자 크기 fontPx. 제출 직전에 앱 스크롤 호출
  // 기록을 비우고, 제출 뒤 첫 오류 필드가 포커스·오류 표시가 될 때까지, 이어서 문서·보이는 영역이 멈출 때까지 조건 대기한 뒤 잰다.
  // resave면 이어서 '다시 저장 이동 0'을 본다(resaveShot이면 그 뒤 스크린샷도). caretSlack은 아래 '보여야 할 것' 판정의 커서 줄 허용 폭,
  // labelSlack은 '정렬'의 레이블 경계(alignCheck)를 쓸지(둘 다 g1만 켠다).
  // 돌려주는 값(시험했는지·제출 직전·저장 뒤 측정·앱 스크롤 호출)은 g1이 높이들의 경계 전제를 모아 볼 때만 쓴다
  const runCaretCase = async (sc, cond) => {
    const key = sc.field ?? 'lyrics'
    const message = key === 'title' ? T.titleError : T.lyricsError
    const zoom = sc.zoom !== null && typeof sc.zoom === 'object' ? sc.zoom[cond.slug] : sc.zoom
    const context = await openContext(origin, { songsRaw: LEGACY_SONGS_RAW, viewport: cond.viewport, device: cond.device })
    try {
      if (cond.font) await context.addInitScript(rootFontSizeInit(cond.font))
      const page = await context.newPage()
      await page.addInitScript(SCROLL_CALLS_INIT)
      await page.goto(`${origin}/`)
      await waitList(page)
      await openNewFromList(page)
      // f4: 브라우저 글자 크기 설정 흉내. 폼을 연 뒤 html 글자 크기 스타일을 넣는다(앱의 rem 크기가 함께 커진다)
      if (sc.style) await page.addStyleTag({ content: sc.style })
      const fontPx = sc.fontPx ?? cond.font ?? 16
      const fontOk = await waitFor(page, (px) => getComputedStyle(document.documentElement).fontSize === `${px}px`, fontPx, LIST_WAIT_MS).then(
        () => true,
        () => false,
      )
      // wheelMoved: 휠로 보이는 영역을 옮기는 사례(z1 탭·z3·z7·z8)만 afterZoom에서 true·false(wheelPan 설명)로 채운다. 나머지는 null
      const env = { ready: true, readyText: '', zoomOk: true, zoom, wheelMoved: null }
      await sc.prepare(page, env, cond)
      if (zoom) {
        const cdp = await context.newCDPSession(page)
        env.zoomOk = await pinchZoom(page, cdp, zoom)
        if (sc.afterZoom) await sc.afterZoom(page, env)
      }
      const preStill = await waitViewSettled(page)
      const v0 = await fieldView(page, key, message)
      const submit = sc.submit ?? 'tap'
      if (submit === 'enter') {
        const active = await activeInfo(page)
        env.ready = active.tag === 'input' && active.name === LABELS.title
        env.readyText = `포커스 ${describeActive(active)}`
      } else if (submit === 'keep') {
        env.ready = v0.focused
        env.readyText = `${LABELS[key]} 칸 포커스 ${v0.focused}`
      }
      const baseRaw = (await readScreen(page)).raw
      await resetCounters(page)
      await resetScrollCalls(page)
      let submitText = `'${T.save}' 탭`
      if (submit === 'enter') {
        await page.keyboard.press('Enter')
        submitText = '제목 칸에서 Enter'
      } else if (submit === 'keep') {
        await clickSaveKeepingFocus(page)
        submitText = `포커스 유지 흉내(${LABELS[key]} 칸 포커스를 둔 채 '${T.save}' 버튼 요소의 click())`
      } else if (submit === 'zoomTap') {
        await page.touchscreen.tap(env.tapPoint.x, env.tapPoint.y)
        submitText = `'${T.save}' 탭(보이는 영역 기준 x ${env.tapPoint.x}·y ${env.tapPoint.y})`
      } else {
        await button(page, T.save).tap()
      }
      const arg = { labelText: LABELS[key], message, typed: '가' }
      // 첫 오류 필드가 포커스·오류 표시가 될 때까지, 이어서 문서·보이는 영역이 멈출 때까지 조건 대기한 뒤 잰다
      const shown = await waitFor(page, fieldErrorShown, arg, LIST_WAIT_MS).then(
        () => true,
        () => false,
      )
      const still = await waitViewSettled(page)
      const v = await fieldView(page, key, message)
      const calls = await readScrollCalls(page)
      const shotName = `P03-5-${sc.key}${sc.variant ? `-${sc.variant}` : ''}-${cond.slug}`
      if (sc.shot === 'saved') await shot(page, `${shotName}.png`)
      const resave = sc.resave ? await resaveMove(page, key, message, v) : null
      // g1: 다시 저장 뒤 모습도 남긴다(1px 안팎으로 움직일 때 레이블이 헤더에 가리지 않았는지 사람이 스크린샷으로 본다)
      if (sc.shot === 'saved' && resave && sc.resaveShot) await shot(page, `${shotName}-resave.png`)
      let typed = null
      if (sc.typed !== false) {
        await page.keyboard.type(arg.typed)
        const cleared = await waitFor(page, fieldErrorCleared, arg, LIST_WAIT_MS).then(
          () => true,
          () => false,
        )
        const typedStill = await waitViewSettled(page)
        typed = { cleared, still: typedStill, view: await fieldView(page, key, message) }
        if (sc.shot === 'typed') await shot(page, `${shotName}-typed.png`)
      }
      const s = await readScreen(page)
      const pre = sc.pre(v0, env, v, calls ?? [])
      const preOk = pre.ok && env.ready && env.zoomOk
      const preText = `${pre.text}${env.readyText ? `, ${env.readyText}` : ''}`
      // 보여야 할 것: 사례가 정했으면 그것, 아니면 앱 배치 규칙(입력 위치는 늘, 레이블·오류 문구는 규칙상 한 화면에 들어갈 때)
      const needs = sc.needs ? sc.needs(v) : ['caret', ...(v.rule.labelFits ? ['label'] : []), ...(v.rule.errorFits ? ['error'] : [])]
      // caretSlack(g1): 커서 줄 끝에 0.5px 대신 caretLineSlack(줄 높이가 소수 px이면 1px)을 허용한다. 앱과 이 스크립트가 커서 줄을 서로
      // 다른 복제 칸으로 재 1px 가까이 어긋나므로(alignCheck 설명), 앱이 '아래끝이 넘치지 않음'으로 본 자리를 이 스크립트는 0.5px 넘게
      // 밑으로 잴 수 있다(글자 110% 390x143 실측: 커서 줄 아래끝이 보이는 영역 아래끝 + 0.54)
      const caretTol = sc.caretSlack ? caretLineSlack(v) : 0.5
      const needOk = needs.every((part) => fieldPartVisible(v, part, part === 'caret' ? caretTol : 0.5))
      // labelSlack(g1): 같은 측정 차 때문에 레이블~커서 줄이 한 화면과 caretLineSlack 안으로 차이 나면 앱이 레이블을 넣었는지 이 측정으로
      // 가릴 수 없으므로 '정렬'은 두 해석 중 하나만 맞으면 된다(alignCheck 레이블 경계). 다른 사례는 0(예전 판정·출력 그대로)
      const align = alignCheck(v, calls ?? [], { labelSlack: sc.labelSlack ? caretLineSlack(v) : 0 })
      const extra = sc.check ? sc.check(v, v0, calls ?? [], env) : null
      // 전제에 기대는 사례 판정(s4 레이블 맞춤·s5 움직이지 않음·z8 움직이지 않음)은 전제가 맞을 때만 센다. 준비가 어긋나 레이블이 이미
      // 보이거나 무엇이 가려져 있으면 맞는 앱도 그 판정을 어기므로, 그때는 나머지 판정만으로 미검증(맞음)·실패(틀림)를 가른다
      const extraSkipped = extra !== null && sc.checkNeedsPremise === true && !preOk
      const typedOk = typed === null || (typed.cleared && typed.still && typed.view.value.includes(arg.typed) && fieldPartVisible(typed.view, 'caret'))
      const ok =
        fontOk &&
        shown &&
        still &&
        v.focused &&
        v.invalid &&
        needOk &&
        align.ok &&
        (extra === null || extra.ok || extraSkipped) &&
        (resave === null || resave.ok) &&
        typedOk &&
        songTouches(s).length === 0 &&
        s.raw === baseRaw &&
        s.hash === '#/new'
      const measured =
        v0.caretAgree && v.caretAgree && (typed === null || typed.view.caretAgree) && calls !== null && (resave === null || resave.measured)
      const glyph = (x) => (x.caretGlyph ? `${Math.round(x.caretGlyph.top)}~${Math.round(x.caretGlyph.bottom)}` : '없음')
      const zoomText = v.vv && Math.abs(v.vv.scale - 1) > 0.01 ? `, 확대 ${r1(v.vv.scale)}배·보이는 영역 위끝 ${r1(v.vv.top)}·왼끝 ${r1(v.vv.left)}` : ''
      const roomText = v.rule.movable ? `판단 기준 한 화면 ${v.rule.roomMax}(지금 ${v.rule.room})` : `room ${v.rule.room}`
      const ruleText = sc.needs
        ? `이 사례에서 보여야 할 것 ${needs.map((part) => fieldPartName(v, part)).join('·')}`
        : `규칙 ${roomText}: 레이블~${fieldPartName(v, 'caret')} ${v.rule.labelSpan}` +
          ` → 레이블 ${v.rule.labelFits ? '보여야 함' : '안 보여도 됨'}, 문구 아래끝 - 기준 ${v.rule.errorSpan ?? '-'} → 문구 ${v.rule.errorFits ? '보여야 함' : '안 보여도 됨'}` +
          ` → ${needs.map((part) => fieldPartName(v, part)).join('·')}`
      const where = key === 'lyrics' ? `(${v.caretLine}번째 줄, 거울 글자 상자 ${glyph(v)})` : ''
      const text =
        `${cond.label} ${sc.key}${sc.variant ? `-${sc.variant}` : ''}(${sc.label}): 제출 직전 ${preText} → 전제 ${preOk} → ${submitText} → ` +
        `${LABELS[key]} 칸 포커스 ${v.focused}·오류 표시 ${v.invalid}, ` +
        `보이는 영역 y ${v.viewTop}~${v.viewBottom}(scrollY ${v.scrollY}${zoomText}): ${fieldPartText(v, 'label')}, ${fieldPartText(v, 'caret', caretTol)}` +
        `${where}, ${fieldPartText(v, 'error')}; ${ruleText} 모두 보임=${needOk}; ${align.text}` +
        `${extra ? `; ${extra.text}${extraSkipped ? '(전제가 아니어서 이 판정은 세지 않음)' : ''}` : ''}${resave ? `; ${resave.text}` : ''}` +
        (typed
          ? `; '${arg.typed}' 입력 → 오류 문구 사라짐 ${typed.cleared}, ${fieldPartText(typed.view, 'caret')}(scrollY ${typed.view.scrollY}) 보임=${fieldPartVisible(typed.view, 'caret')}`
          : '') +
        `, ${describeWrites(s)}, 주소 ${s.hash}` +
        `${fontOk ? '' : ' [글자 크기가 적용되지 않음]'}${env.zoomOk ? '' : ' [확대가 적용되지 않음]'}` +
        `${env.wheelMoved === false ? ` [휠로 움직이지 않음: ${LIST_WAIT_MS}ms 안에 scrollY·보이는 영역 위끝·왼끝이 그대로]` : ''}` +
        `${preStill && still && (typed === null || typed.still) ? '' : ' [스크롤이 멈추지 않음]'}${waitNote(shown)}`
      if (ok && !preOk) blocked(id, `${text} → 제출 직전 상태가 이 사례의 전제가 아니어서 시험하지 못함(미검증)`)
      else if (ok && !measured) {
        const why = calls === null || resave?.measured === false ? '앱 스크롤 호출 기록이 없어' : '커서 줄 줄 상자와 거울 글자 상자가 어긋나'
        blocked(id, `${text} → ${why} 측정을 믿을 수 없음(미검증)`)
      } else expectThat(id, ok, text)
      // g1이 높이들을 모아 경계 전제를 볼 때 쓴다(전제가 맞고 측정을 믿을 수 있어 실제로 시험한 높이만 센다)
      return { tested: preOk && measured, v0, v, calls: calls ?? [] }
    } finally {
      await context.close().catch(() => {})
    }
  }
  for (const sc of [...caretScenarios, ...viewScenarios]) {
    for (const slug of sc.conds) {
      await guard(id, () => runCaretCase(sc, caretConditions[slug]), `커서 줄 ${sc.key}${sc.variant ? `-${sc.variant}` : ''} ${slug}`)
    }
  }

  // 1-6. 일반 경로(확대 없음) 다시 저장: g1-frac-resave(팀장 5차 보정). 390 폭·휴대폰 흉내(MOBILE)·확대 없음, 브라우저 글자 크기 설정
  //      흉내(page.addStyleTag로 html{font-size:110%}·117%·130%. 실제 설정 메뉴를 쓴 것이 아니다), 제목만 넣은 빈 가사·커서 0, 레이블 위끝을
  //      헤더 아래끝 5px 위(헤더에 가려짐)에 두고 포커스 유지 흉내로 저장한다. 레이블~커서 줄이 한 화면과 1px 미만 차이인 높이에서
  //      앱이 위끝 맞춤 자리를 바깥쪽 정수로 내리면(floor) 아래끝이 1px 미만 넘치고, 같은 상태에서 다시 저장하면 그 넘침을 고치려고 1px
  //      더 움직였다(F16만 적용한 앱: 글자 110% 390x143에서 첫 저장 scrollY 343 → 다시 저장 344, 130% 390x168에서 407 → 408). 보정은 그때만
  //      안쪽으로(ceil) 올려 레이블 위끝이 8px 여백 안으로 1px 미만 들어가게 둔다(헤더에 가리지 않음).
  //      경계 높이는 앱의 식을 베끼지 않고 이 스크립트가 잰다. 같은 글자 크기·폭에 높이만 큰 390x900 폼에서 fieldView로 헤더 아래끝·레이블
  //      위끝·커서 줄 아래끝을 재고, '레이블~커서 줄 = 한 화면(보이는 영역 아래끝 - (헤더 아래끝 + 8))'이 되는 높이 Hc = 헤더 아래끝 + 8 +
  //      레이블~커서 줄을 구해 floor(Hc) - 1 ~ ceil(Hc) + 1 높이마다 저장한다(레이블과 첫 줄의 문서 안 자리는 화면 높이와 상관없다).
  //      높이마다 보는 것: 1-4와 같은 판정(포커스·오류 표시·쓰기 0회·주소), 커서 줄 보임(caretSlack), '정렬'(labelSlack), 레이블(g1Label),
  //      '다시 저장 이동 0'. 제출 직전 전제(g1Pre)가 다르면 미검증이다.
  //      헛통과 방지 전제: 시험한 높이 중 적어도 하나는 제출 직전 fieldView로 잰 '레이블~커서 줄 - 한 화면'이 1px 미만(경계 상태)이어야
  //      한다. 없으면(글꼴·브라우저가 달라 높이들이 경계를 비켜감 등) 높이별 줄이 다 맞아도 경계를 시험하지 못한 것이라 미검증이다.
  //      글자 110%와 130%는 F16만 적용한 앱이 움직이던 높이(143·168)가 이 스크립트가 잰 Hc(143.6·167.8)의 아래·위 서로 다른 쪽이다.
  //      117%는 경계 높이(152)에서 위끝 맞춤 양(-12.6px)의 소수부가 0.5보다 커, 보정의 안쪽 반올림(ceil, -12)을 가까운 정수(round, -13)로
  //      바꾼 앱은 아래끝이 넘친 채 남아 다시 저장 때 1px 움직인다(실측: 첫 저장 scrollY 379 → 366, 다시 저장 → 367). 110%·130%는 그
  //      양이 -13.1px라 ceil과 round가 같아 이 차이를 잡지 못한다.
  //      '정렬'은 레이블을 지킬 범위에 넣을지를 이 스크립트가 잰 레이블~커서 줄로 정하는데, 앱은 다른 복제 칸으로 커서 줄을 재 두 값이
  //      1px 가까이 어긋나고 그 부호도 글꼴마다 다르다(115% 390x149: 이 스크립트는 '한 화면에 들어감'(75.5 ≤ 75.6)으로 보는데 앱은
  //      들어가지 않는다고 보아 움직이지 않았다). 그래서 g1은 '정렬'에 레이블 경계(labelSlack = caretLineSlack, 줄 높이가 소수 px이면 1px)를
  //      써서, 레이블~커서 줄과 한 화면의 차가 그 폭 안이면 레이블을 넣은 해석과 뺀 해석 중 하나만 맞으면 되게 한다(alignCheck 설명.
  //      레이블~커서 줄이 한 화면보다 길면 커서 줄이 우선이고 레이블은 헤더 밑에 남을 수 있다: 점검표 10절 X1-N2). 레이블 판정(g1Label)의
  //      '움직이지 않음'도 같은 폭을 쓴다. 이렇게 하면 글꼴 지표가 다른 환경에서 경계 높이가 이 구간에 걸려도 맞는 앱을 실패로 적지 않는다
  //      (글자 101~150%를 1%씩 훑은 실측: 이 처리가 없으면 맞는 앱이 13개 글꼴에서 '정렬' 실패, 있으면 0개. 앱 판단과 이 스크립트 측정이
  //      어긋난 크기는 0.6px 이하였다).
  //      글자 크기는 높이 4개씩 시간이 들어 이 셋만 쓴다
  monitor.phase = 'P03-g1'
  const G1_HIDE = 5
  const G1_FONTS = [
    { variant: 'font110', percent: 110, fontPx: 17.6 },
    { variant: 'font117', percent: 117, fontPx: 18.72 },
    { variant: 'font130', percent: 130, fontPx: 20.8 },
  ]
  /** g1 기하: 같은 글자 크기에 높이만 큰 390x900 폼에서 제목만 넣고 가사 칸 커서 0에 포커스를 둔(스크롤 없이) 뒤 잰 fieldView */
  const g1Geometry = async (font) => {
    const context = await openContext(origin, { songsRaw: LEGACY_SONGS_RAW, viewport: { width: 390, height: 900 } })
    try {
      const page = await context.newPage()
      await page.goto(`${origin}/`)
      await waitList(page)
      await openNewFromList(page)
      await page.addStyleTag({ content: `html{font-size:${font.percent}%}` })
      await waitFor(page, (px) => getComputedStyle(document.documentElement).fontSize === `${px}px`, font.fontPx, LIST_WAIT_MS)
      await field(page, 'title').fill('제목')
      await keepFocusAt(page, 0)
      await waitViewSettled(page)
      const v = await fieldView(page, 'lyrics', T.lyricsError)
      if (!v.found) throw new Error('기하 폼에서 가사 칸·헤더를 찾지 못함')
      return v
    } finally {
      await context.close().catch(() => {})
    }
  }
  /** g1 전제(제출 직전): 확대 없음, 빈 가사·커서 0, 레이블 위끝이 헤더 아래끝보다 5±1px 위이고 아래끝은 헤더 아래끝 밑, 커서 줄 보임 */
  const g1Pre = (v0) => {
    const depth = v0.viewTop - v0.label.top
    const plain = !v0.rule.movable && (v0.vv === null || Math.abs(v0.vv.scale - 1) < 0.01)
    const ok =
      plain &&
      v0.value === '' &&
      v0.caretCollapsed &&
      v0.caretPos === 0 &&
      Math.abs(depth - G1_HIDE) <= 1 &&
      v0.label.bottom > v0.viewTop &&
      fieldPartVisible(v0, 'caret')
    return {
      ok,
      text:
        `확대 없음 ${plain}(배율 ${r1(v0.vv?.scale)}), 빈 가사 ${v0.value === ''}·커서 ${v0.caretPos}, 레이블 ${r1(v0.label.top)}~${r1(v0.label.bottom)}` +
        `(위끝이 헤더 아래끝 ${v0.headerBottom}보다 ${r1(depth)}px 위, ${G1_HIDE}±1이어야 함), ${fieldPartText(v0, 'caret')}(scrollY ${v0.scrollY})`,
    }
  }
  /**
   * g1 레이블 판정. 앱이 스크롤했으면(가려진 레이블을 드러내려 한 것) 레이블 위끝이 헤더 아래끝 + 8px에 ±1px로 와 헤더에 가리지 않아야
   * 한다. 스크롤하지 않았으면 레이블~커서 줄이 한 화면보다 caretLineSlack(줄 높이가 소수 px이면 1px) 넘게 작지 않거나(앱 규칙상 레이블을
   * 버려도 되는 경우. 이 폭은 앱과 이 스크립트의 커서 줄 측정 차이 몫으로 '정렬'의 레이블 경계와 같다) 레이블이 보여야 한다. 위끝 차·
   * 아래끝 차와 경계 전제에 쓰는 '레이블~커서 줄 - 한 화면'을 함께 적는다
   */
  const g1Label = (v, v0, calls) => {
    const dTop = v.label.top - (v.viewTop + REVEAL_GAP)
    const dBottom = v.caret.bottom - v.viewBottom
    const diff = v0.rule.labelSpan - v0.rule.room
    const slack = caretLineSlack(v0)
    const moved = calls.length > 0
    const notHidden = v.label.top >= v.viewTop
    const ok = moved ? notHidden && Math.abs(dTop) <= 1 : diff > -slack || fieldPartVisible(v, 'label')
    return {
      ok,
      text:
        `헤더 아래끝 ${v.headerBottom}·한 화면 ${r1(v.viewTop + REVEAL_GAP)}~${v.viewBottom}(${v.rule.room}px), 레이블 위끝 ${r1(v.label.top)}` +
        `(위끝 차 ${r1(dTop)}px, 헤더에 가리지 않음 ${notHidden})·커서 줄 아래끝 ${r1(v.caret.bottom)}(아래끝 차 ${r1(dBottom)}px), ` +
        `제출 직전 레이블~커서 줄 ${v0.rule.labelSpan} - 한 화면 ${v0.rule.room} = ${r1(diff)}px${Math.abs(diff) < 1 ? '(1px 미만: 경계)' : ''}, ` +
        `첫 저장 scrollY ${v0.scrollY}→${v.scrollY}·앱 스크롤 호출 ${calls.length}회 → ` +
        (moved
          ? `레이블이 헤더 아래 8px에 ±1px로 옴=${ok}`
          : `움직이지 않음: 레이블~커서 줄이 한 화면보다 ${slack}px 넘게 작지 않거나 레이블이 보임=${ok}`),
    }
  }
  for (const font of G1_FONTS) {
    const name = `g1-frac-resave-${font.variant}`
    const geo = await guard(id, () => g1Geometry(font), `커서 줄 ${name} 기하(390x900)`)
    if (!geo) continue
    const Hc = geo.headerBottom + REVEAL_GAP + geo.rule.labelSpan
    const heights = []
    for (let h = Math.floor(Hc) - 1; h <= Math.ceil(Hc) + 1; h += 1) heights.push(h)
    const sc = {
      key: 'g1-frac-resave',
      variant: font.variant,
      label:
        `브라우저 글자 크기 설정 흉내(html{font-size:${font.percent}%} 스타일을 넣음), 제목만·빈 가사·커서 0, ` +
        `레이블 위끝을 헤더 아래끝 ${G1_HIDE}px 위에 둠, 포커스 유지 흉내`,
      style: `html{font-size:${font.percent}%}`,
      fontPx: font.fontPx,
      submit: 'keep',
      typed: false,
      shot: 'saved',
      resaveShot: true,
      resave: true,
      caretSlack: true,
      labelSlack: true,
      needs: () => ['caret'],
      pre: g1Pre,
      check: g1Label,
      checkNeedsPremise: true,
      async prepare(page) {
        await field(page, 'title').fill('제목')
        await keepFocusAt(page, 0)
        await waitViewSettled(page)
        const v = await fieldView(page, 'lyrics', T.lyricsError)
        await page.evaluate((dy) => window.scrollBy(0, dy), Math.round(v.label.top - (v.viewTop - G1_HIDE)))
      },
    }
    const tested = []
    for (const h of heights) {
      const cond = { slug: `390x${h}`, label: `390x${h}`, viewport: { width: 390, height: h }, font: null }
      const r = await guard(id, () => runCaretCase(sc, cond), `커서 줄 ${name} ${cond.slug}`)
      if (r && r.tested) tested.push({ h, span: r.v0.rule.labelSpan, room: r.v0.rule.room, diff: r.v0.rule.labelSpan - r.v0.rule.room })
    }
    const edge = tested.filter((t) => Math.abs(t.diff) < 1)
    const text =
      `글자 ${font.percent}% ${name} 경계 전제: 기하(390x900) 헤더 아래끝 ${geo.headerBottom}·레이블 위끝 ${geo.label.top}·커서 줄 아래끝 ` +
      `${geo.caret.bottom} → 레이블~커서 줄 ${geo.rule.labelSpan} → Hc = ${geo.headerBottom} + ${REVEAL_GAP} + ${geo.rule.labelSpan} = ${r1(Hc)} → ` +
      `높이 ${heights.join('·')}; 시험한 높이의 제출 직전 '레이블~커서 줄 - 한 화면'(fieldView) ` +
      `${tested.map((t) => `${t.h}: ${t.span} - ${t.room} = ${r1(t.diff)}`).join(', ') || '없음'} → 1px 미만(경계 상태) 높이 ` +
      `${edge.map((t) => t.h).join('·') || '없음'}`
    if (edge.length > 0) expectThat(id, true, `${text} → 경계 상태를 시험함`)
    else blocked(id, `${text} → 경계 상태 높이가 없어 앱이 1px 안팎에서 판단하는 경우를 시험하지 못함(미검증)`)
  }

  // 2. 이탈 확인: 신규·수정 × 앱 '취소'·브라우저 뒤로가기 × '머무르기'·'나가기'
  monitor.phase = 'P03-leave'
  const context = await openContext(origin, { songsRaw: LEGACY_SONGS_RAW })
  try {
    for (const mode of ['new', 'edit']) {
      for (const via of ['app', 'browser']) {
        for (const choice of ['stay', 'leave']) {
          const label = `${mode === 'new' ? '신규' : '수정'}·${via === 'app' ? "앱 '취소'" : '브라우저 뒤로가기'}·${choice === 'stay' ? T.stay : T.leave}`
          const page = await context.newPage()
          await guard(
            id,
            async () => {
              await page.goto(`${origin}/`)
              await waitList(page)
              if (mode === 'new') {
                await openNewFromList(page)
                await fillForm(page, { title: '이탈 확인 초안', lyrics: '초안 가사\n  들여쓴 줄' })
              } else {
                await openCard(page, target.id)
                await openEditFromViewer(page)
                await fillForm(page, { title: `${target.title} 고침`, artist: '' })
              }
              await resetCounters(page)
              const dirty = await readScreen(page)
              const bu0 = beforeUnloadCount(page)
              if (via === 'app') await button(page, T.cancel).click()
              else await browserBack(page)
              await waitDialog(page, T.leaveConfirm)
              await waitHash(page, dirty.hash)
              let s = await readScreen(page)
              const focus = await activeInfo(page)
              expectThat(
                id,
                s.dialog?.role === 'alertdialog' &&
                  s.dialog.modal === 'true' &&
                  sameArray(s.dialog.buttons, [T.stay, T.leave]) &&
                  s.openDialogs === 1 &&
                  s.showModal === 1 &&
                  focus.inDialog &&
                  focus.name === T.stay &&
                  s.hash === dirty.hash &&
                  s.form &&
                  beforeUnloadCount(page) === bu0,
                `[${label}] 대화상자 ${s.openDialogs}개(showModal ${s.showModal}회, role ${s.dialog?.role}, aria-modal ${s.dialog?.modal}, 이름 "${s.dialog?.name}", 버튼 ${fmt(s.dialog?.buttons)}), ` +
                  `처음 포커스 ${describeActive(focus)}, 주소 ${s.hash}(이동 전 ${dirty.hash}), 폼 유지 ${s.form}, 브라우저 기본 확인(beforeunload) ${beforeUnloadCount(page) - bu0}회`,
              )
              if (mode === 'new' && via === 'browser' && choice === 'stay') await shot(page, 'P03-2-leave-dialog-browser-back.png')
              if (choice === 'stay') {
                await dialogButton(page, T.stay).click()
                await waitNoDialog(page)
                s = await readScreen(page)
                expectThat(
                  id,
                  s.hash === dirty.hash &&
                    s.state?.idx === dirty.state?.idx &&
                    s.length === dirty.length &&
                    s.form &&
                    fmt(formValues(s)) === fmt(formValues(dirty)) &&
                    s.showModal === 1 &&
                    songTouches(s).length === 0,
                  `[${label}] 머무르기 → 같은 주소 ${s.hash}(history idx ${s.state?.idx}, length ${dirty.length} → ${s.length}), 초안 그대로=${fmt(formValues(s)) === fmt(formValues(dirty))}, ` +
                    `대화상자 ${s.showModal}회만, ${describeWrites(s)}`,
                )
                if (via === 'browser') {
                  // 거절 뒤 다시 뒤로가기: 다시 묻고, 이번에는 나가기
                  await browserBack(page)
                  await waitDialog(page, T.leaveConfirm)
                  await waitHash(page, dirty.hash)
                  s = await readScreen(page)
                  const again = s.showModal === 2 && s.openDialogs === 1 && s.hash === dirty.hash
                  await dialogButton(page, T.leave).click()
                  await waitLeaveDestination(page, mode, target)
                  const out = await readScreen(page)
                  expectThat(
                    id,
                    again &&
                      leaveDestinationOk(out, mode, target) &&
                      songTouches(out).length === 0 &&
                      out.raw === dirty.raw &&
                      out.showModal === 2 &&
                      beforeUnloadCount(page) === bu0,
                    `[${label}] 거절 뒤 다시 뒤로가기 → 다시 물음(showModal 누적 ${s.showModal}회, 주소 ${s.hash}) → 나가기 → ${describeDestination(out)}, ` +
                      `${describeWrites(out)}, 나간 뒤 대화상자 추가 ${out.showModal - 2}회, beforeunload ${beforeUnloadCount(page) - bu0}회`,
                  )
                }
              } else {
                await dialogButton(page, T.leave).click()
                await waitLeaveDestination(page, mode, target)
                s = await readScreen(page)
                expectThat(
                  id,
                  leaveDestinationOk(s, mode, target) &&
                    songTouches(s).length === 0 &&
                    s.raw === dirty.raw &&
                    s.openDialogs === 0 &&
                    s.showModal === 1 &&
                    beforeUnloadCount(page) === bu0,
                  `[${label}] 나가기 → ${describeDestination(s)}, 저장 원문 그대로=${s.raw === dirty.raw}, ${describeWrites(s)}, 대화상자 ${s.showModal}회(다시 묻지 않음), beforeunload ${beforeUnloadCount(page) - bu0}회`,
                )
              }
            },
            label,
          )
          await page.close().catch(() => {})
        }
      }
    }

    // 3. 원래 값으로 되돌린 폼은 묻지 않음(앱 취소·브라우저 뒤로가기·새로고침), 변경 중 새로고침은 브라우저 기본 확인
    monitor.phase = 'P03-revert'
    const page = await context.newPage()
    await guard(
      id,
      async () => {
        await page.goto(`${origin}/`)
        await waitList(page)
        await openNewFromList(page)
        await fillForm(page, { title: '잠깐 입력', lyrics: '잠깐' })
        await fillForm(page, { title: '', lyrics: '' })
        await resetCounters(page)
        let bu0 = beforeUnloadCount(page)
        await page.reload()
        await waitForm(page, T.newHeading)
        let s = await readScreen(page)
        expectThat(id, beforeUnloadCount(page) === bu0, `신규 폼에 입력했다가 지움 → 새로고침: beforeunload 대화상자 ${beforeUnloadCount(page) - bu0}회`)
        await fillForm(page, { title: '되돌릴 제목' })
        await fillForm(page, { title: '' })
        await button(page, T.cancel).click()
        await waitList(page)
        s = await readScreen(page)
        expectThat(
          id,
          isListHash(s.hash) && s.showModal === 0 && s.openDialogs === 0,
          `신규 폼 입력 후 원래 값(빈 값)으로 되돌림 → '취소' → 바로 목록(주소 "${s.hash}"), 대화상자 ${s.showModal}회`,
        )
        await openCard(page, target.id)
        await openEditFromViewer(page)
        await resetCounters(page)
        await fillForm(page, { title: `${target.title}!!`, artist: '바뀐 가수' })
        await fillForm(page, { title: target.title, artist: target.artist })
        await browserBack(page)
        await waitViewer(page, target.id)
        s = await readScreen(page)
        expectThat(
          id,
          s.showModal === 0 && s.openDialogs === 0 && s.headerH1 === target.title && songTouches(s).length === 0,
          `수정 폼 제목·가수를 바꿨다가 원래 값으로 되돌림 → 브라우저 뒤로가기 → 바로 뷰어 ${s.hash}, 대화상자 ${s.showModal}회, ${describeWrites(s)}`,
        )
        await openEditFromViewer(page)
        await fillForm(page, { title: `${target.title} 변경 중` })
        // 입력 직후 리스너(판정, Z3-N4). fill이 끝난 바로 다음 평가에서 대기 없이 리스너 수를 한 번 읽는다(INIT_SCRIPT의 beforeUnload
        // 계측). 입력(input 이벤트)은 React에서 이산(discrete) 이벤트라 그 렌더의 useEffect(useLeaveGuard의 리스너 등록)가 같은 작업
        // 안에서 동기로 끝난다. 그래서 맞는 앱이면 fill이 끝났을 때 리스너가 이미 있다(6차 실측: 이 순서를 따른 하네스로 보통 100회·
        // CPU 4배 느림 50회·다른 verify-phase2와 동시 50회 모두 1개, 0개 0회). 0개면 X다: 사용자는 입력한 바로 다음 순간에도
        // 새로고침할 수 있고, 아래 조건 대기만으로 판정하면 리스너를 늦게 다는 앱(5차 반박 검증의 BU-DELAY: 1초 뒤 등록)이 통과한다.
        // 다시 읽거나 다시 시도하지 않는다
        const unloadNow = await page.evaluate(() => window.__p2.beforeUnload().listeners)
        // 새로고침 전 조건 대기: 입력 직후 없던 리스너가 최대 5초 안에 늦게 생기는지(늦은 등록), 끝내 안 생기는지, 입력 직후 있던
        // 리스너가 그 사이 사라져 5초 안에 다시 생기지 않는지(V2-N3)를 가른다. Playwright의 waitForFunction은 조건을 곧바로 한 번
        // 검사하므로 입력 직후 있었고 그대로면 곧바로 끝나 판정이 늦어지지 않는다. 판정 조건에서도 빼지 않았다: 입력 직후 있던 리스너가
        // 남아 있으면 늘 참이라 결과를 바꾸지 않지만, 사라져 다시 생기지 않았으면 거짓이라 X가 된다(그대로 새로고침하면 경고가 뜨지
        // 않을 상태라 맞는 X다. 입력 직후 1개 이상만으로는 통과하지 않는다). 새로고침보다 늦게 사라지는 리스너(달고 10ms·50ms 뒤에 떼는
        // 앱)는 이 대기로도 대화상자 수로도 가르지 못한다(7·8차 실측 통과, 머리말 P03).
        // 대기 바로 뒤에 리스너 수를 한 번 더 읽고, 사용자 활성화(navigator.userActivation.hasBeenActive)도 함께 남긴다(브라우저는
        // 조작이 없던 문서의 beforeunload 확인을 생략할 수 있어, 4차 검증의 '33회 중 1회 대화상자 0회'(원인 미확인) 같은 일이 다시 나면
        // 원인을 가르는 기록이 된다). 새로고침은 한 번뿐이고 대화상자 0회를 다시 시도로 덮지 않는다
        const unloadArmed = await page
          .waitForFunction(() => window.__p2.beforeUnload().listeners > 0, undefined, { timeout: 5000 })
          .then(() => true, () => false)
        const unload = await page.evaluate(() => ({
          ...window.__p2.beforeUnload(),
          activation: navigator.userActivation ? navigator.userActivation.hasBeenActive : null,
        }))
        bu0 = beforeUnloadCount(page)
        await page.reload()
        await waitForm(page, T.editHeading)
        s = await readScreen(page)
        // 원인 문구는 새로고침이 끝난 뒤에 정한다(8차, 7차 T2-NF2). 전에는 새로고침 전에 입력 직후 읽기(unloadNow)와 조건 대기
        // 결과(unloadArmed)만 보고 정해, 대기의 첫 검사 뒤에 리스너가 사라져 대기 뒤 읽기가 0개이거나 새로고침 때 대화상자가 0회라
        // X인 줄에도 '확인'이 찍혔다(7차 T2: 달고 2·3·5ms 뒤에 떼는 앱 변이). 이제 대기 뒤 읽은 수와 새로고침 때 대화상자 수,
        // 다시 연 폼까지 보고 X이면 X가 된 까닭을, 통과이면 '확인'을 적는다(갈래와 각 갈래가 나온 변이는 unloadCauseText 설명).
        // 판정식은 그대로다
        const unloadWaitText = unloadCauseText({
          now: unloadNow,
          armed: unloadArmed,
          after: unload.listeners,
          dialogs: beforeUnloadCount(page) - bu0,
          titleSame: s.fields.title.value === target.title,
          rawSame: s.raw === LEGACY_SONGS_RAW,
        })
        expectThat(
          id,
          unloadNow > 0 &&
            unloadArmed &&
            beforeUnloadCount(page) === bu0 + 1 &&
            s.fields.title.value === target.title &&
            s.raw === LEGACY_SONGS_RAW,
          `수정 폼 변경 중 새로고침(문서를 떠나는 이동) → 브라우저 기본 확인(beforeunload) ${beforeUnloadCount(page) - bu0}회 → 수락 → 저장 없이 다시 열림(제목 "${s.fields.title.value}"); ` +
            `입력 직후(대기 없이) beforeunload 리스너 ${unloadNow}개(1개 이상이어야 함), ` +
            `새로고침 전 조건 대기(원인 기록): beforeunload 리스너 ${unload.listeners}개(등록 ${unload.adds}·해제 ${unload.removes}회) ${unloadWaitText}, 사용자 활성화 ${unload.activation}`,
        )
      },
      '원복·beforeunload',
    )
    await page.close().catch(() => {})

    // 4. 저장 성공 뒤에는 경고 없음, 저장 뒤 뒤로가기로 폼에 다시 들어가지 않음
    monitor.phase = 'P03-after-save'
    const page2 = await context.newPage()
    await guard(
      id,
      async () => {
        await page2.goto(`${origin}/`)
        await waitList(page2)
        await openNewFromList(page2)
        await fillForm(page2, { title: '저장 뒤 경고 없음', lyrics: '저장 뒤 경고 없음 가사' })
        await resetCounters(page2)
        await button(page2, T.save).click()
        await waitFor(page2, () => location.hash.startsWith('#/song/') && document.querySelector('main[aria-label="가사"]') !== null)
        let bu0 = beforeUnloadCount(page2)
        await browserBack(page2)
        await waitList(page2)
        let s = await readScreen(page2)
        expectThat(
          id,
          isListHash(s.hash) && !s.form && s.showModal === 0 && beforeUnloadCount(page2) === bu0,
          `신규 저장 성공 → 뷰어 → 브라우저 뒤로가기 → 목록(주소 "${s.hash}", 폼 재진입 없음), 대화상자 ${s.showModal}회, beforeunload ${beforeUnloadCount(page2) - bu0}회`,
        )
        await openCard(page2, target.id)
        await openEditFromViewer(page2)
        await fillForm(page2, { lyrics: `${target.lyrics}\n추가한 줄` })
        await resetCounters(page2)
        await button(page2, T.save).click()
        await waitViewer(page2, target.id)
        bu0 = beforeUnloadCount(page2)
        await page2.reload()
        await waitViewer(page2, target.id)
        s = await readScreen(page2)
        const reloadQuiet = beforeUnloadCount(page2) === bu0
        await browserBack(page2)
        await waitList(page2)
        s = await readScreen(page2)
        expectThat(
          id,
          reloadQuiet && isListHash(s.hash) && !s.form && s.showModal === 0 && findSong(s.raw, target.id)?.lyrics === `${target.lyrics}\n추가한 줄`,
          `수정 저장 성공 → 원래 뷰어 → 새로고침(beforeunload ${reloadQuiet ? '0회' : '있음'}) → 브라우저 뒤로가기 → 목록(주소 "${s.hash}", 폼 ${s.form}), 대화상자 ${s.showModal}회`,
        )
      },
      '저장 뒤',
    )
    await page2.close().catch(() => {})

    // 5. 직접 연 #/new·#/edit/<id>에서 앱 '취소'
    monitor.phase = 'P03-direct'
    for (const mode of ['new', 'edit']) {
      for (const dirtyForm of [false, true]) {
        const label = `직접 연 ${mode === 'new' ? '#/new' : `#/edit/${target.id}`}·${dirtyForm ? '변경 후 취소 → 나가기' : '변경 없이 취소'}`
        const page3 = await context.newPage()
        await guard(
          id,
          async () => {
            await page3.goto(`${origin}/${mode === 'new' ? '#/new' : editHash(target.id)}`)
            await waitForm(page3, mode === 'new' ? T.newHeading : T.editHeading)
            if (dirtyForm) await fillForm(page3, { title: '직접 연 폼 초안' })
            await resetCounters(page3)
            const before = await readScreen(page3)
            await button(page3, T.cancel).click()
            if (dirtyForm) {
              await waitDialog(page3, T.leaveConfirm)
              await dialogButton(page3, T.leave).click()
            }
            await waitLeaveDestination(page3, mode, target)
            const s = await readScreen(page3)
            const hashOk = mode === 'new' ? s.hash === '#/' : s.hash === songHash(target.id)
            expectThat(
              id,
              leaveDestinationOk(s, mode, target) && hashOk && s.length === before.length && s.showModal === (dirtyForm ? 1 : 0) && songTouches(s).length === 0,
              `[${label}] → ${describeDestination(s)}, history.length ${before.length} → ${s.length}(현재 항목을 바꿈), 대화상자 ${s.showModal}회, ${describeWrites(s)}`,
            )
          },
          label,
        )
        await page3.close().catch(() => {})
      }
    }
  } finally {
    await context.close().catch(() => {})
  }
}

/** 저장 없이 떠난 뒤의 목적지: 신규는 목록, 수정은 원래 뷰어 */
async function waitLeaveDestination(page, mode, target) {
  if (mode === 'new') await waitList(page)
  else await waitViewer(page, target.id)
}
/** 신규는 목록, 수정은 그 곡의 뷰어(지금 저장된 제목·가사를 그대로 보여 줌) */
function leaveDestinationOk(s, mode, target) {
  if (mode === 'new') return isListHash(s.hash) && !s.form && s.h1s[0] === APP_NAME
  const stored = findSong(s.raw, target.id)
  return s.hash === songHash(target.id) && !s.form && stored !== null && s.headerH1 === stored.title.trim() && s.viewer?.text === stored.lyrics
}
const describeDestination = (s) => (s.form ? `폼 그대로(${s.hash})` : s.viewer ? `뷰어 ${s.hash} "${s.headerH1}"` : `목록(주소 "${s.hash}")`)
/**
 * 지금 화면을 주소로 판단한 이름과 주소·헤더 제목. describeDestination은 폼이면 '그대로'라 적고 가사 본문이 없는 뷰어(없는 곡·손상
 * 안내)를 목록으로 적으므로, 목록에서 '곡 추가'가 눌려 신규 폼이 열렸거나 저장 뒤 안내 뷰어로 간 경우를 구분해 적을 때 쓴다
 */
const describeScreen = (s) => `${screenOf(s.hash)}(주소 "${s.hash}"${s.headerH1 ? `, 제목 "${s.headerH1}"` : ''})`
/**
 * P03 '수정 폼 변경 중 새로고침' 줄의 원인 문구(판정에는 쓰지 않는다. 판정식은 scenarioP03의 expectThat 조건 그대로). 새로고침이
 * 끝난 뒤 관찰로 정한다: now 입력 직후(대기 없이) 읽은 리스너 수, armed 조건 대기(최대 5초) 결과, after 조건 대기 바로 뒤에 읽은
 * 리스너 수, dialogs 새로고침 때 뜬 beforeunload 확인 대화상자 수, titleSame·rawSame 다시 연 폼 제목·저장 원문이 원래 값인지.
 * 판정은 now > 0·armed·dialogs === 1·titleSame·rawSame이 모두 참일 때만 통과이므로, 아래는 판정식 순서(입력 직후 → 조건 대기 →
 * 대화상자 → 다시 연 폼)로 처음 어긋난 것을 적고 '확인'은 통과이면서 대기 뒤 읽기에서도 리스너가 있었을 때만 돌려준다(통과 줄에는
 * '확인' 또는 대기 뒤 0개 갈래만, X 줄에는 '확인'이 나오지 않는다). 갈래(괄호 안은 그 갈래를 실제로 낸 앱이다. 7·8차에 앱 코드를
 * 바꾼 변이로 본 것이고, 같은 앱도 실행마다 사라지는 때가 달라 여러 갈래로 갈린다):
 * - armed 거짓, now > 0: '입력 직후에는 있었으나 사라짐(5초 안에 다시 생기지 않음)'. 입력 직후 읽기와 조건 대기의 첫 검사 사이에
 *   사라짐(달고 1·2·3ms 뒤에 떼는 앱)
 * - armed 거짓, now 0: '5초 안에 생기지 않음'(0ms 타이머나 1ms 뒤에 떼는 앱, onbeforeunload 속성으로 거는 앱)
 * - armed 참, now 0: '입력 직후에는 없다가 늦게 생김(늦은 등록)'(1초 뒤 등록, 한 프레임 미룬 등록의 일부 실행)
 * - 그 밖에 dialogs 0, after 0: '조건 대기 뒤 읽을 때 사라짐(새로고침 전)'. 조건 대기의 첫 검사는 리스너를 봤으나 바로 다음 읽기
 *   전에 사라짐(달고 2·3·5ms 뒤에 떼는 앱. 7차까지의 문구는 이 X 줄에 '확인'을 적었다)
 * - dialogs 0, after > 0: '리스너는 있었으나 새로고침 때 확인 대화상자 0회(…)'. 대기 뒤 읽기 다음, 새로고침의 beforeunload 전에
 *   사라졌거나(달고 5ms 뒤에 떼는 앱. 7차까지의 문구는 이 X 줄에도 '확인'을 적었다), 처리기가 확인을 요청하지 않았거나
 *   (preventDefault·returnValue를 뺀 앱), 브라우저가 확인을 생략함(사용자 활성화 없음 등. 재현하지 못했다. 줄 끝의 사용자 활성화
 *   값을 함께 본다)
 * - dialogs 2 이상: '리스너는 있었으나 새로고침 때 확인 대화상자 n회(1회여야 함)'(재현하지 못했다. 관찰 조합 계산으로만 확인)
 * - dialogs 1인데 다시 연 폼 제목이나 저장 원문이 원래 값이 아님: '리스너·확인 대화상자는 맞으나 다시 연 폼이 원래 값이 아님(…)'
 *   (처리기 안에서 저장 원문을 바꾸는 앱)
 * - 통과인데 after 0: '조건 대기 뒤 읽을 때는 0개였으나 새로고침 때 확인 대화상자 1회'(대기 뒤 읽기와 새로고침 사이에 다시 생긴
 *   경우. 재현하지 못했다. 관찰 조합 계산으로만 확인)
 * - 통과: '확인'
 */
function unloadCauseText({ now, armed, after, dialogs, titleSame, rawSame }) {
  if (!armed) return now > 0 ? '입력 직후에는 있었으나 사라짐(5초 안에 다시 생기지 않음)' : '5초 안에 생기지 않음'
  if (!(now > 0)) return '입력 직후에는 없다가 늦게 생김(늦은 등록)'
  if (dialogs === 0) {
    return after > 0
      ? '리스너는 있었으나 새로고침 때 확인 대화상자 0회(새로고침 직전에 사라졌거나, 처리기가 확인을 요청하지 않았거나, 브라우저가 확인을 생략. 사용자 활성화 값을 함께 본다)'
      : '조건 대기 뒤 읽을 때 사라짐(새로고침 전)'
  }
  if (dialogs !== 1) return `리스너는 있었으나 새로고침 때 확인 대화상자 ${dialogs}회(1회여야 함)`
  if (!titleSame || !rawSame) return `리스너·확인 대화상자는 맞으나 다시 연 폼이 원래 값이 아님(제목 원래 값 ${titleSame}, 저장 원문 그대로 ${rawSame})`
  return after > 0 ? '확인' : '조건 대기 뒤 읽을 때는 0개였으나 새로고침 때 확인 대화상자 1회'
}

// ───────────────────────── P04 검색·별 ─────────────────────────

/**
 * 목록 머리와 위쪽 고정 검색창의 화면 위치(R4-3 단계의 전제와 판정). 좌표는 화면 기준 px(반올림)이다.
 * - bar: 고정 검색창 영역(입력창을 감싼 position: sticky 요소)의 위·아래끝·높이, barBottom: 그 아래끝(못 찾으면 입력창 아래끝)
 * - toggle: '즐겨찾기만 보기', status: 결과 수 문구(role=status), card: firstId 카드
 * - scrollY, maxScroll(끝까지 내렸을 때의 scrollY), viewportH, focused(검색 입력에 포커스)
 */
async function listHeadView(page, firstId = null) {
  return page.evaluate((cardId) => {
    const clean = (text) => String(text ?? '').replace(/\s+/g, ' ').trim()
    const input = document.querySelector('input[type="search"]')
    let bar = input
    while (bar && getComputedStyle(bar).position !== 'sticky') bar = bar.parentElement
    const toggle = Array.from(document.querySelectorAll('button')).find((b) => !b.closest('dialog') && clean(b.textContent) === '즐겨찾기만 보기') ?? null
    const box = (el) => {
      if (!el) return null
      const r = el.getBoundingClientRect()
      return { top: Math.round(r.top), bottom: Math.round(r.bottom), left: Math.round(r.left), right: Math.round(r.right), height: Math.round(r.height) }
    }
    const card = cardId === null ? null : (Array.from(document.querySelectorAll('a[data-song-id]')).find((a) => a.dataset.songId === cardId) ?? null)
    return {
      bar: box(bar),
      sticky: bar !== null,
      barBottom: Math.round((bar ?? input)?.getBoundingClientRect().bottom ?? 0),
      toggle: box(toggle),
      status: box(document.querySelector('main [role="status"]')),
      card: box(card),
      scrollY: Math.round(window.scrollY),
      maxScroll: Math.round(document.documentElement.scrollHeight - window.innerHeight),
      viewportH: window.innerHeight,
      focused: input !== null && document.activeElement === input,
    }
  }, firstId)
}

async function scenarioP04(origin) {
  const id = 'P04'
  monitor.phase = 'P04'
  await guard(
    id,
    () =>
      withPage(origin, { songsRaw: QA_RAW }, async (page) => {
        await page.goto(`${origin}/`)
        await waitList(page)
        let s = await readScreen(page)
        // 검색어·필터 없는 전체 목록(QA_RAW 4곡의 표시 순서와 결과 수 문구)
        const FULL = { ids: ['C', 'A', 'B', 'D'], query: '', favoritesOnly: 'false', status: resultStatus(4, 4, false) }
        expectThat(
          id,
          sameArray(cardIds(s), FULL.ids) && s.search?.name === T.search && s.favoritesOnly === 'false' && s.resultStatus === FULL.status,
          `초기 목록 ${fmt(cardIds(s))}(기대 C, A, B, D), 검색 입력 이름 "${s.search?.name}", '${T.favoritesOnly}' aria-pressed ${s.favoritesOnly}, ` +
            `결과 수 문구 ${fmt(s.resultStatus)}(기대 ${fmt(FULL.status)})`,
        )
        const searchbox = page.getByRole('searchbox', { name: T.search })
        expectThat(id, (await searchbox.count()) === 1, `role searchbox '${T.search}' ${await searchbox.count()}개`)
        await resetCounters(page)
        const hash0 = s.hash
        const length0 = s.length

        // 1. QA 2절 검색 예시(실제 입력). 각 단계는 기대 상태(카드 순서·검색 입력값·결과 수 문구)가 될 때까지 조건 대기하고,
        //    시간 안에 되지 않으면 실패로 세며 그때 읽은 실제 목록을 남긴다(고정 대기 뒤 한 번 읽는 판정을 하지 않는다).
        //    검색어를 지우는 단계는 먼저 전체 목록으로 돌아온 것을 확인한 뒤 입력하므로, 직전 단계와 기대 결과가 같은 단계
        //    (' 별 ' → 'hARu')도 화면이 '전체 목록 → 기대 결과'로 실제로 바뀌어야 통과한다.
        //    공백뿐 검색어는 기대 결과(전체 목록)가 검색어 없는 목록과 같아 맨 앞에서 시험하면 아무것도 반영되지 않아도 통과하므로,
        //    결과가 다른 상태('moon' → B 하나)에서 입력창 내용을 바꿔 시험한다(R5-2: 순서를 바꿨다)
        const examples = [
          { query: ' 별 ', expect: ['C', 'A'], note: '제목' },
          { query: 'hARu', expect: ['C', 'A'], note: '가수(대소문자 무시)' },
          { query: 'moon', expect: ['B'], note: '제목' },
          { query: '   ', expect: ['C', 'A', 'B', 'D'], note: '공백뿐', replace: true, from: 'moon' },
          { query: '0012', expect: ['A'], note: 'TJ(선행 0)' },
          { query: '0054', expect: ['B'], note: '금영(선행 0)' },
          { query: '반딧불', expect: [], note: '가사에만 있음' },
        ]
        let prevSettled = true
        for (const ex of examples) {
          const filtered = ex.query.trim() !== ''
          const want = { ids: ex.expect, query: ex.query, favoritesOnly: 'false', status: resultStatus(4, ex.expect.length, filtered) }
          // 바꿔 넣는 단계는 직전 단계('moon' → B)가 확인돼야 '다른 결과에서 바뀌었다'고 말할 수 있다
          const fromOk = !ex.replace || prevSettled
          const cleared = await typeQuery(page, ex.query, { replace: ex.replace, clearedWant: ex.replace ? null : FULL })
          const { settled, inputMs } = await waitListStateTimed(page, want)
          s = await readScreen(page)
          const noMatchOk = ex.expect.length > 0 || (s.text.includes(T.noMatch) && s.buttons.includes(T.resetFilter))
          const text =
            `검색 ${fmt(ex.query)}(${ex.note}) → ${fmt(cardIds(s))}(기대 ${fmt(ex.expect)}), 결과 수 문구 ${fmt(s.resultStatus)}(기대 ${fmt(want.status)}), ` +
            `입력창 원문 유지=${s.search.value === ex.query}` +
            `${ex.expect.length === 0 ? `, '${T.noMatch}' ${s.text.includes(T.noMatch)}·'${T.resetFilter}' ${s.buttons.includes(T.resetFilter)}` : ''}, '${T.clearSearch}' 버튼 ${s.buttons.includes(T.clearSearch)}` +
            `${ex.replace ? `, ${fmt(ex.from)} 결과에서 입력창 내용을 바꿔 입력` : `, 입력 전 검색어 지움 → 전체 목록 확인 ${cleared}`}${waitNote(settled)}${tookNote(inputMs, '마지막 입력')}`
          if (!fromOk) {
            blocked(id, `${text} → 직전 단계(${fmt(ex.from)}) 결과를 확인하지 못해 '다른 결과에서 전체 목록으로 바뀜'을 판정할 수 없음(미검증)`)
          } else {
            expectThat(
              id,
              (ex.replace || cleared) &&
                settled &&
                sameArray(cardIds(s), ex.expect) &&
                s.search.value === ex.query &&
                s.resultStatus === want.status &&
                noMatchOk &&
                s.buttons.includes(T.clearSearch),
              text,
            )
          }
          prevSettled = settled
          if (ex.query === '반딧불') await shot(page, 'P04-1-search-lyrics-only-no-match.png')
        }

        // 2. moon + 즐겨찾기만 보기 → 0건 → X(검색어만 지움) / 다시 0건 → 필터 초기화(둘 다 해제)
        //    단계마다 기대 상태(카드·검색 입력값·토글 aria-pressed·결과 수 문구)를 조건 대기한다
        const moonCleared = await typeQuery(page, 'moon', { clearedWant: FULL })
        const moonWant = { ids: ['B'], query: 'moon', favoritesOnly: 'false', status: resultStatus(4, 1, true) }
        const moonWait = await waitListStateTimed(page, moonWant)
        const moonSettled = moonWait.settled
        s = await readScreen(page)
        const moonText = `'moon' 입력(전체 목록 확인 ${moonCleared}) → ${fmt(cardIds(s))}·${fmt(s.resultStatus)}${waitNote(moonSettled)}${tookNote(moonWait.inputMs, '마지막 입력')}`
        await button(page, T.favoritesOnly).click()
        const zeroWant = { ids: [], query: 'moon', favoritesOnly: 'true', status: resultStatus(4, 0, true) }
        let wait = await waitListStateTimed(page, zeroWant)
        let settled = wait.settled
        s = await readScreen(page)
        expectThat(
          id,
          moonCleared && moonSettled && settled && s.cards.length === 0 && s.text.includes(T.noMatch) && s.favoritesOnly === 'true' && s.resultStatus === zeroWant.status,
          `${moonText} → '${T.favoritesOnly}' → 카드 ${s.cards.length}개, '${T.noMatch}' ${s.text.includes(T.noMatch)}, 토글 aria-pressed ${s.favoritesOnly}, ` +
            `결과 수 문구 ${fmt(s.resultStatus)}(기대 ${fmt(zeroWant.status)})${waitNote(settled)}${tookNote(wait.clickMs, '누른 뒤')}`,
        )
        await shot(page, 'P04-2-moon-favorites-only.png')
        await button(page, T.clearSearch).click()
        const favWant = { ids: ['C', 'A'], query: '', favoritesOnly: 'true', status: resultStatus(4, 2, true) }
        wait = await waitListStateTimed(page, favWant)
        settled = wait.settled
        s = await readScreen(page)
        expectThat(
          id,
          settled &&
            s.search.value === '' &&
            s.search.focused &&
            s.favoritesOnly === 'true' &&
            sameArray(cardIds(s), ['C', 'A']) &&
            s.resultStatus === favWant.status &&
            !s.buttons.includes(T.clearSearch),
          `X('${T.clearSearch}') → 검색어 ${fmt(s.search.value)}, 입력창 포커스 ${s.search.focused}, 즐겨찾기만 보기 유지 ${s.favoritesOnly}, 카드 ${fmt(cardIds(s))}(기대 C, A), ` +
            `결과 수 문구 ${fmt(s.resultStatus)}(기대 ${fmt(favWant.status)}), X 버튼 사라짐 ${!s.buttons.includes(T.clearSearch)}${waitNote(settled)}${tookNote(wait.clickMs, '누른 뒤')}`,
        )
        const againCleared = await typeQuery(page, 'moon', { clearedWant: favWant })
        const zeroAgainWait = await waitListStateTimed(page, zeroWant)
        const zeroAgainSettled = zeroAgainWait.settled
        s = await readScreen(page)
        const zeroAgain = againCleared && zeroAgainSettled && s.cards.length === 0 && s.favoritesOnly === 'true'
        const zeroAgainText = `다시 'moon' + 즐겨찾기만 보기 → ${fmt(cardIds(s))}·${fmt(s.resultStatus)}(0건=${zeroAgain})${waitNote(zeroAgainSettled)}${tookNote(zeroAgainWait.inputMs, '마지막 입력')}`
        await button(page, T.resetFilter).click()
        wait = await waitListStateTimed(page, FULL)
        settled = wait.settled
        s = await readScreen(page)
        expectThat(
          id,
          zeroAgain && settled && s.search.value === '' && s.favoritesOnly === 'false' && sameArray(cardIds(s), FULL.ids) && s.resultStatus === FULL.status,
          `${zeroAgainText} → '${T.resetFilter}' → 검색어 ${fmt(s.search.value)}, 토글 ${s.favoritesOnly}, 카드 ${fmt(cardIds(s))}(기대 C, A, B, D), ` +
            `결과 수 문구 ${fmt(s.resultStatus)}(기대 ${fmt(FULL.status)})${waitNote(settled)}${tookNote(wait.clickMs, '누른 뒤')}`,
        )
        expectThat(
          id,
          songTouches(s).length === 0 && s.raw === QA_RAW && s.hash === hash0 && s.length === length0,
          `검색·필터 조작 중 곡 키 쓰기 ${songTouches(s).length}회, 저장 원문 그대로=${s.raw === QA_RAW}, 주소 "${s.hash}"·history.length ${s.length} 그대로`,
        )

        // 3. 카드 별: 터치(tap) → URL 불변, 즉시 정렬
        await resetCounters(page)
        await page.getByRole('button', { name: starName(qaSongById('B')), exact: true }).tap()
        await waitFor(page, () => document.querySelector('a[data-song-id="B"]')?.parentElement?.querySelector('button[aria-pressed="true"]') != null)
        s = await readScreen(page)
        let match = listMatchesStore(s)
        expectThat(
          id,
          pressedOf(s, 'B') === 'true' &&
            findSong(s.raw, 'B')?.isFavorite === true &&
            match.ok &&
            cardIds(s)[0] === 'B' &&
            s.hash === hash0 &&
            s.length === length0 &&
            s.viewer === null &&
            okSets(s).length === 1,
          `'${starName(qaSongById('B'))}' 터치 → aria-pressed ${pressedOf(s, 'B')}, 저장값 isFavorite ${findSong(s.raw, 'B')?.isFavorite}, 카드 ${fmt(cardIds(s))}(저장값 기준 기대 ${fmt(match.order)}), ` +
            `주소 "${s.hash}"·history.length ${s.length} 그대로, 뷰어 열림 ${s.viewer !== null}, ${describeWrites(s)}`,
        )

        // 4. 카드 별: 키보드(Tab으로 포커스 → Enter 켬 → Space 끔)
        await page.locator('header h1').click()
        const tab = await tabTo(page, (a) => a.name === starName(qaSongById('D')))
        await resetCounters(page)
        await page.keyboard.press('Enter')
        await waitFor(page, () => document.querySelector('a[data-song-id="D"]')?.parentElement?.querySelector('button[aria-pressed="true"]') != null)
        s = await readScreen(page)
        match = listMatchesStore(s)
        const afterEnter = { ok: pressedOf(s, 'D') === 'true' && match.ok && cardIds(s)[0] === 'D', order: cardIds(s), focus: describeActive(s.active) }
        await page.keyboard.press('Space')
        await waitFor(page, () => document.querySelector('a[data-song-id="D"]')?.parentElement?.querySelector('button[aria-pressed="false"]') != null)
        s = await readScreen(page)
        match = listMatchesStore(s)
        expectThat(
          id,
          tab.ok &&
            afterEnter.ok &&
            pressedOf(s, 'D') === 'false' &&
            findSong(s.raw, 'D')?.isFavorite === false &&
            match.ok &&
            s.hash === hash0 &&
            s.length === length0 &&
            s.viewer === null &&
            okSets(s).length === 2,
          `Tab ${tab.presses}회로 '${starName(qaSongById('D'))}' 포커스 → Enter → 켬·맨 앞 ${fmt(afterEnter.order)}(포커스 ${afterEnter.focus}) → Space → 끔 ${fmt(cardIds(s))}(저장값 기준 ${fmt(match.order)}), ` +
            `주소·history.length 그대로, 뷰어 열림 ${s.viewer !== null}, ${describeWrites(s)}`,
        )

        // 5. 뷰어에서 별 → 같은 곡·가사 scrollTop 유지
        await openCard(page, 'D')
        await page.evaluate(() => {
          const main = document.querySelector('main[aria-label="가사"]')
          main.__p2mark = 'before-toggle'
          main.scrollTop = 600
        })
        await sleep(150)
        const v0 = await readScreen(page)
        await resetCounters(page)
        await button(page, T.favorite).click()
        await waitFor(page, () => document.querySelector('header button[aria-pressed="true"]') !== null)
        const v1 = await readScreen(page)
        expectThat(
          id,
          v0.viewer?.scrollTop === 600 &&
            v1.viewer?.scrollTop === 600 &&
            v1.viewer?.mark === 'before-toggle' &&
            v1.hash === v0.hash &&
            v1.length === v0.length &&
            headerPressed(v1) === 'true' &&
            findSong(v1.raw, 'D')?.isFavorite === true &&
            okSets(v1).length === 1,
          `뷰어 D 가사 scrollTop ${v0.viewer?.scrollTop}/${v0.viewer?.scrollMax} → '즐겨찾기' → scrollTop ${v1.viewer?.scrollTop}, 같은 가사 요소=${v1.viewer?.mark === 'before-toggle'}, ` +
            `주소 ${v1.hash} 그대로, aria-pressed ${headerPressed(v1)}, 저장값 ${findSong(v1.raw, 'D')?.isFavorite}`,
        )
        await shot(page, 'P04-3-viewer-favorite-scroll-kept.png')
        await backToList(page)
        s = await readScreen(page)
        match = listMatchesStore(s)
        expectThat(
          id,
          match.ok && pressedOf(s, 'D') === 'true',
          `목록 복귀 → 카드 ${fmt(cardIds(s))}·별 ${fmt(s.cards.map((c) => `${c.id}:${c.pressed}`))}, 저장값 기준 순서 ${fmt(match.order)}·별 일치=${match.starsOk}`,
        )

        // 6. 즐겨찾기만 보기 중 별 끄기 → 카드가 바로 빠짐
        //    토글을 켠 뒤 기대 상태(저장값의 즐겨찾기 곡만, 표시 순서대로)를 조건 대기하고 나서 별을 끈다
        const storedFavorites = expectedOrder(songsOf(s.raw)).filter((x) => findSong(s.raw, x)?.isFavorite === true)
        await button(page, T.favoritesOnly).click()
        const favOnlyWant = { ids: storedFavorites, query: '', favoritesOnly: 'true', status: resultStatus(4, storedFavorites.length, true) }
        const favShown = await waitListState(page, favOnlyWant)
        s = await readScreen(page)
        const favoritesBefore = cardIds(s)
        const favoritesText = `즐겨찾기만 보기 ${fmt(favoritesBefore)}·${fmt(s.resultStatus)}(저장값 기준 기대 ${fmt(storedFavorites)}·${fmt(favOnlyWant.status)})${waitNote(favShown)}`
        await resetCounters(page)
        await page.getByRole('button', { name: starName(qaSongById('A')), exact: true }).click()
        const afterOff = favoritesBefore.filter((x) => x !== 'A')
        settled = await waitListState(page, { ids: afterOff, favoritesOnly: 'true', status: resultStatus(4, afterOff.length, true) })
        s = await readScreen(page)
        expectThat(
          id,
          favShown &&
            settled &&
            favoritesBefore.includes('A') &&
            !cardIds(s).includes('A') &&
            sameArray(cardIds(s), afterOff) &&
            findSong(s.raw, 'A')?.isFavorite === false &&
            okSets(s).length === 1,
          `${favoritesText} → '${starName(qaSongById('A'))}' 끄기 → ${fmt(cardIds(s))}(A 빠짐)·${fmt(s.resultStatus)}, 저장값 A.isFavorite ${findSong(s.raw, 'A')?.isFavorite}${waitNote(settled)}`,
        )
        await button(page, T.favoritesOnly).click()
        const offBeforeReload = await waitListState(page, { query: '', favoritesOnly: 'false', status: resultStatus(4, 4, false) })

        // 7. 새로고침 뒤 저장된 별과 일치
        await page.reload()
        await waitList(page)
        s = await readScreen(page)
        match = listMatchesStore(s)
        expectThat(
          id,
          match.ok && s.search.value === '' && s.favoritesOnly === 'false' && s.resultStatus === FULL.status,
          `새로고침 → 카드 ${fmt(cardIds(s))}·별 ${fmt(s.cards.map((c) => `${c.id}:${c.pressed}`))}, 저장값 기준 순서 ${fmt(match.order)}·별 일치=${match.starsOk}, ` +
            `검색·필터 초기화(저장하지 않음, 결과 수 문구 ${fmt(s.resultStatus)}). 새로고침 전 토글 끔 확인 ${offBeforeReload}`,
        )
      }),
    '검색·별',
  )

  monitor.phase = 'P04-tie'
  await guard(
    id,
    () =>
      withPage(origin, { songsRaw: QA_TIE_RAW }, async (page) => {
        await page.goto(`${origin}/`)
        await waitList(page)
        const s = await readScreen(page)
        expectThat(id, sameArray(cardIds(s), ['A', 'C', 'B', 'D']), `C·A의 updatedAt을 300으로 같게 → ${fmt(cardIds(s))}(기대 A, C, B, D: 동률은 저장 순서)`)
      }),
    '동률',
  )

  // 8. 목록을 끝까지 내린 채 위쪽 고정 검색창을 탭해 검색 → 결과 수 문구와 정렬상 첫 결과가 검색창 아래에 보임, 입력창 포커스 유지,
  //    쓰기 0회(R4-3). 결과가 줄어 문서가 짧아지면 브라우저가 스크롤을 새 끝으로 잘라, 앞쪽 결과와 결과 수가 검색창 위로 숨을 수 있다.
  //    전제(V4-I1): 입력 전에 목록이 끝까지 내려가 있고 결과 수 문구가 검색창 밑(또는 화면 위)에 숨어 있어야 앱이 목록 머리를 올렸는지
  //    판정할 수 있다. 전제가 성립하지 않았는데 결과가 보이면 통과가 아니라 미검증으로 남긴다(결과가 안 보이면 그대로 실패)
  monitor.phase = 'P04-search-scrolled'
  await guard(
    id,
    () =>
      withPage(origin, { songsRaw: MANY_RAW, viewport: { width: 320, height: 568 } }, async (page) => {
        await page.goto(`${origin}/`)
        await waitList(page)
        await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
        await waitScrollSettled(page)
        const pre = await listHeadView(page)
        const premise = pre.scrollY > 0 && pre.scrollY >= pre.maxScroll - 1 && pre.status !== null && pre.status.bottom <= pre.barBottom
        const box = await page.getByRole('searchbox', { name: T.search }).boundingBox()
        await resetCounters(page)
        await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2)
        const focused = await waitFor(page, () => document.activeElement?.getAttribute('type') === 'search', undefined, LIST_WAIT_MS).then(
          () => true,
          () => false,
        )
        await page.keyboard.type('s2', { delay: 15 })
        // 's2'는 제목 s2·s20~s29에만 맞는다(MANY_SONGS 주석). 기대 순서는 스크립트가 따로 계산한다
        const expectIds = expectedOrder(MANY_SONGS.filter((x) => x.title.includes('s2')))
        const want = { ids: expectIds, query: 's2', favoritesOnly: 'false', status: resultStatus(MANY_SONGS.length, expectIds.length, true) }
        const { settled, inputMs } = await waitListStateTimed(page, want)
        const still = await waitScrollSettled(page)
        const m = await listHeadView(page, expectIds[0])
        const shown = (r) => r !== null && r.top >= m.barBottom && r.bottom <= m.viewportH
        const s = await readScreen(page)
        const cond = focused && settled && m.sticky && shown(m.status) && shown(m.card) && m.focused && songTouches(s).length === 0 && s.raw === MANY_RAW
        const text =
          `320x568 30곡 목록 끝까지 내림(scrollY ${pre.scrollY}/끝 ${pre.maxScroll}, 결과 수 문구 y ${pre.status?.top}~${pre.status?.bottom}·검색창 아래끝 ${pre.barBottom}: ` +
          `전제 성립 ${premise}) → 고정 검색창 탭·'s2' 입력 → ${fmt(s.resultStatus)}(기대 ${fmt(want.status)}), 카드 ${cardIds(s).length}개(첫 결과 기대 ${expectIds[0]}). ` +
          `검색창 아래끝 y ${m.barBottom}, 결과 수 문구 y ${m.status?.top}~${m.status?.bottom}(보임=${shown(m.status)}), 첫 결과 카드 y ${m.card?.top}~${m.card?.bottom}(보임=${shown(m.card)}), ` +
          `scrollY ${m.scrollY}, 입력창 포커스 유지 ${m.focused}, ${describeWrites(s)}${waitNote(settled)}${tookNote(inputMs, '마지막 입력')}${still ? '' : ' [스크롤이 멈추지 않음]'}`
        if (cond && !premise) blocked(id, `${text} → 입력 전에 결과 수 문구가 숨어 있지 않아 목록 머리를 올렸는지 판정할 수 없음(미검증)`)
        else expectThat(id, cond, text)
        await shot(page, 'P04-4-search-while-scrolled-320.png')
      }),
    '내린 채 검색',
  )

  // 8-2. 목록을 내려 목록 머리(즐겨찾기만 보기·결과 수 줄) 윗부분이 고정 검색창 밑으로 들어간 채, 아직 보이는 '즐겨찾기만 보기'
  //      아랫부분을 탭 → 결과 수 문구가 고정 검색창 아래에 다 보임, 쓰기 0회(R4-3의 토글 경로, V2-NF4).
  //      끝까지 내린 목록에서는 토글이 화면 밖이라 누를 수 없고 locator.tap은 토글을 화면 가운데로 스크롤해 전제를 없애므로,
  //      결과 수 문구 세로 가운데가 검색창 아래끝에 오게 내린 뒤 보이는 토글 부분의 좌표를 직접 탭한다. 앱이 목록 머리를 올리지 않으면
  //      화면이 그대로라 결과 수 문구 윗부분이 가린 채 남는다. 별 켠 곡이 20곡이라 즐겨찾기만 보기로 줄어도 문서가 화면보다 충분히 길어,
  //      브라우저가 스크롤을 잘라 머리가 저절로 보이게 되는 일은 없다. 전제(문구가 가림·토글 아랫부분이 탭한 점에 있음)가 성립하지
  //      않았는데 결과가 보이면 미검증으로 남긴다
  monitor.phase = 'P04-toggle-scrolled'
  await guard(
    id,
    () =>
      withPage(origin, { songsRaw: MANY_FAV_RAW, viewport: { width: 320, height: 568 } }, async (page) => {
        await page.goto(`${origin}/`)
        await waitList(page)
        const top = await listHeadView(page)
        const target = top.scrollY + Math.round((top.status.top + top.status.bottom) / 2) - top.bar.height
        await page.evaluate((y) => window.scrollTo(0, y), target)
        await waitScrollSettled(page)
        const pre = await listHeadView(page)
        const tapX = Math.round((pre.toggle.left + pre.toggle.right) / 2)
        const tapY = Math.round((pre.barBottom + pre.toggle.bottom) / 2)
        const point = await describePoint(page, tapX, tapY)
        const premise = pre.status.top < pre.barBottom && pre.toggle.bottom - pre.barBottom >= 12 && point.control === T.favoritesOnly
        await resetCounters(page)
        await page.touchscreen.tap(tapX, tapY)
        const favIds = expectedOrder(MANY_FAV_SONGS.filter((x) => x.isFavorite))
        const want = { ids: favIds, query: '', favoritesOnly: 'true', status: resultStatus(MANY_FAV_SONGS.length, favIds.length, true) }
        const { settled, clickMs } = await waitListStateTimed(page, want)
        const still = await waitScrollSettled(page)
        const m = await listHeadView(page)
        const shown = (r) => r !== null && r.top >= m.barBottom && r.bottom <= m.viewportH
        const s = await readScreen(page)
        const cond = settled && m.sticky && shown(m.status) && songTouches(s).length === 0 && s.raw === MANY_FAV_RAW
        const text =
          `320x568 30곡(별 ${favIds.length}곡) 목록을 scrollY ${pre.scrollY}까지 내림: 검색창 아래끝 y ${pre.barBottom}, 결과 수 문구 y ${pre.status.top}~${pre.status.bottom}(가림=${pre.status.top < pre.barBottom}), ` +
          `'${T.favoritesOnly}' y ${pre.toggle.top}~${pre.toggle.bottom} → 보이는 아랫부분 (${tapX},${tapY}) 탭(그 점의 요소 ${point.desc}, 전제 성립 ${premise}) → ` +
          `토글 ${s.favoritesOnly}, ${fmt(s.resultStatus)}(기대 ${fmt(want.status)}), 결과 수 문구 y ${m.status?.top}~${m.status?.bottom}(검색창 아래끝 ${m.barBottom}, 보임=${shown(m.status)}), ` +
          `scrollY ${pre.scrollY} → ${m.scrollY}, ${describeWrites(s)}${waitNote(settled)}${tookNote(clickMs, '탭한 뒤')}${still ? '' : ' [스크롤이 멈추지 않음]'}`
        if (cond && !premise) blocked(id, `${text} → 탭하기 전에 결과 수 문구가 가려져 있지 않았거나 토글을 누르지 못해 목록 머리를 올렸는지 판정할 수 없음(미검증)`)
        else expectThat(id, cond, text)
        await shot(page, 'P04-5-favorites-only-while-scrolled-320.png')
      }),
    '내린 채 즐겨찾기만 보기',
  )

  // 9. 제목이 같은 곡(원곡·커버)의 카드 별 버튼 이름이 서로 다름(가수 포함, 가수 없는 곡은 제목만) →
  //    화면 읽기 프로그램처럼 이름으로 고른 커버곡의 별이 그 곡만 바꿈(R4-5)
  monitor.phase = 'P04-same-title'
  await guard(
    id,
    () =>
      withPage(origin, { songsRaw: DUP_TITLE_RAW }, async (page) => {
        await page.goto(`${origin}/`)
        await waitList(page)
        let s = await readScreen(page)
        // 기대 이름은 글자 그대로 적는다(이 스크립트의 starName 계산에 기대지 않는다)
        const want = { L1: 'Lemon, 米津玄師 즐겨찾기', L2: 'Lemon, 커버 가수 즐겨찾기', X1: '다른 곡 즐겨찾기' }
        const names = s.cards.map((c) => c.starName)
        const distinct = new Set(names).size === names.length
        const namesOk = s.cards.length === DUP_TITLE_SONGS.length && s.cards.every((c) => c.starName === want[c.id])
        expectThat(
          id,
          distinct && namesOk,
          `제목이 같은 두 곡·가수 없는 곡의 별 버튼 이름 ${fmt(s.cards.map((c) => `${c.id}: ${c.starName}`))} → 서로 다름=${distinct}, ` +
            `기대('<제목>, <가수> 즐겨찾기', 가수 없으면 '<제목> 즐겨찾기')와 같음=${namesOk}`,
        )
        const coverStar = page.getByRole('button', { name: want.L2, exact: true })
        const count = await coverStar.count()
        if (count !== 1) {
          expectThat(id, false, `이름 '${want.L2}'인 버튼 ${count}개(기대 1개) → 이름으로 커버곡의 별을 고를 수 없음`)
          return
        }
        await resetCounters(page)
        await coverStar.tap()
        const turned = await waitFor(
          page,
          () => document.querySelector('a[data-song-id="L2"]')?.parentElement?.querySelector('button[aria-pressed="true"]') != null,
          undefined,
          LIST_WAIT_MS,
        ).then(
          () => true,
          () => false,
        )
        s = await readScreen(page)
        expectThat(
          id,
          turned && findSong(s.raw, 'L2')?.isFavorite === true && findSong(s.raw, 'L1')?.isFavorite === true && pressedOf(s, 'L1') === 'true' && okSets(s).length === 1,
          `'${want.L2}' 탭 → 저장값 L2(커버) isFavorite ${findSong(s.raw, 'L2')?.isFavorite}, L1(원곡) ${findSong(s.raw, 'L1')?.isFavorite} 그대로, ${describeWrites(s)}${waitNote(turned)}`,
        )
      }),
    '같은 제목 별 이름',
  )
}

// ───────────────────────── P05 삭제·빈 상태 ─────────────────────────

async function scenarioP05(origin) {
  const id = 'P05'
  monitor.phase = 'P05'
  await guard(
    id,
    () =>
      withPage(origin, {}, async (page) => {
        await page.goto(`${origin}/`)
        await waitList(page)
        let s = await readScreen(page)
        expectThat(id, sameArray(cardIds(s), SAMPLES.map((x) => x.id)), `새 프로필 샘플 ${fmt(cardIds(s))}`)
        const [first, second] = SAMPLES

        // 1. 삭제 취소(버튼·Esc) → 같은 뷰어·쓰기 0회
        await openCard(page, first.id)
        const v0 = await readScreen(page)
        await resetCounters(page)
        await button(page, T.delete).click()
        await waitDialog(page, T.deleteConfirm)
        s = await readScreen(page)
        const focus = await activeInfo(page)
        expectThat(
          id,
          s.dialog?.role === 'alertdialog' && s.dialog.modal === 'true' && sameArray(s.dialog.buttons, [T.cancel, T.deleteOk]) && focus.inDialog && focus.name === T.cancel,
          `'${T.delete}' → 대화상자 role ${s.dialog?.role}, aria-modal ${s.dialog?.modal}, 이름 "${s.dialog?.name}", 버튼 ${fmt(s.dialog?.buttons)}, 처음 포커스 ${describeActive(focus)}`,
        )
        await shot(page, 'P05-1-delete-dialog.png')
        await dialogButton(page, T.cancel).click()
        await waitNoDialog(page)
        s = await readScreen(page)
        const afterCancelFocus = await activeInfo(page)
        expectThat(
          id,
          s.hash === v0.hash && s.headerH1 === first.title && s.viewer !== null && songTouches(s).length === 0 && s.raw === v0.raw && afterCancelFocus.name === T.delete,
          `'${T.cancel}' → 같은 뷰어 ${s.hash} "${s.headerH1}", ${describeWrites(s)}, 원문 그대로=${s.raw === v0.raw}, 포커스 ${describeActive(afterCancelFocus)}`,
        )
        await button(page, T.delete).click()
        await waitDialog(page, T.deleteConfirm)
        await page.keyboard.press('Escape')
        await waitNoDialog(page)
        s = await readScreen(page)
        expectThat(
          id,
          s.hash === v0.hash && s.viewer !== null && songTouches(s).length === 0 && s.raw === v0.raw && s.showModal === 2,
          `다시 '${T.delete}' → Esc → 같은 뷰어 ${s.hash}, ${describeWrites(s)}, 원문 그대로=${s.raw === v0.raw}`,
        )

        // 2. 삭제 확인 → 그 곡만 사라지고 목록
        await button(page, T.delete).click()
        await waitDialog(page, T.deleteConfirm)
        await dialogButton(page, T.deleteOk).click()
        await waitList(page)
        s = await readScreen(page)
        expectThat(
          id,
          isListHash(s.hash) && sameArray(cardIds(s), [second.id]) && sameArray(idsOf(s.raw), [second.id]) && okSets(s).length === 1,
          `'${T.deleteOk}' → 목록(주소 "${s.hash}"), 카드 ${fmt(cardIds(s))}, 저장값 ID ${fmt(idsOf(s.raw))}, ${describeWrites(s)}`,
        )

        // 3. 필터 결과 0건 → 필터 초기화 → 전체(단계마다 기대 상태를 조건 대기한다. 시간 초과는 실패)
        await typeQuery(page, '없는 곡 zzz')
        const zeroSettled = await waitListState(page, { ids: [], query: '없는 곡 zzz' })
        s = await readScreen(page)
        const zero = zeroSettled && s.cards.length === 0 && s.text.includes(T.noMatch) && s.buttons.includes(T.resetFilter)
        await shot(page, 'P05-2-filter-no-match.png')
        await button(page, T.resetFilter).click()
        const resetSettled = await waitListState(page, { ids: [second.id], query: '' })
        s = await readScreen(page)
        expectThat(
          id,
          zero && resetSettled && sameArray(cardIds(s), [second.id]) && s.search.value === '',
          `검색 '없는 곡 zzz' → 0건·'${T.noMatch}'·'${T.resetFilter}' 보임=${zero}${waitNote(zeroSettled)} → '${T.resetFilter}' → 카드 ${fmt(cardIds(s))}, 검색어 ${fmt(s.search.value)}${waitNote(resetSettled)}`,
        )

        // 4. 마지막 곡 삭제 → 새로고침 → 0곡 CTA → #/new
        await openCard(page, second.id)
        await resetCounters(page)
        await button(page, T.delete).click()
        await waitDialog(page, T.deleteConfirm)
        await dialogButton(page, T.deleteOk).click()
        await waitList(page)
        s = await readScreen(page)
        const emptied = s.cards.length === 0 && s.text.includes(T.empty) && s.raw === EMPTY_STORE_RAW
        await page.reload()
        await waitList(page)
        s = await readScreen(page)
        expectThat(
          id,
          emptied &&
            s.cards.length === 0 &&
            s.text.includes(T.empty) &&
            s.buttons.includes(T.firstCta) &&
            s.alerts.length === 0 &&
            s.search === null &&
            !s.buttons.includes(T.addSong) &&
            s.raw === EMPTY_STORE_RAW &&
            s.writes.length === 0,
          `마지막 곡 삭제 → 0곡(저장값 ${s.raw}) → 새로고침 → '${T.empty}' ${s.text.includes(T.empty)}, '${T.firstCta}' ${s.buttons.includes(T.firstCta)}, ` +
            `안내 ${s.alerts.length}개, 검색창 ${s.search !== null}, 곡 추가 ${s.buttons.includes(T.addSong)}, 샘플 재주입 없음(쓰기 ${s.writes.length}회)`,
        )
        await shot(page, 'P05-3-empty-after-reload.png')
        await button(page, T.firstCta).click()
        await waitForm(page, T.newHeading)
        s = await readScreen(page)
        expectThat(id, s.hash === '#/new' && s.state?.fromList === true && s.form, `'${T.firstCta}' → ${s.hash}(history.state ${fmt(s.state)}), 폼 '${s.headerH1}'`)
      }),
    '삭제·빈 상태',
  )

  // 5. 검색어·즐겨찾기만 보기를 건 채 삭제: 곡이 남으면 조건 유지(대조, 화면을 오가도 조건을 지키는 규칙) /
  //    마지막 곡을 지워 0곡이 되면 조건을 비움 → 첫 곡 등록 뒤 목록에 새 곡이 보임(R1-1).
  //    0곡 화면에는 검색창·토글이 없어, 남은 조건이 새 곡을 가리면 사용자가 풀 방법을 보지 못한 채 '일치하는 곡이 없습니다'가 된다
  monitor.phase = 'P05-filtered-last'
  await guard(
    id,
    () =>
      withPage(origin, { songsRaw: FILTERED_RAW }, async (page) => {
        await page.goto(`${origin}/`)
        await waitList(page)
        await typeQuery(page, '별 곡')
        await button(page, T.favoritesOnly).click()
        const filteredWant = { ids: ['F1', 'F2'], query: '별 곡', favoritesOnly: 'true', status: resultStatus(2, 2, true) }
        const filtered = await waitListState(page, filteredWant)
        // 곡이 남는 삭제(대조): F1 → 조건 그대로
        await openCard(page, 'F1')
        await button(page, T.delete).click()
        await waitDialog(page, T.deleteConfirm)
        await dialogButton(page, T.deleteOk).click()
        await waitList(page)
        const keptWant = { ids: ['F2'], query: '별 곡', favoritesOnly: 'true', status: resultStatus(1, 1, true) }
        const kept = await waitListState(page, keptWant)
        let s = await readScreen(page)
        expectThat(
          id,
          filtered && kept && s.search?.value === '별 곡' && s.favoritesOnly === 'true' && sameArray(cardIds(s), ['F2']) && s.resultStatus === keptWant.status,
          `검색 '별 곡' + 즐겨찾기만 보기(${fmt(filteredWant.status)} 확인 ${filtered}) 중 F1 삭제(곡이 남음) → 검색어 ${fmt(s.search?.value)}·토글 ${s.favoritesOnly} 유지, ` +
            `카드 ${fmt(cardIds(s))}, ${fmt(s.resultStatus)}(기대 ${fmt(keptWant.status)})${waitNote(kept)}`,
        )
        // 마지막 곡 삭제 → 0곡(검색창 없음) → '첫 번째 곡 등록하기' → 저장 → 뷰어 → 목록
        await openCard(page, 'F2')
        await button(page, T.delete).click()
        await waitDialog(page, T.deleteConfirm)
        await dialogButton(page, T.deleteOk).click()
        await waitList(page)
        s = await readScreen(page)
        const emptied = s.cards.length === 0 && s.text.includes(T.empty) && s.buttons.includes(T.firstCta) && s.search === null && s.raw === EMPTY_STORE_RAW
        await button(page, T.firstCta).click()
        await waitForm(page, T.newHeading)
        await fillForm(page, { title: '조건 뒤 첫 곡', lyrics: '조건 뒤 첫 곡 가사' })
        await button(page, T.save).click()
        await waitFor(page, () => location.hash.startsWith('#/song/') && document.querySelector('main[aria-label="가사"]') !== null)
        const created = songsOf((await readScreen(page)).raw)[0] ?? null
        await backToList(page)
        const freshWant = { ids: created ? [created.id] : [], query: '', favoritesOnly: 'false', status: resultStatus(1, 1, false) }
        const fresh = await waitListState(page, freshWant)
        s = await readScreen(page)
        expectThat(
          id,
          emptied && created?.title === '조건 뒤 첫 곡' && fresh && s.search?.value === '' && s.favoritesOnly === 'false' && !s.text.includes(T.noMatch),
          `마지막 곡 F2 삭제 → 0곡 화면(검색창 없음·'${T.firstCta}')=${emptied} → 새 곡 '조건 뒤 첫 곡' 저장 → 목록: 카드 ${fmt(cardIds(s))}, ` +
            `검색어 ${fmt(s.search?.value)}, 토글 ${s.favoritesOnly}, ${fmt(s.resultStatus)}(기대 ${fmt(freshWant.status)}), '${T.noMatch}' ${s.text.includes(T.noMatch)}${waitNote(fresh)}`,
        )
        await shot(page, 'P05-4-first-song-after-filtered-delete.png')
      }),
    '조건 건 채 마지막 곡 삭제',
  )
}

// ───────────────────────── P06 쓰기 실패·재시도 ─────────────────────────

/**
 * P06 목록 별 실패 안내: 별을 정해진 자리에 둔다. place.off가 있으면 그 카드(place.target) 별 중심이 화면 아래끝에서 off px 위에 오게
 * 문서를 스크롤하고, 없으면 끝까지 내려 마지막 카드 별을 고른다. 스크롤이 멈춘 뒤 별 ID·중심점(탭할 좌표)·scrollY를 돌려준다
 */
async function placeStar(page, place) {
  const starId = await page.evaluate(
    ({ target, off }) => {
      const stars = Array.from(document.querySelectorAll('button[data-favorite-for]'))
      if (off === null) {
        window.scrollTo(0, document.documentElement.scrollHeight)
        return stars.at(-1)?.dataset.favoriteFor ?? null
      }
      const star = stars.find((b) => b.dataset.favoriteFor === target) ?? null
      if (!star) return null
      const r = star.getBoundingClientRect()
      window.scrollTo(0, window.scrollY + (r.top + r.height / 2) - (window.innerHeight - off))
      return target
    },
    { target: place.target ?? null, off: place.off ?? null },
  )
  if (starId === null) throw new Error(`별을 찾지 못함(${place.slug})`)
  const settled = await waitScrollSettled(page)
  const box = await page.locator(`button[data-favorite-for="${attr(starId)}"]`).boundingBox()
  const scrollY = await page.evaluate(() => Math.round(window.scrollY))
  const vh = await page.evaluate(() => window.innerHeight)
  const pt = { x: Math.round(box.x + box.width / 2), y: Math.round(box.y + box.height / 2) }
  return { starId, settled, pt, scrollY, fromBottom: vh - pt.y }
}
/**
 * 목록 별 실패 안내 화면 상태: scrollY, 탭한 점(pt)의 요소, 그 별(aria-pressed·아직 그 점에 있는지·포커스),
 * '곡 추가'(계산된 visibility·가운데 elementFromPoint), 안내 상자(role=alert의 부모: 위치, 화면 안 부분을 격자로 짚어 다른 요소에
 * 가린 점 수, '곡 추가'와 겹침), '안내 닫기'(위치·가운데 elementFromPoint). '곡 추가'는 숨으면(visibility: hidden) 접근성 트리에서
 * 빠져 역할·이름으로 찾지 못하므로 버튼 글자로 찾는다
 */
async function starNoticeState(page, starId, pt) {
  return page.evaluate(
    ({ starId: sid, pt: p, addSong, dismiss }) => {
      const vw = window.innerWidth
      const vh = window.innerHeight
      const rect = (el) => {
        const r = el.getBoundingClientRect()
        return { left: Math.round(r.left), right: Math.round(r.right), top: Math.round(r.top), bottom: Math.round(r.bottom) }
      }
      const hitAt = (x, y) => (x >= 0 && y >= 0 && x < vw && y < vh ? document.elementFromPoint(x, y) : null)
      const desc = (el) => {
        if (!(el instanceof Element)) return '없음'
        const control = el.closest('a[href], button')
        const target = control ?? el
        const name = target.getAttribute('aria-label') || (target.dataset.songId ? `카드 ${target.dataset.songId}` : target.textContent.replace(/\s+/g, ' ').trim().slice(0, 14))
        return `${target.tagName.toLowerCase()}${name ? `'${name}'` : ''}${control ? '' : '(버튼·링크 아님)'}`
      }
      const fab = Array.from(document.querySelectorAll('button')).find((b) => b.textContent.replace(/\s+/g, ' ').trim() === addSong) ?? null
      const alert = document.querySelector('[role="alert"]')
      const box = alert?.parentElement ?? null
      const close = box?.querySelector(`button[aria-label="${dismiss}"]`) ?? null
      const star = document.querySelector(`button[data-favorite-for="${CSS.escape(sid)}"]`)
      const atPoint = hitAt(p.x, p.y)
      const out = {
        scrollY: Math.round(window.scrollY),
        atPoint: desc(atPoint),
        starUnderPoint: star !== null && atPoint !== null && star.contains(atPoint),
        starPressed: star?.getAttribute('aria-pressed') ?? null,
        focusIsStar: star !== null && document.activeElement === star,
        focus: desc(document.activeElement),
        fab: null,
        notice: null,
        close: null,
      }
      if (fab) {
        const r = rect(fab)
        const hit = hitAt((r.left + r.right) / 2, (r.top + r.bottom) / 2)
        out.fab = { rect: r, visibility: getComputedStyle(fab).visibility, centerHitIsFab: hit !== null && fab.contains(hit), centerHit: desc(hit) }
      }
      if (box) {
        const r = rect(box)
        let total = 0
        let covered = 0
        const coveredBy = {}
        for (let y = Math.max(r.top, 0) + 4; y <= Math.min(r.bottom, vh) - 4; y += 8) {
          for (let x = r.left + 18; x <= r.right - 18; x += 12) {
            total += 1
            const hit = hitAt(x, y)
            if (!(hit && (box.contains(hit) || hit.contains(box)))) {
              covered += 1
              const d = desc(hit)
              coveredBy[d] = (coveredBy[d] ?? 0) + 1
            }
          }
        }
        const f = out.fab?.rect ?? null
        out.notice = {
          rect: r,
          inViewport: r.top >= 0 && r.bottom <= vh,
          // 화면 위·아래로 나간 길이(px). 터치 실패는 스크롤하지 않으므로 끝 카드에서는 안내 아래쪽이 화면 밖에 남을 수 있어 그대로 적는다
          outside: { above: Math.max(0, Math.round(-r.top)), below: Math.max(0, Math.round(r.bottom - vh)) },
          total,
          covered,
          coveredBy,
          overlapsFab: f !== null && r.left < f.right && f.left < r.right && r.top < f.bottom && f.top < r.bottom,
        }
      }
      if (close) {
        const r = rect(close)
        const center = { x: (r.left + r.right) / 2, y: (r.top + r.bottom) / 2 }
        const hit = hitAt(center.x, center.y)
        out.close = { rect: r, center, inViewport: r.top >= 0 && r.left >= 0 && r.bottom <= vh && r.right <= vw, hitSelf: hit !== null && close.contains(hit), hit: desc(hit) }
      }
      return out
    },
    { starId, pt, addSong: T.addSong, dismiss: T.dismiss },
  )
}
/** '곡 추가'가 보이고 가운데를 누르면 그 버튼이 눌리는지 / 숨었고(visibility: hidden) 가운데가 다른 요소인지 */
const fabShown = (m) => m.fab !== null && m.fab.visibility === 'visible' && m.fab.centerHitIsFab
const fabHidden = (m) => m.fab !== null && m.fab.visibility === 'hidden' && !m.fab.centerHitIsFab
const fabText = (m) => (m.fab ? `'${T.addSong}' ${rectText(m.fab.rect)} visibility ${m.fab.visibility}(가운데 ${m.fab.centerHit})` : `'${T.addSong}' 없음`)
const noticeText = (m) =>
  m.notice
    ? `안내 ${rectText(m.notice.rect)}(${m.notice.inViewport ? '화면 안에 다 들어옴' : `화면 밖으로 ${[m.notice.outside.above ? `위 ${m.notice.outside.above}px` : '', m.notice.outside.below ? `아래 ${m.notice.outside.below}px` : ''].filter(Boolean).join('·')} 나감`}, ` +
      `화면 안에서 가린 점 ${m.notice.covered}/${m.notice.total}${m.notice.covered ? ` ${fmt(m.notice.coveredBy)}` : ''})`
    : '안내 없음'
const closeText = (m) => (m.close ? `'${T.dismiss}' ${rectText(m.close.rect)}(가운데 ${m.close.hit})` : `'${T.dismiss}' 없음`)
/** 안내가 있으면 '곡 추가' 상태가 안내와의 겹침에 맞는지(겹치면 숨김, 아니면 보임). starNoticeState 값으로 본다 */
const fabFollows = (m) => m.notice !== null && (m.notice.overlapsFab ? fabHidden(m) : fabShown(m))
/**
 * P06 7-4: 화면이 바뀐 뒤 '곡 추가' 상태가 안내와의 겹침에 맞을 때까지(겹치면 숨김, 아니면 보임) 조건 대기하고(최대 LIST_WAIT_MS),
 * 스크롤이 멈춘 뒤 starNoticeState로 잰다. matched는 시간 안에 맞았는지, size는 잴 때의 창 크기다(판정은 잰 값으로 한다)
 */
async function fabFollowState(page, placed) {
  const matched = await waitFor(
    page,
    (addSong) => {
      const fab = Array.from(document.querySelectorAll('button')).find((b) => b.textContent.replace(/\s+/g, ' ').trim() === addSong) ?? null
      const box = document.querySelector('[role="alert"]')?.parentElement ?? null
      if (!fab || !box) return false
      const a = box.getBoundingClientRect()
      const b = fab.getBoundingClientRect()
      const overlaps = a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom
      return getComputedStyle(fab).visibility === (overlaps ? 'hidden' : 'visible')
    },
    T.addSong,
    LIST_WAIT_MS,
  ).then(
    () => true,
    () => false,
  )
  const still = await waitScrollSettled(page)
  const m = await starNoticeState(page, placed.starId, placed.pt)
  const size = await page.evaluate(() => `${window.innerWidth}x${window.innerHeight}`)
  return { ...m, matched, still, size }
}
/**
 * 손가락 끌기: CDP Input.dispatchTouchEvent로 (x, y)에서 누르고 위로 dy px를 열 번에 나눠 옮긴 뒤 뗀다(dy > 0이면 목록이 위로
 * 끌려 문서가 아래로 스크롤된다). Playwright에는 터치 끌기가 없고, 합성 스크롤 제스처(synthesizeScrollGesture)는 터치 입력
 * (gestureSourceType 'touch')으로 보내면 이 환경의 Chromium에서 문서를 움직이지 않아(기본 입력으로는 움직이지만 손가락 끌기가 아니다)
 * 터치 이벤트를 직접 보낸다. 손을 뗀 뒤 관성 스크롤이 붙을 수 있으므로 부르는 쪽이 스크롤이 멈출 때까지 기다린다
 */
async function touchDrag(page, x, y, dy) {
  const cdp = await page.context().newCDPSession(page)
  try {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] })
    for (let i = 1; i <= 10; i += 1) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: Math.round(y - (dy * i) / 10) }] })
    }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  } finally {
    await cdp.detach().catch(() => {})
  }
}

async function scenarioP06(origin) {
  const id = 'P06'
  monitor.phase = 'P06'
  await guard(
    id,
    () =>
      withPage(origin, { songsRaw: LEGACY_SONGS_RAW }, async (page) => {
        await page.goto(`${origin}/`)
        await waitList(page)
        const writeFailed = STORAGE_MESSAGE['write-failed']

        // 1. 신규 저장 실패 → 재시도
        await openNewFromList(page)
        const draft = { title: '실패 후 재시도 곡', artist: '재시도', tj: '00999', lyrics: '재시도 가사\n  들여쓴 둘째 줄\n' }
        await fillForm(page, draft)
        let s0 = await readScreen(page)
        await resetCounters(page)
        await setFailSongWrites(page, true)
        await button(page, T.save).click()
        await waitAlert(page, writeFailed)
        let s = await readScreen(page)
        expectThat(
          id,
          s.alerts.length === 1 &&
            s.alerts[0].includes(writeFailed) &&
            s.raw === s0.raw &&
            s.hash === '#/new' &&
            s.form &&
            fmt(formValues(s)) === fmt(formValues(s0)) &&
            failedSets(s).length === 1 &&
            okSets(s).length === 0,
          `[신규] 쓰기 예외 → 안내 ${s.alerts.length}개 ${short(s.alerts[0], 70)}, 저장 원문 그대로=${s.raw === s0.raw}, 주소 ${s.hash}, 초안 그대로=${fmt(formValues(s)) === fmt(formValues(s0))}, ${describeWrites(s)}`,
        )
        await shot(page, 'P06-1-new-save-failed.png')
        await setFailSongWrites(page, false)
        await resetCounters(page)
        await button(page, T.save).click()
        await waitFor(page, () => location.hash.startsWith('#/song/') && document.querySelector('main[aria-label="가사"]') !== null)
        s = await readScreen(page)
        const created = songsOf(s.raw).filter((x) => x.title === draft.title)
        expectThat(
          id,
          created.length === 1 && created[0].lyrics === draft.lyrics && created[0].tjNumber === '00999' && okSets(s).length === 1 && songsOf(s.raw).length === LEGACY_SONGS.length + 1,
          `[신규] 실패 해제 → 같은 입력으로 재시도 → 새 곡 ${created.length}건(원문 일치=${created[0]?.lyrics === draft.lyrics}), ${describeWrites(s)}, 뷰어 ${s.hash}`,
        )
        const song = created[0]

        // 2. 수정 저장 실패 → 재시도
        await openEditFromViewer(page)
        await fillForm(page, { title: `${draft.title} 수정` })
        s0 = await readScreen(page)
        await resetCounters(page)
        await setFailSongWrites(page, true)
        await button(page, T.save).click()
        await waitAlert(page, writeFailed)
        s = await readScreen(page)
        expectThat(
          id,
          s.alerts.length === 1 &&
            s.raw === s0.raw &&
            s.hash === editHash(song.id) &&
            s.form &&
            fmt(formValues(s)) === fmt(formValues(s0)) &&
            failedSets(s).length === 1 &&
            okSets(s).length === 0,
          `[수정] 쓰기 예외 → 안내 ${short(s.alerts[0], 70)}, 저장 원문 그대로=${s.raw === s0.raw}, 주소 ${s.hash}, 초안 그대로, ${describeWrites(s)}`,
        )
        await setFailSongWrites(page, false)
        await resetCounters(page)
        await button(page, T.save).click()
        await waitViewer(page, song.id)
        s = await readScreen(page)
        const edited = findSong(s.raw, song.id)
        expectThat(
          id,
          edited?.title === `${draft.title} 수정` && edited.updatedAt > song.updatedAt && edited.createdAt === song.createdAt && okSets(s).length === 1 && songsOf(s.raw).length === LEGACY_SONGS.length + 1,
          `[수정] 재시도 → 제목 ${fmt(edited?.title)}, updatedAt ${song.updatedAt} → ${edited?.updatedAt}, ${describeWrites(s)}, 곡 수 그대로`,
        )

        // 3. 뷰어 별 실패 → 재시도
        s0 = await readScreen(page)
        await resetCounters(page)
        await setFailSongWrites(page, true)
        await button(page, T.favorite).click()
        await waitAlert(page, writeFailed)
        s = await readScreen(page)
        expectThat(
          id,
          s.alerts.length === 1 && headerPressed(s) === headerPressed(s0) && s.raw === s0.raw && s.hash === s0.hash && failedSets(s).length === 1,
          `[뷰어 별] 쓰기 예외 → 안내 ${short(s.alerts[0], 60)}, aria-pressed ${headerPressed(s0)} 그대로=${headerPressed(s) === headerPressed(s0)}, 원문 그대로=${s.raw === s0.raw}, 주소 그대로, ${describeWrites(s)}`,
        )
        await shot(page, 'P06-2-viewer-favorite-failed.png')
        await setFailSongWrites(page, false)
        await resetCounters(page)
        await button(page, T.favorite).click()
        await waitFor(page, () => document.querySelector('header button[aria-pressed="true"]') !== null)
        s = await readScreen(page)
        expectThat(
          id,
          findSong(s.raw, song.id)?.isFavorite === true && headerPressed(s) === 'true' && okSets(s).length === 1 && s.alerts.length === 0,
          `[뷰어 별] 재시도 → 저장값 isFavorite ${findSong(s.raw, song.id)?.isFavorite}(한 번만 반전), ${describeWrites(s)}, 안내 사라짐 ${s.alerts.length === 0}`,
        )

        // 4. 뷰어 삭제 실패 → 재시도
        s0 = await readScreen(page)
        await resetCounters(page)
        await setFailSongWrites(page, true)
        await button(page, T.delete).click()
        await waitDialog(page, T.deleteConfirm)
        await dialogButton(page, T.deleteOk).click()
        await waitAlert(page, writeFailed)
        s = await readScreen(page)
        expectThat(
          id,
          s.alerts.length === 1 && s.openDialogs === 0 && s.hash === s0.hash && s.viewer !== null && s.raw === s0.raw && failedSets(s).length === 1,
          `[삭제] 쓰기 예외 → 안내 ${short(s.alerts[0], 60)}, 대화상자 닫힘, 같은 뷰어 ${s.hash}, 곡 그대로(원문 ===${s.raw === s0.raw}), ${describeWrites(s)}`,
        )
        await setFailSongWrites(page, false)
        await resetCounters(page)
        await button(page, T.delete).click()
        await waitDialog(page, T.deleteConfirm)
        await dialogButton(page, T.deleteOk).click()
        await waitList(page)
        s = await readScreen(page)
        expectThat(
          id,
          findSong(s.raw, song.id) === null && songsOf(s.raw).length === LEGACY_SONGS.length && okSets(s).length === 1 && !cardIds(s).includes(song.id),
          `[삭제] 재시도 → 목록(주소 "${s.hash}"), 저장값에서 그 곡만 사라짐(곡 수 ${songsOf(s.raw).length}), ${describeWrites(s)}`,
        )

        // 5. 목록 카드 별 실패 → 재시도
        const crlf = LEGACY_SONGS[1]
        s0 = await readScreen(page)
        await resetCounters(page)
        await setFailSongWrites(page, true)
        await page.getByRole('button', { name: starName(crlf), exact: true }).click()
        await waitAlert(page, writeFailed)
        s = await readScreen(page)
        expectThat(
          id,
          s.alerts.length === 1 &&
            pressedOf(s, crlf.id) === pressedOf(s0, crlf.id) &&
            sameArray(cardIds(s), cardIds(s0)) &&
            s.raw === s0.raw &&
            s.hash === s0.hash &&
            failedSets(s).length === 1,
          `[목록 별] 쓰기 예외 → 안내 ${short(s.alerts[0], 60)}, 별 ${pressedOf(s0, crlf.id)} 그대로, 카드 순서 그대로 ${fmt(cardIds(s))}, 원문 그대로, 주소 그대로, ${describeWrites(s)}`,
        )
        await shot(page, 'P06-3-list-star-failed.png')
        await setFailSongWrites(page, false)
        await resetCounters(page)
        await page.getByRole('button', { name: starName(crlf), exact: true }).click()
        await waitFor(page, (cid) => {
          const card = Array.from(document.querySelectorAll('a[data-song-id]')).find((a) => a.dataset.songId === cid)
          return card?.parentElement?.querySelector('button[aria-pressed="true"]') != null
        }, crlf.id)
        s = await readScreen(page)
        // 재시도가 성공하면 실패 안내도 사라져야 한다(뷰어 별 재시도와 같은 기준, R2-1)
        expectThat(
          id,
          findSong(s.raw, crlf.id)?.isFavorite === true && okSets(s).length === 1 && listMatchesStore(s).ok && s.alerts.length === 0,
          `[목록 별] 재시도 → 저장값 isFavorite ${findSong(s.raw, crlf.id)?.isFavorite}(한 번만 반전), ${describeWrites(s)}, 카드 ${fmt(cardIds(s))}, 안내 사라짐 ${s.alerts.length === 0}`,
        )

        // 6. 열린 수정 폼의 곡이 저장값에서 사라짐 → not-found, 새 곡 없음
        const gone = LEGACY_SONGS[2]
        await openCard(page, gone.id)
        await openEditFromViewer(page)
        await fillForm(page, { title: '사라진 곡 수정 시도' })
        const removedRaw = await page.evaluate(
          ([key, songId]) => {
            const store = JSON.parse(localStorage.getItem(key))
            store.songs = store.songs.filter((x) => x.id !== songId)
            const raw = JSON.stringify(store)
            window.__p2.rawSet(key, raw)
            return raw
          },
          [SONGS_KEY, gone.id],
        )
        await resetCounters(page)
        await button(page, T.save).click()
        await waitAlert(page, STORAGE_MESSAGE['not-found'])
        s = await readScreen(page)
        expectThat(
          id,
          s.alerts.length === 1 &&
            s.raw === removedRaw &&
            !songsOf(s.raw).some((x) => x.title === '사라진 곡 수정 시도') &&
            s.hash === editHash(gone.id) &&
            s.form &&
            s.fields.title.value === '사라진 곡 수정 시도' &&
            songSets(s).length === 0,
          `[not-found] 열린 수정 폼의 곡을 저장값에서 지운 뒤 저장 → 안내 ${short(s.alerts[0], 90)}, 저장 원문 그대로(새 곡 없음, 곡 수 ${songsOf(s.raw).length}), ` +
            `주소 ${s.hash}, 초안 유지, ${describeWrites(s)}`,
        )
        await shot(page, 'P06-4-edit-not-found.png')
      }),
    '쓰기 실패',
  )

  // 7. 목록 별 저장 실패 안내와 오른쪽 아래 고정 '곡 추가'(R4-4). 별을 터치해 실패하면 화면을 그대로 두고(scrollY 불변) 안내를 누른 카드
  //    바로 아래에 보인다. 안내가 '곡 추가'와 겹치면 '곡 추가'를 숨겨(visibility: hidden) 안내 본문·'안내 닫기'가 가리지 않게 한다.
  //    화면이 그대로라 실패 원인을 없앤 뒤 같은 자리를 다시 탭하면 같은 별이 눌려 재시도된다(안내를 버튼 위로 스크롤해 올리면 누른
  //    자리에 안내 본문·'안내 닫기'·다른 카드 링크가 와서 재시도가 빗나간다). 재시도에 성공하면 안내가 사라지고 '곡 추가'가 다시 보인다.
  //    자리: 끝까지 내린 목록의 마지막 카드(안내가 화면 맨 아래 '곡 추가' 자리에 생김)와 별 중심이 화면 아래끝에서 230px 위인 카드(s15).
  //    재탭은 첫 탭 600ms 뒤에 한다(측정 매개변수). Chromium 터치는 가까운 자리를 짧은 간격으로 두 번 탭하면 연속 click(detail 2)으로
  //    묶어, 앱의 연속 click 가드가 바뀐 화면의 다른 컨트롤에 떨어진 두 번째 click을 버린다. 안내를 읽고 다시 누르는 간격으로 그 묶음을 피한다
  monitor.phase = 'P06-star-notice'
  const starPlaces = [
    { slug: 'end', label: '끝까지 내린 마지막 카드' },
    { slug: 'mid', label: '별 중심이 화면 아래 230px인 카드', target: 's15', off: 230 },
  ]
  const RETAP_GAP_MS = 600
  let sawOverlap = false
  for (const viewport of [
    { width: 390, height: 844 },
    { width: 320, height: 568 },
  ]) {
    const size = `${viewport.width}x${viewport.height}`
    for (const place of starPlaces) {
      await guard(
        id,
        () =>
          withPage(origin, { songsRaw: MANY_RAW, viewport }, async (page) => {
            await page.goto(`${origin}/`)
            await waitList(page)
            const placed = await placeStar(page, place)
            const where = `${size} 30곡 ${place.label}(${placed.starId}, 별 중심 x ${placed.pt.x}·y ${placed.pt.y} = 화면 아래에서 ${placed.fromBottom}px)`
            await resetCounters(page)
            await setFailSongWrites(page, true)
            const t0 = Date.now()
            await page.touchscreen.tap(placed.pt.x, placed.pt.y)
            const alerted = await waitFor(
              page,
              (m) => Array.from(document.querySelectorAll('[role="alert"]')).some((a) => a.innerText.includes(m)),
              STORAGE_MESSAGE['write-failed'],
              LIST_WAIT_MS,
            ).then(
              () => true,
              () => false,
            )
            const still = await waitScrollSettled(page)
            const m = await starNoticeState(page, placed.starId, placed.pt)
            let s = await readScreen(page)
            await setFailSongWrites(page, false)
            if (m.notice?.overlapsFab) sawOverlap = true
            // 겹치면 숨김, 겹치지 않으면 보임(어느 쪽이든 안내는 가리지 않는다)
            const fabOk = m.notice?.overlapsFab ? fabHidden(m) : fabShown(m)
            expectThat(
              id,
              alerted &&
                still &&
                m.scrollY === placed.scrollY &&
                m.starUnderPoint &&
                m.notice !== null &&
                m.notice.covered === 0 &&
                fabOk &&
                m.close?.inViewport === true &&
                m.close.hitSelf &&
                failedSets(s).length === 1 &&
                okSets(s).length === 0 &&
                s.raw === MANY_RAW &&
                isListHash(s.hash),
              `${where} 탭, 쓰기 예외 → 안내 ${alerted}, scrollY ${placed.scrollY} → ${m.scrollY}(그대로=${m.scrollY === placed.scrollY}), 탭한 자리 ${m.atPoint}(같은 별=${m.starUnderPoint}), ` +
                `${noticeText(m)}, '${T.addSong}'와 겹침 ${m.notice?.overlapsFab ?? '-'} → ${fabText(m)}, ${closeText(m)}, ${describeWrites(s)}, 주소 "${s.hash}"` +
                `${placed.settled && still ? '' : ' [스크롤이 멈추지 않음]'}`,
            )
            if (size === '390x844') await shot(page, `P06-5-star-failed-${place.slug}-${size}.png`)
            // 실패 원인을 없앤 뒤 같은 좌표를 다시 탭한다(첫 탭 RETAP_GAP_MS 뒤)
            await resetCounters(page)
            const gap = RETAP_GAP_MS - (Date.now() - t0)
            if (gap > 0) await sleep(gap)
            const retapAt = Date.now() - t0
            await page.touchscreen.tap(placed.pt.x, placed.pt.y)
            const retried = await waitFor(
              page,
              (sid) =>
                document.querySelector(`button[data-favorite-for="${CSS.escape(sid)}"]`)?.getAttribute('aria-pressed') === 'true' &&
                document.querySelector('[role="alert"]') === null,
              placed.starId,
              LIST_WAIT_MS,
            ).then(
              () => true,
              () => false,
            )
            await waitScrollSettled(page)
            const r = await starNoticeState(page, placed.starId, placed.pt)
            s = await readScreen(page)
            expectThat(
              id,
              retried &&
                okSets(s).length === 1 &&
                findSong(s.raw, placed.starId)?.isFavorite === true &&
                s.alerts.length === 0 &&
                isListHash(s.hash) &&
                fabShown(r),
              `${where} 실패 해제 뒤 첫 탭 ${retapAt}ms 뒤 같은 좌표 재탭 → click ${describeClicks(s)}, ` +
                `저장값 isFavorite ${findSong(s.raw, placed.starId)?.isFavorite}, ${describeWrites(s)}, 별 aria-pressed ${r.starPressed}, 안내 ${s.alerts.length}개, ` +
                `화면 ${describeScreen(s)}, ${fabText(r)}${waitNote(retried)}`,
            )
          }),
        `별 실패 ${size} ${place.slug}`,
      )
    }
  }
  if (!sawOverlap) blocked(id, `별 실패 안내가 '${T.addSong}'와 겹친 경우가 없어 겹칠 때 숨기는지는 시험하지 못함(미검증)`)

  // 7-2. 키보드로 누른 별: 포커스가 별에 있으므로 안내가 화면 안에 다 보이게 스크롤하고(스크롤 여백으로 '곡 추가' 자리를 비킨다)
  //      '곡 추가'는 보인다. 포커스는 별에 남는다(퇴행 방지. e5c8f2f도 통과)
  for (const viewport of [
    { width: 390, height: 844 },
    { width: 320, height: 568 },
  ]) {
    const size = `${viewport.width}x${viewport.height}`
    await guard(
      id,
      () =>
        withPage(origin, { songsRaw: MANY_RAW, viewport }, async (page) => {
          await page.goto(`${origin}/`)
          await waitList(page)
          const placed = await placeStar(page, starPlaces[0])
          await page.locator(`button[data-favorite-for="${attr(placed.starId)}"]`).focus()
          await waitScrollSettled(page)
          const y0 = await page.evaluate(() => Math.round(window.scrollY))
          await resetCounters(page)
          await setFailSongWrites(page, true)
          await page.keyboard.press('Enter')
          const alerted = await waitFor(
            page,
            (msg) => Array.from(document.querySelectorAll('[role="alert"]')).some((a) => a.innerText.includes(msg)),
            STORAGE_MESSAGE['write-failed'],
            LIST_WAIT_MS,
          ).then(
            () => true,
            () => false,
          )
          const still = await waitScrollSettled(page)
          const m = await starNoticeState(page, placed.starId, placed.pt)
          const s = await readScreen(page)
          await setFailSongWrites(page, false)
          expectThat(
            id,
            alerted &&
              still &&
              m.notice?.inViewport === true &&
              m.notice.covered === 0 &&
              fabShown(m) &&
              m.close?.hitSelf === true &&
              m.focusIsStar &&
              failedSets(s).length === 1 &&
              okSets(s).length === 0 &&
              s.raw === MANY_RAW,
            `${size} 키보드: 끝까지 내린 마지막 카드(${placed.starId}) 별에 포커스 → Enter, 쓰기 예외 → 안내 ${alerted}, scrollY ${y0} → ${m.scrollY}, ` +
              `${noticeText(m)}, ${fabText(m)}, ${closeText(m)}, 포커스 ${m.focus}, ${describeWrites(s)}` +
              `${still ? '' : ' [스크롤이 멈추지 않음]'}`,
          )
          if (size === '390x844') await shot(page, `P06-6-star-failed-keyboard-${size}.png`)
        }),
      `별 실패 키보드 ${size}`,
    )
  }

  // 7-3. '안내 닫기'를 실제로 탭하면 안내만 닫히고(곡 추가 폼으로 가지 않음, 쓰기 없음) 숨었던 '곡 추가'가 다시 보인다(퇴행 방지).
  //      닫기 탭도 별 탭 600ms 뒤에 한다(위 재탭과 같은 이유). 닫기 click이 새 연속(detail 1)으로 기록되지 않았으면 미검증으로 남긴다
  await guard(
    id,
    () =>
      withPage(origin, { songsRaw: MANY_RAW }, async (page) => {
        await page.goto(`${origin}/`)
        await waitList(page)
        const placed = await placeStar(page, starPlaces[0])
        await resetCounters(page)
        await setFailSongWrites(page, true)
        const t0 = Date.now()
        await page.touchscreen.tap(placed.pt.x, placed.pt.y)
        await waitAlert(page, STORAGE_MESSAGE['write-failed'])
        await waitScrollSettled(page)
        const m = await starNoticeState(page, placed.starId, placed.pt)
        await setFailSongWrites(page, false)
        if (!m.close) {
          expectThat(id, false, `390x844 끝까지 내린 마지막 카드 별 실패 → ${closeText(m)}`)
          return
        }
        const gap = RETAP_GAP_MS - (Date.now() - t0)
        if (gap > 0) await sleep(gap)
        await resetCounters(page)
        await page.touchscreen.tap(m.close.center.x, m.close.center.y)
        const dismissed = await waitFor(page, () => document.querySelector('[role="alert"]') === null, undefined, LIST_WAIT_MS).then(
          () => true,
          () => false,
        )
        await waitScrollSettled(page)
        const r = await starNoticeState(page, placed.starId, placed.pt)
        const s = await readScreen(page)
        const closeClick = s.clicks[0] ?? null
        const text =
          `390x844 끝까지 내린 마지막 카드(${placed.starId}) 별 실패(${fabText(m)}) → '${T.dismiss}' 자리(x ${m.close.center.x}·y ${m.close.center.y}) 탭 → ` +
          `안내 닫힘 ${dismissed}, 화면 ${describeScreen(s)}(기대: 목록 그대로), ${describeWrites(s)}, ${fabText(r)}, click 순서 ${describeClicks(s)}${waitNote(dismissed)}`
        if (closeClick === null || closeClick.detail !== 1) blocked(id, `${text} → 닫기 탭이 새 click(detail 1)으로 기록되지 않아 시험하지 못함(미검증)`)
        else expectThat(id, dismissed && isListHash(s.hash) && !s.form && s.alerts.length === 0 && songTouches(s).length === 0 && fabShown(r), text)
      }),
    '별 실패 안내 닫기',
  )

  // 7-4. 안내가 '곡 추가'를 가린 채 남아 있는 동안 화면이 바뀌면 '곡 추가'가 따라온다(W3-N3). 7의 끝 카드 준비(390x844, 끝까지 내린
  //      목록의 마지막 카드 별을 터치해 실패 → 안내가 '곡 추가'와 겹쳐 '곡 추가' 숨음)를 쓴다.
  //      (a) 창 크기 390x844 → 844x390 → 390x844(화면 회전): scrollY는 그대로라 스크롤 이벤트 없이 창 크기만 바뀐다. 가로 화면에서는
  //          안내가 화면 아래 밖으로 나가 겹침이 풀리므로 '곡 추가'가 보이고, 세로로 돌아오면 다시 겹쳐 숨어야 한다
  //      (b) 화면 가운데에서 손가락으로 목록을 300px 위로 끈다(CDP 터치 이벤트). 문서가 새 끝(안내 높이만큼 늘어남)까지 내려가 안내가
  //          '곡 추가' 위로 비키면 '곡 추가'가 다시 보이고 가운데를 누르면 그 버튼이 눌려야 한다. 안내는 그대로 남고, 끌기는 아무것도
  //          누르지 않는다(click 0회)
  //      (c) 마지막으로 '곡 추가' 가운데를 탭하면 곡 추가 폼(#/new)이 열린다(쓰기 0회)
  //      단계마다 '곡 추가' 상태가 겹침에 맞을 때까지 조건 대기한 뒤 잰다(fabFollowState). 겹침이 실제로 바뀌지 않았으면(전제) 그 단계는
  //      결과가 맞아도 미검증이다(결과가 틀리면 그대로 실패)
  await guard(
    id,
    () =>
      withPage(origin, { songsRaw: MANY_RAW }, async (page) => {
        await page.goto(`${origin}/`)
        await waitList(page)
        const placed = await placeStar(page, starPlaces[0])
        // 검사 줄마다 사례 이름을 앞에 붙인다. guard의 이름표는 예외가 났을 때만 찍혀, 통과·실패 줄만으로는 어느 사례인지 알기 어렵다(X3-N4)
        const where = `[별 실패 뒤 곡 추가 따라가기] 390x844 30곡 끝까지 내린 마지막 카드(${placed.starId}) 별 터치 실패`
        await resetCounters(page)
        await setFailSongWrites(page, true)
        await page.touchscreen.tap(placed.pt.x, placed.pt.y)
        const alerted = await waitFor(
          page,
          (msg) => Array.from(document.querySelectorAll('[role="alert"]')).some((a) => a.innerText.includes(msg)),
          STORAGE_MESSAGE['write-failed'],
          LIST_WAIT_MS,
        ).then(
          () => true,
          () => false,
        )
        await setFailSongWrites(page, false)
        const first = await fabFollowState(page, placed)
        const stepText = (m) =>
          `${m.size} scrollY ${m.scrollY}: ${noticeText(m)}, 겹침 ${m.notice?.overlapsFab ?? '-'} → ${fabText(m)}` +
          `${m.matched ? '' : ' [기대 상태가 시간 안에 나오지 않음]'}${m.still ? '' : ' [스크롤이 멈추지 않음]'}`
        if (!alerted || first.notice?.overlapsFab !== true) {
          blocked(id, `${where} → 안내 ${alerted}, ${stepText(first)} → 안내가 '${T.addSong}'와 겹치지 않아 따라가기를 시험하지 못함(미검증)`)
          return
        }

        // (a) 창 크기 변경(화면 회전)
        const steps = [first]
        for (const viewport of [
          { width: 844, height: 390 },
          { width: 390, height: 844 },
        ]) {
          await page.setViewportSize(viewport)
          await waitFor(page, ({ width, height }) => window.innerWidth === width && window.innerHeight === height, viewport, LIST_WAIT_MS).catch(() => {})
          const m = await fabFollowState(page, placed)
          steps.push(m)
          if (viewport.width === 844) await shot(page, 'P06-7-fab-follow-rotated-844x390.png')
        }
        const rotateOk = steps.every((m) => fabFollows(m) && m.notice.covered === 0 && m.still)
        const rotatePre =
          steps[1].size === '844x390' && steps[1].notice?.overlapsFab === false && steps[2].size === '390x844' && steps[2].notice?.overlapsFab === true
        const rotateText = `${where} 뒤 창 크기 390x844 → 844x390 → 390x844: ${steps.map(stepText).join(' → ')}`
        if (rotateOk && !rotatePre) blocked(id, `${rotateText} → 창 크기 변경으로 겹침이 바뀌지 않아 따라가기를 시험하지 못함(미검증)`)
        else expectThat(id, rotateOk && rotatePre, rotateText)

        // (b) 목록을 손가락으로 위로 끌기
        await resetCounters(page)
        const y0 = await page.evaluate(() => Math.round(window.scrollY))
        const vp = page.viewportSize()
        await touchDrag(page, Math.round(vp.width / 2), Math.round(vp.height / 2), 300)
        const moved = await waitFor(page, (y) => Math.round(window.scrollY) !== y, y0, LIST_WAIT_MS).then(
          () => true,
          () => false,
        )
        const dragged = await fabFollowState(page, placed)
        let s = await readScreen(page)
        const dragOk =
          dragged.still &&
          dragged.notice !== null &&
          dragged.notice.covered === 0 &&
          fabFollows(dragged) &&
          s.alerts.length === 1 &&
          s.clicks.length === 0 &&
          songTouches(s).length === 0 &&
          isListHash(s.hash)
        const dragPre = moved && dragged.notice?.overlapsFab === false
        const dragText =
          `${where}·창 크기 복귀 뒤 화면 가운데(x ${Math.round(vp.width / 2)}·y ${Math.round(vp.height / 2)})에서 손가락으로 목록을 300px 위로 끎(CDP 터치) → ` +
          `scrollY ${y0} → ${dragged.scrollY}, ${stepText(dragged)}, 안내 ${s.alerts.length}개, ${describeClicks(s)}, ${describeWrites(s)}, 주소 "${s.hash}"`
        if (dragOk && !dragPre) blocked(id, `${dragText} → 끌기로 안내가 '${T.addSong}' 자리를 벗어나지 않아 다시 보이는지를 시험하지 못함(미검증)`)
        else expectThat(id, dragOk && dragPre && fabShown(dragged), dragText)
        await shot(page, 'P06-7-fab-follow-dragged-390x844.png')

        // (c) 다시 보인 '곡 추가'를 탭(마지막 단계)
        if (!fabShown(dragged)) {
          blocked(id, `${where} 뒤 끌기 다음 ${fabText(dragged)} → '${T.addSong}'가 보이지 않아 누르기를 시험하지 못함(미검증)`)
          return
        }
        const center = {
          x: Math.round((dragged.fab.rect.left + dragged.fab.rect.right) / 2),
          y: Math.round((dragged.fab.rect.top + dragged.fab.rect.bottom) / 2),
        }
        await resetCounters(page)
        await page.touchscreen.tap(center.x, center.y)
        const opened = await waitFor(
          page,
          (heading) => location.hash === '#/new' && document.querySelector('form') !== null && document.querySelector('header h1')?.textContent.trim() === heading,
          T.newHeading,
          LIST_WAIT_MS,
        ).then(
          () => true,
          () => false,
        )
        s = await readScreen(page)
        expectThat(
          id,
          opened && s.hash === '#/new' && s.form && s.clicks.length === 1 && s.clicks[0].name === T.addSong && s.clicks[0].detail === 1 && songTouches(s).length === 0,
          `${where} 뒤 끌기로 다시 보인 '${T.addSong}' 가운데(x ${center.x}·y ${center.y}) 탭 → ${describeScreen(s)}, click ${describeClicks(s)}, ${describeWrites(s)}${waitNote(opened)}`,
        )
      }),
    '별 실패 뒤 곡 추가 따라가기',
  )
}

// ───────────────────────── P07 손상 잠금 ─────────────────────────

async function scenarioP07(origin) {
  const id = 'P07'
  // 1. 손상 원문으로 연 목록·직접 주소(주소마다 새 탭에서 문서를 처음 연다)
  for (const c of CORRUPT_CASES) {
    monitor.phase = `P07-${c.slug}`
    await guard(
      id,
      async () => {
        const context = await openContext(origin, { songsRaw: c.raw })
        try {
          const page = await context.newPage()
          await page.goto(`${origin}/`)
          await waitList(page)
          const s = await readScreen(page)
          expectThat(
            id,
            s.alerts.length >= 1 &&
              s.alerts[0].includes(T.loadProblem) &&
              s.cards.length === 0 &&
              !s.text.includes(T.empty) &&
              !s.text.includes(T.noMatch) &&
              !s.buttons.includes(T.firstCta) &&
              s.search === null &&
              !s.buttons.includes(T.addSong) &&
              s.raw === c.raw &&
              songTouches(s).length === 0,
            `[${c.label}] 목록 → 첫 안내 ${short(s.alerts[0], 50)}, 카드 ${s.cards.length}개, 0곡 문구 ${s.text.includes(T.empty)}, CTA ${s.buttons.includes(T.firstCta)}, ` +
              `검색창 ${s.search !== null}, 곡 추가 ${s.buttons.includes(T.addSong)}, 원문 ===${s.raw === c.raw}, 쓰기 ${songTouches(s).length}회`,
          )
          if (c.slug === 'syntax') await shot(page, 'P07-1-corrupted-list.png')
          await page.close()
          for (const target of [songHash(P07_OK.id), '#/new', editHash(P07_OK.id)]) {
            const direct = await context.newPage()
            await direct.goto(`${origin}/${target}`)
            await waitFor(direct, () => document.querySelector('[role="alert"]') !== null)
            const d = await readScreen(direct)
            const actionButtons = d.buttons.filter((b) => [T.favorite, T.edit, T.delete, T.save, T.cancel].includes(b))
            const problem = d.alerts.find((a) => a.includes(T.loadProblem)) ?? null
            expectThat(
              id,
              problem !== null &&
                d.hash === target &&
                !d.form &&
                d.inputs === 0 &&
                actionButtons.length === 0 &&
                d.buttons.includes(T.back) &&
                d.raw === c.raw &&
                songTouches(d).length === 0,
              `[${c.label}] 새 탭에서 직접 연 ${target} → 안내 ${short(problem ?? d.alerts[0], 40)}, 폼 ${d.form}·입력 ${d.inputs}개, ` +
                `쓰기 버튼 ${fmt(actionButtons)}, 버튼 ${fmt(d.buttons)}, 원문 ===${d.raw === c.raw}, 쓰기 ${songTouches(d).length}회`,
            )
            if (c.slug === 'blank-title' && target === '#/new') await shot(direct, 'P07-2-corrupted-direct-new.png')
            await direct.close()
          }
        } finally {
          await context.close().catch(() => {})
        }
      },
      c.label,
    )
  }

  // 2. 정상 상태로 연 화면에 손상 원문을 주입한 뒤 쓰기 시도(손상 3종 × 화면 동작 5종) → 쓰기 실패·원문 ===
  monitor.phase = 'P07-inject'
  const corruptedMessage = STORAGE_MESSAGE.corrupted
  const actions = [
    {
      key: 'new-save',
      label: '신규 폼 저장',
      async prepare(page) {
        await openNewFromList(page)
        await fillForm(page, { title: '손상 뒤 저장', lyrics: '손상 뒤 저장 가사' })
      },
      async act(page) {
        await button(page, T.save).click()
        await waitAlert(page, corruptedMessage)
      },
      verify: (s, before) => s.hash === '#/new' && s.form && fmt(formValues(s)) === fmt(formValues(before)),
      note: (s) => `주소 ${s.hash}, 초안 유지`,
      next: CORRUPTED_NEXT.form,
    },
    {
      key: 'edit-save',
      label: '수정 폼 저장',
      async prepare(page) {
        await openCard(page, P07_OK.id)
        await openEditFromViewer(page)
        await fillForm(page, { title: '정상 곡 고침' })
      },
      async act(page) {
        await button(page, T.save).click()
        await waitAlert(page, corruptedMessage)
      },
      verify: (s, before) => s.hash === editHash(P07_OK.id) && s.form && fmt(formValues(s)) === fmt(formValues(before)),
      note: (s) => `주소 ${s.hash}, 초안 유지`,
      next: CORRUPTED_NEXT.form,
    },
    {
      key: 'viewer-star',
      label: '뷰어 별',
      async prepare(page) {
        await openCard(page, P07_OK.id)
      },
      async act(page) {
        await button(page, T.favorite).click()
        await waitAlert(page, corruptedMessage)
      },
      verify: (s, before) => s.hash === before.hash && s.viewer !== null && headerPressed(s) === headerPressed(before),
      note: (s) => `같은 뷰어, aria-pressed ${headerPressed(s)} 그대로`,
      next: CORRUPTED_NEXT.favorite,
    },
    {
      key: 'viewer-delete',
      label: '뷰어 삭제 확인',
      async prepare(page) {
        await openCard(page, P07_OK.id)
      },
      async act(page) {
        await button(page, T.delete).click()
        await waitDialog(page, T.deleteConfirm)
        await dialogButton(page, T.deleteOk).click()
        await waitFor(
          page,
          (m) => document.querySelector('dialog[open]') === null && Array.from(document.querySelectorAll('[role="alert"]')).some((a) => a.innerText.includes(m)),
          corruptedMessage,
        )
      },
      verify: (s, before) => s.hash === before.hash && s.viewer !== null && s.openDialogs === 0,
      note: (s) => `대화상자 닫힘, 같은 뷰어 ${s.hash}`,
      next: CORRUPTED_NEXT.delete,
    },
    {
      key: 'list-star',
      label: '목록 카드 별',
      async prepare() {},
      async act(page) {
        await page.getByRole('button', { name: starName(P07_OK), exact: true }).click()
        await waitAlert(page, corruptedMessage)
      },
      verify: (s, before) => isListHash(s.hash) && sameArray(cardIds(s), cardIds(before)) && pressedOf(s, P07_OK.id) === pressedOf(before, P07_OK.id),
      note: (s) => `별 ${pressedOf(s, P07_OK.id)} 그대로, 카드 순서 그대로 ${fmt(cardIds(s))}`,
      next: CORRUPTED_NEXT.favorite,
    },
  ]
  await guard(
    id,
    async () => {
      const context = await openContext(origin, { songsRaw: P07_NORMAL_RAW })
      try {
        for (const c of CORRUPT_CASES) {
          for (const action of actions) {
            const label = `${action.label} ← ${c.label} 주입`
            const page = await context.newPage()
            await guard(
              id,
              async () => {
                // 앞 조합이 남긴 손상 원문을 정상으로 되돌리고 연다
                await page.goto(`${origin}/`)
                await injectSongsRaw(page, P07_NORMAL_RAW)
                await page.reload()
                await waitList(page)
                await action.prepare(page)
                const before = await readScreen(page)
                await injectSongsRaw(page, c.raw)
                await resetCounters(page)
                await action.act(page)
                const s = await readScreen(page)
                const alert = s.alerts.find((a) => a.includes(corruptedMessage)) ?? null
                // 저장소 안내 바로 뒤에 동작별 맥락(무엇이 그대로인지·원본 보존)이 이어지는지 글자 그대로 본다(R2-2)
                const nextOk = alert !== null && alert.includes(`${corruptedMessage} ${action.next}`)
                expectThat(
                  id,
                  alert !== null && nextOk && s.raw === c.raw && songTouches(s).length === 0 && action.verify(s, before),
                  `[${label}] 안내 ${short(alert, 46)}, 동작별 맥락 ${short(action.next, 22)} 이어짐=${nextOk}${alert !== null && !nextOk ? `(실제 ${fmt(alert)})` : ''}, ` +
                    `원문 ===${s.raw === c.raw}, ${describeWrites(s)}, ${action.note(s)}`,
                )
                if (c.slug === 'syntax' && action.key === 'new-save') await shot(page, 'P07-3-inject-new-form.png')
                if (c.slug === 'blank-lyrics' && action.key === 'viewer-delete') await shot(page, 'P07-4-inject-viewer-delete.png')
              },
              label,
            )
            await page.close().catch(() => {})
          }
        }

        // 3. 손상 화면과 실제 0곡 화면 구분(같은 탭에서 원문만 바꿔 새로고침)
        const page = await context.newPage()
        await page.goto(`${origin}/`)
        await injectSongsRaw(page, EMPTY_STORE_RAW)
        await page.reload()
        await waitList(page)
        const empty = await readScreen(page)
        const brokenRaw = corruptCase('syntax').raw
        await injectSongsRaw(page, brokenRaw)
        await page.reload()
        await waitList(page)
        const broken = await readScreen(page)
        expectThat(
          id,
          empty.text.includes(T.empty) &&
            empty.buttons.includes(T.firstCta) &&
            empty.alerts.length === 0 &&
            empty.raw === EMPTY_STORE_RAW &&
            !broken.text.includes(T.empty) &&
            !broken.buttons.includes(T.firstCta) &&
            broken.alerts[0]?.includes(T.loadProblem) === true &&
            broken.raw === brokenRaw,
          `실제 0곡(${EMPTY_STORE_RAW}): '${T.empty}' ${empty.text.includes(T.empty)}·CTA ${empty.buttons.includes(T.firstCta)}·안내 ${empty.alerts.length}개 / ` +
            `손상(깨진 JSON): '${T.empty}' ${broken.text.includes(T.empty)}·CTA ${broken.buttons.includes(T.firstCta)}·안내 ${short(broken.alerts[0], 30)}, 원문 ===${broken.raw === brokenRaw}`,
        )
        await page.close()
      } finally {
        await context.close().catch(() => {})
      }
    },
    '연 뒤 손상 주입',
  )

  // 4. 변경 없는 수정 저장 직전의 저장소 확인(R3-2). 뷰어에서 연 수정 폼을 바꾸지 않고 저장하면 쓰지 않고 뷰어로 돌아간다(수정 시각만
  //    바뀌어 목록 순서가 달라지지 않게). 그러나 폼을 연 뒤 그 곡이 저장값에서 사라졌거나(다른 탭에서 삭제) 곡 키가 손상·읽기 불가가
  //    됐으면, 뷰어로 닫지 않고 폼에 머물러 그 저장 실패를 알린다(그냥 닫으면 폼에 남은 그 곡의 마지막 사본이 안내 없이 사라진다).
  //    저장소가 거부하므로 곡 키 쓰기는 0회, 원문은 그대로(===)다.
  //    대조: 곡이 그대로면 쓰지 않고 뷰어로 간다. 같은 컨텍스트의 다른 페이지(다른 탭)가 제목을 바꿔 저장한 뒤라도 이 폼은 바꾸지
  //    않았으므로 쓰지 않고 뷰어로 가고, 저장값은 다른 페이지의 제목 그대로다(이 폼의 옛 값으로 덮지 않음). 대조 둘은 e5c8f2f도 통과한다
  monitor.phase = 'P07-unchanged-save'
  const unchangedTarget = P07_OK
  const unchangedCases = [
    {
      slug: 'deleted',
      label: '저장값에서 그 곡 삭제',
      raw: JSON.stringify({ initialized: true, songs: [P07_OK2] }),
      message: STORAGE_MESSAGE['not-found'],
    },
    { slug: 'corrupted', label: '곡 키 깨진 JSON', raw: corruptCase('syntax').raw, message: STORAGE_MESSAGE.corrupted, next: CORRUPTED_NEXT.form },
    { slug: 'unreadable', label: '곡 키 읽기 예외(getItem SecurityError)', readFail: true, message: STORAGE_MESSAGE.unavailable },
    { slug: 'intact', label: '곡 그대로(대조)', message: null },
  ]
  /** 저장 뒤 화면: 폼에 머물렀으면 폼 그대로, 아니면 주소로 본 화면 이름과 헤더 제목 */
  const unchangedWhere = (s) => (s.form ? `폼 그대로(${s.hash})` : describeScreen(s))
  /** 저장 탭 뒤: 주소가 폼에서 바뀌었거나(뷰어로 감) 실패 안내가 뜰 때까지 조건 대기한다. 뷰어로 갔으면 뷰어가 그려질 때까지 기다린다 */
  const waitUnchangedSaveResult = async (page) => {
    const settled = await waitFor(
      page,
      (formHash) => location.hash !== formHash || document.querySelector('[role="alert"]') !== null,
      editHash(unchangedTarget.id),
      LIST_WAIT_MS,
    ).then(
      () => true,
      () => false,
    )
    if (settled && (await page.evaluate(() => location.hash)) === songHash(unchangedTarget.id)) {
      await waitViewer(page, unchangedTarget.id, LIST_WAIT_MS).catch(() => {})
    }
    return settled
  }
  await guard(
    id,
    async () => {
      const context = await openContext(origin, { songsRaw: P07_NORMAL_RAW })
      try {
        for (const c of unchangedCases) {
          const page = await context.newPage()
          await guard(
            id,
            async () => {
              await page.goto(`${origin}/`)
              await injectSongsRaw(page, P07_NORMAL_RAW)
              await page.reload()
              await waitList(page)
              await openCard(page, unchangedTarget.id)
              await openEditFromViewer(page)
              const before = await readScreen(page)
              if (c.raw !== undefined) await injectSongsRaw(page, c.raw)
              if (c.readFail) await setFailSongReads(page, true)
              await resetCounters(page)
              await button(page, T.save).click()
              const settled = await waitUnchangedSaveResult(page)
              if (c.readFail) await setFailSongReads(page, false)
              const s = await readScreen(page)
              const expectedRaw = c.raw ?? P07_NORMAL_RAW
              const rawOk = s.raw === expectedRaw
              const label = `변경 없는 수정 저장 ← ${c.label}`
              if (c.message === null) {
                expectThat(
                  id,
                  settled && s.hash === songHash(unchangedTarget.id) && s.viewer !== null && s.alerts.length === 0 && songTouches(s).length === 0 && rawOk,
                  `[${label}] → 화면 ${unchangedWhere(s)}(기대: 뷰어), 안내 ${s.alerts.length}개, ${describeWrites(s)}, 원문 ===${rawOk}${waitNote(settled)}`,
                )
                return
              }
              const alert = s.alerts.find((a) => a.includes(c.message)) ?? null
              const nextOk = !c.next || (alert !== null && alert.includes(`${c.message} ${c.next}`))
              const kept = fmt(formValues(s)) === fmt(formValues(before))
              expectThat(
                id,
                settled &&
                  alert !== null &&
                  nextOk &&
                  s.hash === editHash(unchangedTarget.id) &&
                  s.form &&
                  kept &&
                  songTouches(s).length === 0 &&
                  rawOk,
                `[${label}] → 화면 ${unchangedWhere(s)}(기대: 폼에 머묾 ${editHash(unchangedTarget.id)}), 안내 ${short(alert ?? s.alerts[0] ?? null, 60)}` +
                  `${c.next ? `(맥락 문구 이어짐=${nextOk})` : ''}, 입력 그대로=${kept}, ${describeWrites(s)}, 원문 ===${rawOk}${waitNote(settled)}`,
              )
              if (c.slug === 'deleted') await shot(page, 'P07-5-unchanged-save-deleted.png')
            },
            `변경 없는 수정 저장 ${c.slug}`,
          )
          await page.close().catch(() => {})
        }

        // 다른 페이지(같은 컨텍스트 = 같은 저장소)가 제목을 바꿔 저장한 뒤, 먼저 열어 둔 폼을 바꾸지 않고 저장
        const page = await context.newPage()
        await page.goto(`${origin}/`)
        await injectSongsRaw(page, P07_NORMAL_RAW)
        await page.reload()
        await waitList(page)
        await openCard(page, unchangedTarget.id)
        await openEditFromViewer(page)
        const otherTitle = '다른 탭에서 바꾼 제목'
        const other = await context.newPage()
        await other.goto(`${origin}/${editHash(unchangedTarget.id)}`)
        await waitForm(other, T.editHeading)
        await field(other, 'title').fill(otherTitle)
        await button(other, T.save).click()
        await waitViewer(other, unchangedTarget.id)
        const o = await readScreen(other)
        await other.close()
        await resetCounters(page)
        await button(page, T.save).click()
        const settled = await waitUnchangedSaveResult(page)
        const s = await readScreen(page)
        const saved = findSong(s.raw, unchangedTarget.id)
        expectThat(
          id,
          findSong(o.raw, unchangedTarget.id)?.title === otherTitle &&
            settled &&
            s.hash === songHash(unchangedTarget.id) &&
            s.viewer !== null &&
            s.alerts.length === 0 &&
            songTouches(s).length === 0 &&
            saved?.title === otherTitle &&
            s.raw === o.raw,
          `[변경 없는 수정 저장 ← 같은 컨텍스트 다른 페이지가 제목을 바꿔 저장(새 제목 ${fmt(otherTitle)}, 그 페이지 곡 키 쓰기 ${okSets(o).length}회)] → 화면 ${unchangedWhere(s)}(기대: 뷰어), ` +
            `이 페이지 ${describeWrites(s)}, 저장 제목 ${fmt(saved?.title)}(다른 페이지 값 그대로=${saved?.title === otherTitle}), 원문 ===${s.raw === o.raw}${waitNote(settled)}`,
        )
        await page.close().catch(() => {})
      } finally {
        await context.close().catch(() => {})
      }
    },
    '변경 없는 수정 저장',
  )
}

// ───────────────────────── P08 이동·접근성 ─────────────────────────

async function scenarioP08(origin) {
  const id = 'P08'

  // 1. 검색·필터 중 뷰어·폼 왕복 → 유지
  monitor.phase = 'P08-roundtrip'
  await guard(
    id,
    () =>
      withPage(origin, { songsRaw: QA_RAW }, async (page) => {
        await page.goto(`${origin}/`)
        await waitList(page)
        await typeQuery(page, '별')
        const queried = await waitListState(page, { ids: ['C', 'A'], query: '별' })
        await button(page, T.favoritesOnly).click()
        const toggled = await waitListState(page, { ids: ['C', 'A'], query: '별', favoritesOnly: 'true' })
        let s = await readScreen(page)
        const filtered = cardIds(s)
        const filterNote = `${waitNote(queried)}${waitNote(toggled)}`
        await openCard(page, 'C')
        await backToList(page)
        s = await readScreen(page)
        const viaHeader = s.search.value === '별' && s.favoritesOnly === 'true' && sameArray(cardIds(s), filtered) && s.active.songId === 'C'
        const headerNote = `검색어 ${fmt(s.search.value)}·토글 ${s.favoritesOnly}·카드 ${fmt(cardIds(s))}·포커스 ${describeActive(s.active)}`
        await openCard(page, 'A')
        await browserBack(page)
        await waitList(page)
        s = await readScreen(page)
        const viaBrowser = s.search.value === '별' && s.favoritesOnly === 'true' && sameArray(cardIds(s), filtered)
        const browserNote = `검색어 ${fmt(s.search.value)}·토글 ${s.favoritesOnly}·카드 ${fmt(cardIds(s))}`
        await openNewFromList(page)
        await button(page, T.cancel).click()
        await waitList(page)
        s = await readScreen(page)
        const viaForm = s.search.value === '별' && s.favoritesOnly === 'true' && sameArray(cardIds(s), filtered)
        expectThat(
          id,
          queried && toggled && sameArray(filtered, ['C', 'A']) && viaHeader && viaBrowser && viaForm,
          `'별' + 즐겨찾기만 보기 ${fmt(filtered)}${filterNote} → 뷰어 → 헤더 복귀: ${headerNote} / 뷰어 → 브라우저 뒤로: ${browserNote} / ` +
            `'${T.addSong}' → '${T.cancel}': 검색어 ${fmt(s.search.value)}·토글 ${s.favoritesOnly}·카드 ${fmt(cardIds(s))}`,
        )
      }),
    '검색·필터 유지',
  )

  // 2. 직접 연 신규·수정·뷰어 주소에서 취소·복귀, 없는 ID
  monitor.phase = 'P08-direct'
  await guard(
    id,
    async () => {
      const context = await openContext(origin, { songsRaw: QA_RAW })
      try {
        const cases = [
          { open: '#/new', ready: (p) => waitForm(p, T.newHeading), act: (p) => button(p, T.cancel).click(), done: (p) => waitList(p), expectHash: '#/', label: "직접 연 #/new → '취소'" },
          { open: editHash('A'), ready: (p) => waitForm(p, T.editHeading), act: (p) => button(p, T.cancel).click(), done: (p) => waitViewer(p, 'A'), expectHash: songHash('A'), label: "직접 연 #/edit/A → '취소'" },
          { open: songHash('A'), ready: (p) => waitViewer(p, 'A'), act: (p) => backToList(p), done: (p) => waitList(p), expectHash: '#/', label: "직접 연 #/song/A → '목록으로 돌아가기'" },
        ]
        for (const c of cases) {
          const page = await context.newPage()
          await page.goto(`${origin}/${c.open}`)
          await c.ready(page)
          const before = await readScreen(page)
          await c.act(page)
          await c.done(page)
          const s = await readScreen(page)
          expectThat(
            id,
            s.hash === c.expectHash && s.length === before.length && s.showModal === 0,
            `${c.label} → 주소 ${s.hash}(기대 ${c.expectHash}), history.length ${before.length} → ${s.length}, 화면 ${describeDestination(s)}`,
          )
          await page.close()
        }
        // 없는 ID
        const page = await context.newPage()
        await page.goto(`${origin}/#/song/x`)
        await waitFor(page, (t) => document.body.innerText.includes(t), T.notFound)
        let s = await readScreen(page)
        const backButtons = s.buttons.filter((b) => b === T.back).length
        const noActions = ![T.favorite, T.edit, T.delete].some((b) => s.buttons.includes(b))
        await page.locator('main').getByRole('button', { name: T.back, exact: true }).click()
        await waitList(page)
        const out1 = await readScreen(page)
        expectThat(
          id,
          s.text.includes(T.notFound) && backButtons === 2 && noActions && s.viewer === null && out1.hash === '#/' && out1.cards.length === 4,
          `#/song/x → '${T.notFound}', '${T.back}' ${backButtons}개(헤더·본문), 즐겨찾기·수정·삭제 없음=${noActions} → 본문 버튼 → 목록(주소 ${out1.hash}, 카드 ${out1.cards.length}개)`,
        )
        await page.close()
        const page2 = await context.newPage()
        await page2.goto(`${origin}/#/edit/x`)
        await waitFor(page2, (t) => document.body.innerText.includes(t), T.notFound)
        s = await readScreen(page2)
        const formLess = !s.form && s.inputs === 0 && !s.buttons.includes(T.save)
        await shot(page2, 'P08-1-edit-missing-id.png')
        await button(page2, T.back).click()
        await waitList(page2)
        const out2 = await readScreen(page2)
        expectThat(
          id,
          s.text.includes(T.notFound) && formLess && s.buttons.includes(T.back) && out2.hash === '#/' && out2.cards.length === 4 && songTouches(out2).length === 0,
          `#/edit/x → '${T.notFound}', 폼·입력·저장 없음=${formLess}, 버튼 ${fmt(s.buttons)} → '${T.back}' → 목록(주소 ${out2.hash}, 카드 ${out2.cards.length}개), ${describeWrites(out2)}`,
        )
        await page2.close()
      } finally {
        await context.close().catch(() => {})
      }
    },
    '직접 주소·없는 ID',
  )

  // 3. 320x568 배치
  monitor.phase = 'P08-320'
  await guard(
    id,
    () =>
      withPage(origin, { songsRaw: LAYOUT_RAW, viewport: { width: 320, height: 568 } }, async (page) => {
        await page.goto(`${origin}/`)
        await waitList(page)
        const searchbox = page.getByRole('searchbox', { name: T.search })
        const top0 = await hitTest(searchbox)
        await page.evaluate(() => window.scrollTo(0, 700))
        await sleep(200)
        const scrolled = await page.evaluate(() => Math.round(window.scrollY))
        const top1 = await hitTest(searchbox)
        expectThat(
          id,
          inViewport(top0) && top0.hitSelf && scrolled > 0 && inViewport(top1) && top1.hitSelf && (await noHorizontalOverflow(page)),
          `320x568 목록: 검색 바 y ${top0.top}~${top0.bottom}(보임·눌림=${top0.hitSelf}) → ${scrolled}px 스크롤 → y ${top1.top}~${top1.bottom}(보임=${inViewport(top1)}, 눌림=${top1.hitSelf}, 눌리는 요소 ${top1.hit}), 가로 넘침 없음`,
        )
        await shot(page, 'P08-2-list-320-scrolled.png')
        await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
        await sleep(200)
        const lastId = cardIds(await readScreen(page)).at(-1)
        const lastCard = page.locator(cardSelector(lastId))
        const lastBox = await hitTest(lastCard)
        const lastStar = await hitTest(page.locator(cardSelector(lastId)).locator('xpath=..').getByRole('button'))
        const addBox = await hitTest(button(page, T.addSong))
        const overlap = !(addBox.bottom <= lastBox.top || addBox.top >= lastBox.bottom || addBox.right <= lastBox.left || addBox.left >= lastBox.right)
        expectThat(
          id,
          inViewport(lastBox) && lastStar.hitSelf && !overlap && inViewport(addBox),
          `끝까지 스크롤: 마지막 카드(${lastId}) y ${lastBox.top}~${lastBox.bottom}, 별 눌림=${lastStar.hitSelf}(눌리는 요소 ${lastStar.hit}), '${T.addSong}' y ${addBox.top}~${addBox.bottom}, 겹침 ${overlap}`,
        )
        await shot(page, 'P08-3-list-320-bottom.png')
        await page.evaluate(() => window.scrollTo(0, 0))
        await openNewFromList(page)
        const tj = await hitTest(field(page, 'tj'))
        const ky = await hitTest(field(page, 'ky'))
        const save = await hitTest(button(page, T.save))
        expectThat(
          id,
          Math.abs(tj.top - ky.top) <= 1 && tj.right <= ky.left && ky.right <= 320 && inViewport(save) && save.hitSelf && (await noHorizontalOverflow(page)),
          `320x568 폼: TJ y ${tj.top}·x ${tj.left}~${tj.right}, 금영 y ${ky.top}·x ${ky.left}~${ky.right}(같은 줄=${Math.abs(tj.top - ky.top) <= 1}), ` +
            `'${T.save}' ${save.left},${save.top} ${save.width}x${save.height}(화면 안·눌림=${save.hitSelf}), 가로 넘침 없음`,
        )
        await shot(page, 'P08-4-form-320.png')
        await button(page, T.cancel).click()
        await waitList(page)
        await openCard(page, 'D')
        const headerBoxes = []
        for (const name of [T.back, T.favorite, T.edit, T.delete]) headerBoxes.push({ name, ...(await hitTest(button(page, name))) })
        const lyricsBox = await hitTest(page.getByRole('main', { name: '가사' }))
        expectThat(
          id,
          headerBoxes.every((b) => inViewport(b) && b.hitSelf && b.width >= 44 && b.height >= 44) && lyricsBox.height > 300 && (await noHorizontalOverflow(page)),
          `320x568 뷰어 헤더 ${headerBoxes.map((b) => `${b.name} ${b.left}~${b.right} ${b.width}x${b.height}`).join(', ')}, 가사 영역 높이 ${lyricsBox.height}px`,
        )
        await shot(page, 'P08-5-viewer-320.png')
      }),
    '320x568',
  )

  // 3-1. 컨트롤 경계 대비(R4-6, V2-NF1): 검색창·'즐겨찾기만 보기'(꺼짐·켜짐)·폼 입력칸 4개·가사 칸의 경계(ring-1 = 바깥쪽 box-shadow)
  //      색을 그 뒤의 실제 배경(조상 배경을 차례로 겹친 색) 위에 합성한 색이 페이지 배경과 WCAG 비텍스트 대비 3:1 이상. 클래스 이름이나
  //      주석의 계산값이 아니라 브라우저가 계산한 색으로 잰다. 마우스를 올린 색(hover:ring-white/50)은 평소 색이 아니므로 잴 때 :hover이면
  //      미검증, 캔버스가 계산된 색 문자열을 해석하지 못해도(잴 수 없음) 미검증이다. 경계를 찾지 못하면 실패
  monitor.phase = 'P08-contrast'
  await guard(
    id,
    () =>
      withPage(origin, { songsRaw: QA_RAW }, async (page) => {
        const judge = (label, m) => {
          const text =
            `${label}: 경계 ${m.kind ?? '없음'}(${m.color ?? '-'}) → 뒤 배경 ${rgbText(m.backdrop)} 위 합성 ${rgbText(m.boundary)}, ` +
            `페이지 배경 대비 ${ratioText(m.ratio)}(기준 3:1 이상), 칸 바탕 ${rgbText(m.fill)} 대비 ${ratioText(m.fillRatio)}(참고), :hover ${m.hover}`
          if (m.kind !== null && !m.canvasOk) blocked(id, `${text} → 캔버스가 경계 색을 해석하지 못해 잴 수 없음(미검증)`)
          else if (m.kind !== null && m.hover) blocked(id, `${text} → 잴 때 마우스가 올라가 있어 평소 경계 색이 아님(미검증)`)
          else expectThat(id, m.kind !== null && m.ratio >= 3, text)
        }
        await page.goto(`${origin}/`)
        await waitList(page)
        judge('목록 검색창', await boundaryContrast(page.getByRole('searchbox', { name: T.search, exact: true })))
        const toggle = button(page, T.favoritesOnly)
        judge(`'${T.favoritesOnly}' 꺼짐`, await boundaryContrast(toggle))
        await toggle.tap()
        const on = await waitListState(page, { ids: ['C', 'A'], query: '', favoritesOnly: 'true', status: resultStatus(4, 2, true) })
        // 터치 뒤 브라우저가 누른 자리에 :hover를 남길 수 있다. 포인터를 컨트롤이 없는 자리(왼쪽 위 여백)로 옮겨 평소 상태를 잰다
        await page.mouse.move(0, 0)
        const onView = await boundaryContrast(toggle)
        if (!on) expectThat(id, false, `'${T.favoritesOnly}' 탭 → 켜진 상태(카드 C·A, aria-pressed true)가 되지 않아 켜짐 경계를 잴 수 없음`)
        else judge(`'${T.favoritesOnly}' 켜짐`, onView)
        await shot(page, 'P08-15-contrast-list.png')
        await page.goto(`${origin}/#/new`)
        await waitForm(page, T.newHeading)
        await page.mouse.move(0, 0)
        for (const key of ['title', 'artist', 'tj', 'ky', 'lyrics']) judge(`폼 '${LABELS[key]}' 칸`, await boundaryContrast(field(page, key)))
        await shot(page, 'P08-16-contrast-form.png')
      }),
    '경계 대비',
  )

  // 3-2. 뷰어 헤더를 글자 2배(html 32px, 320x568)·화면 확대 200%(CSS 뷰포트 160x284 = 320x568 화면의 200%)로 봄 → 네 버튼이 모두
  //      화면 안에 있고 가운데를 누르면 그 버튼이 눌림, 제목 폭이 제목 글자 크기(h1 font-size)의 2.5배 이상(글자 두세 개가 한 줄에
  //      들어가는 폭. 0이 아닌 것만으로는 한 글자씩 세로로 쌓인 제목도 통과한다), 문서 가로 넘침 없음(R4-2·V4-I2).
  //      한 줄(버튼과 제목이 같은 줄)이어야 하는 경우: 평소 크기 320x568·280x653, 글자 150%(html 24px) 390x844, 글자 200%의 가로 화면
  //      568x320. 남는 폭이 있는데 줄을 바꾸면 헤더가 두 배로 높아져 가사 영역이 줄어든다(가로 568x320에서는 가사 영역이 95px까지 줄었다).
  //      글자 150%(html 24px)의 360x640은 한 줄이 아니어도 되지만 제목이 2.5배 미만으로 눌리면 안 되는 경우다: 버튼과 한 줄에 두면
  //      제목에 48px(글자의 1.8배)만 남는 폭이라, 줄을 지키려고 제목 기본 폭을 0 가까이 줄이는 퇴행은 이 경우에서만 드러난다.
  //      글자 크기는 앱의 rem 단위를 키우는 근사다(Android 글꼴 크기·iOS Dynamic Type 실기기 확인은 출시 전 점검표에 남긴다)
  monitor.phase = 'P08-header-zoom'
  const headerCases = [
    { label: '320x568 글자 2배(html 32px)', viewport: { width: 320, height: 568 }, font: 32, oneRow: false, slug: 'font2x-320' },
    { label: '확대 200%(CSS 뷰포트 160x284)', viewport: { width: 160, height: 284 }, font: null, oneRow: false, slug: 'zoom200-160' },
    { label: '320x568 평소 크기', viewport: { width: 320, height: 568 }, font: null, oneRow: true, slug: 'normal-320' },
    { label: '280x653 평소 크기', viewport: { width: 280, height: 653 }, font: null, oneRow: true, slug: 'normal-280' },
    { label: '390x844 글자 150%(html 24px)', viewport: { width: 390, height: 844 }, font: 24, oneRow: true, slug: 'font150-390' },
    { label: '360x640 글자 150%(html 24px)', viewport: { width: 360, height: 640 }, font: 24, oneRow: false, slug: 'font150-360' },
    { label: '가로 568x320 글자 200%(html 32px)', viewport: { width: 568, height: 320 }, font: 32, oneRow: true, slug: 'font2x-568x320' },
  ]
  for (const hc of headerCases) {
    await guard(
      id,
      async () => {
        const context = await openContext(origin, { songsRaw: QA_RAW, viewport: hc.viewport })
        try {
          if (hc.font) await context.addInitScript(rootFontSizeInit(hc.font))
          const page = await context.newPage()
          await page.goto(`${origin}/${songHash('D')}`)
          await waitViewer(page, 'D')
          const fontOk = await waitFor(page, (px) => getComputedStyle(document.documentElement).fontSize === `${px}px`, hc.font ?? 16, LIST_WAIT_MS).then(
            () => true,
            () => false,
          )
          const m = await page.evaluate((names) => {
            const header = document.querySelector('header')
            const h1 = header?.querySelector('h1') ?? null
            const vw = document.documentElement.clientWidth
            const vh = window.innerHeight
            const buttons = names.map((name) => {
              const b = Array.from(header?.querySelectorAll('button') ?? []).find((x) => x.getAttribute('aria-label') === name) ?? null
              if (!b) return { name, found: false }
              const r = b.getBoundingClientRect()
              const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)
              return {
                name,
                found: true,
                left: Math.round(r.left),
                right: Math.round(r.right),
                top: Math.round(r.top),
                bottom: Math.round(r.bottom),
                inView: r.left >= 0 && r.top >= 0 && Math.round(r.right) <= vw && Math.round(r.bottom) <= vh,
                hitSelf: hit !== null && (hit === b || b.contains(hit)),
              }
            })
            const hr = h1?.getBoundingClientRect() ?? null
            return {
              vw,
              rootFont: getComputedStyle(document.documentElement).fontSize,
              h1: hr
                ? { width: Math.round(hr.width), top: Math.round(hr.top), bottom: Math.round(hr.bottom), fontSize: Number.parseFloat(getComputedStyle(h1).fontSize) }
                : null,
              overflowX: document.documentElement.scrollWidth > vw,
              buttons,
            }
          }, [T.back, T.favorite, T.edit, T.delete])
          const buttonsOk = m.buttons.every((b) => b.found && b.inView && b.hitSelf)
          // 제목 폭: 제목 글자 크기의 2.5배 이상(V4-I2)
          const titleRatio = m.h1 !== null && m.h1.fontSize > 0 ? m.h1.width / m.h1.fontSize : 0
          const titleOk = m.h1 !== null && titleRatio >= 2.5
          const tops = [...new Set(m.buttons.filter((b) => b.found).map((b) => b.top))]
          const first = m.buttons[0]
          const h1Mid = m.h1 ? (m.h1.top + m.h1.bottom) / 2 : null
          const oneRow = tops.length === 1 && first.found && h1Mid !== null && h1Mid > first.top && h1Mid < first.bottom
          expectThat(
            id,
            fontOk && buttonsOk && titleOk && !m.overflowX && (!hc.oneRow || oneRow),
            `${hc.label} 뷰어 헤더: html 글자 ${m.rootFont}, 제목 폭 ${m.h1?.width}px(제목 글자 ${m.h1?.fontSize}px의 ${titleRatio.toFixed(2)}배, 2.5배 이상=${titleOk}), ` +
              m.buttons.map((b) => (b.found ? `${b.name} x ${b.left}~${b.right}·y ${b.top}~${b.bottom}${b.inView ? '' : '(화면 밖으로 나감)'}${b.hitSelf ? '' : '(가운데가 다른 요소)'}` : `${b.name} 없음`)).join(', ') +
              `, 버튼 줄 ${tops.length}개·제목과 같은 줄 ${oneRow}${hc.oneRow ? `(한 줄이어야 함)` : ''}, 가로 넘침 ${m.overflowX}${waitNote(fontOk)}`,
          )
          await shot(page, `P08-12-viewer-header-${hc.slug}.png`)
        } finally {
          await context.close().catch(() => {})
        }
      },
      `헤더 ${hc.slug}`,
    )
  }

  // 3-3. 뷰어 쓰기 실패 안내(V1b-N6): 글자 200%(html 32px, 320x568)·확대 200% 근사(CSS 뷰포트 160x284)에서 즐겨찾기 저장이 실패하면
  //      안내가 가사 영역 안(헤더 아래)에만 생겨 헤더를 가리지 않는다: 안내 위끝 ≥ 헤더 아래끝, 헤더 버튼 4개 가운데를 누르면 그 버튼,
  //      '안내 닫기'가 화면 안에서 눌리고 실제로 탭하면 닫힘, 안내 첫 글자가 보이고 본문(role=alert)이 넘치면 그 안에서 끝까지 내렸을 때
  //      마지막 글자가 보임. 제목이 긴 곡(헤더가 여러 줄)으로 본다. 전에는 안내가 뷰어 아래에서 위로 자라 헤더 버튼을 모두 덮고
  //      '안내 닫기'까지 화면 위로 나가 닫을 수 없었다
  monitor.phase = 'P08-viewer-notice'
  const noticeCases = [
    { label: '320x568 글자 200%(html 32px)', viewport: { width: 320, height: 568 }, font: 32, slug: 'font2x-320' },
    { label: '확대 200% 근사(CSS 뷰포트 160x284)', viewport: { width: 160, height: 284 }, font: null, slug: 'zoom200-160' },
  ]
  for (const nc of noticeCases) {
    await guard(
      id,
      async () => {
        const context = await openContext(origin, { songsRaw: LONG_TITLE_RAW, viewport: nc.viewport })
        try {
          if (nc.font) await context.addInitScript(rootFontSizeInit(nc.font))
          const page = await context.newPage()
          await page.goto(`${origin}/${songHash(LONG_TITLE_SONG.id)}`)
          await waitViewer(page, LONG_TITLE_SONG.id)
          const fontOk = await waitFor(page, (px) => getComputedStyle(document.documentElement).fontSize === `${px}px`, nc.font ?? 16, LIST_WAIT_MS).then(
            () => true,
            () => false,
          )
          await resetCounters(page)
          await setFailSongWrites(page, true)
          await page.locator('header').getByRole('button', { name: T.favorite, exact: true }).tap()
          const alerted = await waitFor(
            page,
            (msg) => Array.from(document.querySelectorAll('[role="alert"]')).some((a) => a.innerText.includes(msg)),
            STORAGE_MESSAGE['write-failed'],
            LIST_WAIT_MS,
          ).then(
            () => true,
            () => false,
          )
          const stable = await waitRectStable(page, '[role="alert"]')
          const m = await viewerNoticeLayout(page, [T.back, T.favorite, T.edit, T.delete], T.dismiss)
          await shot(page, `P08-14-viewer-notice-${nc.slug}.png`)
          const end = m.found ? await scrollAlertToEnd(page) : null
          const s = await readScreen(page)
          await setFailSongWrites(page, false)
          // '안내 닫기' 가운데를 실제로 탭한다(화면 밖이면 누를 수 없어 닫히지 않은 것으로 남긴다)
          let closed = false
          if (m.found && m.close.inView) {
            await page.touchscreen.tap(m.close.center.x, m.close.center.y)
            closed = await waitFor(page, () => document.querySelector('[role="alert"]') === null, undefined, LIST_WAIT_MS).then(
              () => true,
              () => false,
            )
          }
          const buttonsText = m.found
            ? m.headerButtons.map((b) => `${b.name}${b.inView && b.hitSelf ? '' : `(가운데 ${b.hit ?? '화면 밖'})`}`).join('·')
            : '-'
          expectThat(
            id,
            fontOk &&
              alerted &&
              stable &&
              m.found &&
              m.boxTop >= m.headerBottom - 0.5 &&
              m.headerButtons.every((b) => b.inView && b.hitSelf) &&
              m.close.inView &&
              m.close.hitSelf &&
              m.firstCharVisible &&
              end?.visible === true &&
              end.hitInAlert &&
              closed &&
              failedSets(s).length === 1 &&
              okSets(s).length === 0 &&
              s.raw === LONG_TITLE_RAW,
            `${nc.label} 긴 제목 곡 뷰어 즐겨찾기 탭, 쓰기 예외 → 안내 ${alerted}` +
              (m.found
                ? `, 헤더 y ${m.headerTop}~${m.headerBottom}, 안내 상자 y ${m.boxTop}~${m.boxBottom}(위끝 ≥ 헤더 아래끝=${m.boxTop >= m.headerBottom - 0.5}), ` +
                  `헤더 버튼 ${buttonsText}, '${T.dismiss}' 가운데 (${Math.round(m.close.center.x)}, ${Math.round(m.close.center.y)}) ${m.close.inView ? `→ ${m.close.hit}` : '화면 밖'}, ` +
                  `첫 글자 보임 ${m.firstCharVisible}, 본문 ${m.alertScrollH}/${m.alertClientH}px(overflow-y ${m.alertOverflowY}) → 끝까지 내림 scrollTop ${end?.scrollTop} 마지막 글자 y ${end?.lastTop}~${end?.lastBottom} 보임 ${end?.visible}·안내 안 ${end?.hitInAlert}, ` +
                  `'${T.dismiss}' 탭 → 닫힘 ${closed}`
                : ', 안내 상자 없음') +
              `, ${describeWrites(s)}${fontOk ? '' : ' [글자 크기가 적용되지 않음]'}${stable ? '' : ' [안내 위치가 멈추지 않음]'}`,
          )
        } finally {
          await context.close().catch(() => {})
        }
      },
      `뷰어 실패 안내 ${nc.slug}`,
    )
  }

  // 4. 키보드만으로 카드·별·수정·삭제·목록 복귀
  monitor.phase = 'P08-keyboard'
  await guard(
    id,
    () =>
      withPage(origin, { songsRaw: QA_RAW }, async (page) => {
        await page.goto(`${origin}/`)
        await waitList(page)
        // 카드 링크(B) → Enter → 뷰어
        let t = await tabTo(page, (a) => a.songId === 'B')
        await page.keyboard.press('Enter')
        await waitViewer(page, 'B')
        let a = await activeInfo(page)
        expectThat(id, t.ok && a.name === '가사', `Tab ${t.presses}회로 카드 B 링크 → Enter → 뷰어 #/song/B, 포커스 ${describeActive(a)}`)
        // 헤더 Tab 순서(가사에서 Shift+Tab)
        const order = []
        for (let i = 0; i < 4; i += 1) {
          await page.keyboard.press('Shift+Tab')
          order.push((await activeInfo(page)).name)
        }
        const forward = []
        for (let i = 0; i < 4; i += 1) {
          await page.keyboard.press('Tab')
          forward.push((await activeInfo(page)).name)
        }
        expectThat(
          id,
          sameArray(order, [T.delete, T.edit, T.favorite, T.back]) && sameArray(forward, [T.favorite, T.edit, T.delete, '가사']),
          `뷰어 Tab 순서: 가사에서 Shift+Tab ${fmt(order)}, 다시 Tab ${fmt(forward)}`,
        )
        // 별(Enter)
        t = await tabTo(page, (x) => x.name === T.favorite, { shift: true })
        await resetCounters(page)
        await page.keyboard.press('Enter')
        await waitFor(page, () => document.querySelector('header button[aria-pressed="true"]') !== null)
        let s = await readScreen(page)
        expectThat(
          id,
          t.ok && headerPressed(s) === 'true' && findSong(s.raw, 'B')?.isFavorite === true && okSets(s).length === 1,
          `키보드 '${T.favorite}' Enter → aria-pressed ${headerPressed(s)}, 저장값 isFavorite ${findSong(s.raw, 'B')?.isFavorite}`,
        )
        // 수정(Enter) → 폼 → '취소'(Enter) → 뷰어
        t = await tabTo(page, (x) => x.name === T.edit)
        await page.keyboard.press('Enter')
        await waitForm(page, T.editHeading)
        a = await activeInfo(page)
        const formFocus = describeActive(a)
        const toCancel = await tabTo(page, (x) => x.name === T.cancel, { shift: true })
        await page.keyboard.press('Enter')
        await waitViewer(page, 'B')
        s = await readScreen(page)
        expectThat(
          id,
          t.ok && toCancel.ok && s.hash === songHash('B') && s.showModal === 0,
          `키보드 '${T.edit}' Enter → 폼(포커스 ${formFocus}) → Shift+Tab ${toCancel.presses}회 '${T.cancel}' → Enter → 뷰어 ${s.hash}(변경 없음이라 묻지 않음)`,
        )
        // 목록 복귀(Enter) → 카드 포커스 복귀
        t = await tabTo(page, (x) => x.name === T.back, { shift: true })
        await page.keyboard.press('Enter')
        await waitList(page)
        a = await activeInfo(page)
        expectThat(id, t.ok && a.songId === 'B', `키보드 '${T.back}' Enter → 목록, 포커스 ${describeActive(a)}(방금 본 카드)`)
        // 다시 B(Enter) → 삭제: Enter → 대화상자(포커스 '취소') → Esc → Enter → Tab '삭제' → Enter
        await page.keyboard.press('Enter')
        await waitViewer(page, 'B')
        t = await tabTo(page, (x) => x.name === T.delete, { shift: true })
        await resetCounters(page)
        await page.keyboard.press('Enter')
        await waitDialog(page, T.deleteConfirm)
        const dialogFocus = await activeInfo(page)
        await page.keyboard.press('Escape')
        await waitNoDialog(page)
        const afterEsc = await activeInfo(page)
        await page.keyboard.press('Enter')
        await waitDialog(page, T.deleteConfirm)
        await page.keyboard.press('Tab')
        const onDelete = await activeInfo(page)
        await page.keyboard.press('Enter')
        await waitList(page)
        s = await readScreen(page)
        expectThat(
          id,
          t.ok && dialogFocus.name === T.cancel && afterEsc.name === T.delete && onDelete.name === T.deleteOk && findSong(s.raw, 'B') === null && okSets(s).length === 1 && !cardIds(s).includes('B'),
          `키보드 '${T.delete}' Enter → 대화상자 포커스 ${describeActive(dialogFocus)} → Esc → 포커스 ${describeActive(afterEsc)} → Enter → Tab ${describeActive(onDelete)} → Enter → 목록, B 삭제(${describeWrites(s)})`,
        )
        // 목록 카드 별(Space)
        t = await tabTo(page, (x) => x.name === starName(qaSongById('C')))
        await resetCounters(page)
        await page.keyboard.press('Space')
        await waitFor(page, () => document.querySelector('a[data-song-id="C"]')?.parentElement?.querySelector('button[aria-pressed="false"]') != null)
        s = await readScreen(page)
        expectThat(
          id,
          t.ok && pressedOf(s, 'C') === 'false' && findSong(s.raw, 'C')?.isFavorite === false && isListHash(s.hash) && s.viewer === null && okSets(s).length === 1,
          `키보드 Tab ${t.presses}회 '${starName(qaSongById('C'))}' → Space → aria-pressed ${pressedOf(s, 'C')}, 저장값 ${findSong(s.raw, 'C')?.isFavorite}, 주소 "${s.hash}" 그대로, 뷰어 열림 ${s.viewer !== null}`,
        )
        await shot(page, 'P08-6-keyboard-list.png')
      }),
    '키보드',
  )

  // 4-2. 키보드로 뷰어 '곡 수정'에서 Enter를 연달아(간격 0·250ms) 또는 길게(자동 반복 keydown) 누름 → 두 번째 Enter가 열린 수정 폼의
  //      제목 입력에서 암묵적 제출('저장' click)이 되어도 바꾼 것이 없으므로 쓰지 않음: 곡 키 쓰기 0회, updatedAt·목록 순서 그대로(R3-2).
  //      대조: 제목을 바꾼 뒤 Enter로 저장하면 1회 쓰고 updatedAt이 바뀌어 목록 순서가 달라진다(계측이 쓰기를 잡는다는 확인).
  //      두 번째 Enter keydown이 수정 폼의 '곡 제목' 입력에 전달됐을 때만 판정한다(아니면 연속 입력을 시험하지 못한 것이라 미검증)
  monitor.phase = 'P08-enter-edit'
  const enterModes = [
    { key: 'press0', label: 'Enter 두 번(간격 없음)', gap: 0 },
    { key: 'press250', label: 'Enter 두 번(250ms 간격)', gap: 250 },
    { key: 'hold', label: 'Enter 길게 누름(자동 반복 keydown)' },
    { key: 'changed', label: "대조: 제목 끝에 ' 고침'을 입력하고 Enter" },
  ]
  for (const mode of enterModes) {
    await guard(
      id,
      () =>
        withPage(origin, { songsRaw: QA_RAW }, async (page) => {
          await page.goto(`${origin}/`)
          await waitList(page)
          const toCard = await tabTo(page, (a) => a.songId === 'D')
          await page.keyboard.press('Enter')
          await waitViewer(page, 'D')
          const toEdit = await tabTo(page, (a) => a.name === T.edit, { shift: true })
          const before = await readScreen(page)
          const d0 = findSong(before.raw, 'D')
          await resetCounters(page)
          if (mode.key === 'hold') {
            await page.keyboard.down('Enter')
            // 첫 keydown이 연 수정 폼의 제목 입력에 포커스가 간 뒤, 같은 키의 자동 반복 keydown(repeat)을 보낸다
            await waitFor(
              page,
              (label) => location.hash === '#/edit/D' && document.activeElement?.labels?.[0]?.textContent.replace(/\s+/g, ' ').trim() === label,
              LABELS.title,
              LIST_WAIT_MS,
            ).catch(() => {})
            await page.keyboard.down('Enter')
            await page.keyboard.up('Enter')
          } else if (mode.key === 'changed') {
            await page.keyboard.press('Enter')
            await waitForm(page, T.editHeading)
            await page.keyboard.press('End')
            await page.keyboard.type(' 고침')
            await page.keyboard.press('Enter')
          } else {
            await page.keyboard.press('Enter')
            // 두 Enter 사이의 간격(입력 조건)이다. 판정은 아래 조건 대기로 한다
            if (mode.gap > 0) await sleep(mode.gap)
            await page.keyboard.press('Enter')
          }
          // 결과가 정해질 때까지 조건 대기: 암묵적 제출이 누른 '저장' click 뒤 원래 뷰어(폼 없음)로 돌아옴
          const back = await waitFor(
            page,
            (save) =>
              window.__p2.clicks.some((c) => c.name === save) &&
              location.hash === '#/song/D' &&
              document.querySelector('main[aria-label="가사"]') !== null &&
              document.querySelector('form') === null,
            T.save,
            LIST_WAIT_MS,
          ).then(
            () => true,
            () => false,
          )
          const s = await readScreen(page)
          const d1 = findSong(s.raw, 'D')
          const second = s.keys[1] ?? null
          const delivered = s.keys.length >= 2 && second.hash === editHash('D') && second.name === LABELS.title
          const steps = `Tab으로 카드 D ${toCard.ok}·Shift+Tab으로 '${T.edit}' ${toEdit.ok}`
          // 두 번째 Enter가 수정 폼 제목 입력에 전달되지 않았으면 연속 입력을 시험하지 못한 것이다. 화면은 수정 폼에 머물러 있어
          // 뷰어 헤더의 '목록으로 돌아가기'로 돌아갈 수 없으므로, 목록 비교 전에 여기서 기록하고 이 경우를 끝낸다(V2-NF2).
          // 그래도 그때까지 곡 키를 썼거나 원문이 바뀌었거나 준비(Tab 이동)가 실패했으면 전달 여부와 관계없이 실패다
          if (mode.key !== 'changed' && !delivered) {
            const untouched = songTouches(s).length === 0 && d1?.updatedAt === d0.updatedAt && s.raw === before.raw
            const text =
              `${steps} → 뷰어 '${T.edit}'에서 ${mode.label} → 두 번째 Enter keydown이 수정 폼 '${LABELS.title}' 입력에 전달되지 않음` +
              `(${describeKeys(s)}, click 순서 ${describeClicks(s)}, 지금 화면 ${describeScreen(s)}), ${describeWrites(s)}, 원문 그대로=${s.raw === before.raw}`
            if (toCard.ok && toEdit.ok && untouched) blocked(id, `${text} → 연속 입력을 시험하지 못함(미검증)`)
            else expectThat(id, false, text)
            return
          }
          await backToList(page)
          const orderWant = expectedOrder(songsOf(s.raw))
          const listed = await waitListState(page, { ids: orderWant })
          const l = await readScreen(page)
          const observed =
            `${describeKeys(s)}, click 순서 ${describeClicks(s)}, 뷰어로 돌아옴 ${back}, ${describeWrites(s)}, D.updatedAt ${d0.updatedAt} → ${d1?.updatedAt}, ` +
            `목록 순서 ${fmt(cardIds(l))}${waitNote(back)}${waitNote(listed)}`
          if (mode.key === 'changed') {
            expectThat(
              id,
              toCard.ok && toEdit.ok && back && okSets(s).length === 1 && d1?.title === `${d0.title} 고침` && d1.updatedAt > d0.updatedAt && listed && sameArray(cardIds(l), ['C', 'A', 'D', 'B']),
              `${steps} → ${mode.label} → 제목 ${fmt(d1?.title)}, ${observed}(기대 C, A, D, B: D가 B보다 앞)`,
            )
          } else {
            expectRapid(
              id,
              delivered,
              toCard.ok && toEdit.ok && back && songTouches(s).length === 0 && d1?.updatedAt === d0.updatedAt && s.raw === before.raw && listed && sameArray(cardIds(l), ['C', 'A', 'B', 'D']),
              `${steps} → 뷰어 '${T.edit}'에서 ${mode.label} → ${observed}(기대 C, A, B, D 그대로)`,
            )
          }
        }),
      `키보드 '${T.edit}' ${mode.key}`,
    )
  }

  // 5. 화면을 바꾸는 버튼을 빠르게 두 번 누름(더블클릭·더블 탭): 두 번째 입력이 바뀐 화면의 같은 자리에 의도하지 않은 동작을 일으키지 않음
  monitor.phase = 'P08-double'
  for (const kind of ['dblclick', 'tap']) {
    const how = kind === 'dblclick' ? '더블클릭' : '빠른 두 번 탭'
    await guard(
      id,
      () =>
        withPage(origin, { songsRaw: QA_RAW }, async (page) => {
          await page.goto(`${origin}/`)
          await waitList(page)

          // 뷰어 '곡 수정' → 수정 폼이 열린 채로 있어야 한다(두 번째 입력이 폼 '저장'을 누르면 변경 없이 저장된다)
          await openCard(page, 'A')
          let before = await readScreen(page)
          const editRect = await rectOf(button(page, T.edit))
          await resetCounters(page)
          await doubleActivate(page, button(page, T.edit), kind)
          await settleClicks(page)
          let s = await readScreen(page)
          const saveRect = s.form ? await rectOf(button(page, T.save)) : null
          const a0 = findSong(before.raw, 'A')
          const a1 = findSong(s.raw, 'A')
          expectRapid(
            id,
            secondClickDelivered(s),
            s.hash === editHash('A') && s.form && songTouches(s).length === 0 && s.raw === before.raw && s.openDialogs === 0,
            `뷰어 '${T.edit}' ${how} → 화면 ${describeDestination(s)}(기대: 수정 폼 ${editHash('A')}), ${describeWrites(s)}, 원문 그대로=${s.raw === before.raw}` +
              `${a1 && a0 && a1.updatedAt !== a0.updatedAt ? `(A.updatedAt ${a0.updatedAt} → ${a1.updatedAt}, 내용 변경 없이 저장)` : ''}, ` +
              `click 순서 ${describeClicks(s)} (뷰어 '${T.edit}' ${rectText(editRect)}${saveRect ? `, 폼 '${T.save}' ${rectText(saveRect)}` : `, 폼 '${T.save}' x 310~382·y 4~52(P02 측정)`})`,
          )
          if (!s.form) await shot(page, `P08-8-double-${kind}-edit-button.png`)

          // 변경 없는 수정 폼 '취소' → 원래 뷰어에 머물러야 한다(두 번째 입력이 뷰어 '목록으로 돌아가기'를 누르지 않음)
          if (!s.form) {
            await page.goto(`${origin}/`)
            await waitList(page)
            await openCard(page, 'A')
            await openEditFromViewer(page)
          }
          const cancelRect = await rectOf(button(page, T.cancel))
          await resetCounters(page)
          await doubleActivate(page, button(page, T.cancel), kind)
          await settleClicks(page)
          s = await readScreen(page)
          const backRect = s.viewer ? await rectOf(page.locator('header').getByRole('button', { name: T.back, exact: true })) : null
          expectRapid(
            id,
            secondClickDelivered(s),
            s.hash === songHash('A') && s.viewer !== null && !s.form && s.openDialogs === 0 && songTouches(s).length === 0,
            `변경 없는 수정 폼 '${T.cancel}' ${how} → 화면 ${describeDestination(s)}(기대: 뷰어 ${songHash('A')}), click 순서 ${describeClicks(s)} ` +
              `(폼 '${T.cancel}' ${rectText(cancelRect)}${backRect ? `, 뷰어 '${T.back}' ${rectText(backRect)}` : ''})`,
          )
          if (s.viewer === null) {
            await shot(page, `P08-9-double-${kind}-cancel-button.png`)
            await page.goto(`${origin}/`)
            await waitList(page)
            await openCard(page, 'A')
          }

          // 삭제 대화상자 '삭제' → 그 곡만 지우고 목록(두 번째 입력이 목록의 카드·별을 누르지 않음)
          before = await readScreen(page)
          await button(page, T.delete).click()
          await waitDialog(page, T.deleteConfirm)
          const okRect = await rectOf(dialogButton(page, T.deleteOk))
          await resetCounters(page)
          await doubleActivate(page, dialogButton(page, T.deleteOk), kind)
          await settleClicks(page)
          s = await readScreen(page)
          const remaining = songsOf(before.raw).filter((x) => x.id !== 'A')
          const starsKept = remaining.every((x) => findSong(s.raw, x.id)?.isFavorite === x.isFavorite)
          expectRapid(
            id,
            secondClickDelivered(s),
            isListHash(s.hash) &&
              s.viewer === null &&
              !s.form &&
              findSong(s.raw, 'A') === null &&
              sameArray(idsOf(s.raw), remaining.map((x) => x.id)) &&
              starsKept &&
              okSets(s).length === 1,
            `삭제 대화상자 '${T.deleteOk}' ${how} → 화면 ${describeDestination(s)}(기대: 목록), 저장값 ID ${fmt(idsOf(s.raw))}, 다른 곡 별 그대로=${starsKept}, ${describeWrites(s)}, ` +
              `click 순서 ${describeClicks(s)} (대화상자 '${T.deleteOk}' ${rectText(okRect)})`,
          )
          if (!isListHash(s.hash) || okSets(s).length !== 1) await shot(page, `P08-10-double-${kind}-delete-ok.png`)
          if (!isListHash(s.hash)) {
            await page.goto(`${origin}/`)
            await waitList(page)
          }

          // 이탈 대화상자 '나가기'(목록에서 연 신규 폼) → 목록(두 번째 입력이 목록의 카드·별을 누르지 않음)
          before = await readScreen(page)
          await openNewFromList(page)
          await fillForm(page, { title: '나가기 두 번', lyrics: '나가기 두 번 가사' })
          await button(page, T.cancel).click()
          await waitDialog(page, T.leaveConfirm)
          const leaveRect = await rectOf(dialogButton(page, T.leave))
          await resetCounters(page)
          await doubleActivate(page, dialogButton(page, T.leave), kind)
          await settleClicks(page)
          s = await readScreen(page)
          expectRapid(
            id,
            secondClickDelivered(s),
            isListHash(s.hash) && s.viewer === null && !s.form && s.raw === before.raw && songTouches(s).length === 0,
            `이탈 대화상자 '${T.leave}' ${how} → 화면 ${describeDestination(s)}(기대: 목록), 저장 원문 그대로=${s.raw === before.raw}, ${describeWrites(s)}, ` +
              `click 순서 ${describeClicks(s)} (대화상자 '${T.leave}' ${rectText(leaveRect)})`,
          )
          if (!isListHash(s.hash)) await shot(page, `P08-11-double-${kind}-leave-ok.png`)
        }),
      `${how}`,
    )
  }

  // 5-2. 빗나간 첫 탭 바로 뒤 버튼을 고쳐 누름(R3-1): 첫 탭(제목·빈 곳·대화상자 여백)은 화면을 바꾸지 않았으므로, 브라우저가 연속 click
  //      (detail 2)을 붙여도 고쳐 누른 버튼은 동작해야 한다. 제목(h1) → '즐겨찾기', 신규 폼 헤더 빈 곳 → '저장', 이탈 대화상자 여백 → '나가기'.
  //      이어서 빗나간 탭 → '곡 수정'(detail 2, 수정 폼이 열림) → 바뀐 화면 같은 자리의 '저장'(detail 3)은 버려야 한다(변경 없는 저장 없음).
  //      헤드리스 Chromium(터치 에뮬레이션)은 가까운 자리·짧은 간격의 두 탭을 연속 click으로 묶는다(이 환경 실측: 40px·380ms 안은 묶고
  //      60px나 400ms면 묶지 않음). 두 탭은 그 안(10~20px 거리, 곧바로)에서 보낸다(입력 조건)
  monitor.phase = 'P08-missed-tap'
  await guard(
    id,
    () =>
      withPage(origin, { songsRaw: QA_RAW }, async (page) => {
        await page.goto(`${origin}/`)
        await waitList(page)
        await openCard(page, 'D')
        const before = await readScreen(page)
        const r = await rectOf(button(page, T.favorite))
        const y = (r.top + r.bottom) / 2
        const miss = { x: r.left - 10, y }
        const fix = { x: r.left + 8, y }
        const missAt = await describePoint(page, miss.x, miss.y)
        await resetCounters(page)
        await page.touchscreen.tap(miss.x, miss.y)
        await page.touchscreen.tap(fix.x, fix.y)
        await settleClicks(page)
        const starred = await waitFor(page, () => document.querySelector('header button[aria-pressed="true"]') !== null, undefined, LIST_WAIT_MS).then(
          () => true,
          () => false,
        )
        const s = await readScreen(page)
        expectMissedTap(
          id,
          '뷰어 제목 → 즐겨찾기',
          missAt,
          s,
          T.favorite,
          starred && headerPressed(s) === 'true' && findSong(s.raw, 'D')?.isFavorite === true && okSets(s).length === 1 && s.hash === before.hash,
          `aria-pressed ${headerPressed(s)}, 저장값 D.isFavorite ${findSong(s.raw, 'D')?.isFavorite}, ${describeWrites(s)}, 주소 ${s.hash}${waitNote(starred)}`,
        )
      }),
    '빗나간 탭 → 즐겨찾기',
  )
  await guard(
    id,
    () =>
      withPage(origin, { songsRaw: QA_RAW }, async (page) => {
        await page.goto(`${origin}/`)
        await waitList(page)
        await openNewFromList(page)
        await fillForm(page, { title: '빗나간 탭 뒤 저장', lyrics: '빗나간 탭 뒤 저장 가사' })
        const before = await readScreen(page)
        const r = await rectOf(button(page, T.save))
        const y = (r.top + r.bottom) / 2
        const miss = { x: r.left - 10, y }
        const fix = { x: r.left + 10, y }
        const missAt = await describePoint(page, miss.x, miss.y)
        await resetCounters(page)
        await page.touchscreen.tap(miss.x, miss.y)
        await page.touchscreen.tap(fix.x, fix.y)
        await settleClicks(page)
        const saved = await waitFor(
          page,
          () => location.hash.startsWith('#/song/') && document.querySelector('main[aria-label="가사"]') !== null,
          undefined,
          LIST_WAIT_MS,
        ).then(
          () => true,
          () => false,
        )
        const s = await readScreen(page)
        const added = songsOf(s.raw).filter((x) => !idsOf(before.raw).includes(x.id))
        expectMissedTap(
          id,
          '신규 폼 헤더 빈 곳 → 저장',
          missAt,
          s,
          T.save,
          saved && added.length === 1 && added[0].title === '빗나간 탭 뒤 저장' && okSets(s).length === 1 && s.hash === songHash(added[0].id),
          `새 곡 ${added.length}건, ${describeWrites(s)}, 화면 ${describeDestination(s)}${waitNote(saved)}`,
        )
      }),
    '빗나간 탭 → 저장',
  )
  await guard(
    id,
    () =>
      withPage(origin, { songsRaw: QA_RAW }, async (page) => {
        await page.goto(`${origin}/`)
        await waitList(page)
        const before = await readScreen(page)
        await openNewFromList(page)
        await fillForm(page, { title: '빗나간 탭 뒤 나가기', lyrics: '빗나간 탭 뒤 나가기 가사' })
        await button(page, T.cancel).click()
        await waitDialog(page, T.leaveConfirm)
        const r = await rectOf(dialogButton(page, T.leave))
        const x = (r.left + r.right) / 2
        const miss = { x, y: r.top - 10 }
        const fix = { x, y: r.top + 10 }
        const missAt = await describePoint(page, miss.x, miss.y)
        await resetCounters(page)
        await page.touchscreen.tap(miss.x, miss.y)
        await page.touchscreen.tap(fix.x, fix.y)
        await settleClicks(page)
        const left = await waitFor(
          page,
          () =>
            document.querySelector('dialog[open]') === null &&
            document.querySelector('form') === null &&
            ['', '#', '#/'].includes(location.hash) &&
            document.querySelector('a[data-song-id]') !== null,
          undefined,
          LIST_WAIT_MS,
        ).then(
          () => true,
          () => false,
        )
        const s = await readScreen(page)
        expectMissedTap(
          id,
          '이탈 대화상자 여백 → 나가기',
          missAt,
          s,
          T.leave,
          left && isListHash(s.hash) && !s.form && s.openDialogs === 0 && s.raw === before.raw && songTouches(s).length === 0,
          `화면 ${describeDestination(s)}, 열린 대화상자 ${s.openDialogs}개, 저장 원문 그대로=${s.raw === before.raw}, ${describeWrites(s)}${waitNote(left)}`,
        )
      }),
    '빗나간 탭 → 나가기',
  )
  await guard(
    id,
    () =>
      withPage(origin, { songsRaw: QA_RAW }, async (page) => {
        await page.goto(`${origin}/`)
        await waitList(page)
        await openCard(page, 'D')
        const before = await readScreen(page)
        const r = await rectOf(button(page, T.edit))
        const headerBottom = await page.evaluate(() => Math.round(document.querySelector('header').getBoundingClientRect().bottom))
        const x = (r.left + r.right) / 2
        // 헤더 바로 아래 가사 본문(빗나간 탭) → '곡 수정' 아래쪽(14px 위) → 수정 폼으로 바뀐 화면의 같은 자리('저장')
        const p1 = { x, y: headerBottom + 3 }
        const p2 = { x, y: r.bottom - 6 }
        const p3 = { x: x + 6, y: p2.y - 6 }
        const missAt = await describePoint(page, p1.x, p1.y)
        await resetCounters(page)
        await page.touchscreen.tap(p1.x, p1.y)
        await page.touchscreen.tap(p2.x, p2.y)
        // 세 번째 탭이 연속 click 간격 안에 들어가야 하므로 수정 폼이 그려지기를 짧게만 기다린다(판정 대기가 아니다)
        await page
          .waitForFunction(() => location.hash === '#/edit/D' && document.querySelector('form') !== null, undefined, { polling: 'raf', timeout: 250 })
          .catch(() => {})
        await page.touchscreen.tap(p3.x, p3.y)
        await settleClicks(page, 3)
        const s = await readScreen(page)
        const thirdAt = s.form ? await describePoint(page, p3.x, p3.y) : null
        const [c1, c2, c3] = s.clicks
        const sequenced =
          missAt.control === null &&
          s.clicks.length >= 3 &&
          c2.detail >= 2 &&
          c2.name === T.edit &&
          c3.detail >= 3 &&
          c3.hash === editHash('D') &&
          thirdAt?.control === T.save
        const cond = s.hash === editHash('D') && s.form && s.openDialogs === 0 && songTouches(s).length === 0 && s.raw === before.raw
        const text =
          `[빗나간 탭 → 곡 수정 → 같은 자리 저장] 첫 탭 ${missAt.desc}(detail ${c1?.detail}) → '${T.edit}'(detail ${c2?.detail}) → 바뀐 화면 같은 자리 ` +
          `${thirdAt ? thirdAt.desc : '(폼 없음)'}(detail ${c3?.detail}) → 화면 ${describeDestination(s)}(기대: 수정 폼 ${editHash('D')} 유지), ` +
          `${describeWrites(s)}, D.updatedAt ${findSong(before.raw, 'D')?.updatedAt} → ${findSong(s.raw, 'D')?.updatedAt}, click 순서 ${describeClicks(s)}`
        if (cond && !sequenced) {
          blocked(id, `${text} → 세 탭이 빗나간 탭 → '${T.edit}' → '${T.save}'의 연속 click(detail 1·2·3)으로 전달되지 않아 시험하지 못함(미검증)`)
        } else {
          expectThat(id, cond, text)
        }
        if (!cond) await shot(page, 'P08-13-missed-tap-edit-save.png')
      }),
    '빗나간 탭 → 곡 수정 → 저장',
  )

  // 6. 높이를 줄인 화면(가상 키보드 근사)에서 저장 버튼
  monitor.phase = 'P08-short'
  await guard(
    id,
    () =>
      withPage(origin, { songsRaw: QA_RAW, viewport: { width: 390, height: 400 } }, async (page) => {
        await page.goto(`${origin}/`)
        await waitList(page)
        await openNewFromList(page)
        const lyrics = Array.from({ length: 40 }, (_, i) => `${i + 1}번째 줄 낮은 화면`).join('\n')
        await fillForm(page, { title: '낮은 화면 저장', lyrics })
        await field(page, 'lyrics').focus()
        await page.keyboard.press('Control+End')
        await sleep(200)
        const scrolled = await page.evaluate(() => Math.round(window.scrollY))
        const save = await hitTest(button(page, T.save))
        await shot(page, 'P08-7-form-390x400.png')
        await button(page, T.save).click()
        await waitFor(page, () => location.hash.startsWith('#/song/'))
        const s = await readScreen(page)
        expectThat(
          id,
          scrolled > 0 && inViewport(save) && save.hitSelf && songsOf(s.raw).some((x) => x.title === '낮은 화면 저장' && x.lyrics === lyrics),
          `(근사: 화면 키보드 대신 뷰포트 390x400) 가사 끝으로 이동(${scrolled}px 스크롤) → '${T.save}' y ${save.top}~${save.bottom}(화면 안=${inViewport(save)}, 눌림=${save.hitSelf}) → 눌러 저장, 뷰어 ${s.hash}`,
        )
      }),
    '낮은 화면',
  )
}

// ───────────────────────── P09 오프라인 회귀 ─────────────────────────

/** navigator.serviceWorker.ready를 기다리고, 현재 페이지가 제어되는지 확인한다 */
async function waitForServiceWorker(page, timeoutMs = 20_000) {
  const sw = await page.evaluate(async (timeoutMs) => {
    if (!('serviceWorker' in navigator)) return { ready: false, state: '지원 안 함' }
    const reg = await Promise.race([navigator.serviceWorker.ready, new Promise((resolve) => setTimeout(() => resolve(null), timeoutMs))])
    if (!reg) return { ready: false, state: '없음' }
    const worker = reg.active
    if (worker && worker.state !== 'activated') {
      await Promise.race([
        new Promise((resolve) => worker.addEventListener('statechange', () => worker.state === 'activated' && resolve())),
        new Promise((resolve) => setTimeout(resolve, timeoutMs)),
      ])
    }
    return { ready: true, state: worker?.state ?? '없음' }
  }, timeoutMs)
  const controlled = await page
    .waitForFunction(() => navigator.serviceWorker?.controller != null, null, { timeout: 5000 })
    .then(() => true, () => false)
  return { ...sw, controlled }
}

async function scenarioP09(server) {
  const id = 'P09'
  const origin = server.origin
  monitor.phase = 'P09-online'
  const context = await openContext(origin, {})
  let offlineStarted = false
  try {
    const page = await context.newPage()
    await page.goto(`${origin}/`)
    await waitList(page)
    let sw = await waitForServiceWorker(page)
    const controlledFirst = sw.controlled
    if (!sw.controlled) {
      await page.reload()
      await waitList(page)
      sw = await waitForServiceWorker(page)
    }
    if (
      !expectThat(
        id,
        sw.state === 'activated' && sw.controlled,
        `온라인 첫 방문(${origin}) → 서비스 워커 ${sw.state}, ${controlledFirst ? '첫 방문에서 바로 제어됨' : `첫 방문 제어 없음 → 온라인 새로고침 1회 후 제어=${sw.controlled}`}`,
      )
    ) {
      return
    }

    // 오프라인 전환 + 서버 종료(교차 확인)
    await context.setOffline(true)
    const stopped = await server.stop()
    monitor.phase = 'P09-probe'
    const probe = await page.evaluate(async () => {
      try {
        const res = await fetch(`/__phase2-offline-probe?${Date.now()}`, { cache: 'no-store' })
        return `응답 ${res.status}`
      } catch (err) {
        return `실패(${err.name})`
      }
    })
    const onLine = await page.evaluate(() => navigator.onLine)
    expectThat(
      id,
      !stopped.portOpen && !onLine && probe.startsWith('실패'),
      `오프라인 전환(context.setOffline) + 정적 서버 종료(포트 열림=${stopped.portOpen}): navigator.onLine=${onLine}, 캐시에 없는 주소 fetch → ${probe}`,
    )
    monitor.phase = 'P09-offline'
    offlineStarted = true
    let res = await page.reload()
    await waitList(page)
    let s = await readScreen(page)
    expectThat(id, res?.fromServiceWorker() === true && s.cards.length === 2, `[오프라인] 새로고침 → 서비스 워커 응답=${res?.fromServiceWorker()}, 카드 ${fmt(cardIds(s))}`)

    // 신규 저장 → 새로고침
    await openNewFromList(page)
    await fillForm(page, { title: OFFLINE_SONG.title, tj: OFFLINE_SONG.tj, lyrics: OFFLINE_SONG.lyrics })
    await resetCounters(page)
    await button(page, T.save).click()
    await waitFor(page, () => location.hash.startsWith('#/song/') && document.querySelector('main[aria-label="가사"]') !== null)
    s = await readScreen(page)
    const song = songsOf(s.raw).find((x) => x.title === OFFLINE_SONG.title) ?? null
    expectThat(
      id,
      song !== null && song.lyrics === OFFLINE_SONG.lyrics && song.tjNumber === OFFLINE_SONG.tj && s.hash === songHash(song.id) && s.viewer?.text === OFFLINE_SONG.lyrics && okSets(s).length === 1,
      `[오프라인] '${T.addSong}' → 저장 → 뷰어 ${s.hash}, 저장값 ${song ? '있음(원문 일치)' : '없음'}, ${describeWrites(s)}`,
    )
    if (!song) return
    await shot(page, 'P09-1-offline-new-saved.png')
    res = await page.reload()
    await waitViewer(page, song.id)
    s = await readScreen(page)
    expectThat(
      id,
      res?.fromServiceWorker() === true && s.viewer?.text === OFFLINE_SONG.lyrics && findSong(s.raw, song.id) !== null,
      `[오프라인] 새로고침 → 서비스 워커 응답=${res?.fromServiceWorker()}, 같은 뷰어 "${s.headerH1}", 가사 원문 일치=${s.viewer?.text === OFFLINE_SONG.lyrics}`,
    )

    // 수정 → 새로고침
    await openEditFromViewer(page)
    await fillForm(page, { title: OFFLINE_EDIT.title, lyrics: OFFLINE_EDIT.lyrics })
    await resetCounters(page)
    await button(page, T.save).click()
    await waitFor(page, (hash) => location.hash === hash && document.querySelector('main[aria-label="가사"]') !== null, songHash(song.id))
    // 추가 쓰기 관찰 창(150ms): 뷰어로 옮긴 뒤에도 곡 키 쓰기가 더 일어나지 않는지(아래 '쓰기 1회')를 지켜본다. 일어나지 않아야 할
    // 일을 보는 것이라 기다릴 조건이 없어 조건 대기로 바꿀 수 없다. 판정은 이 시간이 아니라 그동안 쌓인 쓰기 기록으로 한다
    await sleep(150)
    s = await readScreen(page)
    let saved = findSong(s.raw, song.id)
    expectThat(
      id,
      saved?.title === OFFLINE_EDIT.title && saved.lyrics === OFFLINE_EDIT.lyrics && saved.createdAt === song.createdAt && s.headerH1 === OFFLINE_EDIT.title && okSets(s).length === 1,
      `[오프라인] '${T.edit}' → 저장 → 뷰어 "${s.headerH1}", 저장값 제목 ${fmt(saved?.title)}·가사 일치=${saved?.lyrics === OFFLINE_EDIT.lyrics}·같은 ID·createdAt, ${describeWrites(s)}·기대 1회`,
    )
    res = await page.reload()
    await waitViewer(page, song.id)
    s = await readScreen(page)
    expectThat(
      id,
      res?.fromServiceWorker() === true && s.headerH1 === OFFLINE_EDIT.title && s.viewer?.text === OFFLINE_EDIT.lyrics,
      `[오프라인] 새로고침 → 서비스 워커 응답=${res?.fromServiceWorker()}, 수정 내용 유지 "${s.headerH1}"`,
    )

    // 별 → 새로고침
    await resetCounters(page)
    await button(page, T.favorite).click()
    await waitFor(page, () => document.querySelector('header button[aria-pressed="true"]') !== null)
    s = await readScreen(page)
    saved = findSong(s.raw, song.id)
    const starredOk = saved?.isFavorite === true && okSets(s).length === 1
    // 쓰기 기록은 문서 단위라 새로고침하면 비워지므로 새로고침 전에 적어 둔다
    const starWrites = describeWrites(s)
    res = await page.reload()
    await waitViewer(page, song.id)
    s = await readScreen(page)
    expectThat(
      id,
      starredOk && headerPressed(s) === 'true' && findSong(s.raw, song.id)?.isFavorite === true,
      `[오프라인] '${T.favorite}' → 저장값 isFavorite ${saved?.isFavorite}, ${starWrites}·기대 1회 → 새로고침 → aria-pressed ${headerPressed(s)}(서비스 워커 응답=${res?.fromServiceWorker()})`,
    )

    // 검색
    await backToList(page)
    await typeQuery(page, '오프라인 수정')
    const foundSettled = await waitListState(page, { ids: [song.id], query: '오프라인 수정' })
    s = await readScreen(page)
    const found = foundSettled && sameArray(cardIds(s), [song.id])
    await button(page, T.clearSearch).click()
    const clearSettled = await waitListState(page, { count: 3, query: '' })
    const cleared = await readScreen(page)
    // 쓰기 기록은 별 단계 뒤 새로고침부터 쌓인다. 검색 결과를 읽을 때(s)와 X(지우기) 뒤(cleared) 모두 곡 키 쓰기 0회여야 한다(X5-N2)
    expectThat(
      id,
      found && clearSettled && cleared.cards.length === 3 && songTouches(s).length === 0 && songTouches(cleared).length === 0,
      `[오프라인] 검색 '오프라인 수정' → ${fmt(cardIds(s))}(그 곡만)${waitNote(foundSettled)} → X → 카드 ${cleared.cards.length}개${waitNote(clearSettled)}, ` +
        `새로고침 뒤 곡 키 쓰기 검색까지 ${songTouches(s).length}회·X(지우기) 뒤 ${songTouches(cleared).length}회(기대 0회)`,
    )

    // 삭제 → 새로고침
    await openCard(page, song.id)
    await resetCounters(page)
    await button(page, T.delete).click()
    await waitDialog(page, T.deleteConfirm)
    await dialogButton(page, T.deleteOk).click()
    await waitList(page)
    s = await readScreen(page)
    const deletedOk = findSong(s.raw, song.id) === null && !cardIds(s).includes(song.id) && okSets(s).length === 1
    const deleteWrites = describeWrites(s)
    res = await page.reload()
    await waitList(page)
    s = await readScreen(page)
    expectThat(
      id,
      deletedOk && res?.fromServiceWorker() === true && !cardIds(s).includes(song.id) && sameArray(cardIds(s), SAMPLES.map((x) => x.id)),
      `[오프라인] '${T.delete}' → 확인 → 목록에서 사라짐, ${deleteWrites}·기대 1회 → 새로고침(서비스 워커 응답=${res?.fromServiceWorker()}) → 카드 ${fmt(cardIds(s))}, 저장값에 없음=${findSong(s.raw, song.id) === null}`,
    )
    await shot(page, 'P09-2-offline-after-delete.png')

    // 오프라인 구간 요청 집계
    const offline = monitor.requests.filter((r) => r.phase === 'P09-offline')
    const failed = monitor.failedRequests.filter((r) => r.phase === 'P09-offline')
    expectThat(
      id,
      offline.length > 0 && failed.length === 0 && offline.every((r) => !isExternal(r.url)),
      `[오프라인] 구간 요청 ${offline.length}건(서비스 워커가 보낸 요청 ${offline.filter((r) => r.fromServiceWorker).length}건), 실패 ${failed.length}건` +
        `${failed.length ? `: ${failed.slice(0, 3).map((r) => `${r.url} ${r.error}`).join(', ')}` : ''}, 외부 ${offline.filter((r) => isExternal(r.url)).length}건`,
    )
    info(id, 'A/B 업데이트(열람 중 새 버전 대기·탭을 모두 닫은 뒤 오프라인 재실행)는 npm run verify:update(U1·U2)가 확인한다. 이 스크립트는 다시 확인하지 않는다')
  } finally {
    if (!offlineStarted) info(id, '오프라인 구간에 들어가지 못함')
    monitor.phase = 'P09-done'
    await context.close().catch(() => {})
  }
}

// ───────────────────────── P10 다른 탭 동시 수정 ─────────────────────────

/**
 * P10(9차, 독립 검수 지적 1의 회귀): 같은 브라우저 컨텍스트의 실제 페이지 두 개(탭 A·B, 같은 localStorage)로 같은 곡을 함께 고친다.
 * 곡은 승인 버전 형식({initialized:true,songs:[...]})으로 컨텍스트 저장소에 넣는다(openContext의 storageState, 앱이 처음 열리기 전).
 * - P10_SONG: 두 탭이 함께 고치는 곡. 가수·TJ·금영을 모두 채워 선택 칸 지움을 양쪽에서 시험한다(가사는 LF만)
 * - P10_CRLF: 가사 줄바꿈이 CRLF인 곡(들여쓰기·탭·줄 끝 공백 포함). textarea는 LF로 보여 주므로 원문이 그대로 남는지 본다
 * - P10_OTHER: 건드리지 않는 곡(별 켬). 저장이 다른 곡을 바꾸거나 새 곡을 만들지 않는지 본다
 */
const P10_SONG = {
  id: 'p10-shared',
  title: '두 탭 곡',
  artist: '하루',
  tjNumber: '00777',
  kyNumber: '01234',
  lyrics: '처음 가사 첫 줄\n  들여쓴 둘째 줄\n\n마지막 줄',
  isFavorite: false,
  createdAt: 1735689600000,
  updatedAt: 1735689601000,
}
const P10_CRLF = {
  id: 'p10-crlf',
  title: 'CRLF 두 탭 곡',
  artist: '미오',
  tjNumber: '12345',
  lyrics: '  夜の街を歩く\r\n  요루노 마치오 아루쿠\r\n\r\n\t들여쓴 줄  \r\n마지막 줄 ',
  isFavorite: false,
  createdAt: 1735689602000,
  updatedAt: 1735689603000,
}
const P10_OTHER = {
  id: 'p10-other',
  title: '건드리지 않는 곡',
  artist: '',
  lyrics: '다른 곡 가사\n둘째 줄',
  isFavorite: true,
  createdAt: 1735689604000,
  updatedAt: 1735689605000,
}
const P10_RAW = JSON.stringify({ initialized: true, songs: [P10_SONG, P10_CRLF, P10_OTHER] })
/** 두 탭이 넣는 값. aLyrics는 40줄이라 폼이 화면(390x844)보다 길어진다(가사 충돌 사례에서 문서를 내린 채 저장해 안내가 보이는지 본다) */
const P10_INPUT = {
  bLyrics: 'B 탭에서 고친 가사 첫 줄\n  B 탭 둘째 줄(들여씀)\n\nB 탭 마지막 줄',
  aLyrics: Array.from({ length: 40 }, (_, i) => `A 탭에서 고친 가사 ${i + 1}번째 줄`).join('\n'),
  aTitle: 'A 탭에서 고친 제목',
  bTitle: 'B 탭에서 고친 제목',
  bArtist: 'B 탭에서 고친 가수',
  sameTitle: '두 탭이 똑같이 고친 제목',
}
/** 저장 실패 안내의 제목 줄(src/components/SongSaveFailureNotice.tsx. 저장소 실패와 다른 탭과의 충돌이 같은 제목 줄을 쓴다) */
const SAVE_FAILED_TITLE = '저장하지 못했어요'
/**
 * 다른 탭과의 저장 충돌 안내 전문(9차 설계 메모의 확정 문구). 겹친 칸 이름은 폼 레이블(LABELS)을 폼 순서로 ', '로 잇는다.
 * readScreen의 alerts는 공백을 하나로 줄인 innerText라 '제목 줄 + 공백 + 본문'과 글자 단위로 비교한다
 */
const conflictAlertText = (labels) =>
  `${SAVE_FAILED_TITLE} 이 화면을 연 뒤 다른 탭이나 창에서 같은 칸을 다르게 고쳐 저장했어요(겹친 칸: ${labels.join(', ')}). ` +
  '먼저 저장된 내용을 덮어쓰지 않도록 저장하지 않았어요. 입력한 내용은 화면에 그대로 있으니 필요하면 복사해 두고, 곡을 다시 열어 바뀐 내용을 확인해 주세요.'
/** 출력용 저장값 요약(가사는 앞 12글자·글자 수·CRLF 개수) */
const p10Brief = (song) =>
  song
    ? fmt({
        title: song.title,
        artist: song.artist,
        ...('tjNumber' in song ? { tjNumber: song.tjNumber } : {}),
        ...('kyNumber' in song ? { kyNumber: song.kyNumber } : {}),
        lyrics: `${song.lyrics.slice(0, 12)}…(${song.lyrics.length}자${song.lyrics.includes('\r\n') ? `, CRLF ${song.lyrics.split('\r\n').length - 1}개` : ''})`,
        isFavorite: song.isFavorite,
        updatedAt: song.updatedAt,
      })
    : '없음'
const p10SaveNote = (settled) => (settled ? '' : ` [저장 결과(뷰어 또는 새 안내)가 ${secs(LIST_WAIT_MS)} 안에 나오지 않음]`)
/** 폼에 머물렀으면 '폼 그대로(주소)', 아니면 주소로 본 화면 */
const p10Where = (s) => (s.form ? `폼 그대로(${s.hash})` : describeScreen(s))

/**
 * 새 탭에서 목록 → 카드로 그 곡의 뷰어를 연다(실제 화면 조작).
 * 탭을 바꿔 조작할 때마다 bringToFront로 그 탭을 앞에 둔다(사용자가 탭을 바꾸는 것과 같은 순서). 이 환경의 헤드리스 Chromium에서는
 * 앞에 두지 않은 탭도 visibilityState 'visible'·hasFocus true·requestAnimationFrame 동작이었다(9차 실측). 그래서 조건 대기가 뒤 탭에서
 * 멈추지는 않지만, 뒤 탭을 가리는 브라우저에서도 같은 순서로 돌게 조작·대기하는 탭을 앞에 둔다
 */
async function p10OpenViewer(context, origin, songId) {
  const page = await context.newPage()
  await page.bringToFront()
  await page.goto(`${origin}/`)
  await waitList(page)
  await openCard(page, songId)
  return page
}
/** 새 탭에서 목록 → 카드 → '곡 수정'으로 그 곡의 수정 폼을 연다 */
async function p10OpenEdit(context, origin, songId) {
  const page = await p10OpenViewer(context, origin, songId)
  await openEditFromViewer(page)
  return page
}
/**
 * '저장'을 탭하고 결과를 조건 대기한다: 그 곡 뷰어가 그려지거나(저장하고 이동) 이번 제출로 새로 그린 안내(role=alert)가 뜬다.
 * 탭하기 전에 떠 있던 안내(앞선 충돌)는 표시해 두고 세지 않는다. 폼은 제출할 때마다 안내를 지우고(flushSync) 새로 그리므로 다시
 * 거절했으면 새 안내 요소가 생긴다(src/pages/SongFormPage.tsx handleSubmit). 곡 키 쓰기 기록은 탭 직전에 비운다.
 * LIST_WAIT_MS 안에 둘 다 아니면 false
 */
async function p10TapSave(page, songId) {
  await page.bringToFront()
  await page.evaluate(() => {
    for (const el of document.querySelectorAll('[role="alert"]')) el.__p10seen = true
  })
  await resetCounters(page)
  await button(page, T.save).tap()
  return waitFor(
    page,
    (viewerHash) =>
      (location.hash === viewerHash && document.querySelector('main[aria-label="가사"]') !== null && document.querySelector('form') === null) ||
      Array.from(document.querySelectorAll('[role="alert"]')).some((el) => !el.__p10seen),
    songHash(songId),
    LIST_WAIT_MS,
  ).then(
    () => true,
    () => false,
  )
}
/**
 * 탭(page)에서 읽은 곡 키 원문이 raw(다른 탭이 저장한 값)가 될 때까지 조건 대기한다. 그 탭이 다른 탭의 저장값을 읽을 수 있음을
 * 확인한 뒤에 다음 조작을 한다(검수 순서 2단계 '저장소에 새 가사가 들어갔는지 확인'. 확인 없이 진행하면 결과가 앱 탓인지 전달 시점
 * 탓인지 가를 수 없다). 이 환경 탐침에서는 한 탭의 setItem 직후 다른 탭의 다음 읽기에 30회 모두 바로 보여(9차) 보통 첫 검사에서
 * 풀린다. 다른 브라우저에서 늦게 보일 수 있는지는 미검증이라 시간을 두고 기다리고, 시간 안에 보이지 않으면 다음 단계를 시험할 수
 * 없으므로 미검증으로 남기고 false
 */
async function p10SeenIn(id, name, page, raw, what) {
  await page.bringToFront()
  const seen = await waitFor(page, ([key, want]) => window.__p2.rawGet(key) === want, [SONGS_KEY, raw], LIST_WAIT_MS).then(
    () => true,
    () => false,
  )
  if (!seen) blocked(id, `[두 탭] ${name}: ${what} ${secs(LIST_WAIT_MS)} 안에 같아지지 않아 다음 단계를 시험하지 못함(미검증)`)
  return seen
}
const p10SeenInA = (id, name, a, raw) => p10SeenIn(id, name, a, raw, 'A 탭에서 읽은 곡 키 원문이 B가 저장한 값과')
/**
 * 먼저 저장하는 탭 B: 수정 폼에 values를 넣고 '저장'을 탭해 그 결과(뷰어로 이동, 안내 없음, B 곡 키 쓰기 1회, 저장값 check)를 한 줄로
 * 판정한다. 기대대로면 A 탭에 그 저장값이 보일 때까지 기다린 뒤 B 화면을 돌려주고, 아니면 null(그 사례의 A 단계는 하지 않는다)
 */
async function p10SaveFirstInB(id, name, a, b, songId, values, what, check) {
  await b.bringToFront()
  await fillForm(b, values)
  const settled = await p10TapSave(b, songId)
  const bs = await readScreen(b)
  const saved = findSong(bs.raw, songId)
  const ok =
    settled &&
    bs.hash === songHash(songId) &&
    bs.viewer !== null &&
    bs.alerts.length === 0 &&
    okSets(bs).length === 1 &&
    songTouches(bs).length === 1 &&
    saved !== null &&
    check(saved)
  expectThat(
    id,
    ok,
    `[두 탭] ${name}: A·B가 같은 곡 수정 폼을 연 뒤 B가 ${what} 저장 → B 화면 ${describeScreen(bs)}, 안내 ${bs.alerts.length}개, ` +
      `B ${describeWrites(bs)}, 저장값 ${p10Brief(saved)}${p10SaveNote(settled)}`,
  )
  if (!ok) return null
  return (await p10SeenInA(id, name, a, bs.raw)) ? bs : null
}
/** 나중에 저장하는 탭 A(먼저 열어 둔 오래된 폼): values가 있으면 넣고, 저장 직전 초안을 읽은 뒤 '저장'을 탭해 결과 화면을 읽는다 */
async function p10SaveLaterInA(a, songId, values) {
  await a.bringToFront()
  if (values) await fillForm(a, values)
  const draft = formValues(await readScreen(a))
  const settled = await p10TapSave(a, songId)
  return { settled, draft, s: await readScreen(a) }
}
/**
 * 충돌 없는 A 저장의 공통 판정(한 줄): 그 곡 뷰어로 이동, 안내 없음, A 곡 키 쓰기 1회, 곡 ID·순서 그대로(새 곡 없음), 다른 곡 그대로,
 * createdAt 그대로·updatedAt 증가(B 저장 뒤 값보다 큼), 사례별 저장값 조건 want(saved, A 화면)
 */
function p10ExpectMerged(id, name, result, bs, songId, want, wantText) {
  const { settled, s } = result
  const saved = findSong(s.raw, songId)
  const prev = findSong(bs.raw, songId)
  const othersKept = songsOf(s.raw)
    .filter((x) => x.id !== songId)
    .every((x) => fmt(x) === fmt(findSong(bs.raw, x.id)))
  const ok =
    settled &&
    s.hash === songHash(songId) &&
    s.viewer !== null &&
    s.alerts.length === 0 &&
    okSets(s).length === 1 &&
    songTouches(s).length === 1 &&
    sameArray(idsOf(s.raw), idsOf(bs.raw)) &&
    othersKept &&
    saved !== null &&
    prev !== null &&
    saved.createdAt === prev.createdAt &&
    saved.updatedAt > prev.updatedAt &&
    want(saved, s)
  expectThat(
    id,
    ok,
    `[두 탭] ${name}: 이어서 A(B 저장 전부터 열려 있던 폼)를 저장 → A 화면 ${describeScreen(s)}, 안내 ${s.alerts.length}개` +
      `${s.alerts.length ? `(${short(s.alerts[0], 50)})` : ''}, A ${describeWrites(s)}, 저장값 ${p10Brief(saved)} — ${wantText(saved, s)}, ` +
      `곡 ID ${fmt(idsOf(s.raw))}·다른 곡 그대로=${othersKept}, createdAt 그대로=${saved?.createdAt === prev?.createdAt}, ` +
      `updatedAt ${prev?.updatedAt} → ${saved?.updatedAt}${p10SaveNote(settled)}`,
  )
  return ok
}
/**
 * 같은 칸 충돌의 판정(탭 A, 두 줄): ① 저장하지 않음(A 곡 키 쓰기 0회, 저장 원문 = B 저장 뒤 원문, 먼저 저장한 값 유지)
 * ② 충돌 안내 전문·role=alert 하나, 폼·주소·초안 그대로. A가 폼에 머물렀는지 돌려준다(이어지는 확인을 할 수 있는지)
 */
function p10ExpectConflict(id, name, result, bs, songId, labels, firstText) {
  const { settled, draft, s } = result
  const want = conflictAlertText(labels)
  const onForm = s.form && s.hash === editHash(songId)
  const kept = fmt(formValues(s)) === fmt(draft)
  expectThat(
    id,
    settled && s.raw === bs.raw && songTouches(s).length === 0,
    `[두 탭] ${name}: 이어서 A(B 저장 전부터 열려 있던 폼)가 같은 칸을 다르게 고쳐 저장 → A ${describeWrites(s)}, 저장 원문 = B 저장 뒤 원문(먼저 저장한 값 유지)=${s.raw === bs.raw}, ` +
      `저장값 ${p10Brief(findSong(s.raw, songId))} — ${firstText}${p10SaveNote(settled)}`,
  )
  expectThat(
    id,
    settled && onForm && s.alerts.length === 1 && s.alerts[0] === want && kept,
    `[두 탭] ${name}: 충돌 안내 role=alert ${s.alerts.length}개, 확정 문구 전문과 같음=${s.alerts[0] === want}` +
      `${s.alerts.length && s.alerts[0] !== want ? `(실제 ${short(s.alerts[0], 70)})` : ''}, 화면 ${p10Where(s)}, 초안(입력) 그대로=${kept}`,
  )
  return onForm
}
/**
 * 충돌로 저장하지 않은 뒤(탭 A): '취소' → 이탈 확인 대화상자 → '머무르기' → 폼·주소·초안 그대로(beforeunload 리스너도 걸려 있음),
 * 이어서 다시 '저장' → 다시 거절(새로 그린 안내 전문, 쓰기 0회, 원문 그대로). A가 폼에 머물지 않았으면(충돌을 거르지 못한 앱) 두 확인을
 * 할 수 없으므로 그 화면을 적어 실패로 남긴다
 */
async function p10ConflictFollowUp(id, name, a, onForm, result, bs, songId, labels) {
  if (!onForm) {
    const where = describeScreen(result.s)
    expectThat(id, false, `[두 탭] ${name}: 이탈 확인 유지('${T.cancel}' → 대화상자 → '${T.stay}') — A가 폼에 머물지 않아(화면 ${where}) 확인할 수 없음`)
    expectThat(id, false, `[두 탭] ${name}: 다시 '${T.save}' → 다시 거절 — A가 폼에 머물지 않아(화면 ${where}) 확인할 수 없음`)
    return
  }
  await a.bringToFront()
  await resetCounters(a)
  const unload = await a.evaluate(() => window.__p2.beforeUnload())
  await button(a, T.cancel).click()
  const asked = await waitDialog(a, T.leaveConfirm).then(
    () => true,
    () => false,
  )
  let s = await readScreen(a)
  const dialogOk = asked && s.dialog?.role === 'alertdialog' && sameArray(s.dialog.buttons, [T.stay, T.leave]) && s.openDialogs === 1
  const dialogText = asked
    ? `대화상자 "${s.dialog?.name}"(role ${s.dialog?.role}, 버튼 ${fmt(s.dialog?.buttons)})`
    : `대화상자 뜨지 않음(화면 ${describeScreen(s)})`
  if (asked) {
    await dialogButton(a, T.stay).click()
    await waitNoDialog(a)
    s = await readScreen(a)
  }
  const keptAfterStay = fmt(formValues(s)) === fmt(result.draft)
  expectThat(
    id,
    dialogOk && unload.listeners >= 1 && s.form && s.hash === editHash(songId) && s.openDialogs === 0 && keptAfterStay && songTouches(s).length === 0,
    `[두 탭] ${name}: 이탈 확인 유지 — beforeunload 리스너 ${unload.listeners}개, '${T.cancel}' → ${dialogText} → '${T.stay}' → 화면 ${p10Where(s)}, ` +
      `열린 대화상자 ${s.openDialogs}개, 초안 그대로=${keptAfterStay}, ${describeWrites(s)}`,
  )
  const settled = await p10TapSave(a, songId)
  s = await readScreen(a)
  const want = conflictAlertText(labels)
  const keptAfterRetry = fmt(formValues(s)) === fmt(result.draft)
  expectThat(
    id,
    settled && s.form && s.hash === editHash(songId) && s.alerts.length === 1 && s.alerts[0] === want && keptAfterRetry && songTouches(s).length === 0 && s.raw === bs.raw,
    `[두 탭] ${name}: 다시 '${T.save}' → 새로 그린 충돌 안내 ${s.alerts.length}개(전문 같음=${s.alerts[0] === want}), 화면 ${p10Where(s)}, 초안 그대로=${keptAfterRetry}, ` +
      `A ${describeWrites(s)}, 저장 원문 그대로=${s.raw === bs.raw}${p10SaveNote(settled)}`,
  )
}
/**
 * 문서를 맨 아래로 내리고(스크롤이 멈출 때까지 조건 대기) 폼 위끝·고정 헤더 아래끝을 잰다. 폼 위끝이 헤더 아래끝보다 위면 폼 앞(실패 안내
 * 자리)에 생길 안내는 스크롤하지 않으면 보이지 않는다(가사 충돌 사례의 전제)
 */
async function p10ScrollToEnd(page) {
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
  const settled = await waitScrollSettled(page)
  const m = await page.evaluate(() => ({
    scrollY: Math.round(window.scrollY),
    formTop: Math.round(document.querySelector('form').getBoundingClientRect().top),
    headerBottom: Math.round(document.querySelector('header').getBoundingClientRect().bottom),
  }))
  return { ...m, settled, hidden: m.formTop < m.headerBottom }
}
/** 안내(role=alert) 상자의 화면 위치와 고정 헤더 아래끝(스크롤이 멈출 때까지 조건 대기한 뒤 잰다) */
async function p10NoticePlace(page) {
  const settled = await waitScrollSettled(page)
  const m = await page.evaluate(() => {
    const alert = document.querySelector('[role="alert"]')
    if (!alert) return null
    const r = alert.getBoundingClientRect()
    return {
      top: Math.round(r.top),
      bottom: Math.round(r.bottom),
      headerBottom: Math.round(document.querySelector('header').getBoundingClientRect().bottom),
      viewportH: window.innerHeight,
      scrollY: Math.round(window.scrollY),
    }
  })
  return m ? { ...m, settled, visible: m.top >= m.headerBottom && m.bottom <= m.viewportH } : { settled, visible: false }
}
/** P10 사례 하나를 새 컨텍스트(새 프로필, 곡 P10_RAW)에서 실행하고 컨텍스트를 닫는다. 예외는 '[두 탭] 예외: <사례>: …' 실패 줄로 남는다 */
async function p10Case(id, origin, slug, name, fn) {
  monitor.phase = `P10-${slug}`
  await guard(
    id,
    async () => {
      const context = await openContext(origin, { songsRaw: P10_RAW })
      try {
        await fn(context, name)
      } catch (err) {
        throw new Error(`${name}: ${errMsg(err)}`)
      } finally {
        await context.close().catch(() => {})
      }
    },
    '두 탭',
  )
}

async function scenarioP10(origin) {
  const id = 'P10'
  const song = P10_SONG
  const input = P10_INPUT
  const sameExcept = (x, keys) =>
    ['title', 'artist', 'tjNumber', 'kyNumber', 'lyrics'].filter((k) => !keys.includes(k)).every((k) => x[k] === song[k])

  // 1. 검수 순서(검수 원문 1~4단계 그대로): A·B가 같은 곡의 수정 폼을 연다 → B가 가사를 고쳐 저장(저장소에 새 가사가 들어갔는지 확인)
  //    → 이미 열려 있던 A에서 제목만 고쳐 저장. 8c1b5c6은 A가 폼을 연 시점의 가사를 함께 보내 B의 가사가 안내 없이 사라졌다.
  //    끝으로 B를 새로고침해 두 변경이 함께 보이는지 본다
  await p10Case(id, origin, 'review-order', '검수 순서', async (context, name) => {
    const a = await p10OpenEdit(context, origin, song.id)
    const b = await p10OpenEdit(context, origin, song.id)
    const bs = await p10SaveFirstInB(id, name, a, b, song.id, { lyrics: input.bLyrics }, '가사만 고쳐', (x) => x.lyrics === input.bLyrics && sameExcept(x, ['lyrics']))
    if (!bs) return
    // 전제(V1-N7): 검수 순서는 B가 저장하기 전부터 열려 있던 A 폼에서 저장하는 것이다. A의 가사 칸이 아직 폼을 연 시점 값(B가 고치기
    // 전 가사)이어야 A가 그 오래된 가사를 함께 보내 B의 가사를 덮는지 가를 수 있다. 칸이 이미 B 가사면(폼을 새로 열었거나 다른 탭
    // 저장을 칸에 반영한 경우) 아래 판정이 맞아도 그 경우를 시험하지 못한 것이라 미검증이 된다(아래 판정은 그대로 해서 틀리면 실패)
    const aLyrics = (await readScreen(a)).fields.lyrics?.value
    const stale = aLyrics === song.lyrics
    const premise = `[두 탭] ${name}: 전제: B 저장 뒤 A(B 저장 전부터 열려 있던 폼)의 가사 칸 = 폼을 연 시점 가사=${stale}(칸 ${short(aLyrics, 20)})`
    if (stale) expectThat(id, true, premise)
    else blocked(id, `${premise} → A가 오래된 가사를 함께 보내는 경우를 만들지 못해 검수 순서를 시험하지 못함(미검증)`)
    const r = await p10SaveLaterInA(a, song.id, { title: input.aTitle })
    const saved = findSong(r.s.raw, song.id)
    const prev = findSong(bs.raw, song.id)
    const othersKept = [P10_CRLF, P10_OTHER].every((x) => fmt(findSong(r.s.raw, x.id)) === fmt(x))
    expectThat(
      id,
      saved?.title === input.aTitle &&
        saved.lyrics === input.bLyrics &&
        sameExcept(saved, ['title', 'lyrics']) &&
        saved.isFavorite === song.isFavorite &&
        saved.createdAt === song.createdAt &&
        saved.updatedAt > prev.updatedAt &&
        sameArray(idsOf(r.s.raw), idsOf(P10_RAW)) &&
        othersKept,
      `[두 탭] ${name}: 이어서 A(B 저장 전부터 열려 있던 폼. 가사 칸은 연 시점 값 그대로=${stale})에서 제목만 고쳐 저장 → 저장값 제목 ${fmt(saved?.title)}` +
        `(A 입력=${saved?.title === input.aTitle}), 가사 = B가 저장한 가사=${saved?.lyrics === input.bLyrics}` +
        `${saved && saved.lyrics !== input.bLyrics ? `(실제 ${short(saved.lyrics, 20)}${saved.lyrics === song.lyrics ? ' = 폼을 연 시점 가사' : ''})` : ''}, ` +
        `가수·번호 그대로=${saved ? sameExcept(saved, ['title', 'lyrics']) : '?'}, 별 ${saved?.isFavorite}, createdAt 그대로=${saved?.createdAt === song.createdAt}, ` +
        `updatedAt ${prev.updatedAt} → ${saved?.updatedAt}, 곡 ID ${fmt(idsOf(r.s.raw))}·다른 곡 그대로=${othersKept}`,
    )
    expectThat(
      id,
      r.settled &&
        r.s.hash === songHash(song.id) &&
        r.s.viewer?.text === input.bLyrics &&
        r.s.headerH1 === input.aTitle &&
        r.s.alerts.length === 0 &&
        okSets(r.s).length === 1 &&
        songTouches(r.s).length === 1,
      `[두 탭] ${name}: A 화면 ${describeScreen(r.s)}, 뷰어 가사 = B가 저장한 가사=${r.s.viewer?.text === input.bLyrics}, 안내 ${r.s.alerts.length}개` +
        `${r.s.alerts.length ? `(${short(r.s.alerts[0], 50)})` : ''}, A ${describeWrites(r.s)}${p10SaveNote(r.settled)}`,
    )
    await shot(a, 'P10-1-review-order-a-viewer.png')
    if (!(await p10SeenIn(id, name, b, r.s.raw, 'B 탭에서 읽은 곡 키 원문이 A가 저장한 값과'))) return
    await b.reload()
    await waitViewer(b, song.id)
    const br = await readScreen(b)
    expectThat(
      id,
      br.headerH1 === input.aTitle && br.viewer?.text === input.bLyrics && br.raw === r.s.raw && songTouches(br).length === 0,
      `[두 탭] ${name}: 끝으로 B 새로고침 → B 뷰어 ${br.hash} 제목 "${br.headerH1}"(A가 고친 제목=${br.headerH1 === input.aTitle}), ` +
        `가사 = B가 고친 가사=${br.viewer?.text === input.bLyrics}(두 변경이 함께 보임=${br.headerH1 === input.aTitle && br.viewer?.text === input.bLyrics}), ` +
        `저장 원문 = A 저장 뒤 원문=${br.raw === r.s.raw}, 새로고침 뒤 B ${describeWrites(br)}`,
    )
  })

  // 2. 같은 칸 충돌(가사·제목): 먼저 저장한 값을 조용히 덮어쓰지 않는다. A는 쓰지 않고(곡 키 쓰기 0회) 충돌 안내를 띄우며 초안·주소와
  //    이탈 확인을 그대로 두고, 다시 저장해도 거절한다. 가사 사례는 A가 초안을 써 둔 채로 B가 저장하고(화면에 초안이 있는 동안 다른 탭이
  //    저장), 문서를 맨 아래로 내린 채 '저장'을 탭해 폼 앞에 생기는 안내가 고정 헤더 아래에 보이는지도 본다. 제목 사례는 B가 저장한 뒤
  //    A가 고친다
  const conflictCases = [
    {
      slug: 'conflict-lyrics',
      name: '가사 충돌',
      labels: [LABELS.lyrics],
      b: { lyrics: input.bLyrics },
      bWhat: '가사를 고쳐',
      bCheck: (x) => x.lyrics === input.bLyrics && sameExcept(x, ['lyrics']),
      a: { lyrics: input.aLyrics },
      aFirst: true,
      firstText: (x) => `가사 = B가 저장한 가사=${x?.lyrics === input.bLyrics}`,
      shotName: 'P10-2-conflict-lyrics-notice.png',
    },
    {
      slug: 'conflict-title',
      name: '제목 충돌',
      labels: [LABELS.title],
      b: { title: input.bTitle },
      bWhat: '제목을 고쳐',
      bCheck: (x) => x.title === input.bTitle && sameExcept(x, ['title']),
      a: { title: input.aTitle },
      aFirst: false,
      firstText: (x) => `제목 = B가 저장한 제목=${x?.title === input.bTitle}`,
      shotName: 'P10-3-conflict-title-notice.png',
    },
  ]
  for (const c of conflictCases) {
    await p10Case(id, origin, c.slug, c.name, async (context, name) => {
      const a = await p10OpenEdit(context, origin, song.id)
      const b = await p10OpenEdit(context, origin, song.id)
      if (c.aFirst) {
        await a.bringToFront()
        await fillForm(a, c.a)
      }
      const bs = await p10SaveFirstInB(id, name, a, b, song.id, c.b, c.bWhat, c.bCheck)
      if (!bs) return
      if (!c.aFirst) await fillForm(a, c.a)
      const pre = c.aFirst ? await p10ScrollToEnd(a) : null
      const r = await p10SaveLaterInA(a, song.id, null)
      const onForm = p10ExpectConflict(id, name, r, bs, song.id, c.labels, c.firstText(findSong(r.s.raw, song.id)))
      if (pre) {
        const place = await p10NoticePlace(a)
        const text =
          `[두 탭] ${name}: 문서를 맨 아래로 내린 채(scrollY ${pre.scrollY}, 폼 위끝 ${pre.formTop} ${pre.hidden ? '<' : '≥'} 헤더 아래끝 ${pre.headerBottom}: 폼 앞 안내 자리가 화면 밖=${pre.hidden}) ` +
          `'${T.save}' 탭 → 안내 ${place.top !== undefined ? `y ${place.top}~${place.bottom}(헤더 아래끝 ${place.headerBottom}, 화면 높이 ${place.viewportH}, scrollY ${place.scrollY})` : '없음'}, ` +
          `고정 헤더 아래 화면 안에 보임=${place.visible}${pre.settled && place.settled ? '' : ' [스크롤이 2.0s 안에 멈추지 않음]'}`
        if (place.visible && !pre.hidden) blocked(id, `${text} → 저장 전에 안내 자리가 이미 화면 안이라 스크롤해 보이는지는 시험하지 못함(미검증)`)
        else expectThat(id, pre.hidden && place.visible, text)
      }
      if (onForm) await shot(a, c.shotName)
      await p10ConflictFollowUp(id, name, a, onForm, r, bs, song.id, c.labels)
    })
  }

  // 3. 선택 칸 지움 양방향: 지운 칸은 ''로 보내고(생략하면 저장소가 종전 값으로 되살린다), 이 폼이 바꾸지 않은 칸은 보내지 않아 다른 탭이
  //    지운 칸을 되살리지 않는다
  await p10Case(id, origin, 'clear-artist', '가수 지움(A)·가사(B)', async (context, name) => {
    const a = await p10OpenEdit(context, origin, song.id)
    const b = await p10OpenEdit(context, origin, song.id)
    const bs = await p10SaveFirstInB(id, name, a, b, song.id, { lyrics: input.bLyrics }, '가사를 고쳐', (x) => x.lyrics === input.bLyrics && sameExcept(x, ['lyrics']))
    if (!bs) return
    const r = await p10SaveLaterInA(a, song.id, { artist: '' })
    p10ExpectMerged(
      id,
      name,
      r,
      bs,
      song.id,
      (x) => x.artist === '' && x.lyrics === input.bLyrics && sameExcept(x, ['artist', 'lyrics']),
      (x) => `A가 지운 가수 ${fmt(x?.artist)}(기대 ''), 가사 = B가 저장한 가사=${x?.lyrics === input.bLyrics}, 제목·번호 그대로=${x ? sameExcept(x, ['artist', 'lyrics']) : '?'}`,
    )
  })
  await p10Case(id, origin, 'clear-tj', 'TJ 번호 지움(B)·제목(A)', async (context, name) => {
    const a = await p10OpenEdit(context, origin, song.id)
    const b = await p10OpenEdit(context, origin, song.id)
    const bs = await p10SaveFirstInB(id, name, a, b, song.id, { tj: '' }, 'TJ 번호를 지워', (x) => !('tjNumber' in x) && sameExcept(x, ['tjNumber']))
    if (!bs) return
    const r = await p10SaveLaterInA(a, song.id, { title: input.aTitle })
    p10ExpectMerged(
      id,
      name,
      r,
      bs,
      song.id,
      (x) => !('tjNumber' in x) && x.title === input.aTitle && sameExcept(x, ['tjNumber', 'title']),
      (x) =>
        `tjNumber 속성 ${!x ? '?' : 'tjNumber' in x ? `있음(값 ${fmt(x.tjNumber)}: B가 지운 번호가 되살아남)` : '없음'}(기대: 없음), ` +
        `제목 = A 입력=${x?.title === input.aTitle}, 가수·금영·가사 그대로=${x ? sameExcept(x, ['tjNumber', 'title']) : '?'}`,
    )
  })

  // 4. CRLF 가사 곡: B는 가수, A는 제목만 고친다. 두 탭 모두 가사를 건드리지 않았으므로 저장된 CRLF 원문이 글자 그대로 남아야 한다
  //    (textarea는 LF로 보여 준다)
  await p10Case(id, origin, 'crlf', 'CRLF 가사 곡 가수(B)·제목(A)', async (context, name) => {
    const crlf = P10_CRLF
    const a = await p10OpenEdit(context, origin, crlf.id)
    const b = await p10OpenEdit(context, origin, crlf.id)
    const bs = await p10SaveFirstInB(id, name, a, b, crlf.id, { artist: input.bArtist }, '가수를 고쳐', (x) => x.artist === input.bArtist && x.lyrics === crlf.lyrics && x.title === crlf.title)
    if (!bs) return
    const shownLf = (await readScreen(a)).fields.lyrics?.value === newlineNorm(crlf.lyrics)
    const r = await p10SaveLaterInA(a, crlf.id, { title: input.aTitle })
    p10ExpectMerged(
      id,
      name,
      r,
      bs,
      crlf.id,
      (x, s) =>
        x.lyrics === crlf.lyrics &&
        s.raw.includes(JSON.stringify(crlf.lyrics)) &&
        x.artist === input.bArtist &&
        x.title === input.aTitle &&
        x.tjNumber === crlf.tjNumber &&
        s.viewer?.text === crlf.lyrics,
      (x, s) =>
        `가사 원문(CRLF ${crlf.lyrics.split('\r\n').length - 1}개) ===${x?.lyrics === crlf.lyrics}(A 폼 가사 칸은 LF로 표시=${shownLf}), ` +
        `저장 JSON에 원문 이스케이프 그대로=${s.raw.includes(JSON.stringify(crlf.lyrics))}, 가수 = B 입력=${x?.artist === input.bArtist}, ` +
        `제목 = A 입력=${x?.title === input.aTitle}, A 뷰어 가사 = 원문=${s.viewer?.text === crlf.lyrics}`,
    )
  })

  // 5. 즐겨찾기: A 폼이 열린 동안 B 뷰어에서 별을 켠다 → A가 제목을 고쳐 저장해도 별은 켜진 채(폼은 별을 보내지 않는다), createdAt 그대로,
  //    updatedAt은 별 저장 뒤 값보다 커진다
  await p10Case(id, origin, 'favorite', '즐겨찾기(B 뷰어 별)·제목(A)', async (context, name) => {
    const a = await p10OpenEdit(context, origin, song.id)
    const b = await p10OpenViewer(context, origin, song.id)
    await b.bringToFront()
    await resetCounters(b)
    await button(b, T.favorite).tap()
    const starred = await waitFor(b, () => document.querySelector('header button[aria-pressed="true"]') !== null, undefined, LIST_WAIT_MS).then(
      () => true,
      () => false,
    )
    const bs = await readScreen(b)
    const fav = findSong(bs.raw, song.id)
    const bOk =
      starred &&
      headerPressed(bs) === 'true' &&
      fav?.isFavorite === true &&
      fav.updatedAt > song.updatedAt &&
      fav.createdAt === song.createdAt &&
      okSets(bs).length === 1 &&
      songTouches(bs).length === 1
    expectThat(
      id,
      bOk,
      `[두 탭] ${name}: A 수정 폼이 열린 동안 B 뷰어 '${T.favorite}' 탭 → B 헤더 aria-pressed ${headerPressed(bs)}, 저장값 isFavorite ${fav?.isFavorite}, ` +
        `updatedAt ${song.updatedAt} → ${fav?.updatedAt}, B ${describeWrites(bs)}${starred ? '' : ` [별이 ${secs(LIST_WAIT_MS)} 안에 켜지지 않음]`}`,
    )
    if (!bOk || !(await p10SeenInA(id, name, a, bs.raw))) return
    const r = await p10SaveLaterInA(a, song.id, { title: input.aTitle })
    p10ExpectMerged(
      id,
      name,
      r,
      bs,
      song.id,
      (x, s) => x.isFavorite === true && x.createdAt === song.createdAt && x.title === input.aTitle && sameExcept(x, ['title']) && headerPressed(s) === 'true',
      (x, s) =>
        `isFavorite ${x?.isFavorite}(B가 켠 별 유지 기대), A 뷰어 헤더 '${T.favorite}' aria-pressed ${headerPressed(s)}, 제목 = A 입력=${x?.title === input.aTitle}, ` +
        `가수·번호·가사 그대로=${x ? sameExcept(x, ['title']) : '?'}`,
    )
  })

  // 6. 같은 값 양쪽: 두 탭이 같은 칸을 똑같이 고치면 충돌이 아니다(저장하고 안내 없음)
  await p10Case(id, origin, 'same-value', '같은 값 양쪽', async (context, name) => {
    const a = await p10OpenEdit(context, origin, song.id)
    const b = await p10OpenEdit(context, origin, song.id)
    const bs = await p10SaveFirstInB(id, name, a, b, song.id, { title: input.sameTitle }, '제목을 고쳐', (x) => x.title === input.sameTitle && sameExcept(x, ['title']))
    if (!bs) return
    const r = await p10SaveLaterInA(a, song.id, { title: input.sameTitle })
    p10ExpectMerged(
      id,
      name,
      r,
      bs,
      song.id,
      (x, s) => x.title === input.sameTitle && sameExcept(x, ['title']) && s.headerH1 === input.sameTitle,
      (x) => `A도 제목을 B와 똑같이 고침 → 충돌 아님, 제목 ${fmt(x?.title)}, 가수·번호·가사 그대로=${x ? sameExcept(x, ['title']) : '?'}`,
    )
  })

  // 7. 다른 탭 삭제: A 폼이 열린 동안 B 뷰어에서 그 곡을 삭제 → A 저장은 not-found 안내, 새 곡을 만들지 않고 쓰기 0회, 초안·주소 그대로
  await p10Case(id, origin, 'deleted', '다른 탭 삭제', async (context, name) => {
    const a = await p10OpenEdit(context, origin, song.id)
    const b = await p10OpenViewer(context, origin, song.id)
    await b.bringToFront()
    await resetCounters(b)
    await button(b, T.delete).click()
    await waitDialog(b, T.deleteConfirm)
    await dialogButton(b, T.deleteOk).click()
    await waitList(b)
    const bs = await readScreen(b)
    const bOk =
      isListHash(bs.hash) &&
      findSong(bs.raw, song.id) === null &&
      sameArray(idsOf(bs.raw), [P10_CRLF.id, P10_OTHER.id]) &&
      okSets(bs).length === 1 &&
      songTouches(bs).length === 1
    expectThat(
      id,
      bOk,
      `[두 탭] ${name}: A 수정 폼이 열린 동안 B 뷰어 '${T.delete}' → '${T.deleteOk}' → B 화면 ${describeScreen(bs)}, 저장값 곡 ID ${fmt(idsOf(bs.raw))}, B ${describeWrites(bs)}`,
    )
    if (!bOk || !(await p10SeenInA(id, name, a, bs.raw))) return
    const r = await p10SaveLaterInA(a, song.id, { title: input.aTitle })
    const alert = r.s.alerts.find((x) => x.includes(STORAGE_MESSAGE['not-found'])) ?? null
    const kept = fmt(formValues(r.s)) === fmt(r.draft)
    expectThat(
      id,
      r.settled &&
        r.s.alerts.length === 1 &&
        alert !== null &&
        alert.startsWith(SAVE_FAILED_TITLE) &&
        r.s.form &&
        r.s.hash === editHash(song.id) &&
        kept &&
        songTouches(r.s).length === 0 &&
        r.s.raw === bs.raw,
      `[두 탭] ${name}: 이어서 A(삭제 전부터 열려 있던 폼)에서 제목을 고쳐 저장 → 안내 ${short(alert ?? r.s.alerts[0] ?? null, 70)}, 화면 ${p10Where(r.s)}, ` +
        `초안 그대로=${kept}, A ${describeWrites(r.s)}, 저장 원문 그대로(새 곡 없음, 곡 ID ${fmt(idsOf(r.s.raw))})=${r.s.raw === bs.raw}${p10SaveNote(r.settled)}`,
    )
    await shot(a, 'P10-4-deleted-not-found.png')
  })
}

// ───────────────────────── P11 같은 주소 기록 항목 이동 ─────────────────────────
//
// 독립 인수 검수 지적 2(9차)의 회귀 항목. 같은 폼 주소('#/new', 같은 곡의 '#/edit/<ID>')의 기록 항목이 둘일 때 브라우저 기록
// 목록에서 앞 항목을 골라 '나가기'로 가면, 떠나기로 한 폼의 값과 꺼진 이탈 확인이 도착한 항목에 남아 그곳에서 쓴 새 초안이 뒤로가기
// 한 번에 확인 없이 사라졌다(8c1b5c6). 실제 브라우저 기록을 쓴다: 같은 탭에서 주소 '#/' 열기는 CDP Page.navigate(transitionType
// 'typed': 주소창에 쳐서 연 것과 같은 전환), 기록 목록에서 항목 고르기는 Page.getNavigationHistory로 찾은 항목 ID로
// Page.navigateToHistoryEntry, 일반 뒤로가기는 page.goBack()이다. 판정은 조건 대기만 쓴다(고정 시간을 기다리지 않는다. 시간
// 제한은 조건이 끝내 맞지 않을 때 실패로 적는 경계다). 이 항목의 도구는 아래에 모아 둔다.

/** 신규 폼 초기값(readScreen의 fields 키) */
const P11_EMPTY_FIELDS = { title: '', artist: '', tj: '', ky: '', lyrics: '' }
/** 저장된 곡으로 수정 폼을 열었을 때의 칸 값(readScreen의 fields 키. 없는 번호는 ''. src/lib/songForm.ts formValuesFromSong) */
const p11SongFields = (song) => ({
  title: song.title,
  artist: song.artist ?? '',
  tj: song.tjNumber ?? '',
  ky: song.kyNumber ?? '',
  lyrics: song.lyrics,
})
/** 두 폼 값(readScreen의 fields 키)이 칸마다 같은지 */
const p11SameFields = (a, b) => Boolean(a && b) && Object.keys(LABELS).every((key) => a[key] === b[key])
/** 출력용 폼 값(긴 칸은 앞부분만) */
const p11FieldsText = (f) =>
  f ? fmt(Object.fromEntries(Object.entries(f).map(([k, v]) => [k, typeof v === 'string' && v.length > 24 ? `${v.slice(0, 24)}…` : v]))) : 'null'

/** CDP 기록(Page.getNavigationHistory): 현재 항목 위치와 항목마다 ID·해시. 새 탭의 about:blank 항목도 들어 있다 */
async function p11History(cdp) {
  const h = await cdp.send('Page.getNavigationHistory')
  const hashOf = (url) => {
    try {
      return new URL(url).hash
    } catch {
      return ''
    }
  }
  return { currentIndex: h.currentIndex, entries: h.entries.map((e) => ({ id: e.id, hash: hashOf(e.url) })) }
}
const p11CurrentId = (h) => h.entries[h.currentIndex]?.id ?? null
/** 출력용: 'CDP 현재 위치/항목 수(항목 ID)' */
const p11NavText = (h) => `CDP ${h.currentIndex}/${h.entries.length}(ID ${p11CurrentId(h)})`
/**
 * CDP 현재 항목이 want가 될 때까지 다음 프레임마다 다시 읽는다(조건 대기). 페이지 안의 주소·history.state가 바뀐 뒤에도 브라우저
 * 쪽 기록은 조금 늦게 따라올 수 있어서다. timeout 안에 되지 않으면 마지막으로 읽은 기록을 돌려준다(판정은 부르는 쪽이 한다).
 * 한 프레임 대기는 page.waitForFunction(한 프레임 뒤 풀리는 Promise를 돌려주는 조건)에 남은 시간을 시간 제한으로 주어 기다린다.
 * 이 시간 제한은 Playwright가 Node 쪽에서 세므로 페이지의 requestAnimationFrame이 멈추거나 주 스레드가 바빠도 그때 끝나고, 그러면
 * 기록을 한 번 더 읽고 돌려준다(V2-NF2. 9차까지의 page.evaluate rAF 대기는 시간 제한이 없어 rAF가 멈춘 페이지에서 돌아오지 않았다.
 * 10차 탐침: 오지 않을 want·제한 1초로 평소·rAF 막음·주 스레드 3초 바쁨 모두 1001~1002ms에 돌아옴, 평소 1초에 62바퀴 = 한 바퀴에
 * 한 프레임)
 */
async function p11WaitHistoryIndex(page, cdp, want, timeout = 5000) {
  return p11WaitHistory(page, cdp, (h) => h.currentIndex === want, timeout)
}
/** p11WaitHistoryIndex의 일반형: CDP 기록이 조건 ok(h)를 만족할 때까지 다음 프레임마다 다시 읽는다(시간 제한·돌려주는 값은 같다) */
async function p11WaitHistory(page, cdp, ok, timeout = 5000) {
  const until = Date.now() + timeout
  let h = await p11History(cdp)
  while (!ok(h)) {
    const left = until - Date.now()
    if (left <= 0) break
    const framed = await page
      .waitForFunction(() => new Promise((resolve) => requestAnimationFrame(() => resolve(true))), undefined, { timeout: left })
      .then(
        () => true,
        () => false,
      )
    h = await p11History(cdp)
    if (!framed) break
  }
  return h
}
/** 조건 대기. 시간 초과를 예외 대신 false로 돌려준다(판정 메시지에 그때 읽은 실제 상태를 남기려는 것이다) */
async function p11Until(page, fn, arg, timeout = 5000) {
  return page.waitForFunction(fn, arg, { timeout }).then(
    () => true,
    () => false,
  )
}
/** 이탈 확인 대화상자(이름 w.name)가 열려 있고 주소·순번이 원래 항목(w.hash·w.idx)으로 돌아와 있다 */
const p11AskedAt = (w) => {
  const d = document.querySelector('dialog[open]')
  const labelId = d?.getAttribute('aria-labelledby')
  return Boolean(
    d && labelId && document.getElementById(labelId)?.textContent.trim() === w.name && location.hash === w.hash && history.state?.idx === w.idx,
  )
}
/**
 * 이름 name인 대화상자가 열려 있다(주소·순번은 보지 않는다). p11AskedAt이 시간 안에 맞지 않았을 때, 대화상자는 열렸으나 원래
 * 항목으로 돌아오지 않은 앱과 아예 묻지 않은 앱을 갈라 다음 단계를 이어 갈지 정하려고 쓴다(같은 순번 목록 중복)
 */
const p11DialogOpen = (name) => {
  const d = document.querySelector('dialog[open]')
  const labelId = d?.getAttribute('aria-labelledby')
  return Boolean(d && labelId && document.getElementById(labelId)?.textContent.trim() === name)
}
/** 폼 칸 값이 모두 want와 같다(readScreen의 fieldOf와 같은 방법으로 레이블에서 칸을 찾는다) */
const p11FieldsAre = ({ labels, want }) => {
  const clean = (s) => String(s ?? '').replace(/\s+/g, ' ').trim()
  return Object.entries(labels).every(([key, text]) => {
    const label = Array.from(document.querySelectorAll('label')).find((l) => clean(l.textContent) === text)
    return Boolean(label?.control) && label.control.value === want[key]
  })
}
/** 예외 메시지 앞에 어느 사례에서 났는지 붙인다(guard가 '[기록 이동] 예외: <사례>: …'로 남긴다) */
const p11Tagged = (tag, fn) => async () => {
  try {
    return await fn()
  } catch (err) {
    throw new Error(`${tag}: ${errMsg(err)}`)
  }
}

/**
 * 같은 폼 주소의 기록 항목 둘에서 기록 목록으로 앞 항목을 고른다: a 머무르기, b 나가기, c 도착한 폼에서 다시 이탈 확인.
 * mode 'new'는 '#/new' 둘(목록 → 곡 추가 → 주소 '#/' → 곡 추가), 'edit'은 같은 곡의 '#/edit/<ID>' 둘(목록 → 곡 → 곡 수정 →
 * 주소 '#/' → 같은 곡 → 곡 수정)이다. 수정은 두 번째 폼에 초안을 쓴 뒤 같은 컨텍스트(같은 localStorage)의 다른 탭이 그 곡의
 * 가사를 고쳐 저장한다. '나가기'로 도착한 폼이 버린 초안도, 폼을 처음 열었을 때의 값도 아닌 '그때 저장된 곡'을 읽는지 가르려는 것이다
 */
async function p11SameAddressCase(id, origin, mode, target) {
  const tag = mode === 'new' ? '신규 폼' : '수정 폼'
  const line = (text) => `[기록 이동] ${tag} ${text}`
  const formHash = mode === 'new' ? '#/new' : editHash(target.id)
  const openForm = async (page) => {
    if (mode === 'new') {
      await openNewFromList(page)
    } else {
      await openCard(page, target.id)
      await openEditFromViewer(page)
    }
  }
  const context = await openContext(origin, { songsRaw: LEGACY_SONGS_RAW })
  try {
    const page = await context.newPage()
    const cdp = await context.newCDPSession(page)
    await page.goto(`${origin}/`)
    await waitList(page)
    await openForm(page)
    const first = await readScreen(page)
    // 같은 탭에서 주소 '#/' 열기. 새 기록 항목이 쌓이고 문서는 그대로여야 한다(표지를 남겨 아래 전제에서 같은 문서인지 본다)
    await page.evaluate(() => {
      window.__p11doc = 'P11'
    })
    await cdp.send('Page.navigate', { url: `${origin}/#/`, transitionType: 'typed' })
    await waitList(page)
    await openForm(page)
    const second = await readScreen(page)
    const sameDoc = await page.evaluate(() => window.__p11doc === 'P11')
    const built = await p11History(cdp)
    const formEntries = built.entries.filter((e) => e.hash === formHash)
    const chosen = formEntries[0] ?? null
    const chosenIndex = chosen ? built.entries.findIndex((e) => e.id === chosen.id) : -1
    const premiseText = line(
      `전제: ${mode === 'new' ? "목록 → '곡 추가'" : "목록 → 곡 → '곡 수정'"} → 같은 탭 주소 '#/'(CDP Page.navigate typed) → ` +
        `${mode === 'new' ? "'곡 추가'" : "같은 곡 → '곡 수정'"} → 기록에 '${formHash}' 항목 ${formEntries.length}개(ID ${formEntries.map((e) => e.id).join('·')}, ` +
        `history.state.idx ${first.state?.idx}·${second.state?.idx}), 지금 ${p11NavText(built)}, 같은 문서 ${sameDoc}`,
    )
    if (
      !(
        sameDoc &&
        formEntries.length === 2 &&
        formEntries[0].id !== formEntries[1].id &&
        p11CurrentId(built) === formEntries[1].id &&
        second.hash === formHash &&
        Number.isInteger(first.state?.idx) &&
        Number.isInteger(second.state?.idx) &&
        second.state.idx > first.state.idx
      )
    ) {
      blocked(id, `${premiseText} → 같은 주소의 서로 다른 기록 항목 둘을 만들지 못해 시험하지 못함(미검증)`)
      return
    }
    expectThat(id, true, premiseText)

    const draft =
      mode === 'new'
        ? { title: '두 번째 폼 초안', lyrics: '두 번째 폼 가사\n  들여쓴 줄' }
        : { title: `${target.title} (두 번째 폼 초안)`, lyrics: '두 번째 폼에서 고친 가사' }
    await fillForm(page, draft)
    if (mode === 'edit') {
      // 다른 탭(같은 localStorage)이 그 곡의 가사를 고쳐 저장한다. 그 탭의 쓰기는 그 탭 문서에서 세므로 이 탭의 쓰기 수에 들지 않는다
      const otherLyrics = `${target.lyrics}\n다른 탭에서 더한 줄`
      const page2 = await context.newPage()
      try {
        await page2.goto(`${origin}/${editHash(target.id)}`)
        await waitForm(page2, T.editHeading)
        await fillForm(page2, { lyrics: otherLyrics })
        await button(page2, T.save).click()
        await waitViewer(page2, target.id)
      } finally {
        await page2.close().catch(() => {})
      }
      const stored = findSong((await readScreen(page)).raw, target.id)
      const text = line(`전제: 두 번째 폼에 초안을 쓴 뒤 다른 탭이 같은 곡 가사를 고쳐 저장 → 저장값 가사 ${short(stored?.lyrics, 40)}`)
      if (stored?.lyrics === otherLyrics) expectThat(id, true, text)
      else blocked(id, `${text} → 다른 탭의 저장이 반영되지 않아 '그때 저장된 곡'과 '처음 연 때 값'을 가르지 못함(미검증, 아래 판정은 지금 저장값으로 한다)`)
    }
    await resetCounters(page)
    const dirty = await readScreen(page)
    const before = await p11History(cdp)
    const askedArg = { name: T.leaveConfirm, hash: dirty.hash, idx: dirty.state?.idx }
    const chosenText = `기록 목록의 첫 '${formHash}'(history.state.idx ${first.state.idx}, CDP ${chosenIndex}, ID ${chosen.id})`

    // a. 기록 목록에서 첫 폼 항목을 고름 → 이탈 확인 → 머무르기: 초안·주소·기록 위치가 그대로여야 한다
    await cdp.send('Page.navigateToHistoryEntry', { entryId: chosen.id })
    const askedA = await p11Until(page, p11AskedAt, askedArg)
    let s = await readScreen(page)
    let h = await p11WaitHistoryIndex(page, cdp, before.currentIndex)
    expectThat(
      id,
      askedA &&
        s.dialog?.role === 'alertdialog' &&
        sameArray(s.dialog.buttons, [T.stay, T.leave]) &&
        s.openDialogs === 1 &&
        s.showModal === 1 &&
        s.form &&
        h.currentIndex === before.currentIndex,
      line(
        `a ${chosenText} 고름(Page.navigateToHistoryEntry) → 이탈 확인이 열리고 원래 항목으로 되돌아옴: ${askedA ? '확인' : '5초 안에 둘 다 맞지 않음'}(대화상자 ${s.openDialogs}개, ` +
          `showModal ${s.showModal}회, 버튼 ${fmt(s.dialog?.buttons ?? null)}), 주소 ${s.hash}·history.state.idx ${s.state?.idx}·${p11NavText(h)}` +
          `(고르기 전 ${dirty.hash}·${dirty.state?.idx}·CDP ${before.currentIndex}), 폼 ${s.form}`,
      ),
    )
    await shot(page, `P11-1-${mode}-history-dialog.png`)
    if (!askedA) {
      blocked(id, line('a 머무르기 뒤 단계(b·c): 이탈 확인이 열리지 않았거나 원래 항목으로 되돌아오지 않아 시험하지 못함(미검증)'))
      return
    }
    await dialogButton(page, T.stay).click()
    await waitNoDialog(page)
    s = await readScreen(page)
    h = await p11WaitHistoryIndex(page, cdp, before.currentIndex)
    const keptA = p11SameFields(formValues(s), formValues(dirty))
    expectThat(
      id,
      keptA &&
        s.form &&
        s.hash === dirty.hash &&
        fmt(s.state) === fmt(dirty.state) &&
        s.length === dirty.length &&
        h.currentIndex === before.currentIndex &&
        p11CurrentId(h) === p11CurrentId(before) &&
        h.entries.length === before.entries.length &&
        songTouches(s).length === 0 &&
        s.showModal === 1 &&
        s.openDialogs === 0,
      line(
        `a 머무르기 → 초안 그대로=${keptA}, location.hash ${s.hash}·history.state ${fmt(s.state)}(고르기 전 ${dirty.hash}·${fmt(dirty.state)}), ` +
          `history.length ${dirty.length} → ${s.length}, ${p11NavText(h)}(고르기 전 ${p11NavText(before)}), 대화상자 ${s.showModal}회, ${describeWrites(s)}`,
      ),
    )

    // b. 같은 항목을 다시 고름 → 나가기: 고른 항목에 도착하고, 폼은 그 항목의 목적지 값으로 새로 시작해야 한다
    await cdp.send('Page.navigateToHistoryEntry', { entryId: chosen.id })
    const askedB = await p11Until(page, p11AskedAt, askedArg)
    const sAsk = await readScreen(page)
    if (!askedB) {
      expectThat(
        id,
        false,
        line(
          `b 같은 항목을 다시 고름 → 이탈 확인이 열리고 원래 항목으로 되돌아와야 함: 5초 안에 둘 다 맞지 않음, 화면 ${describeScreen(sAsk)}·` +
            `history.state.idx ${sAsk.state?.idx}·대화상자 ${sAsk.openDialogs}개`,
        ),
      )
      blocked(id, line('b·c 나가기 뒤 단계: 이탈 확인이 열리지 않았거나 원래 항목으로 되돌아오지 않아 시험하지 못함(미검증)'))
      return
    }
    await dialogButton(page, T.leave).click()
    const arrived = await p11Until(
      page,
      (w) => document.querySelector('dialog[open]') === null && location.hash === w.hash && history.state?.idx === w.idx,
      { hash: formHash, idx: first.state.idx },
    )
    h = await p11WaitHistoryIndex(page, cdp, chosenIndex)
    s = await readScreen(page)
    expectThat(
      id,
      sAsk.showModal === 2 &&
        arrived &&
        s.form &&
        s.hash === formHash &&
        s.state?.idx === first.state.idx &&
        h.currentIndex === chosenIndex &&
        p11CurrentId(h) === chosen.id &&
        h.entries.length === before.entries.length &&
        s.openDialogs === 0 &&
        songTouches(s).length === 0,
      line(
        `b 같은 항목을 다시 고름 → 다시 물음(showModal 누적 ${sAsk.showModal}회) → 나가기 → ${arrived ? '도착' : '5초 안에 도착하지 않음'}: ` +
          `주소 ${s.hash}·history.state.idx ${s.state?.idx}(고른 항목 ${first.state.idx}), ${p11NavText(h)}(고른 항목 CDP ${chosenIndex}·ID ${chosen.id}), ` +
          `대화상자 ${s.openDialogs}개, 폼 ${s.form}, ${describeWrites(s)}`,
      ),
    )
    const stored = findSong(s.raw, target.id)
    const want = mode === 'new' ? P11_EMPTY_FIELDS : stored ? p11SongFields(stored) : null
    // 조건 대기: 다시 마운트된 폼이 목적지 값을 보일 때까지(최대 5초). 옛 앱은 버린 초안을 그대로 보여 시간이 다 되어 X가 된다
    const fresh = want !== null && (await p11Until(page, p11FieldsAre, { labels: LABELS, want }))
    s = await readScreen(page)
    const shown = formValues(s)
    expectThat(
      id,
      fresh && s.form && p11SameFields(shown, want),
      line(
        `b 도착한 폼 값 = 목적지 값(${mode === 'new' ? '빈 폼' : '지금 저장된 곡, 다른 탭이 고친 가사 포함'}): ${fresh ? '같음' : '5초 안에 같아지지 않음'}, ` +
          `칸 ${p11FieldsText(shown)}; 버린 초안과 같음 ${p11SameFields(shown, formValues(dirty))}` +
          `${mode === 'edit' ? `, 폼을 처음 연 때 값과 같음 ${p11SameFields(shown, formValues(first))}` : ''}`,
      ),
    )
    await shot(page, `P11-2-${mode}-leave-arrived.png`)

    // c. 도착한 폼에 입력 → 이탈 확인이 다시 켜졌는지(beforeunload 리스너, 뒤로가기 대화상자) → 머무르기 → 다시 뒤로 → 나가기
    await fillForm(page, mode === 'new' ? { title: '첫 항목에서 쓴 초안' } : { title: `${target.title} (첫 항목에서 고침)` })
    const armed = await p11Until(page, () => window.__p2.beforeUnload().listeners > 0)
    const unload = await page.evaluate(() => window.__p2.beforeUnload())
    expectThat(
      id,
      armed,
      line(
        `c 도착한 폼에 입력 → 브라우저 기본 확인(beforeunload) 리스너 ${unload.listeners}개(조건 대기 최대 5초 ${armed ? '안에 생김' : '안에 생기지 않음'}, ` +
          `1개 이상이어야 함. 문서 누적 등록 ${unload.adds}·해제 ${unload.removes}회)`,
      ),
    )
    const typed = await readScreen(page)
    const hTyped = await p11History(cdp)
    const leftHash = mode === 'new' ? null : songHash(target.id)
    await browserBack(page)
    // 맞는 앱은 이탈 확인을 열고 주소를 그대로 되돌린다. 옛 앱은 묻지 않고 목록(수정은 뷰어)으로 간다. 둘 중 하나가 될 때까지 기다린다
    await p11Until(
      page,
      (w) => {
        const asked = document.querySelector('dialog[open]') !== null && location.hash === w.hash && history.state?.idx === w.idx
        const left =
          document.querySelector('form') === null && (w.leftHash === null ? ['', '#', '#/'].includes(location.hash) : location.hash === w.leftHash)
        return asked || left
      },
      { hash: typed.hash, idx: typed.state?.idx, leftHash },
    )
    s = await readScreen(page)
    await shot(page, `P11-3-${mode}-back-from-arrived.png`)
    const askedC = s.dialog !== null && s.form && s.hash === typed.hash && s.state?.idx === typed.state?.idx
    if (!askedC) {
      expectThat(
        id,
        false,
        line(
          `c 도착한 폼에서 뒤로(page.goBack) → 이탈 확인이 다시 열려야 함: 열리지 않음, 화면 ${describeScreen(s)}·history.state.idx ${s.state?.idx}, ` +
            `폼 ${s.form}(입력한 초안 ${p11FieldsText(formValues(typed))} ${s.form ? '화면에 있음' : '사라짐'}), ${describeWrites(s)}`,
        ),
      )
      blocked(id, line(`c 다시 뒤로 → 나가기 → ${mode === 'new' ? '목록' : '원래 뷰어'}: 앞 단계에서 이탈 확인이 열리지 않아 시험하지 못함(미검증)`))
      return
    }
    const askedShow = s.showModal
    await dialogButton(page, T.stay).click()
    await waitNoDialog(page)
    s = await readScreen(page)
    h = await p11WaitHistoryIndex(page, cdp, hTyped.currentIndex)
    const keptC = p11SameFields(formValues(s), formValues(typed))
    expectThat(
      id,
      keptC &&
        s.form &&
        s.hash === typed.hash &&
        fmt(s.state) === fmt(typed.state) &&
        h.currentIndex === hTyped.currentIndex &&
        p11CurrentId(h) === p11CurrentId(hTyped) &&
        songTouches(s).length === 0 &&
        s.openDialogs === 0,
      line(
        `c 도착한 폼에서 뒤로(page.goBack) → 이탈 확인 다시 열림(showModal 누적 ${askedShow}회) → 머무르기 → 초안 그대로=${keptC}, ` +
          `주소 ${s.hash}·history.state ${fmt(s.state)}·${p11NavText(h)}(뒤로 전 ${typed.hash}·${fmt(typed.state)}·${p11NavText(hTyped)}), ${describeWrites(s)}`,
      ),
    )
    await browserBack(page)
    const askedAgain = await p11Until(page, p11AskedAt, { ...askedArg, hash: typed.hash, idx: typed.state?.idx })
    if (askedAgain) {
      await dialogButton(page, T.leave).click()
      await waitLeaveDestination(page, mode, target)
    }
    s = await readScreen(page)
    h = await p11WaitHistoryIndex(page, cdp, chosenIndex - 1)
    expectThat(
      id,
      askedAgain &&
        leaveDestinationOk(s, mode, target) &&
        s.state?.idx === first.state.idx - 1 &&
        h.currentIndex === chosenIndex - 1 &&
        s.showModal === askedShow + 1 &&
        songTouches(s).length === 0 &&
        s.raw === dirty.raw,
      line(
        `c 다시 뒤로 → 다시 물음 ${askedAgain}(showModal 누적 ${s.showModal}회) → 나가기 → ${describeDestination(s)}(history.state.idx ${s.state?.idx}, ` +
          `${p11NavText(h)}, 기대 CDP ${chosenIndex - 1}), 저장 원문 그대로=${s.raw === dirty.raw}, ${describeWrites(s)}`,
      ),
    )
  } finally {
    await context.close().catch(() => {})
  }
}

/**
 * 회귀: 바꾼 폼에서 일반 뒤로가기 × 머무르기·나가기(mode 'new'·'edit'). 같은 주소 기록 항목을 가르려고 폼 key에 기록 순번을
 * 넣은 뒤에도(9차) 흔한 이동이 그대로인지 새 컨텍스트에서 다시 본다
 */
async function p11RegressBack(id, origin, mode, target) {
  const line = (text) => `[기록 이동] 회귀 ${mode === 'new' ? '신규 폼' : '수정 폼'} ${text}`
  await withPage(origin, { songsRaw: LEGACY_SONGS_RAW }, async (page, context) => {
    const cdp = await context.newCDPSession(page)
    await page.goto(`${origin}/`)
    await waitList(page)
    if (mode === 'new') {
      await openNewFromList(page)
      await fillForm(page, { title: '일반 뒤로가기 초안', lyrics: '일반 뒤로가기 가사' })
    } else {
      await openCard(page, target.id)
      await openEditFromViewer(page)
      await fillForm(page, { title: `${target.title} (일반 뒤로가기)` })
    }
    await resetCounters(page)
    const dirty = await readScreen(page)
    const before = await p11History(cdp)
    const askedArg = { name: T.leaveConfirm, hash: dirty.hash, idx: dirty.state?.idx }
    await browserBack(page)
    const asked = await p11Until(page, p11AskedAt, askedArg)
    if (asked) {
      await dialogButton(page, T.stay).click()
      await waitNoDialog(page)
    }
    let s = await readScreen(page)
    let h = await p11WaitHistoryIndex(page, cdp, before.currentIndex)
    const kept = p11SameFields(formValues(s), formValues(dirty))
    expectThat(
      id,
      asked &&
        kept &&
        s.form &&
        s.hash === dirty.hash &&
        fmt(s.state) === fmt(dirty.state) &&
        h.currentIndex === before.currentIndex &&
        p11CurrentId(h) === p11CurrentId(before) &&
        songTouches(s).length === 0 &&
        s.showModal === 1,
      line(
        `바꾼 폼에서 일반 뒤로가기(page.goBack) → 이탈 확인이 열리고 원래 항목으로 되돌아옴: ${asked ? '확인' : '5초 안에 둘 다 맞지 않음'} → 머무르기 → 초안 그대로=${kept}, ` +
          `주소 ${s.hash}·history.state ${fmt(s.state)}·${p11NavText(h)}(뒤로 전 ${dirty.hash}·${fmt(dirty.state)}·${p11NavText(before)}), 대화상자 ${s.showModal}회, ${describeWrites(s)}`,
      ),
    )
    if (!asked) {
      blocked(id, line('다시 뒤로 → 나가기: 앞 단계에서 이탈 확인이 열리지 않았거나 원래 항목으로 되돌아오지 않아 시험하지 못함(미검증)'))
      return
    }
    await browserBack(page)
    const askedAgain = await p11Until(page, p11AskedAt, askedArg)
    if (askedAgain) {
      await dialogButton(page, T.leave).click()
      await waitLeaveDestination(page, mode, target)
    }
    s = await readScreen(page)
    h = await p11WaitHistoryIndex(page, cdp, before.currentIndex - 1)
    expectThat(
      id,
      askedAgain &&
        leaveDestinationOk(s, mode, target) &&
        s.state?.idx === dirty.state.idx - 1 &&
        h.currentIndex === before.currentIndex - 1 &&
        songTouches(s).length === 0 &&
        s.raw === dirty.raw &&
        s.showModal === 2,
      line(
        `다시 뒤로 → 다시 물음 ${askedAgain} → 나가기 → ${describeDestination(s)}(history.state.idx ${s.state?.idx}, ${p11NavText(h)}, 기대 CDP ${before.currentIndex - 1}), ` +
          `대화상자 누적 ${s.showModal}회, 저장 원문 그대로=${s.raw === dirty.raw}, ${describeWrites(s)}`,
      ),
    )
  })
}

/** 회귀: 뷰어에서 연 수정 폼 저장 → 원래 뷰어 항목(CDP 현재 항목) → 뒤로 → 목록(폼 재진입 없음) */
async function p11RegressEditSave(id, origin, target) {
  const line = (text) => `[기록 이동] 회귀 ${text}`
  await withPage(origin, { songsRaw: LEGACY_SONGS_RAW }, async (page, context) => {
    const cdp = await context.newCDPSession(page)
    await page.goto(`${origin}/`)
    await waitList(page)
    const list = await p11History(cdp)
    await openCard(page, target.id)
    const viewer = await readScreen(page)
    const hViewer = await p11History(cdp)
    await openEditFromViewer(page)
    const newTitle = `${target.title} (저장 회귀)`
    await fillForm(page, { title: newTitle })
    await resetCounters(page)
    await button(page, T.save).click()
    await waitFor(
      page,
      ({ hash, title }) => location.hash === hash && document.querySelector('form') === null && document.querySelector('header h1')?.textContent.trim() === title,
      { hash: songHash(target.id), title: newTitle },
    )
    let h = await p11WaitHistoryIndex(page, cdp, hViewer.currentIndex)
    let s = await readScreen(page)
    const saved = findSong(s.raw, target.id)
    expectThat(
      id,
      !s.form &&
        s.viewer !== null &&
        s.hash === songHash(target.id) &&
        fmt(s.state) === fmt(viewer.state) &&
        h.currentIndex === hViewer.currentIndex &&
        p11CurrentId(h) === p11CurrentId(hViewer) &&
        saved?.title === newTitle &&
        s.headerH1 === newTitle &&
        okSets(s).length === 1 &&
        songSets(s).length === 1,
      line(
        `뷰어에서 연 수정 폼 저장 → 원래 뷰어 항목: 주소 ${s.hash}·history.state ${fmt(s.state)}(뷰어 ${fmt(viewer.state)}), ${p11NavText(h)}` +
          `(뷰어 항목 ${p11NavText(hViewer)}), 제목 "${s.headerH1}"·저장값 제목 ${short(saved?.title, 40)}, ${describeWrites(s)}`,
      ),
    )
    await browserBack(page)
    await waitList(page)
    h = await p11WaitHistoryIndex(page, cdp, list.currentIndex)
    s = await readScreen(page)
    expectThat(
      id,
      isListHash(s.hash) && !s.form && h.currentIndex === list.currentIndex && p11CurrentId(h) === p11CurrentId(list) && s.showModal === 0 && songSets(s).length === 1,
      line(
        `수정 저장 뒤 뒤로(page.goBack) → 목록(주소 "${s.hash}", 폼 재진입 없음=${!s.form}), ${p11NavText(h)}(목록 항목 ${p11NavText(list)}), ` +
          `대화상자 ${s.showModal}회, ${describeWrites(s)}(저장 1회 뒤 더 쓰지 않음)`,
      ),
    )
  })
}

/** 회귀: 신규 저장 → 새 곡 뷰어(폼 항목을 바꿈: CDP 항목 수·현재 위치 그대로) → 뒤로 → 목록(폼 재진입 없음) */
async function p11RegressNewSave(id, origin) {
  const line = (text) => `[기록 이동] 회귀 ${text}`
  await withPage(origin, { songsRaw: LEGACY_SONGS_RAW }, async (page, context) => {
    const cdp = await context.newCDPSession(page)
    await page.goto(`${origin}/`)
    await waitList(page)
    const list = await p11History(cdp)
    await openNewFromList(page)
    const form = await readScreen(page)
    const hForm = await p11History(cdp)
    await fillForm(page, { title: '저장 회귀 새 곡', lyrics: '저장 회귀 가사\n  들여쓴 줄' })
    await resetCounters(page)
    await button(page, T.save).click()
    await waitFor(page, () => location.hash.startsWith('#/song/') && document.querySelector('main[aria-label="가사"]') !== null && document.querySelector('form') === null)
    let h = await p11WaitHistoryIndex(page, cdp, hForm.currentIndex)
    let s = await readScreen(page)
    const added = idsOf(s.raw).filter((songId) => !idsOf(form.raw).includes(songId))
    expectThat(
      id,
      added.length === 1 &&
        s.hash === songHash(added[0]) &&
        s.state?.idx === form.state?.idx &&
        h.currentIndex === hForm.currentIndex &&
        p11CurrentId(h) === p11CurrentId(hForm) &&
        h.entries.length === hForm.entries.length &&
        s.length === form.length &&
        okSets(s).length === 1 &&
        songSets(s).length === 1,
      line(
        `신규 저장 → 새 곡 뷰어 ${s.hash}(새 곡 ${added.length}개), 폼 항목을 바꿈: history.state.idx ${form.state?.idx} → ${s.state?.idx}, ` +
          `${p11NavText(hForm)} → ${p11NavText(h)}, history.length ${form.length} → ${s.length}, ${describeWrites(s)}`,
      ),
    )
    await browserBack(page)
    await waitList(page)
    h = await p11WaitHistoryIndex(page, cdp, list.currentIndex)
    s = await readScreen(page)
    const hasCard = added.length === 1 && s.cards.some((c) => c.id === added[0])
    expectThat(
      id,
      isListHash(s.hash) && !s.form && h.currentIndex === list.currentIndex && p11CurrentId(h) === p11CurrentId(list) && hasCard && s.showModal === 0,
      line(
        `신규 저장 뒤 뒤로(page.goBack) → 목록(주소 "${s.hash}", 폼 재진입 없음=${!s.form}, 새 곡 카드 있음=${hasCard}), ${p11NavText(h)}(목록 항목 ${p11NavText(list)}), ` +
          `대화상자 ${s.showModal}회`,
      ),
    )
  })
}

// ── P11 바쁜 두 번 뒤로(10차, 9차 검증 V3-N1·V3-N2) ──
//
// 폼에 초안이 있는 동안 앱 주 스레드가 바쁘면(큰 가사 붙여넣기 직후 같은 긴 작업) 그사이 누른 브라우저 뒤로 두 번이 작업이 끝난 뒤
// 잇달아 도착한다. 앱이 첫 도착을 막고 원래 항목으로 되돌리는 동안 둘째가 두 칸 앞 항목에 도착하는 경우다. fc7970f는 그 항목을
// 받아들여, 같은 주소(신규 '#/new' 둘, 같은 곡 '#/edit/<ID>' 둘)면 폼이 새로 마운트되며 초안과 이탈 확인이 묻지 않고 사라졌다(V3-N1).
// 뷰어 → 수정(다른 주소)은 8c1b5c6·fc7970f 모두 목록으로 가 초안이 사라졌다(V3-N2). 맞는 앱은 막는 동안 확정 항목을 바꾸지 않는다:
// 이탈 확인이 원래 폼 항목에서 열리고 초안이 그대로이며, '머무르기'는 초안과 기록 항목을 지키고 '나가기'는 마지막으로 누른 곳(두 칸
// 앞)으로 간다. 같은 주소면 그 항목의 목적지 값으로 폼이 새로 시작하고, 거기서 입력한 뒤 뒤로가면 다시 묻는다.

/**
 * 측정 매개변수(상황을 만드는 값이며 판정 기준이 아니다. 판정은 조건 대기만 쓴다).
 * P11_BUSY_MS: 페이지 안 반복으로 주 스레드를 붙잡는 길이. P11_BACK_GAP_MS: 반복이 시작된 뒤 둘째 뒤로를 보내는 때(페이지 시계).
 * 첫 뒤로는 반복이 시작됐다는 페이지 신호를 받자마자 보낸다. 둘째 뒤로를 보낸 뒤에도 반복이 500ms 남도록 P11_BUSY_MS를 길게
 * 잡았다. 두 이동이 정말 바쁜 동안 요청되어 차례로 도착했는지는 사례마다 전제로 확인한다(아니면 미검증). 10차 탐침(세 경우 ×
 * fc7970f+라우터 수정·fc7970f·8c1b5c6 × 600·100과 400·80 × 5회 = 90회)에서 결과가 앱·경우마다 하나로 모여 매개변수 조합과 반복에
 * 따라 갈리지 않았고, 전제는 90회 모두 맞았다(첫 뒤로 CDP 응답은 반복 시작 뒤 1~6ms, 둘째는 82~105ms, 첫 popstate 도착은 반복이
 * 끝난 뒤 0~3ms)
 */
const P11_BUSY_MS = 600
const P11_BACK_GAP_MS = 100
/**
 * 바쁜 두 번 뒤로 사례의 계측(그 사례의 컨텍스트에만 더한다). window의 캡처 단계 popstate 기록기(그때 주소·history.state.idx·시각)와
 * History.prototype.go 호출 기록(인자·시각). 문서 시작 때 앱보다 먼저 달리므로 도착은 앱이 처리하기 전에 기록된다. popstate 기록은
 * 전제(두 이동이 차례로 도착)에, history.go 기록은 출력 정보(앱이 되돌리려고 부른 이동)에만 쓴다
 */
const P11_RACE_INIT = `(() => {
  const t = { pops: [], goCalls: [] };
  window.addEventListener('popstate', () => {
    t.pops.push({ hash: location.hash, idx: history.state && typeof history.state.idx === 'number' ? history.state.idx : null, at: Date.now() });
  }, true);
  const go = History.prototype.go;
  History.prototype.go = function (delta) { t.goCalls.push({ delta, at: Date.now() }); return go.call(this, delta); };
  t.reset = () => { t.pops.length = 0; t.goCalls.length = 0; };
  Object.defineProperty(window, '__p11race', { value: t });
})();`
/** 바쁜 반복이 부르는 페이지 신호('start' 반복 시작, 'gap' 반복 시작 P11_BACK_GAP_MS 뒤)를 받는 쪽. Node는 시간을 세지 않고 신호만 기다린다 */
function p11Signals() {
  const seen = new Set()
  const waiting = new Map()
  return {
    record(name) {
      seen.add(name)
      for (const resolve of waiting.get(name) ?? []) resolve(true)
      waiting.delete(name)
    },
    wait(name) {
      if (seen.has(name)) return Promise.resolve(true)
      return new Promise((resolve) => waiting.set(name, [...(waiting.get(name) ?? []), resolve]))
    },
    clear() {
      seen.clear()
    },
  }
}
/**
 * 주 스레드가 바쁜 동안 브라우저 뒤로 두 번. 페이지 안 반복(P11_BUSY_MS)이 시작되면 기록 목록의 한 칸 앞 항목으로, 반복 시작
 * P11_BACK_GAP_MS 뒤에는 두 칸 앞 항목으로 Page.navigateToHistoryEntry를 보낸다. 뒤로 버튼을 두 번 누른 것과 목적지가 같다(브라우저는
 * 아직 도착하지 않은 첫 이동 항목을 기준으로 다음 뒤로를 정한다. 10차 탐침에서 CDP getNavigationHistory의 현재 위치로 확인했다).
 * Node 쪽은 신호와 반복 끝(evaluate 결과) 가운데 먼저 오는 것만 기다린다. 신호가 오지 않아 반복이 끝난 뒤에 보낸 이동은 전제에서
 * 걸러진다. before는 이동 전 CDP 기록(p11History)
 */
async function p11BusyDoubleBack(page, cdp, signals, before) {
  const t1 = before.entries[before.currentIndex - 1]
  const t2 = before.entries[before.currentIndex - 2]
  signals.clear()
  await page.evaluate(() => window.__p11race.reset())
  const sent = []
  const back = async (entry) => {
    await cdp.send('Page.navigateToHistoryEntry', { entryId: entry.id })
    sent.push({ id: entry.id, hash: entry.hash, ackAt: Date.now() })
  }
  const busy = page.evaluate(
    ([busyMs, gapMs]) => {
      const t0 = performance.now()
      const start = Date.now()
      window.__p11busySignal('start')
      let gap = false
      while (performance.now() - t0 < busyMs) {
        if (!gap && performance.now() - t0 >= gapMs) {
          gap = true
          window.__p11busySignal('gap')
        }
      }
      return { start, end: Date.now(), gap }
    },
    [P11_BUSY_MS, P11_BACK_GAP_MS],
  )
  await Promise.race([signals.wait('start'), busy])
  await back(t1)
  await Promise.race([signals.wait('gap'), busy])
  await back(t2)
  const loop = await busy
  const race = await page.evaluate(() => ({ pops: window.__p11race.pops.slice(), goCalls: window.__p11race.goCalls.map((g) => g.delta) }))
  return { t1, t2, sent, loop, ...race }
}
/**
 * 바쁜 두 번 뒤로의 전제: 두 이동을 반복이 끝나기 전에 보냈고(CDP 응답 시각 ≤ 반복 끝, 둘째 신호 받음), 페이지에 처음 도착한 두
 * popstate가 한 칸 앞(순번 idx-1) → 두 칸 앞(idx-2) 차례다(그 사이 원래 항목으로 되돌아온 도착이 없다 = 둘째가 첫 도착을 되돌리기
 * 전에 왔다). 앱과 관계없이 브라우저·페이지 기록만으로 정한다. 출력용 글도 돌려준다
 */
function p11RacePremise(r, idx) {
  const inBusy = r.loop.gap && r.sent.length === 2 && r.sent.every((x) => x.ackAt <= r.loop.end)
  const [p1, p2] = r.pops
  const ordered = Boolean(p1 && p2 && p1.hash === r.t1.hash && p1.idx === idx - 1 && p2.hash === r.t2.hash && p2.idx === idx - 2)
  const popText = r.pops
    .slice(0, 4)
    .map((p) => `'${p.hash}' ${p.idx}`)
    .join(' → ')
  const text =
    `반복 ${r.loop.end - r.loop.start}ms 동안 뒤로 두 번(Page.navigateToHistoryEntry CDP ${r.t1.id}·${r.t2.id}, 응답 반복 시작 뒤 ` +
    `${r.sent.map((x) => `${x.ackAt - r.loop.start}ms`).join('·')}, 둘째 신호 ${r.loop.gap}) → 페이지 popstate ${popText || '없음'}` +
    `(기대 첫 둘 '${r.t1.hash}' ${idx - 1} → '${r.t2.hash}' ${idx - 2}, 첫 도착은 반복 끝 뒤 ${p1 ? `${p1.at - r.loop.end}ms` : '?'}), ` +
    `앱의 history.go 호출 ${fmt(r.goCalls)}`
  return { ok: inBusy && ordered, text }
}

/**
 * 바쁜 두 번 뒤로 사례 하나. mode 'new'(신규 같은 주소: 목록 → '곡 추가' → 같은 탭 주소 '#/' → '곡 추가' + 초안), 'edit'(수정 같은
 * 곡: 목록 → 곡 → '곡 수정' → 같은 탭 주소 '#/song/<ID>' → '곡 수정' + 초안), 'diff'(뷰어 → 수정 다른 주소: 목록 → 곡 → '곡 수정' +
 * 초안). 단계: 전제(기록 모양) → 전제(첫 경쟁) → a 이탈 확인이 원래 폼 항목에서 열림·초안 그대로, a 머무르기 → 전제(둘째 경쟁)
 * → b 다시 물음 → 나가기 → 두 칸 앞 도착, b 도착한 폼 = 목적지 값(같은 주소만) → c 도착한 폼에 입력 뒤 뒤로 → 다시 물음(같은
 * 주소만). 9차 검증 V3·V6의 재현(9차 F30 P11의 같은 주소 기록 위에 주 스레드 긴 작업 + 뒤로 두 번)을 이 스크립트 안에서 다시 만든 것이다
 */
async function p11BusyCase(id, origin, mode, target) {
  const caseName = { new: '신규 같은 주소', edit: '수정 같은 곡', diff: '뷰어→수정 다른 주소' }[mode]
  const line = (text) => `[기록 이동] 바쁜 두 번 뒤로 — ${caseName}: ${text}`
  const formHash = mode === 'new' ? '#/new' : editHash(target.id)
  // 기록 끝 세 항목(두 칸 앞·한 칸 앞·지금)의 기대 해시
  const wantHashes = { new: ['#/new', '#/', '#/new'], edit: [formHash, songHash(target.id), formHash], diff: ['', songHash(target.id), formHash] }[mode]
  const context = await openContext(origin, { songsRaw: LEGACY_SONGS_RAW })
  try {
    await context.addInitScript(P11_RACE_INIT)
    const page = await context.newPage()
    const signals = p11Signals()
    await page.exposeBinding('__p11busySignal', (_source, name) => signals.record(name))
    const cdp = await context.newCDPSession(page)
    await page.goto(`${origin}/`)
    await waitList(page)
    // 같은 문서인지 보는 표지(주소 열기가 문서를 다시 읽으면 사라진다)
    await page.evaluate(() => {
      window.__p11doc = 'P11-busy'
    })
    if (mode === 'new') {
      await openNewFromList(page)
      await cdp.send('Page.navigate', { url: `${origin}/#/`, transitionType: 'typed' })
      await waitList(page)
      await openNewFromList(page)
      await fillForm(page, { title: '바쁜 두 번 뒤로 초안', lyrics: '바쁜 두 번 뒤로 가사\n  들여쓴 줄' })
    } else {
      await openCard(page, target.id)
      await openEditFromViewer(page)
      if (mode === 'edit') {
        await cdp.send('Page.navigate', { url: `${origin}/${songHash(target.id)}`, transitionType: 'typed' })
        await waitViewer(page, target.id)
        await openEditFromViewer(page)
      }
      await fillForm(page, { title: `${target.title} (바쁜 두 번 뒤로 초안)` })
    }
    const sameDoc = await page.evaluate(() => window.__p11doc === 'P11-busy')
    await resetCounters(page)
    const dirty = await readScreen(page)
    const before = await p11History(cdp)
    const idx = dirty.state?.idx
    const ends = [before.currentIndex - 2, before.currentIndex - 1, before.currentIndex].map((i) => before.entries[i] ?? null)
    const buildText =
      mode === 'new'
        ? "목록 → '곡 추가' → 같은 탭 주소 '#/'(CDP Page.navigate typed) → '곡 추가' → 초안"
        : mode === 'edit'
          ? `목록 → 곡 → '곡 수정' → 같은 탭 주소 '${songHash(target.id)}'(CDP Page.navigate typed) → '곡 수정' → 초안`
          : "목록 → 곡 → '곡 수정' → 초안"
    const premiseText = line(
      `전제: ${buildText} → 기록 끝 세 항목 ${ends.map((e) => (e ? `'${e.hash}'(ID ${e.id})` : 'null')).join(' → ')}(기대 ${wantHashes.map((x) => `'${x}'`).join(' → ')}), ` +
        `지금 ${dirty.hash}·history.state.idx ${idx}·${p11NavText(before)}, 같은 문서 ${sameDoc}`,
    )
    if (!(sameDoc && Number.isInteger(idx) && idx >= 2 && dirty.hash === formHash && ends.every((e, i) => e !== null && e.hash === wantHashes[i]))) {
      blocked(id, `${premiseText} → 기록 모양을 만들지 못해 시험하지 못함(미검증)`)
      return
    }
    expectThat(id, true, premiseText)
    const askedArg = { name: T.leaveConfirm, hash: dirty.hash, idx }
    const unloadNow = () => page.evaluate(() => window.__p2.beforeUnload())
    const armedNow = () => p11Until(page, () => window.__p2.beforeUnload().listeners > 0)

    // a. 바쁜 동안 뒤로 두 번 → 이탈 확인이 원래 폼 항목에서 열리고 초안·기록 위치가 그대로 → 머무르기
    const r1 = await p11BusyDoubleBack(page, cdp, signals, before)
    const askedA = await p11Until(page, p11AskedAt, askedArg)
    let s = await readScreen(page)
    // 묻지 않았으면 CDP 위치가 돌아올 일도 없으므로 기다리지 않고 한 번 읽는다(옛 앱에서 끝내 맞지 않는 대기를 줄인다)
    let h = askedA ? await p11WaitHistoryIndex(page, cdp, before.currentIndex) : await p11History(cdp)
    const p1 = p11RacePremise(r1, idx)
    if (p1.ok) expectThat(id, true, line(`전제: 첫 경쟁 ${p1.text}`))
    else blocked(id, line(`전제: 첫 경쟁 ${p1.text} → 두 이동이 바쁜 동안 요청되어 차례로 도착하지 않아 이 경쟁을 시험하지 못함(미검증)`))
    const armedA = askedA && (await armedNow())
    let unload = await unloadNow()
    const keptA = p11SameFields(formValues(s), formValues(dirty))
    expectThat(
      id,
      askedA &&
        s.dialog?.role === 'alertdialog' &&
        sameArray(s.dialog.buttons, [T.stay, T.leave]) &&
        s.openDialogs === 1 &&
        s.showModal === 1 &&
        s.form &&
        keptA &&
        h.currentIndex === before.currentIndex &&
        p11CurrentId(h) === p11CurrentId(before) &&
        armedA &&
        songTouches(s).length === 0,
      line(
        `a 바쁜 동안 뒤로 두 번 → 이탈 확인이 원래 폼 항목에서 열림: ${askedA ? '확인' : '5초 안에 맞지 않음'}(대화상자 ${s.openDialogs}개, ` +
          `showModal ${s.showModal}회, 버튼 ${fmt(s.dialog?.buttons ?? null)}), 주소 ${s.hash}·history.state.idx ${s.state?.idx}·${p11NavText(h)}` +
          `(이동 전 ${dirty.hash}·${idx}·${p11NavText(before)}), 폼 ${s.form}·초안 그대로=${keptA}(칸 ${p11FieldsText(formValues(s))}), ` +
          `beforeunload 리스너 ${unload.listeners}개, ${describeWrites(s)}`,
      ),
    )
    await shot(page, `P11-4-busy-${mode}-dialog.png`)
    if (!askedA) {
      blocked(id, line('a 머무르기 뒤 단계(b·c): 이탈 확인이 원래 폼 항목에서 열리지 않아 시험하지 못함(미검증)'))
      return
    }
    await dialogButton(page, T.stay).click()
    await waitNoDialog(page)
    s = await readScreen(page)
    h = await p11WaitHistoryIndex(page, cdp, before.currentIndex)
    const armedA2 = await armedNow()
    unload = await unloadNow()
    const keptA2 = p11SameFields(formValues(s), formValues(dirty))
    expectThat(
      id,
      keptA2 &&
        s.form &&
        s.hash === dirty.hash &&
        fmt(s.state) === fmt(dirty.state) &&
        s.length === dirty.length &&
        h.currentIndex === before.currentIndex &&
        p11CurrentId(h) === p11CurrentId(before) &&
        h.entries.length === before.entries.length &&
        armedA2 &&
        s.openDialogs === 0 &&
        songTouches(s).length === 0,
      line(
        `a 머무르기 → 초안 그대로=${keptA2}, 주소 ${s.hash}·history.state ${fmt(s.state)}(이동 전 ${fmt(dirty.state)}), history.length ` +
          `${dirty.length} → ${s.length}, ${p11NavText(h)}(이동 전 ${p11NavText(before)}), beforeunload 리스너 ${unload.listeners}개, ` +
          `대화상자 ${s.openDialogs}개, ${describeWrites(s)}`,
      ),
    )

    // b. 다시 바쁜 동안 뒤로 두 번 → 다시 물음 → 나가기: 마지막으로 누른 곳(두 칸 앞)에 도착
    const r2 = await p11BusyDoubleBack(page, cdp, signals, before)
    const askedB = await p11Until(page, p11AskedAt, askedArg)
    const sAsk = await readScreen(page)
    const p2 = p11RacePremise(r2, idx)
    if (p2.ok) expectThat(id, true, line(`전제: 둘째 경쟁 ${p2.text}`))
    else blocked(id, line(`전제: 둘째 경쟁 ${p2.text} → 두 이동이 바쁜 동안 요청되어 차례로 도착하지 않아 이 경쟁을 시험하지 못함(미검증)`))
    if (!askedB) {
      expectThat(
        id,
        false,
        line(
          `b 머무르기 뒤 다시 바쁜 동안 뒤로 두 번 → 이탈 확인이 원래 폼 항목에서 다시 열려야 함: 5초 안에 맞지 않음, 화면 ${describeScreen(sAsk)}·` +
            `history.state.idx ${sAsk.state?.idx}·대화상자 ${sAsk.openDialogs}개, 초안 그대로=${p11SameFields(formValues(sAsk), formValues(dirty))}`,
        ),
      )
      blocked(id, line('b·c 나가기 뒤 단계: 이탈 확인이 다시 열리지 않아 시험하지 못함(미검증)'))
      return
    }
    await dialogButton(page, T.leave).click()
    const dest = { hash: r2.t2.hash, idx: idx - 2, form: mode !== 'diff' }
    const arrived = await p11Until(
      page,
      (w) =>
        document.querySelector('dialog[open]') === null &&
        location.hash === w.hash &&
        history.state?.idx === w.idx &&
        (w.form ? document.querySelector('form') !== null : document.querySelector('form') === null && document.querySelector('a[data-song-id]') !== null),
      dest,
    )
    h = arrived ? await p11WaitHistoryIndex(page, cdp, before.currentIndex - 2) : await p11History(cdp)
    s = await readScreen(page)
    const listOk = mode !== 'diff' || (isListHash(s.hash) && !s.form && s.h1s[0] === APP_NAME)
    expectThat(
      id,
      sAsk.showModal === 2 &&
        arrived &&
        listOk &&
        s.hash === dest.hash &&
        s.state?.idx === dest.idx &&
        h.currentIndex === before.currentIndex - 2 &&
        p11CurrentId(h) === r2.t2.id &&
        h.entries.length === before.entries.length &&
        s.openDialogs === 0 &&
        s.raw === dirty.raw &&
        songTouches(s).length === 0,
      line(
        `b 머무르기 뒤 다시 바쁜 동안 뒤로 두 번 → 다시 물음(showModal 누적 ${sAsk.showModal}회) → 나가기 → ${arrived ? '도착' : '5초 안에 도착하지 않음'}: ` +
          `${mode === 'diff' ? `${describeDestination(s)}, ` : ''}주소 ${s.hash}·history.state.idx ${s.state?.idx}(기대 '${dest.hash}' ${dest.idx}), ` +
          `${p11NavText(h)}(기대 CDP ${before.currentIndex - 2}·ID ${r2.t2.id}), 대화상자 ${s.openDialogs}개, 저장 원문 그대로=${s.raw === dirty.raw}, ${describeWrites(s)}`,
      ),
    )
    await shot(page, `P11-5-busy-${mode}-leave.png`)
    if (mode === 'diff') return
    const stored = findSong(s.raw, target.id)
    const want = mode === 'new' ? P11_EMPTY_FIELDS : stored ? p11SongFields(stored) : null
    // 조건 대기: 새로 마운트된 폼이 목적지 값을 보일 때까지(최대 5초)
    const fresh = want !== null && (await p11Until(page, p11FieldsAre, { labels: LABELS, want }))
    s = await readScreen(page)
    const shown = formValues(s)
    expectThat(
      id,
      fresh && s.form && p11SameFields(shown, want) && !p11SameFields(shown, formValues(dirty)),
      line(
        `b 도착한 폼 값 = 목적지 값(${mode === 'new' ? '빈 폼' : '저장된 곡'}): ${fresh ? '같음' : '5초 안에 같아지지 않음'}, 칸 ${p11FieldsText(shown)}; ` +
          `버린 초안과 같음 ${p11SameFields(shown, formValues(dirty))}`,
      ),
    )

    // c. 도착한 폼에 입력 → 뒤로 → 다시 물음(주소·순번·기록 위치·입력한 초안 그대로)
    await fillForm(page, mode === 'new' ? { title: '두 칸 앞 폼에서 쓴 초안' } : { title: `${target.title} (두 칸 앞 폼에서 고침)` })
    const armedC = await armedNow()
    unload = await unloadNow()
    const typed = await readScreen(page)
    const hTyped = await p11History(cdp)
    await browserBack(page)
    const askedC = await p11Until(page, p11AskedAt, { name: T.leaveConfirm, hash: typed.hash, idx: typed.state?.idx })
    s = await readScreen(page)
    h = askedC ? await p11WaitHistoryIndex(page, cdp, hTyped.currentIndex) : await p11History(cdp)
    const keptC = p11SameFields(formValues(s), formValues(typed))
    expectThat(
      id,
      armedC &&
        askedC &&
        s.openDialogs === 1 &&
        s.showModal === 3 &&
        s.form &&
        keptC &&
        s.hash === typed.hash &&
        s.state?.idx === typed.state?.idx &&
        h.currentIndex === hTyped.currentIndex &&
        p11CurrentId(h) === p11CurrentId(hTyped) &&
        songTouches(s).length === 0,
      line(
        `c 도착한 폼에 입력 → beforeunload 리스너 ${unload.listeners}개(조건 대기 ${armedC ? '안에 생김' : '5초 안에 생기지 않음'}) → 뒤로(page.goBack) → ` +
          `${askedC ? '다시 물음' : '5초 안에 묻지 않음'}(대화상자 ${s.openDialogs}개, showModal 누적 ${s.showModal}회), 주소 ${s.hash}·history.state.idx ${s.state?.idx}·` +
          `${p11NavText(h)}(뒤로 전 ${typed.hash}·${typed.state?.idx}·${p11NavText(hTyped)}), 입력한 초안 그대로=${keptC}, ${describeWrites(s)}`,
      ),
    )
  } finally {
    await context.close().catch(() => {})
  }
}

/**
 * 같은 탭 주소 열기(CDP Page.navigate typed, 같은 순번 중복·같은 순번 목록 중복이 쓴다). 새 항목이 끝 항목으로 쌓이고(CDP 항목 수
 * +1) 앱이 그 항목에 순번을 붙일 때까지 조건 대기한 뒤 그 항목의 history.state.idx를 돌려준다. 시간 안에 되지 않아도 그때 읽은 값을
 * 돌려준다(기록 모양 판정은 부르는 쪽의 전제가 한다)
 */
async function p11TypedOpen(page, cdp, origin, hash) {
  const prev = await p11History(cdp)
  await cdp.send('Page.navigate', { url: `${origin}/${hash}`, transitionType: 'typed' })
  await p11WaitHistory(page, cdp, (h) => h.entries.length === prev.entries.length + 1 && h.currentIndex === h.entries.length - 1)
  await p11Until(page, (w) => location.hash === w && Number.isInteger(history.state?.idx), hash)
  if (hash === '#/') await waitList(page)
  return (await readScreen(page)).state?.idx
}

/**
 * 같은 순번 중복(9차 검증 V2-NF1, V2 공격 h2를 이 스크립트 안에서 다시 만든 것): 같은 탭에서 지금 주소를 주소창으로 다시 열면(CDP
 * Page.navigate typed) 새 기록 항목이 지금 항목과 같은 history.state.idx로 쌓인다(점검표 R3-3). 그런 중복이 둘(신규 폼 하나·목록
 * 하나) 있는 기록에서 앞쪽 '#/new' 항목에 초안을 쓰고 기록 목록으로 끝 '#/new' 항목을 고르면, 앱이 순번 차(4)로 되돌린 이동이 중복
 * 때문에 원래 항목이 아닌 가운데 '#/new' 항목(순번 3)에 닿는다. fc7970f는 그곳을 받아들여 폼이 새로 마운트되며 초안과 이탈 확인이
 * 사라졌고, 8c1b5c6은 초안을 둔 채 그 항목에서 물었다(기록 위치가 원래 항목이 아니라 a에서 실패. 10차 실측). 맞는 앱은 막는 동안 확정 항목을 바꾸지 않고 다시 되돌려 원래 항목에서 묻는다. 단계: 전제(기록 모양) → 전제(앞쪽 항목에 초안) →
 * a 끝 항목 고름 → 원래 항목에서 물음·초안 그대로, a 머무르기. '나가기'의 도착 항목은 판정하지 않는다: 다시 막은 뒤의 '나가기'는
 * 가장 최근에 도착한 항목으로 가므로(10차 설계), 이 기록에서는 사용자가 고른 끝 항목이 아니라 되돌리기가 닿은 가운데 '#/new'(순번
 * 3)로 간다(10차 탐침 3회: '#/new' 순번 3·CDP 4/9·빈 폼, 앱의 history.go -4·-2·-4·-2·2). 고른 항목과
 * 주소·폼 모양은 같고 버리기로 한 초안만 사라진다
 */
async function p11DuplicateCase(id, origin) {
  const line = (text) => `[기록 이동] 같은 순번 중복 — 신규 폼: ${text}`
  const context = await openContext(origin, { songsRaw: LEGACY_SONGS_RAW })
  try {
    await context.addInitScript(P11_RACE_INIT)
    const page = await context.newPage()
    const cdp = await context.newCDPSession(page)
    await page.goto(`${origin}/`)
    await waitList(page)
    await page.evaluate(() => {
      window.__p11doc = 'P11-dup'
    })
    const idxs = [(await readScreen(page)).state?.idx]
    const typedOpen = async (hash) => idxs.push(await p11TypedOpen(page, cdp, origin, hash))
    const add = async () => {
      await openNewFromList(page)
      idxs.push((await readScreen(page)).state?.idx)
    }
    await add()
    await typedOpen('#/')
    await add()
    await typedOpen('#/new')
    await typedOpen('#/')
    await typedOpen('#/')
    await add()
    const built = await p11History(cdp)
    const sameDoc = await page.evaluate(() => window.__p11doc === 'P11-dup')
    const wantHashes = ['', '#/new', '#/', '#/new', '#/new', '#/', '#/', '#/new']
    const tail = built.entries.slice(-wantHashes.length)
    const premiseText = line(
      "전제: 목록 → '곡 추가' → 주소 '#/' → '곡 추가' → 같은 주소 '#/new' → 주소 '#/' → 같은 주소 '#/' → '곡 추가'(주소 열기는 같은 탭 CDP " +
        `Page.navigate typed) → 기록 끝 ${tail.length}항목 ${tail.map((e) => `'${e.hash}'`).join(' ')}(기대 ${wantHashes.map((x) => `'${x}'`).join(' ')}), ` +
        `단계별 history.state.idx ${fmt(idxs)}(기대 [0,1,2,3,3,4,4,5]: 같은 주소로 연 항목은 앞 항목과 같은 순번), 지금 ${p11NavText(built)}, 같은 문서 ${sameDoc}`,
    )
    if (
      !(
        sameDoc &&
        tail.length === wantHashes.length &&
        tail.every((e, i) => e.hash === wantHashes[i]) &&
        built.currentIndex === built.entries.length - 1 &&
        sameArray(idxs, [0, 1, 2, 3, 3, 4, 4, 5])
      )
    ) {
      blocked(id, `${premiseText} → 같은 순번이 겹친 기록을 만들지 못해 시험하지 못함(미검증)`)
      return
    }
    expectThat(id, true, premiseText)
    const first = tail[1]
    const last = tail[tail.length - 1]
    const firstIndex = built.entries.findIndex((e) => e.id === first.id)

    // 앞쪽 '#/new'(순번 1)를 고름(폼이 깨끗해 막지 않음) → 그 항목의 새 폼에 초안
    await cdp.send('Page.navigateToHistoryEntry', { entryId: first.id })
    const atFirst = await p11Until(
      page,
      () => location.hash === '#/new' && history.state?.idx === 1 && document.querySelector('form') !== null && document.querySelector('dialog[open]') === null,
    )
    const hFirst = atFirst ? await p11WaitHistoryIndex(page, cdp, firstIndex) : await p11History(cdp)
    await fillForm(page, { title: '같은 순번 중복 초안', lyrics: '중복 기록 가사\n  들여쓴 줄' })
    const armed = await p11Until(page, () => window.__p2.beforeUnload().listeners > 0)
    await resetCounters(page)
    await page.evaluate(() => window.__p11race.reset())
    const dirty = await readScreen(page)
    const before = await p11History(cdp)
    const draftText = line(
      `전제: 기록 목록에서 앞쪽 '#/new'(CDP ${firstIndex}·ID ${first.id})를 고름 → 도착 ${atFirst}(주소 ${dirty.hash}·history.state.idx ${dirty.state?.idx}·` +
        `${p11NavText(hFirst)}) → 초안 입력, beforeunload 리스너 ${armed ? '생김' : '5초 안에 생기지 않음'}`,
    )
    if (!(atFirst && armed && before.currentIndex === firstIndex && dirty.hash === '#/new' && dirty.state?.idx === 1)) {
      blocked(id, `${draftText} → 초안을 쓴 앞쪽 항목을 만들지 못해 시험하지 못함(미검증)`)
      return
    }
    expectThat(id, true, draftText)

    // a. 끝 '#/new'(순번 5)를 고름 → 원래 항목(순번 1)에서 이탈 확인·초안 그대로 → 머무르기
    await cdp.send('Page.navigateToHistoryEntry', { entryId: last.id })
    const askedArg = { name: T.leaveConfirm, hash: dirty.hash, idx: dirty.state.idx }
    const asked = await p11Until(page, p11AskedAt, askedArg)
    let s = await readScreen(page)
    let h = asked ? await p11WaitHistoryIndex(page, cdp, before.currentIndex) : await p11History(cdp)
    const goCalls = await page.evaluate(() => window.__p11race.goCalls.map((g) => g.delta))
    const kept = p11SameFields(formValues(s), formValues(dirty))
    expectThat(
      id,
      asked &&
        s.dialog?.role === 'alertdialog' &&
        sameArray(s.dialog.buttons, [T.stay, T.leave]) &&
        s.openDialogs === 1 &&
        s.showModal === 1 &&
        s.form &&
        kept &&
        h.currentIndex === before.currentIndex &&
        p11CurrentId(h) === first.id &&
        songTouches(s).length === 0,
      line(
        `a 기록 목록에서 끝 '#/new'(CDP ${built.entries.length - 1}·ID ${last.id}, 순번 5) 고름 → 이탈 확인이 원래 항목에서 열림: ${asked ? '확인' : '5초 안에 맞지 않음'}` +
          `(대화상자 ${s.openDialogs}개, showModal ${s.showModal}회), 주소 ${s.hash}·history.state.idx ${s.state?.idx}·${p11NavText(h)}(고르기 전 ${dirty.hash}·1·` +
          `${p11NavText(before)}), 폼 ${s.form}·초안 그대로=${kept}(칸 ${p11FieldsText(formValues(s))}), 앱의 history.go 호출 ${fmt(goCalls)}, ${describeWrites(s)}`,
      ),
    )
    await shot(page, 'P11-6-duplicate-dialog.png')
    if (!asked) {
      blocked(id, line('a 머무르기: 이탈 확인이 원래 항목에서 열리지 않아 시험하지 못함(미검증)'))
      return
    }
    await dialogButton(page, T.stay).click()
    await waitNoDialog(page)
    s = await readScreen(page)
    h = await p11WaitHistoryIndex(page, cdp, before.currentIndex)
    const armedStay = await p11Until(page, () => window.__p2.beforeUnload().listeners > 0)
    const keptStay = p11SameFields(formValues(s), formValues(dirty))
    expectThat(
      id,
      keptStay &&
        s.form &&
        s.hash === dirty.hash &&
        fmt(s.state) === fmt(dirty.state) &&
        h.currentIndex === before.currentIndex &&
        p11CurrentId(h) === first.id &&
        h.entries.length === before.entries.length &&
        armedStay &&
        s.openDialogs === 0 &&
        songTouches(s).length === 0,
      line(
        `a 머무르기 → 초안 그대로=${keptStay}, 주소 ${s.hash}·history.state ${fmt(s.state)}(고르기 전 ${fmt(dirty.state)}), ${p11NavText(h)}` +
          `(고르기 전 ${p11NavText(before)}), beforeunload 리스너 ${armedStay ? '있음' : '5초 안에 없음'}, 대화상자 ${s.openDialogs}개, ${describeWrites(s)}`,
      ),
    )
  } finally {
    await context.close().catch(() => {})
  }
}

/** 같은 순번 목록 중복 사례의 초안(가사에 줄바꿈·들여쓴 줄·빈 줄) */
const P11_LIST_DUP_DRAFT = { title: '같은 순번 목록 중복 초안', lyrics: '목록 중복 가사\n  들여쓴 줄\n\n빈 줄 뒤 줄' }
/**
 * 같은 순번 목록 중복(10차 보강, 9차 검증 V2-NF4 h4·점검표 R3-3. V2 공격 h4·h4b와 그 기록의 '나가기'를 이 스크립트 안에서 다시 만든
 * 것): 목록 '#/' → '곡 추가' → 같은 탭 주소 '#/'(A) → 같은 주소 '#/'(B)로, 순번이 같은(2) 목록 항목 A·B가 나란히 끝에 있는 기록을
 * 만든다. 기록 목록으로 '#/new'(순번 1)를 골라 초안을 쓴 뒤 뒤쪽 목록 항목 B를 고르면, 앱이 막고 순번 차(1)만큼 되돌린 이동이 원래
 * 폼 항목이 아니라 B와 해시·순번이 같은 A에 닿는다. 그 도착을 B 도착의 짝 이벤트로 버리는 앱은 되돌리기를 끝내지 못해, 대화상자와
 * 초안은 남지만 주소는 목록 '#/'(A)이고 '나가기'를 골라도 폼이 그대로 남는다(대조 실측은 머리말 P11). 맞는 앱은 A 도착도 막아 원래
 * 폼 항목에서 묻고, '나가기'로 목록에 간다. 단계: 전제(기록 모양) → 전제(앞쪽 '#/new'에 초안) → a B 고름 → 대화상자·초안 그대로,
 * a 주소 = 화면(원래 폼 항목) → b 머무르기 → b 뒤로 → 다시 물음 → 머무르기 → c 다시 B 고름 → 원래 항목에서 물음 → c 나가기 → 목록.
 * '나가기'가 닿는 목록 항목이 A인지 B인지는 판정하지 않고 출력에 CDP 위치·순번만 적는다(둘 다 주소 '#/'·순번 2인 목록 항목이다).
 * a에서 원래 항목으로 돌아오지 않아도 대화상자가 열렸으면 b·c를 이어 간다(c의 '나가기' 결과까지 남기려는 것이다)
 */
async function p11ListDuplicateCase(id, origin) {
  const line = (text) => `[기록 이동] 같은 순번 목록 중복 — 신규 폼: ${text}`
  const context = await openContext(origin, { songsRaw: LEGACY_SONGS_RAW })
  try {
    await context.addInitScript(P11_RACE_INIT)
    const page = await context.newPage()
    const cdp = await context.newCDPSession(page)
    await page.goto(`${origin}/#/`)
    await waitList(page)
    await page.evaluate(() => {
      window.__p11doc = 'P11-listdup'
    })
    const idxs = [(await readScreen(page)).state?.idx]
    await openNewFromList(page)
    idxs.push((await readScreen(page)).state?.idx)
    idxs.push(await p11TypedOpen(page, cdp, origin, '#/'))
    idxs.push(await p11TypedOpen(page, cdp, origin, '#/'))
    const built = await p11History(cdp)
    const sameDoc = await page.evaluate(() => window.__p11doc === 'P11-listdup')
    const wantHashes = ['#/', '#/new', '#/', '#/']
    const tail = built.entries.slice(-wantHashes.length)
    const [form, listA, listB] = tail.slice(1)
    const premiseText = line(
      "전제: 목록 '#/' → '곡 추가' → 같은 탭 주소 '#/'(A) → 같은 주소 '#/'(B)(주소 열기는 같은 탭 CDP Page.navigate typed) → 기록 끝 " +
        `${tail.length}항목 ${tail.map((e) => `'${e.hash}'(ID ${e.id})`).join(' ')}(기대 ${wantHashes.map((x) => `'${x}'`).join(' ')}), ` +
        `단계별 history.state.idx ${fmt(idxs)}(기대 [0,1,2,2]: 같은 주소로 다시 연 B는 A와 같은 순번), 지금 ${p11NavText(built)}, 같은 문서 ${sameDoc}`,
    )
    if (
      !(
        sameDoc &&
        tail.length === wantHashes.length &&
        tail.every((e, i) => e.hash === wantHashes[i]) &&
        listA.id !== listB.id &&
        built.currentIndex === built.entries.length - 1 &&
        sameArray(idxs, [0, 1, 2, 2])
      )
    ) {
      blocked(id, `${premiseText} → 순번이 같은 목록 항목 둘이 끝에 나란한 기록을 만들지 못해 시험하지 못함(미검증)`)
      return
    }
    expectThat(id, true, premiseText)
    const formIndex = built.entries.findIndex((e) => e.id === form.id)
    const aIndex = built.entries.findIndex((e) => e.id === listA.id)
    const bIndex = built.entries.findIndex((e) => e.id === listB.id)
    const placeOf = (h) => (h.currentIndex === aIndex ? 'A' : h.currentIndex === bIndex ? 'B' : h.currentIndex === formIndex ? '폼 항목' : 'A·B·폼 밖 항목')

    // 기록 목록에서 '#/new'(순번 1)를 고름(목록이라 막지 않음) → 그 항목의 새 폼에 초안
    await cdp.send('Page.navigateToHistoryEntry', { entryId: form.id })
    const atForm = await p11Until(
      page,
      () => location.hash === '#/new' && history.state?.idx === 1 && document.querySelector('form') !== null && document.querySelector('dialog[open]') === null,
    )
    const hForm = atForm ? await p11WaitHistoryIndex(page, cdp, formIndex) : await p11History(cdp)
    await fillForm(page, P11_LIST_DUP_DRAFT)
    const armed = await p11Until(page, () => window.__p2.beforeUnload().listeners > 0)
    await resetCounters(page)
    await page.evaluate(() => window.__p11race.reset())
    const dirty = await readScreen(page)
    const before = await p11History(cdp)
    const typedOk = p11SameFields(formValues(dirty), { ...P11_EMPTY_FIELDS, ...P11_LIST_DUP_DRAFT })
    const draftText = line(
      `전제: 기록 목록에서 '#/new'(CDP ${formIndex}·ID ${form.id})를 고름 → 도착 ${atForm}(주소 ${dirty.hash}·history.state.idx ${dirty.state?.idx}·` +
        `${p11NavText(hForm)}) → 초안 입력(가사에 줄바꿈·들여쓴 줄·빈 줄), 칸 값 = 입력값 ${typedOk}, beforeunload 리스너 ${armed ? '생김' : '5초 안에 생기지 않음'}`,
    )
    if (!(atForm && armed && typedOk && before.currentIndex === formIndex && p11CurrentId(before) === form.id && dirty.hash === '#/new' && dirty.state?.idx === 1)) {
      blocked(id, `${draftText} → 초안을 쓴 '#/new' 항목을 만들지 못해 시험하지 못함(미검증)`)
      return
    }
    expectThat(id, true, draftText)
    const askedArg = { name: T.leaveConfirm, hash: dirty.hash, idx: dirty.state.idx }
    const armedNow = () => p11Until(page, () => window.__p2.beforeUnload().listeners > 0)
    const goCallsNow = () => page.evaluate(() => window.__p11race.goCalls.map((g) => g.delta))

    // a. 뒤쪽 목록 항목 B를 고름 → 이탈 확인이 열리고 초안 그대로, 주소·순번·CDP 위치가 원래 폼 항목(주소와 화면이 같음)
    await cdp.send('Page.navigateToHistoryEntry', { entryId: listB.id })
    const askedA = await p11Until(page, p11AskedAt, askedArg)
    // 원래 항목으로 돌아오지 않았어도 대화상자는 열렸을 수 있어(되돌리기가 A에서 멈춘 앱) 대화상자만 따로 조건 대기한다
    const openA = askedA || (await p11Until(page, p11DialogOpen, T.leaveConfirm))
    const armedA = openA && (await armedNow())
    let s = await readScreen(page)
    // 원래 항목에서 묻지 않았으면 CDP 위치가 돌아올 일도 없으므로 기다리지 않고 한 번 읽는다
    let h = askedA ? await p11WaitHistoryIndex(page, cdp, formIndex) : await p11History(cdp)
    let unload = await page.evaluate(() => window.__p2.beforeUnload())
    const goA = await goCallsNow()
    const keptA = p11SameFields(formValues(s), formValues(dirty))
    expectThat(
      id,
      openA &&
        s.dialog?.role === 'alertdialog' &&
        sameArray(s.dialog.buttons, [T.stay, T.leave]) &&
        s.openDialogs === 1 &&
        s.showModal === 1 &&
        s.form &&
        keptA &&
        armedA &&
        songTouches(s).length === 0,
      line(
        `a 기록 목록에서 뒤쪽 목록 항목 B(CDP ${bIndex}·ID ${listB.id}, 순번 ${idxs[3]}) 고름 → 이탈 확인 ${openA ? '열림' : '5초 안에 열리지 않음'}(대화상자 ${s.openDialogs}개, ` +
          `showModal ${s.showModal}회, 버튼 ${fmt(s.dialog?.buttons ?? null)}), 폼 ${s.form}·초안 그대로=${keptA}(칸 ${p11FieldsText(formValues(s))}), ` +
          `beforeunload 리스너 ${unload.listeners}개, ${describeWrites(s)}`,
      ),
    )
    expectThat(
      id,
      askedA &&
        s.form &&
        s.hash === dirty.hash &&
        fmt(s.state) === fmt(dirty.state) &&
        h.currentIndex === formIndex &&
        p11CurrentId(h) === form.id &&
        h.entries.length === before.entries.length,
      line(
        `a 주소 = 화면(원래 폼 항목): ${askedA ? '확인' : '5초 안에 원래 항목으로 돌아오지 않음'}, 주소 ${s.hash}·history.state ${fmt(s.state)}·${p11NavText(h)}` +
          `(${placeOf(h)}. 고르기 전 ${dirty.hash}·${fmt(dirty.state)}·${p11NavText(before)}, A는 CDP ${aIndex}·B는 CDP ${bIndex}), 화면 ${s.form ? '폼(초안)' : describeScreen(s)}, ` +
          `앱의 history.go 호출 ${fmt(goA)}`,
      ),
    )
    await shot(page, 'P11-7-list-duplicate-dialog.png')
    if (!openA) {
      blocked(id, line('a 뒤 단계(b·c): 이탈 확인이 열리지 않아 시험하지 못함(미검증)'))
      return
    }

    // b. 머무르기 → 초안·주소·기록 위치 그대로. 이어서 브라우저 뒤로 한 번 → 원래 항목에서 다시 물음 → 머무르기
    await dialogButton(page, T.stay).click()
    await waitNoDialog(page)
    s = await readScreen(page)
    h = askedA ? await p11WaitHistoryIndex(page, cdp, formIndex) : await p11History(cdp)
    const armedB = await armedNow()
    unload = await page.evaluate(() => window.__p2.beforeUnload())
    const keptB = p11SameFields(formValues(s), formValues(dirty))
    expectThat(
      id,
      keptB &&
        s.form &&
        s.hash === dirty.hash &&
        fmt(s.state) === fmt(dirty.state) &&
        s.length === dirty.length &&
        h.currentIndex === formIndex &&
        p11CurrentId(h) === form.id &&
        h.entries.length === before.entries.length &&
        armedB &&
        s.openDialogs === 0 &&
        songTouches(s).length === 0,
      line(
        `b 머무르기 → 초안 그대로=${keptB}, 주소 ${s.hash}·history.state ${fmt(s.state)}(고르기 전 ${dirty.hash}·${fmt(dirty.state)}), history.length ` +
          `${dirty.length} → ${s.length}, ${p11NavText(h)}(${placeOf(h)}. 고르기 전 ${p11NavText(before)}), beforeunload 리스너 ${unload.listeners}개, ` +
          `대화상자 ${s.openDialogs}개, ${describeWrites(s)}`,
      ),
    )
    await browserBack(page)
    const askedBack = await p11Until(page, p11AskedAt, askedArg)
    const sBack = await readScreen(page)
    const hBack = askedBack ? await p11WaitHistoryIndex(page, cdp, formIndex) : await p11History(cdp)
    const keptBack = p11SameFields(formValues(sBack), formValues(dirty))
    if (askedBack) {
      await dialogButton(page, T.stay).click()
      await waitNoDialog(page)
    }
    s = await readScreen(page)
    h = askedBack ? await p11WaitHistoryIndex(page, cdp, formIndex) : await p11History(cdp)
    const keptB2 = p11SameFields(formValues(s), formValues(dirty))
    expectThat(
      id,
      askedBack &&
        sBack.openDialogs === 1 &&
        sBack.showModal === 2 &&
        keptBack &&
        hBack.currentIndex === formIndex &&
        keptB2 &&
        s.form &&
        s.hash === dirty.hash &&
        fmt(s.state) === fmt(dirty.state) &&
        h.currentIndex === formIndex &&
        p11CurrentId(h) === form.id &&
        s.openDialogs === 0 &&
        songTouches(s).length === 0,
      line(
        `b 머무르기 뒤 뒤로(page.goBack) → ${askedBack ? '원래 항목에서 다시 물음' : '5초 안에 원래 항목에서 묻지 않음'}(대화상자 ${sBack.openDialogs}개, ` +
          `showModal 누적 ${sBack.showModal}회, 주소 ${sBack.hash}·history.state.idx ${sBack.state?.idx}·${p11NavText(hBack)}, 초안 그대로=${keptBack}) → ` +
          `${askedBack ? '머무르기' : '누를 대화상자 없음'} → 초안 그대로=${keptB2}, 주소 ${s.hash}·history.state ${fmt(s.state)}·${p11NavText(h)}(${placeOf(h)}), ` +
          `대화상자 ${s.openDialogs}개, ${describeWrites(s)}`,
      ),
    )

    // c. 다시 B를 고름 → 원래 항목에서 물음 → 나가기 → 목록. 닿은 목록 항목(A·B)은 판정하지 않고 CDP 위치·순번만 적는다
    if (s.openDialogs !== 0 || !s.form) {
      blocked(id, line(`c 다시 B 고름 → 나가기: 앞 단계 뒤 ${s.openDialogs !== 0 ? '대화상자가 열린 채라' : '폼이 없어'} 시험하지 못함(미검증)`))
      return
    }
    const shownBefore = s.showModal
    await page.evaluate(() => window.__p11race.reset())
    await cdp.send('Page.navigateToHistoryEntry', { entryId: listB.id })
    const askedC = await p11Until(page, p11AskedAt, askedArg)
    const openC = askedC || (await p11Until(page, p11DialogOpen, T.leaveConfirm))
    const sAsk = await readScreen(page)
    const hAsk = askedC ? await p11WaitHistoryIndex(page, cdp, formIndex) : await p11History(cdp)
    const goAsk = await goCallsNow()
    const keptC = p11SameFields(formValues(sAsk), formValues(dirty))
    expectThat(
      id,
      askedC &&
        sAsk.openDialogs === 1 &&
        sAsk.showModal === shownBefore + 1 &&
        sAsk.form &&
        keptC &&
        hAsk.currentIndex === formIndex &&
        p11CurrentId(hAsk) === form.id &&
        songTouches(sAsk).length === 0,
      line(
        `c 다시 B 고름 → ${askedC ? '원래 항목에서 다시 물음' : openC ? '대화상자는 열렸으나 5초 안에 원래 항목으로 돌아오지 않음' : '5초 안에 묻지 않음'}` +
          `(대화상자 ${sAsk.openDialogs}개, showModal 누적 ${sAsk.showModal}회), 주소 ${sAsk.hash}·history.state.idx ${sAsk.state?.idx}·${p11NavText(hAsk)}` +
          `(${placeOf(hAsk)}), 초안 그대로=${keptC}, 앱의 history.go 호출 ${fmt(goAsk)}, ${describeWrites(sAsk)}`,
      ),
    )
    if (!openC) {
      blocked(id, line('c 나가기 → 목록: 이탈 확인이 열리지 않아 시험하지 못함(미검증)'))
      return
    }
    await dialogButton(page, T.leave).click()
    // 맞는 앱은 목록으로 간다. 나가기가 반응하지 않는 앱은 폼이 남아 시간이 다 되어 X가 된다
    const left = await p11Until(
      page,
      () =>
        document.querySelector('dialog[open]') === null &&
        document.querySelector('form') === null &&
        location.hash === '#/' &&
        document.querySelector('a[data-song-id]') !== null,
    )
    h = left ? await p11WaitHistory(page, cdp, (x) => x.entries[x.currentIndex]?.hash === '#/') : await p11History(cdp)
    s = await readScreen(page)
    const goLeave = await goCallsNow()
    expectThat(
      id,
      left && leaveDestinationOk(s, 'new', null) && s.hash === '#/' && s.openDialogs === 0 && songTouches(s).length === 0 && s.raw === dirty.raw,
      line(
        `c 나가기 → ${left ? '목록 도착' : '5초 안에 목록에 닿지 않음'}: ${describeDestination(s)}, 대화상자 ${s.openDialogs}개, CDP 위치 ${p11NavText(h)}·` +
          `history.state.idx ${s.state?.idx}(${placeOf(h)}. A·B 어느 쪽인지는 판정하지 않음), 앱의 history.go 호출(다시 고른 뒤 누적) ${fmt(goLeave)}, ` +
          `저장 원문 그대로=${s.raw === dirty.raw}, ${describeWrites(s)}`,
      ),
    )
    await shot(page, 'P11-8-list-duplicate-leave.png')
  } finally {
    await context.close().catch(() => {})
  }
}

/**
 * 사례별·단계별 OK 줄 기대 개수(V3-N8). 단계 이름은 사례 머리 뒤 첫 낱말(전제·a·b·c)이고, 회귀 사례는 단계 없이 '회귀' 하나로 센다.
 * 사례가 실패(X)·미검증 줄 없이 끝났는데 OK 줄 수가 이 표와 다르면 판정 줄이 빠졌거나(단계를 건너뜀) 표가 낡은 것이므로 통과로 보지
 * 않고 미검증으로 남긴다(9차 검증 V3의 변이 S06: 같은 주소 사례의 c 단계를 빼도 OK 19줄로 '통과'였다)
 */
const P11_STAGE_OKS = {
  same: { new: { 전제: 1, a: 2, b: 2, c: 3 }, edit: { 전제: 2, a: 2, b: 2, c: 3 } },
  regress: { 회귀: 2 },
  busy: { new: { 전제: 3, a: 2, b: 2, c: 1 }, edit: { 전제: 3, a: 2, b: 2, c: 1 }, diff: { 전제: 3, a: 2, b: 1 } },
  duplicate: { 전제: 2, a: 2 },
  listDuplicate: { 전제: 2, a: 2, b: 2, c: 2 },
}
const p11CountsText = (counts) =>
  Object.entries(counts)
    .map(([k, v]) => `${k}${v}`)
    .join('·') || '없음'
/**
 * 사례 하나를 guard로 실행하고 그 사례가 남긴 OK 줄을 단계별로 세어 기대(expected)와 견준다. prefix는 그 사례 검사 줄의 머리
 * (단계 이름 바로 앞까지). 비교 결과를 돌려준다(scenarioP11이 끝에 한 줄로 모아 적는다)
 */
async function p11Run(id, tag, prefix, expected, fn) {
  const parts = checks.get(id).parts
  const from = parts.length
  await guard(id, p11Tagged(tag, fn), '기록 이동')
  const mine = parts.slice(from)
  const counts = {}
  for (const part of mine) {
    if (part.ok !== true) continue
    const rest = part.text.startsWith(prefix) ? part.text.slice(prefix.length) : null
    const stage = rest === null ? '?' : (/^(전제|[a-z])(?=[\s:])/.exec(rest)?.[1] ?? '회귀')
    counts[stage] = (counts[stage] ?? 0) + 1
  }
  const stopped = mine.some((part) => part.ok === false || part.ok === 'blocked')
  const same = [...new Set([...Object.keys(expected), ...Object.keys(counts)])].every((k) => (counts[k] ?? 0) === (expected[k] ?? 0))
  if (!stopped && !same) {
    blocked(
      id,
      `[기록 이동] 단계별 OK 개수: ${tag} ${p11CountsText(counts)}가 기대 ${p11CountsText(expected)}와 다름 → 판정 줄이 빠졌거나 기대 표가 낡아 ` +
        '통과로 보지 않음(미검증)',
    )
  }
  return { tag, counts, expected, stopped, same }
}

async function scenarioP11(origin) {
  const id = 'P11'
  // 번호·가수가 모두 있고 가사가 LF뿐인 곡(textarea가 줄바꿈을 바꾸지 않아 칸 값과 저장값을 그대로 비교할 수 있다)
  const target = LEGACY_SONGS[0]
  const runs = []
  for (const mode of ['new', 'edit']) {
    monitor.phase = `P11-${mode}`
    const tag = mode === 'new' ? '신규 폼' : '수정 폼'
    runs.push(await p11Run(id, tag, `[기록 이동] ${tag} `, P11_STAGE_OKS.same[mode], () => p11SameAddressCase(id, origin, mode, target)))
  }
  for (const mode of ['new', 'edit']) {
    monitor.phase = `P11-regress-back-${mode}`
    const tag = `회귀 ${mode === 'new' ? '신규' : '수정'} 폼 일반 뒤로가기`
    const prefix = `[기록 이동] 회귀 ${mode === 'new' ? '신규 폼' : '수정 폼'} `
    runs.push(await p11Run(id, tag, prefix, P11_STAGE_OKS.regress, () => p11RegressBack(id, origin, mode, target)))
  }
  monitor.phase = 'P11-regress-edit-save'
  runs.push(await p11Run(id, '회귀 수정 저장', '[기록 이동] 회귀 ', P11_STAGE_OKS.regress, () => p11RegressEditSave(id, origin, target)))
  monitor.phase = 'P11-regress-new-save'
  runs.push(await p11Run(id, '회귀 신규 저장', '[기록 이동] 회귀 ', P11_STAGE_OKS.regress, () => p11RegressNewSave(id, origin)))
  for (const mode of ['new', 'edit', 'diff']) {
    monitor.phase = `P11-busy-${mode}`
    const caseName = { new: '신규 같은 주소', edit: '수정 같은 곡', diff: '뷰어→수정 다른 주소' }[mode]
    runs.push(
      await p11Run(id, `바쁜 두 번 뒤로 ${caseName}`, `[기록 이동] 바쁜 두 번 뒤로 — ${caseName}: `, P11_STAGE_OKS.busy[mode], () =>
        p11BusyCase(id, origin, mode, target),
      ),
    )
  }
  monitor.phase = 'P11-duplicate'
  runs.push(await p11Run(id, '같은 순번 중복 신규 폼', '[기록 이동] 같은 순번 중복 — 신규 폼: ', P11_STAGE_OKS.duplicate, () => p11DuplicateCase(id, origin)))
  monitor.phase = 'P11-list-duplicate'
  runs.push(
    await p11Run(id, '같은 순번 목록 중복 신규 폼', '[기록 이동] 같은 순번 목록 중복 — 신규 폼: ', P11_STAGE_OKS.listDuplicate, () =>
      p11ListDuplicateCase(id, origin),
    ),
  )
  const compared = runs.filter((r) => !r.stopped)
  const skipped = runs.filter((r) => r.stopped)
  info(
    id,
    `[기록 이동] 단계별 OK 개수(V3-N8, 기대 표 P11_STAGE_OKS): ` +
      `${compared.map((r) => `${r.tag} ${p11CountsText(r.counts)} ${r.same ? '= 기대' : `≠ 기대 ${p11CountsText(r.expected)}`}`).join(', ') || '비교한 사례 없음'}` +
      `${skipped.length ? `; 실패·미검증 줄이 있어 견주지 않음: ${skipped.map((r) => r.tag).join(', ')}` : ''}; OK 줄 합계 ${runs.reduce((n, r) => n + Object.values(r.counts).reduce((a, b) => a + b, 0), 0)}`,
  )
}

// ───────────────────────── 실행 ─────────────────────────

function printSummary() {
  console.log('\n══════════ Phase 2 브라우저 검증 결과 ══════════')
  if (interrupted) console.log(`\n※ ${interrupted} 신호로 중단됨: 신호를 받을 때 진행 중이던 항목과 그 뒤의 항목·집계(N)는 미검증으로 기록했다`)
  for (const check of checks.values()) {
    console.log(`\n[${statusOf(check)}] ${check.id}. ${check.name}`)
    for (const part of check.parts) {
      const mark = part.ok === true ? 'OK' : part.ok === false ? 'X ' : part.ok === 'blocked' ? '--' : '··'
      console.log(`   [${mark}] ${part.text}`)
    }
    if (check.parts.length === 0) console.log('   (실행되지 않음)')
  }
  console.log(`\n스크린샷 ${screenshots.length}개: ${SHOTS_DIR}`)
  for (const file of screenshots) console.log(`  ${file}`)
}

/**
 * 미검증을 예상한 것(까닭이 붙은 줄)과 예상 밖의 것으로 나눈다. 판정 줄이 하나도 없는 항목도 확인하지 못한 것이라 예상 밖으로 센다
 * @returns {{ expected: Map<string, string[]>, unexpected: { id: string, text: string }[] }} expected: 까닭 → 항목 id들(줄마다 하나)
 */
function blockedTally() {
  const expected = new Map()
  const unexpected = []
  for (const check of checks.values()) {
    if (check.parts.length === 0) unexpected.push({ id: check.id, text: '(실행되지 않음)' })
    for (const part of check.parts) {
      if (part.ok !== 'blocked') continue
      if (part.expected) expected.set(part.expected, [...(expected.get(part.expected) ?? []), check.id])
      else unexpected.push({ id: check.id, text: part.text })
    }
  }
  return { expected, unexpected }
}

/** 요약 끝의 미검증 집계. 예상 밖 미검증은 결과가 맞아도 시험하지 못한 점검이라 한 줄씩 보여 확인을 요구한다(X2-N3) */
function printBlockedTally(log = console.log) {
  const { expected, unexpected } = blockedTally()
  const count = [...expected.values()].reduce((n, ids) => n + ids.length, 0)
  const detail = [...expected].map(([why, ids]) => `${why}(${ids.join(', ')}) ${ids.length}건`).join(', ')
  log(`\n예상한 미검증: ${count}건${count > 0 ? `(${detail})` : ''}`)
  log(`예상 밖 미검증: ${unexpected.length}건${unexpected.length > 0 ? ' — 전제가 맞지 않음·측정 어긋남·중단 등으로 시험하지 못한 점검(실패로 세지 않지만 따로 확인해야 함)' : ''}`)
  for (const u of unexpected) log(`   [--] ${u.id}: ${u.text}`)
}

function tallyMonitor() {
  const external = monitor.requests.filter((r) => isExternal(r.url))
  expectThat(
    'N',
    monitor.requests.length > 0 && external.length === 0,
    `요청 ${monitor.requests.length}건(서비스 워커가 보낸 요청 ${monitor.requests.filter((r) => r.fromServiceWorker).length}건 포함) 중 외부 origin ${external.length}건` +
      `${external.length ? `: ${external.slice(0, 5).map((r) => r.url).join(', ')}` : ''}`,
  )
  // 오프라인 확인용 probe가 남긴 메시지는 의도한 것이라 집계하지 않는다
  const probe = (e) => e.phase === 'P09-probe'
  // 의도한 주입 구간: 쓰기·읽기 실패 스위치가 켜진 동안(P06·P07 등)과 손상 원문을 다루는 P07
  const injected = (e) => e.injecting || e.phase.startsWith('P07')
  const consoleErrors = monitor.console.filter((e) => e.type === 'error' && !probe(e) && !injected(e))
  const injectedConsole = monitor.console.filter((e) => e.type === 'error' && !probe(e) && injected(e))
  // 잡히지 않은 예외는 주입 구간이라도 실패로 센다(앱은 쓰기 예외·손상을 화면 안내로 바꿔야 한다)
  const pageErrors = monitor.pageErrors.filter((e) => !probe(e))
  const errors = [
    ...consoleErrors.map((e) => `[${e.phase}] console: ${e.text}`),
    ...pageErrors.map((e) => `[${e.phase}${injected(e) ? ', 주입 구간' : ''}] pageerror: ${e.text}`),
  ]
  expectThat(
    'N',
    errors.length === 0,
    `콘솔 에러 ${consoleErrors.length}건(주입 구간 제외), 페이지 예외(잡히지 않은 예외) ${pageErrors.length}건(주입 구간 포함)` +
      `${errors.length ? `: ${errors.slice(0, 5).join(' | ')}` : ''}`,
  )
  info(
    'N',
    `의도한 주입 구간(쓰기·읽기 실패 스위치·손상 원문)의 콘솔 에러 ${injectedConsole.length}건(집계 제외)` +
      `${injectedConsole.length ? `: ${injectedConsole.slice(0, 3).map((e) => `[${e.phase}] ${e.text}`).join(' | ')}` : ''}`,
  )
  const appDialogs = monitor.dialogs.filter((d) => d.type !== 'beforeunload')
  const unloads = monitor.dialogs.filter((d) => d.type === 'beforeunload')
  const unloadPhases = {}
  for (const d of unloads) unloadPhases[d.phase] = (unloadPhases[d.phase] ?? 0) + 1
  expectThat(
    'N',
    appDialogs.length === 0,
    `브라우저 대화상자: alert·confirm·prompt ${appDialogs.length}건${appDialogs.length ? `(${appDialogs.slice(0, 3).map((d) => `[${d.phase}] ${d.type} ${short(d.message, 30)}`).join(', ')})` : ''}, ` +
      `beforeunload ${unloads.length}건(단계별 ${fmt(unloadPhases)}: 변경 중인 폼에서 새로고침·문서 이동을 했을 때의 브라우저 기본 확인)`,
  )
  const warnings = monitor.console.filter((e) => e.type === 'warning' && !probe(e))
  info('N', `콘솔 경고 ${warnings.length}건${warnings.length ? `: ${warnings.slice(0, 3).map((e) => e.text).join(' | ')}` : ''}, 오프라인 probe 메시지 ${monitor.console.filter(probe).length}건(집계 제외)`)
}

/**
 * 결과 JSON을 쓴다(E2E_RESULTS_JSON을 줬을 때). 동기 함수라 exit 처리기(강제 종료 경로)에서도 부를 수 있다.
 * interrupted: 받은 중단 신호 이름, 끝까지 실행했으면 false. unexpectedBlocked: 예상 밖 미검증 목록({ id, text }).
 * 예상한 미검증 줄(parts)에는 expected(까닭)가 붙는다
 */
function writeResults() {
  resultsWritten = true
  if (!RESULTS_JSON) return
  const json = {
    startedAt: (startedAt ?? new Date()).toISOString(),
    finishedAt: new Date().toISOString(),
    root: ROOT,
    only: ONLY,
    interrupted: interrupted ?? false,
    checks: [...checks.values()].map((c) => ({ id: c.id, name: c.name, status: statusOf(c), parts: c.parts })),
    unexpectedBlocked: blockedTally().unexpected,
    screenshots,
  }
  mkdirSync(path.dirname(RESULTS_JSON), { recursive: true })
  writeFileSync(RESULTS_JSON, `${JSON.stringify(json, null, 2)}\n`)
  console.log(`결과 JSON: ${RESULTS_JSON}`)
}

async function main() {
  startedAt = new Date()
  const unknown = (ONLY ?? []).filter((x) => !ALL_SCENARIOS.includes(x))
  if (unknown.length > 0) {
    console.error(`알 수 없는 항목: ${unknown.join(', ')} (가능: ${ALL_SCENARIOS.join(', ')})`)
    process.exitCode = 2
    return
  }
  // 이전 실행의 결과 JSON을 먼저 지운다. 이번 실행이 중간에 끝나도 지난 결과를 이번 결과로 읽는 일이 없게 한다
  if (RESULTS_JSON) rmSync(RESULTS_JSON, { force: true })
  const run = (name) => ONLY === null || ONLY.includes(name)
  mkdirSync(SHOTS_DIR, { recursive: true })
  // 이전 실행의 스크린샷(이 스크립트가 만든 이름 형식)만 지운다
  for (const name of readdirSync(SHOTS_DIR)) {
    if (/^P\d{2}-\d+-[\w-]+\.png$/.test(name)) rmSync(path.join(SHOTS_DIR, name))
  }
  console.log(`노래방 가사 PWA Phase 2 브라우저 검증 — 저장소 ${ROOT}`)
  console.log(`스크린샷 ${SHOTS_DIR}${ONLY ? `, 실행 항목 ${ONLY.join(', ')}` : ''}`)

  let playwright
  try {
    playwright = loadPlaywright()
  } catch (err) {
    console.error(err.message)
    process.exitCode = 1
    return
  }
  TMP_ROOT = mkdtempSync(path.join(os.tmpdir(), 'karaoke-verify-phase2-'))

  try {
    console.log('\n▶ 운영 빌드(임시 디렉터리)·정적 서버')
    const distDir = path.join(TMP_ROOT, 'dist')
    let mainServer = null
    await guard('B', async () => {
      const built = await withTempDirInside(path.join(TMP_ROOT, 'build-tmp'), () => buildApp(distDir))
      expectThat(
        'B',
        built.files.includes('index.html') && built.files.includes('sw.js') && built.precacheEntries > 0,
        `Vite JS API 빌드 ${secs(built.ms)} → ${distDir}: 파일 ${built.files.length}개, precache 항목 ${built.precacheEntries}개, assets JS ${fmt(built.js)}`,
      )
      // 빌드는 도중에 멈출 수 없어, 빌드 중에 받은 중단 신호는 빌드가 끝난 뒤 여기서 확인한다(서버를 띄우지 않는다)
      if (interrupted) {
        blocked('B', `중단(${interrupted})으로 정적 서버를 띄우지 않음(미검증)`)
        return
      }
      mainServer = await startStaticServer('main', distDir)
      monitor.origins.add(mainServer.origin)
      expectThat('B', await isPortOpen(mainServer.port), `정적 서버 ${mainServer.origin}(Node http, 제공 루트 = 임시 빌드)`)
    })
    if (!mainServer) {
      const reason = interrupted ? `중단(${interrupted})으로 빌드·서버를 준비하지 못해 실행하지 않음(미검증)` : '빌드·서버가 준비되지 않아 실행하지 못함'
      for (const name of [...ALL_SCENARIOS, 'N']) blocked(name, reason)
    } else {
      if (!interrupted) {
        browser = await playwright.chromium.launch({ handleSIGINT: false, handleSIGTERM: false, handleSIGHUP: false })
        // 띄우는 사이에 받은 중단 신호는 아직 없던 브라우저를 닫지 못했으므로 여기서 닫는다
        if (interrupted) await browser.close().catch(() => {})
        else info('B', `헤드리스 Chromium ${browser.version()}, 컨텍스트마다 390x844 모바일·터치·deviceScaleFactor 1(P08 일부는 320x568·390x400)`)
      }
      const scenarios = {
        P01: () => scenarioP01(mainServer.origin),
        P02: () => scenarioP02(mainServer.origin),
        P03: () => scenarioP03(mainServer.origin),
        P04: () => scenarioP04(mainServer.origin),
        P05: () => scenarioP05(mainServer.origin),
        P06: () => scenarioP06(mainServer.origin),
        P07: () => scenarioP07(mainServer.origin),
        P08: () => scenarioP08(mainServer.origin),
        P09: async () => {
          // 오프라인 교차 확인용으로 따로 띄웠다가 중간에 끄는 서버(같은 빌드)
          const offlineServer = await startStaticServer('offline', distDir)
          monitor.origins.add(offlineServer.origin)
          await scenarioP09(offlineServer)
        },
        P10: () => scenarioP10(mainServer.origin),
        P11: () => scenarioP11(mainServer.origin),
      }
      for (const name of ALL_SCENARIOS) {
        if (!run(name)) {
          blocked(name, `--only 옵션으로 건너뜀`, EXPECTED_ONLY)
          continue
        }
        if (interrupted) {
          blocked(name, `중단(${interrupted})으로 실행하지 않음(미검증)`)
          continue
        }
        console.log(`\n▶ ${name}. ${checks.get(name).name}`)
        const started = Date.now()
        currentScenario = name
        await guard(name, scenarios[name])
        currentScenario = null
        // 실행 중에 중단 신호를 받은 항목은 남은 단계를 확인하지 못했으므로, 그 전까지의 판정이 모두 통과여도 미검증으로 남긴다
        if (interrupted) blocked(name, `실행 중 중단(${interrupted}) 신호를 받아 끝까지 확인하지 못함(미검증)`)
        info(name, `소요 ${secs(Date.now() - started)}`)
      }
      console.log('\n▶ 집계')
      if (interrupted) {
        blocked(
          'N',
          `중단(${interrupted})으로 모든 단계를 마치지 못해 집계하지 않음(미검증). 중단 전까지 요청 ${monitor.requests.length}건, ` +
            `콘솔 에러 ${monitor.console.filter((e) => e.type === 'error').length}건, 페이지 예외 ${monitor.pageErrors.length}건`,
        )
      } else {
        tallyMonitor()
      }
    }

    blocked('R', '이 환경에는 Android·iOS 실기기와 홈 화면 설치본이 없어 미검증(QA 판정표 4절의 최종 배포 전 이월 항목)', EXPECTED_DEVICE)
    info(
      'R',
      '재현 절차: HTTPS 배포본을 홈 화면에 설치 → 기존 곡 1개를 둔 상태에서 ① 새 곡 저장 직후 홈 화면 전환 → 복귀 ② 정상 종료 → 재실행 ' +
        '③ 앱 전환기에서 종료 → 재실행(가능하면 OS 강제 중지도 따로) 각각에서 기존 곡·신규 곡·수정 내용 보존을 기록한다. ' +
        '기기·OS·브라우저 버전, 탭/설치본, 종료 방식·경과 시간을 함께 적는다.',
    )
  } finally {
    for (const context of [...openContexts]) await context.close().catch(() => {})
    if (browser) await browser.close().catch(() => {})
    const stops = await Promise.all(servers.map(async (s) => ({ s, r: await s.stop() })))
    for (const { s, r } of stops) expectThat('C', !r.portOpen, `${s.label} 서버(${s.origin}) 종료: 포트 열림=${r.portOpen}`)
    expectThat('C', openContexts.size === 0 && (browser === null || !browser.isConnected()), `열린 브라우저 컨텍스트 ${openContexts.size}개, 브라우저 연결=${browser?.isConnected() ?? false}`)
    removeTempSync()
    expectThat('C', TMP_ROOT !== null && !existsSync(TMP_ROOT), `임시 디렉터리 삭제: ${TMP_ROOT} 남음=${TMP_ROOT !== null && existsSync(TMP_ROOT)}`)
  }

  printSummary()
  const failed = [...checks.values()].filter((c) => statusOf(c) === '실패')
  writeResults()
  printBlockedTally()
  const failedText = `실패 ${failed.length}개 (${failed.map((c) => c.id).join(', ')})`
  if (interrupted) {
    console.log(`\n결과: 중단(${interrupted}) — ${failed.length > 0 ? `${failedText}, ` : ''}진행 중이던 항목과 남은 항목은 미검증`)
  } else {
    console.log(failed.length === 0 ? '\n결과: 실패 항목 없음' : `\n결과: ${failedText}`)
  }
  // 종료 코드: 중단 130 > 실패 1 > 0
  process.exitCode = interrupted ? 130 : failed.length === 0 ? 0 : 1
}

main()
  .catch((err) => {
    console.error(`검증 스크립트 오류: ${err?.stack ?? err}`)
    process.exitCode = interrupted ? 130 : 1
  })
  .finally(() => {
    // 빌드 도구가 남긴 핸들 때문에 프로세스가 끝나지 않는 경우를 막는다(정상이면 이 타이머 전에 끝난다)
    setTimeout(() => process.exit(process.exitCode ?? 0), 2000).unref()
  })
