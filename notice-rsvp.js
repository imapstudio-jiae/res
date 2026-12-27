/**
 * IMAP Studio · 공지사항 참석 여부(RSVP) 응답
 * ─────────────────────────────────────────────
 * 대상: /notice/2026-12-christmas-party/ 페이지의 「참석 여부 알려주기」 카드
 *   → 2026-12-25(금) 크리스마스 파티는 끝났습니다. 참석 신청(RSVP)은 마감(CLOSED = true)이라
 *     페이지에서 폼을 빼 두었고, 폼이 없으면 아무 일도 하지 않고 바로 끝납니다.
 *
 * 저장 위치: 기존 Supabase 프로젝트(kntrffydktjflvgttnlt)의 studio_schedule 테이블
 *   key  : rsvp.christmas2026.v1.<이름(정규화)>
 *   data : { name, attending, t, src }
 *   - 이름을 key 로 쓰기 때문에 같은 이름으로 다시 보내면 마지막 응답으로 덮어씁니다.
 *     (인원이 두 번 세어지지 않게 하려는 장치입니다.)
 *
 * 저장소를 새로 만들지 않고 방문자 카운터(visitor-counter.js)와 같은 테이블을
 * 이름 공간(namespace)만 나눠 함께 씁니다.
 */
(function () {
  'use strict';

  var SUPABASE_URL = 'https://kntrffydktjflvgttnlt.supabase.co';
  var SUPABASE_KEY = 'sb_publishable_WBNiCS21h_NTVBLOnKNJiw_o0R8BPc3';
  var TABLE = 'studio_schedule';
  var KEY_PREFIX = 'rsvp.christmas2026.v1.';
  var LAST_KEY = 'imap.rsvp.christmas2026.last';
  var MIN_GAP_MS = 20000; // 같은 이름을 연달아 두 번 보낼 때만 막습니다 (가족이 이어서 보내는 건 통과)

  // 마감 플래그: 크리스마스 파티(2026-12-25) 종료로 참석 신청을 닫았습니다.
  // 폼을 없앤 지금은 아래 form 가드로 바로 끝나지만, 폼을 되살리더라도 이 값이 true인 동안에는 보내지 않습니다.
  var CLOSED = true;

  var form = document.getElementById('rsvpForm');
  if (CLOSED || !form) return;

  var nameInput = document.getElementById('rsvpName');
  var submitBtn = document.getElementById('rsvpSubmit');
  var statusEl = document.getElementById('rsvpStatus');
  var doneBox = document.getElementById('rsvpDone');
  var doneLine = document.getElementById('rsvpDoneLine');
  var againBtn = document.getElementById('rsvpAgain');
  var options = Array.prototype.slice.call(form.querySelectorAll('.rsvp-opt'));

  var attending = null; // true | false | null
  var busy = false;

  // ── 이름 정리 ──────────────────────────────────────────────
  function cleanName(value) {
    return String(value || '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function keySlug(name) {
    var text = name;
    try {
      if (text.normalize) text = text.normalize('NFKC');
    } catch (e) {}
    return text
      .toLowerCase()
      .replace(/[\\/?%#&+=]/g, '') // 주소·필터에 쓰이는 특수문자는 덜어냄
      .replace(/[\s.]+/g, '_')
      .slice(0, 60);
  }

  // ── 화면 상태 ──────────────────────────────────────────────
  function setStatus(message, isError) {
    if (!statusEl) return;
    statusEl.textContent = message || '';
    statusEl.classList.toggle('is-error', Boolean(isError));
  }

  function selectAttending(value) {
    attending = value;
    options.forEach(function (btn) {
      var own = btn.getAttribute('data-attend') === 'true';
      btn.setAttribute('aria-checked', String(own === value));
    });
    setStatus('');
  }

  options.forEach(function (btn) {
    btn.addEventListener('click', function () {
      selectAttending(btn.getAttribute('data-attend') === 'true');
    });
  });

  function showDone(name, isAttending) {
    if (doneLine) doneLine.textContent = name + ' · ' + (isAttending ? '참석' : '불참');
    if (doneBox) doneBox.hidden = false;
    form.hidden = true;
    var card = document.getElementById('rsvp');
    if (card) card.classList.add('is-done');
    setStatus('');
    if (doneBox && doneBox.scrollIntoView) {
      try {
        doneBox.scrollIntoView({ behavior: 'smooth', block: 'center' });
      } catch (e) {}
    }
  }

  function resetForm() {
    if (doneBox) doneBox.hidden = true;
    form.hidden = false;
    var card = document.getElementById('rsvp');
    if (card) card.classList.remove('is-done');
    if (nameInput) {
      nameInput.value = '';
      try { nameInput.focus(); } catch (e) {}
    }
    selectAttending(null);
    setStatus('');
  }

  if (againBtn) againBtn.addEventListener('click', resetForm);

  // ── 보내기 ────────────────────────────────────────────────
  form.addEventListener('submit', function (event) {
    event.preventDefault();
    if (busy) return;

    var name = cleanName(nameInput && nameInput.value);
    if (!name) {
      setStatus('이름을 먼저 적어 주세요.', true);
      if (nameInput) nameInput.focus();
      return;
    }
    if (name.length > 20) {
      setStatus('이름은 20자 안으로 적어 주세요.', true);
      if (nameInput) nameInput.focus();
      return;
    }
    if (attending === null) {
      setStatus('참석 / 불참 중에 하나를 골라 주세요.', true);
      return;
    }

    var last = null;
    try { last = JSON.parse(localStorage.getItem(LAST_KEY) || 'null'); } catch (e) {}
    if (last && last.name === name && Date.now() - (last.t || 0) < MIN_GAP_MS) {
      setStatus('방금 같은 이름으로 보냈어요. 조금 뒤에 다시 보낼 수 있습니다.', true);
      return;
    }

    busy = true;
    if (submitBtn) {
      submitBtn.disabled = true;
      submitBtn.textContent = '보내는 중…';
    }
    setStatus('');

    var payload = {
      key: KEY_PREFIX + keySlug(name),
      data: {
        name: name,
        attending: attending,
        t: new Date().toISOString(),
        src: 'notice'
      }
    };

    fetch(SUPABASE_URL + '/rest/v1/' + TABLE, {
      method: 'POST',
      headers: {
        apikey: SUPABASE_KEY,
        Authorization: 'Bearer ' + SUPABASE_KEY,
        'Content-Type': 'application/json',
        Prefer: 'resolution=merge-duplicates,return=minimal'
      },
      body: JSON.stringify(payload)
    })
      .then(function (res) {
        if (!res.ok) throw new Error('HTTP ' + res.status);
        try {
          localStorage.setItem(LAST_KEY, JSON.stringify({ name: name, t: Date.now() }));
        } catch (e) {}
        showDone(name, attending);
      })
      .catch(function (err) {
        console.warn('[RSVP] 저장 실패:', err);
        setStatus('지금은 응답을 보내지 못했어요. 잠시 뒤 다시 시도하시거나 스튜디오 홈페이지의 문의하기(예약/문의)로 알려 주세요.', true);
      })
      .then(function () {
        busy = false;
        if (submitBtn) {
          submitBtn.disabled = false;
          submitBtn.textContent = '보내기';
        }
      });
  });
})();
