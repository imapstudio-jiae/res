# /survey/ — 12월 하우스 콘서트 만족도 및 의견 조사

카톡으로 링크를 받은 사람만 들어오는 **임시 설문 페이지**입니다. 공개 메뉴(홈·공지사항)에는 링크를 걸지 않았고,
`<meta name="robots" content="noindex, nofollow">` 로 검색에 잡히지 않게 막아 두었습니다.

주소: `https://imap.jistage.kr/survey/` (배포 후)

## 파일

| 파일 | 하는 일 |
| --- | --- |
| `index.html` | 설문 화면. 1번(자리)을 고르면 질문이 수강생용/초대 손님용으로 갈라집니다. |
| `survey.css` | 설문 전용 스타일. 색·폰트·버튼은 `notice.css`의 토큰을 그대로 씁니다. |
| `survey.js` | 선택·검사·전송. 아래 저장 방식과 안전장치가 들어 있습니다. |

## 응답 저장 방식

새 테이블을 만들지 않고, 방문자 카운터(`visitor-counter.js`)·크리스마스 파티 RSVP(`notice-rsvp.js`)와
**같은 Supabase `studio_schedule` 테이블**을 이름 공간(key 앞자리)만 나눠 함께 씁니다.

- key : `survey.house2026-12.v1.<시각36진수><난수>` (응답 1건 = 1행, 덮어쓰지 않음)
- data :

  ```json
  {
    "v": 2,
    "form": "house-concert-2026-12",
    "track": "student | guest",
    "role": "student | guest",
    "rating": 1,
    "q3": "무대 준비/인상 깊었던 무대",
    "q4": "옆 홀 소리·자리 배치",
    "q5": "무대에 서며 느낀 점/진행 시간·순서지",
    "q6": "다음 음악회에서 하고 싶은 곡·다시 오고 싶은 마음",
    "name": "성함(없으면 빈 값)",
    "t": "2026-12-15T11:00:00.000Z",
    "src": "카톡 링크에 ?src=kakao 처럼 붙이면 함께 저장됩니다"
  }
  ```

`q3`~`q6`은 화면에 보이는 3·4·5·6번 답을 그대로 담습니다. `track` 값으로 어느 쪽 설문인지 구분합니다.

## 안전장치

- **운영 도메인에서만 전송**: `imap.jistage.kr`(www 포함)에서 열렸을 때만 Supabase로 보냅니다.
  로컬·미리보기에서는 보내는 시늉만 하고 아무 곳에도 저장하지 않으며, 화면 위에 「미리보기」 띠가 뜹니다.
- **실패분 재전송**: 전송이 실패하면 이 기기에 최대 5건을 담아 두었다가 다음에 페이지를 열 때 한 번 더 보냅니다.
- **GA4**: 운영 도메인에서만 불러옵니다. 설문을 마치면 `survey_submit` 이벤트(track·rating)를 남깁니다.
- **개인 휴대폰 번호 없음**: 문의는 홈페이지(`/`)로 연결합니다.

## 응답 보는 법

1. Supabase → `studio_schedule` 테이블에서 `key like 'survey.house2026-12.v1.%'` 로 걸러 봅니다.
2. 또는 아래처럼 한 번에 받아 볼 수 있습니다(운영 키는 저장소에 이미 들어 있는 publishable 키).

   ```bash
   curl -s "https://kntrffydktjflvgttnlt.supabase.co/rest/v1/studio_schedule?key=like.survey.house2026-12.v1.*&select=key,data,updated_at&order=updated_at.asc" \
     -H "apikey: sb_publishable_WBNiCS21h_NTVBLOnKNJiw_o0R8BPc3" \
     -H "Authorization: Bearer sb_publishable_WBNiCS21h_NTVBLOnKNJiw_o0R8BPc3"
   ```

나중에 스튜디오 앱(`lesson-schedule`)에 「설문 결과」 화면을 붙이려면, 위 key 앞자리로 목록을 읽어
표로 보여 주면 됩니다. RSVP 목록(`listChristmasRsvp`)과 같은 방식입니다.

## 이메일로도 함께 받고 싶다면

`survey.js`의 `send()` 뒤에 FormSubmit 호출을 한 줄 덧붙이면 됩니다.
FormSubmit은 처음 한 번 `jeje423914@gmail.com` 받은편지함에서 활성화 링크를 눌러야 동작합니다.
(설문 1건마다 메일이 오므로, 응답이 많으면 Supabase만 두는 편이 깔끔합니다.)
