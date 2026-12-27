/**
 * IMAP Studio · 결석 · 수업 변경 접수 (/change/)
 * ─────────────────────────────────────────────────────────────
 * 수강생이 「결석 알림 / 수업 변경 요청 / 당일 취소」를 앱(웹)으로 미리 접수합니다.
 *   · 요청 종류에서 「수업 변경 요청」을 고르면 「희망 변경 날짜·시간」 칸이 부드럽게 나타납니다.
 *   · 화면 번호: 「수업 변경 요청」 미선택이면 사유가 4번, 선택이면 희망 변경이 4번·사유가 5번으로
 *     자동으로 바뀝니다(#reasonNum).
 *   · 제출하면 접수 시각(YYYY-MM-DD HH:mm)과 접수 요약을 보여 주고, 확정 전까지는
 *     원래 수업 시간 기준임을 안내합니다.
 *
 * 저장 설계 (배포 시에만 동작):
 *   - 새 테이블을 만들지 않고, /survey/ · 방문자 카운터 · RSVP 와 같은
 *     Supabase studio_schedule 테이블을 key 앞자리(namespace)만 나눠 함께 씁니다.
 *   - key  : lesson_change.v1.<timestamp>_<rand>
 *            예) lesson_change.v1.1798368000000_k3x9qa
 *            건별 고유 키(1건 = 1행)라 동시에 여러 명이 보내도 서로 덮어쓰지 않습니다.
 *   - data : {
 *              v: 1, form: 'lesson-change',
 *              type: 'absence' | 'change' | 'same_day_cancel', typeLabel: '결석 알림' | '수업 변경 요청' | '당일 취소',
 *              name: '수강생 이름',
 *              origDate: 'YYYY-MM-DD', origTime: 'HH:mm',
 *              newDate: 'YYYY-MM-DD' | '', newTime: 'HH:mm' | '',   // 수업 변경 요청일 때만
 *              reason: '개인 일정' | '학교·학원 일정' | '건강·컨디션' | '기타' | '',
 *              memo: '한 줄 메모(선택)',
 *              t: '2026-12-27T09:40:00.000Z', src: '링크에 ?src=kakao 등'
 *            }
 *
 * 안전장치:
 *   - 운영 도메인(imap.jistage.kr)에서만 실제로 보냅니다.
 *     로컬·미리보기에서는 보내는 시늉만 하고 아무 곳에도 저장하지 않습니다.
 *   - 전송이 실패하면 이 기기에 최대 5건까지 담아 두었다가, 다음에 이 페이지를
 *     열었을 때 한 번 더 보냅니다.
 *   - GA4는 운영 도메인에서만 불러옵니다.
 *   - 개인 휴대폰 번호는 화면에 넣지 않습니다.
 */
(function () {
  'use strict';

  // ── 저장소 설정 (배포 시 사용) ────────────────────────────────
  var SUPABASE_URL = 'https://kntrffydktjflvgttnlt.supabase.co';
  var SUPABASE_KEY = 'sb_publishable_WBNiCS21h_NTVBLOnKNJiw_o0R8BPc3';
  var TABLE = 'studio_schedule';
  var KEY_PREFIX = 'lesson_change.v1.';
  var FORM_ID = 'lesson-change';
  var PROD_HOSTS = ['imap.jistage.kr', 'www.imap.jistage.kr'];
  var QUEUE_KEY = 'imap.change.queue.v1';
  var QUEUE_MAX = 5;

  var TYPE_LABELS = {
    absence: '결석 알림',
    change: '수업 변경 요청',
    same_day_cancel: '당일 취소'
  };
  var DAY_NAMES = ['일', '월', '화', '수', '목', '금', '토'];
  var MEMO_PLACEHOLDER = '간단히 적어 주세요 (선택)';
  var MEMO_PLACEHOLDER_ETC = '어떤 사정인지 간단히 적어 주세요';
  var SUBMIT_LABEL = '접수 요청하기';

  var isProd = PROD_HOSTS.indexOf(window.location.hostname) !== -1;

  var form = document.getElementById('changeForm');
  var card = document.getElementById('change');
  var doneBox = document.getElementById('changeDone');
  var doneTitle = document.getElementById('changeDoneTitle');
  var submitBtn = document.getElementById('changeSubmit');
  var statusEl = document.getElementById('changeStatus');
  var previewNote = document.getElementById('chPreview');
  var againBtn = document.getElementById('changeAgain');

  var nameInput = document.getElementById('studentName');
  var origDate = document.getElementById('origDate');
  var origTime = document.getElementById('origTime');
  var newSection = document.getElementById('q-new');
  var newDate = document.getElementById('newDate');
  var newTime = document.getElementById('newTime');
  var memoInput = document.getElementById('memo');
  var origPicked = document.getElementById('origPicked');
  var newPicked = document.getElementById('newPicked');
  var reasonNum = document.getElementById('reasonNum');

  if (!form) return;

  var busy = false;

  // ── 미리보기 안내 ─────────────────────────────────────────────
  if (!isProd && previewNote) previewNote.hidden = false;

  // ── 운영 도메인에서만 GA4 (미리보기·로컬 방문은 집계하지 않음) ──
  if (isProd) {
    var ga = document.createElement('script');
    ga.async = true;
    ga.src = 'https://www.googletagmanager.com/gtag/js?id=G-MEXGECMBY2';
    document.head.appendChild(ga);
    window.dataLayer = window.dataLayer || [];
    window.gtag = function () { window.dataLayer.push(arguments); };
    window.gtag('js', new Date());
    window.gtag('config', 'G-MEXGECMBY2');
  }

  function track(name, params) {
    if (isProd && typeof window.gtag === 'function') {
      try { window.gtag('event', name, params || {}); } catch (e) {}
    }
  }

  // ── 글자·날짜 도우미 ──────────────────────────────────────────
  function clean(value) {
    return String(value || '').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
  }

  function pad2(number) {
    return (number < 10 ? '0' : '') + number;
  }

  function checkedValue(name) {
    var input = form.querySelector('input[name="' + name + '"]:checked');
    return input ? input.value : '';
  }

  // 'YYYY-MM-DD' 는 UTC로 읽히니 직접 나눠 로컬 날짜로 만듭니다
  function parseYmd(text) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(text || ''));
    if (!m) return null;
    return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  }

  // 'HH:mm' 또는 'HH:mm:ss' → 'HH:mm'
  function parseHm(text) {
    var m = /^(\d{2}):(\d{2})/.exec(String(text || ''));
    return m ? m[1] + ':' + m[2] : '';
  }

  function formatDateKo(dateText) {
    var d = parseYmd(dateText);
    if (!d) return '';
    return d.getFullYear() + '년 ' + (d.getMonth() + 1) + '월 ' + d.getDate() + '일 (' + DAY_NAMES[d.getDay()] + ')';
  }

  // 입력칸 아래 확인 줄: 2027년 1월 5일 (화) 17:00
  function formatWhenKo(dateText, timeText) {
    var date = formatDateKo(dateText);
    var time = parseHm(timeText);
    if (date && time) return date + ' ' + time;
    return date || time;
  }

  // 접수 요약: 2027-01-05 (화) 17:00
  function formatWhenShort(dateText, timeText) {
    var d = parseYmd(dateText);
    var time = parseHm(timeText);
    var date = d
      ? d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()) + ' (' + DAY_NAMES[d.getDay()] + ')'
      : '';
    if (date && time) return date + ' ' + time;
    return date || time;
  }

  // 접수 시각: YYYY-MM-DD HH:mm (한국 시간 기준)
  function formatStamp(date) {
    try {
      var fmt = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Seoul',
        year: 'numeric', month: '2-digit', day: '2-digit',
        hour: '2-digit', minute: '2-digit', hour12: false
      });
      var parts = {};
      fmt.formatToParts(date).forEach(function (part) { parts[part.type] = part.value; });
      if (parts.year && parts.month && parts.day && parts.hour && parts.minute) {
        var hour = parts.hour === '24' ? '00' : parts.hour;
        return parts.year + '-' + parts.month + '-' + parts.day + ' ' + hour + ':' + parts.minute;
      }
    } catch (e) {}
    return date.getFullYear() + '-' + pad2(date.getMonth() + 1) + '-' + pad2(date.getDate()) +
      ' ' + pad2(date.getHours()) + ':' + pad2(date.getMinutes());
  }

  // ── 화면 상태 ─────────────────────────────────────────────────
  // 한국 시간(Asia/Seoul) 기준 오늘 날짜 'YYYY-MM-DD' — 「당일 취소」를 골랐을 때 채워 줍니다
  function todayKst() {
    try {
      var fmt = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Seoul',
        year: 'numeric', month: '2-digit', day: '2-digit'
      });
      var parts = {};
      fmt.formatToParts(new Date()).forEach(function (part) { parts[part.type] = part.value; });
      if (parts.year && parts.month && parts.day) {
        return parts.year + '-' + parts.month + '-' + parts.day;
      }
    } catch (e) {}
    var now = new Date();
    return now.getFullYear() + '-' + pad2(now.getMonth() + 1) + '-' + pad2(now.getDate());
  }

  function setStatus(message, isError) {
    if (!statusEl) return;
    statusEl.textContent = message || '';
    statusEl.classList.toggle('is-error', Boolean(isError));
  }

  function setBusy(next) {
    busy = next;
    if (!submitBtn) return;
    submitBtn.disabled = next;
    submitBtn.textContent = next ? '접수하는 중…' : SUBMIT_LABEL;
  }

  // 고른 버튼(요청 종류·사유 칩)에 색을 입힙니다
  function paintChecked() {
    Array.prototype.forEach.call(form.querySelectorAll('label.ch-opt, label.ch-chip'), function (label) {
      var input = label.querySelector('input[type="radio"], input[type="checkbox"]');
      if (!input) return;
      label.classList.toggle('is-checked', input.checked);
    });
  }

  function updatePicked() {
    [origTime, newTime].forEach(function (select) {
      if (select) select.classList.toggle('is-empty', !select.value);
    });
    if (origPicked) origPicked.textContent = formatWhenKo(origDate.value, origTime.value);
    if (newPicked) newPicked.textContent = formatWhenKo(newDate.value, newTime.value);
  }

  // 「당일 취소」를 고르면 원래 수업 날짜가 비어 있을 때 오늘(한국 시간)을 채워 줍니다.
  // - 사용자가 이미 직접 고른 날짜는 덮어쓰지 않습니다.
  // - 자동으로 채운 날짜는 다른 요청 종류를 고르면 다시 비웁니다.
  function applyTypeDate(type) {
    if (!origDate) return;
    if (type === 'same_day_cancel') {
      if (!origDate.value) {
        origDate.value = todayKst();
        origDate.dataset.autofill = '1';
        markError('q-orig', false);
      }
    } else if (origDate.dataset.autofill === '1') {
      origDate.value = '';
      delete origDate.dataset.autofill;
    }
  }

  function updateMemoPlaceholder() {
    if (!memoInput) return;
    memoInput.placeholder = checkedValue('reason') === '기타' ? MEMO_PLACEHOLDER_ETC : MEMO_PLACEHOLDER;
  }

  // 「희망 변경 날짜·시간」은 「수업 변경 요청」을 골랐을 때만 보여 줍니다
  // - 사유 번호는 「희망 변경」이 4번으로 나타나면 5번, 아니면 4번입니다.
  function showNewField(on) {
    if (reasonNum) reasonNum.textContent = on ? '5' : '4';
    if (!newSection) return;
    var wasHidden = newSection.hidden;
    newSection.hidden = !on;
    if (newDate) newDate.required = on;
    if (newTime) newTime.required = on;

    if (on && wasHidden) {
      // 새로 나타난 칸이 화면 아래에 가려 있으면 부드럽게 올려 보여 줍니다
      window.setTimeout(function () {
        if (!newSection.hidden) {
          var box = newSection.getBoundingClientRect();
          if (box.bottom > window.innerHeight - 24) {
            try { newSection.scrollIntoView({ behavior: 'smooth', block: 'center' }); } catch (e) {}
          }
        }
      }, 80);
    }
  }

  function markError(qid, on) {
    var box = document.getElementById(qid);
    if (box) box.classList.toggle('is-error', on);
  }

  function scrollToBox(qid) {
    var box = document.getElementById(qid);
    if (box && box.scrollIntoView) {
      try { box.scrollIntoView({ behavior: 'smooth', block: 'center' }); } catch (e) {}
    }
  }

  function focusField(selector) {
    var el = form.querySelector(selector);
    if (!el) return;
    try { el.focus({ preventScroll: true }); } catch (e) {
      try { el.focus(); } catch (e2) {}
    }
  }

  // ── 입력에 반응해 색·확인 줄 갱신 ─────────────────────────────
  form.addEventListener('change', function (event) {
    var input = event.target;
    if (!input) return;

    if (input.type === 'radio' && input.name === 'type') {
      showNewField(input.value === 'change');
      applyTypeDate(input.value);
      markError('q-type', false);
      track('lesson_change_type', { form: FORM_ID, type: input.value });
    } else if (input.type === 'radio' && input.name === 'reason') {
      updateMemoPlaceholder();
    } else {
      var box = input.closest ? input.closest('.ch-q') : null;
      if (box) box.classList.remove('is-error');
    }
    // 안내 문구는 다음에 「접수 요청하기」를 누를 때까지 그대로 둡니다.
    // 입력칸에서 손을 뗄 때(blur→change) 문구가 사라지면 페이지 높이가 줄어
    // 바로 누른 버튼이 움직일 수 있어서입니다.

    paintChecked();
    updatePicked();
  });

  // 라벨을 눌렀을 때도 색이 바로 따라오도록 (change가 늦게 오는 모바일 브라우저 대비)
  form.addEventListener('click', function (event) {
    var label = event.target.closest ? event.target.closest('label.ch-opt, label.ch-chip') : null;
    if (!label) return;
    window.setTimeout(paintChecked, 0);
  });

  [origDate, origTime, newDate, newTime].forEach(function (el) {
    if (!el) return;
    el.addEventListener('input', function () {
      // 사용자가 날짜를 직접 바꿀 때는 자동 채움 상태를 풉니다
      if (el === origDate) delete origDate.dataset.autofill;
      updatePicked();
    });
  });

  // ── 저장 키 · 전송 ────────────────────────────────────────────
  function randomCode(length) {
    var chars = 'abcdefghijklmnopqrstuvwxyz0123456789';
    var out = '';
    if (window.crypto && window.crypto.getRandomValues) {
      var arr = new Uint8Array(length);
      window.crypto.getRandomValues(arr);
      for (var i = 0; i < length; i += 1) out += chars.charAt(arr[i] % chars.length);
    } else {
      for (var j = 0; j < length; j += 1) out += chars.charAt(Math.floor(Math.random() * chars.length));
    }
    return out;
  }

  // lesson_change.v1.<timestamp>_<rand> — 건별 고유 키(동시 제출 덮어쓰기 방지)
  function newKey() {
    return KEY_PREFIX + Date.now() + '_' + randomCode(6);
  }

  function collect() {
    var type = checkedValue('type');
    var src = '';
    try {
      src = new URLSearchParams(window.location.search).get('src') || '';
    } catch (e) {}

    var data = {
      v: 1,
      form: FORM_ID,
      type: type,
      typeLabel: TYPE_LABELS[type] || '',
      name: clean(nameInput.value).slice(0, 20),
      origDate: origDate.value,
      origTime: parseHm(origTime.value),
      newDate: type === 'change' ? newDate.value : '',
      newTime: type === 'change' ? parseHm(newTime.value) : '',
      reason: checkedValue('reason'),
      memo: clean(memoInput.value).slice(0, 100),
      t: new Date().toISOString(),
      src: src.slice(0, 30)
    };

    return { key: newKey(), data: data };
  }

  function headers(prefer) {
    var head = {
      apikey: SUPABASE_KEY,
      Authorization: 'Bearer ' + SUPABASE_KEY,
      'Content-Type': 'application/json'
    };
    if (prefer) head.Prefer = prefer;
    return head;
  }

  function send(payload) {
    return fetch(SUPABASE_URL + '/rest/v1/' + TABLE, {
      method: 'POST',
      headers: headers('resolution=merge-duplicates,return=minimal'),
      body: JSON.stringify(payload)
    }).then(function (res) {
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return true;
    });
  }

  // ── 전송 실패분 담아 두기 ──────────────────────────────────────
  function readQueue() {
    try {
      var raw = window.localStorage.getItem(QUEUE_KEY);
      var list = raw ? JSON.parse(raw) : [];
      return Array.isArray(list) ? list : [];
    } catch (e) {
      return [];
    }
  }

  function writeQueue(list) {
    try {
      if (!list.length) window.localStorage.removeItem(QUEUE_KEY);
      else window.localStorage.setItem(QUEUE_KEY, JSON.stringify(list.slice(-QUEUE_MAX)));
    } catch (e) {}
  }

  function enqueue(payload) {
    var list = readQueue();
    list.push(payload);
    writeQueue(list);
  }

  function flushQueue() {
    if (!isProd) return;
    var list = readQueue();
    if (!list.length) return;
    var rest = [];
    var chain = Promise.resolve();
    list.forEach(function (payload) {
      chain = chain.then(function () {
        return send(payload).catch(function () { rest.push(payload); });
      });
    });
    chain.then(function () { writeQueue(rest); });
  }

  // ── 검사 ───────────────────────────────────────────────────────
  function validate() {
    var name = clean(nameInput.value);
    var type = checkedValue('type');
    var od = origDate.value;
    var ot = origTime.value;
    var nd = newDate.value;
    var nt = newTime.value;

    var needNew = type === 'change';
    var sameAsOrig = needNew && od && ot && nd && nt && nd === od && parseHm(nt) === parseHm(ot);

    markError('q-name', !name);
    markError('q-type', !type);
    markError('q-orig', !od || !ot);
    markError('q-new', needNew && (!nd || !nt || sameAsOrig));

    if (!name) {
      setStatus('1번 수강생 이름을 적어 주세요.', true);
      scrollToBox('q-name');
      focusField('#studentName');
      return false;
    }
    if (!type) {
      setStatus('2번 요청 종류를 골라 주세요.', true);
      scrollToBox('q-type');
      focusField('input[name="type"]');
      return false;
    }
    if (!od || !ot) {
      setStatus('3번 원래 수업 날짜와 시간을 골라 주세요.', true);
      scrollToBox('q-orig');
      focusField('#origDate');
      return false;
    }
    if (needNew && (!nd || !nt)) {
      setStatus('4번 희망 변경 날짜와 시간을 골라 주세요.', true);
      scrollToBox('q-new');
      focusField('#newDate');
      return false;
    }
    if (sameAsOrig) {
      setStatus('희망 변경 날짜·시간이 원래 수업과 같아요. 다른 날짜·시간을 골라 주세요.', true);
      scrollToBox('q-new');
      focusField('#newDate');
      return false;
    }

    return true;
  }

  // ── 완료 화면 ──────────────────────────────────────────────────
  function setText(id, text) {
    var el = document.getElementById(id);
    if (el) el.textContent = text;
  }

  function showDone(payload) {
    var d = payload.data;

    if (doneTitle) doneTitle.textContent = (d.name || '수강생') + '님, 접수되었어요.';
    setText('sumTime', formatStamp(new Date(d.t)));
    setText('sumName', (d.name || '') + '님');
    setText('sumType', d.typeLabel || TYPE_LABELS[d.type] || '');
    setText('sumOrig', formatWhenShort(d.origDate, d.origTime));

    var newRow = document.getElementById('sumNewRow');
    if (newRow) newRow.hidden = d.type !== 'change';
    setText('sumNew', formatWhenShort(d.newDate, d.newTime));

    var reasonText = d.reason || '';
    if (!reasonText && d.memo) reasonText = d.memo;
    setText('sumReason', reasonText || '적지 않음');

    var memoLine = document.getElementById('sumMemo');
    if (memoLine) {
      if (d.reason && d.memo) {
        memoLine.textContent = d.memo;
        memoLine.hidden = false;
      } else {
        memoLine.textContent = '';
        memoLine.hidden = true;
      }
    }

    form.hidden = true;
    if (doneBox) {
      doneBox.hidden = false;
      if (doneTitle) {
        doneTitle.setAttribute('tabindex', '-1');
        try { doneTitle.focus({ preventScroll: false }); } catch (e) {}
      }
      try { doneBox.scrollIntoView({ behavior: 'smooth', block: 'center' }); } catch (e) {}
    }
    setStatus('');
    if (card) card.classList.add('is-done');
  }

  function resetForm() {
    form.reset();
    if (origDate) delete origDate.dataset.autofill;
    if (doneBox) doneBox.hidden = true;
    form.hidden = false;
    if (card) card.classList.remove('is-done');

    paintChecked();
    showNewField(false);
    updatePicked();
    updateMemoPlaceholder();
    markError('q-name', false);
    markError('q-type', false);
    markError('q-orig', false);
    markError('q-new', false);
    setStatus('');

    if (card && card.scrollIntoView) {
      try { card.scrollIntoView({ behavior: 'smooth', block: 'start' }); } catch (e) {}
    }
    track('lesson_change_again', { form: FORM_ID });
  }

  if (againBtn) againBtn.addEventListener('click', resetForm);

  // ── 접수 요청하기 ──────────────────────────────────────────────
  form.addEventListener('submit', function (event) {
    event.preventDefault();
    if (busy) return;
    setStatus('');
    if (!validate()) return;

    var payload = collect();
    setBusy(true);

    if (!isProd) {
      // 미리보기: 어디에도 보내지 않고 화면 흐름만 확인합니다.
      try { window.sessionStorage.setItem('imap.change.preview.last', JSON.stringify(payload)); } catch (e) {}
      window.setTimeout(function () {
        showDone(payload);
        setBusy(false);
        track('lesson_change_submit_preview', { form: FORM_ID, type: payload.data.type });
      }, 400);
      return;
    }

    send(payload)
      .then(function () {
        showDone(payload);
        track('lesson_change_submit', { form: FORM_ID, type: payload.data.type });
      })
      .catch(function (err) {
        console.warn('[CHANGE] 저장 실패:', err);
        enqueue(payload);
        setStatus('지금은 접수를 보내지 못했어요. 잠시 뒤 다시 눌러 주시면 접수됩니다. 적어 두신 내용은 그대로 남아 있어요.', true);
      })
      .then(function () {
        setBusy(false);
      });
  });

  // 처음 상태: 「희망 변경」 칸은 닫아 둡니다.
  paintChecked();
  showNewField(false);
  updatePicked();
  updateMemoPlaceholder();

  // 페이지를 다시 열었을 때, 못 보낸 접수가 있으면 조용히 한 번 더 시도합니다.
  flushQueue();
})();
