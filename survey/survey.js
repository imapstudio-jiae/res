/**
 * IMAP Studio · 12월 하우스 콘서트 만족도 및 의견 조사 (/survey/)
 * ─────────────────────────────────────────────────────────────
 * 1번(자리) 선택에 따라 질문이 두 갈래로 나뉩니다.
 *   · 수강생 (연주 참여자)  → track: student
 *   · 초대 손님 (관객)      → track: guest
 * 공통 문항 번호는 2~6번이고, 문항 내용만 자리에 맞게 바뀝니다.
 * 7번은 성함(선택)입니다.
 *
 * 저장 위치: 기존 Supabase 프로젝트(kntrffydktjflvgttnlt)의 studio_schedule 테이블
 *   - 새 테이블을 만들지 않고, 방문자 카운터·크리스마스 파티 RSVP와 같은
 *     key/value 테이블을 이름 공간(namespace)만 나눠 함께 씁니다.
 *   - key  : survey.house2026-12.v1.<시각36진수><난수>
 *   - data : { v, form, track, role, rating, q3, q4, q5, q6, name, t, src }
 *            q3·q4·q5·q6 는 화면에 보이는 3·4·5·6번 답을 그대로 담습니다.
 *   - 응답 1건 = 1행(append). 같은 사람이 다시 보내면 새 행으로 남습니다.
 *
 * 안전장치:
 *   - 운영 도메인(imap.jistage.kr)에서만 실제로 보냅니다.
 *     로컬·미리보기에서는 보내는 시늉만 하고 아무 곳에도 저장하지 않습니다.
 *   - 전송이 실패하면 이 기기에 최대 5건까지 담아 두었다가, 다음에 이 페이지를
 *     열었을 때 한 번 더 보냅니다. (학원 와이파이가 잠깐 끊기는 경우 대비)
 *   - 이메일(FormSubmit)로도 함께 받고 싶다면, 아래 send() 뒤에 한 번 더
 *     fetch('https://formsubmit.co/ajax/...') 를 붙이면 됩니다. 지금은 쓰지 않습니다.
 */
(function () {
  'use strict';

  // ── 저장소 설정 ──────────────────────────────────────────────
  var SUPABASE_URL = 'https://kntrffydktjflvgttnlt.supabase.co';
  var SUPABASE_KEY = 'sb_publishable_WBNiCS21h_NTVBLOnKNJiw_o0R8BPc3';
  var TABLE = 'studio_schedule';
  var KEY_PREFIX = 'survey.house2026-12.v1.';
  var FORM_ID = 'house-concert-2026-12';
  var PROD_HOSTS = ['imap.jistage.kr', 'www.imap.jistage.kr'];
  var QUEUE_KEY = 'imap.survey.queue.v1';
  var QUEUE_MAX = 5;

  var TRACKS = {
    student: {
      section: 'track-student',
      ratingBox: 'q-rating-student',
      ratingName: 'rating-student',
      caption: 'scoreCaption-student',
      q3: 'q3-student',
      q4: 'q4-student',
      q5: 'q5-student',
      q6: 'q6-student',
      name: 'name-student'
    },
    guest: {
      section: 'track-guest',
      ratingBox: 'q-rating-guest',
      ratingName: 'rating-guest',
      caption: 'scoreCaption-guest',
      q3: 'q3-guest',
      q4: 'q4-guest',
      q5: 'q5-guest',
      q6: 'q6-guest',
      name: 'name-guest'
    }
  };

  var SCORE_LABELS = {
    1: '1점 · 아쉬워요',
    2: '2점 · 조금 아쉬워요',
    3: '3점 · 보통이에요',
    4: '4점 · 좋았어요',
    5: '5점 · 아주 좋았어요'
  };

  var isProd = PROD_HOSTS.indexOf(window.location.hostname) !== -1;

  var form = document.getElementById('surveyForm');
  var doneBox = document.getElementById('surveyDone');
  var doneLine = document.getElementById('surveyDoneLine');
  var submitBtn = document.getElementById('surveySubmit');
  var submitWrap = document.getElementById('svSubmitWrap');
  var statusEl = document.getElementById('surveyStatus');
  var againBtn = document.getElementById('surveyAgain');
  var branchHint = document.getElementById('branchHint');
  var previewNote = document.getElementById('svPreview');
  var card = document.getElementById('survey');

  if (!form) return;

  var busy = false;

  // ── 미리보기 안내 ────────────────────────────────────────────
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

  // ── 화면 상태 ────────────────────────────────────────────────
  function setStatus(message, isError) {
    if (!statusEl) return;
    statusEl.textContent = message || '';
    statusEl.classList.toggle('is-error', Boolean(isError));
  }

  function setBusy(next) {
    busy = next;
    if (!submitBtn) return;
    submitBtn.disabled = next;
    submitBtn.textContent = next ? '보내는 중…' : '보내기';
  }

  function checkedRadio(name) {
    var list = form.querySelectorAll('input[name="' + name + '"]:checked');
    for (var i = 0; i < list.length; i += 1) {
      var input = list[i];
      // 지금 보이는 갈래 안에 있는 답만 씁니다.
      if (input.closest('.sv-track') && input.closest('.sv-track').hidden) continue;
      return input.value;
    }
    return '';
  }

  function activeKey() {
    var role = checkedRadio('role');
    return TRACKS[role] ? role : '';
  }

  function fieldValue(id) {
    var field = document.getElementById(id);
    return field && typeof field.value === 'string' ? field.value : '';
  }

  function clean(value) {
    return String(value || '').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
  }

  // ── 1번 선택에 따라 갈래를 바꿉니다 ─────────────────────────
  function showTrack(key) {
    var shown = false;
    Object.keys(TRACKS).forEach(function (name) {
      var section = document.getElementById(TRACKS[name].section);
      if (!section) return;
      var on = name === key;
      section.hidden = !on;
      if (on) shown = true;
    });

    if (branchHint) branchHint.classList.toggle('is-off', shown);
    if (submitWrap) submitWrap.hidden = !shown;
    setStatus('');
    if (shown) paintCaption(key);
  }

  function paintChoice(scope) {
    var root = scope || form;
    Array.prototype.forEach.call(root.querySelectorAll('label'), function (label) {
      var input = label.querySelector('input[type="radio"]');
      if (!input) return;
      var on = input.checked && !(input.closest('.sv-track') && input.closest('.sv-track').hidden);
      label.classList.toggle('is-checked', on);
    });
  }

  function paintCaption(key) {
    var map = TRACKS[key];
    if (!map) return;
    var caption = document.getElementById(map.caption);
    if (!caption) return;
    var picked = checkedRadio(map.ratingName);
    caption.textContent = picked ? SCORE_LABELS[picked] || '' : '1점 아쉬워요 ~ 5점 아주 좋았어요';
  }

  // 같은 1~5점 척도라, 갈래를 바꿔도 고른 점수는 그대로 이어지게 합니다.
  // (두 갈래의 라디오 이름이 달라서 서로 지우지 않고 함께 기억합니다.)
  function mirrorRating(value) {
    if (!value) return;
    Array.prototype.forEach.call(form.querySelectorAll('input[name^="rating"]'), function (input) {
      input.checked = input.value === value;
    });
  }

  form.addEventListener('change', function (event) {
    var input = event.target;
    if (!input || input.type !== 'radio') return;

    if (input.name === 'role') {
      showTrack(input.value);
      paintChoice();
      track('survey_role', { form: FORM_ID, role: input.value });

      // 자리를 고르면 이어지는 질문이 화면 밖에 있을 수 있어, 부드럽게 한 번 보여 줍니다.
      var map = TRACKS[input.value];
      var next = map ? document.getElementById(map.ratingBox) : null;
      if (next && next.getBoundingClientRect) {
        var box = next.getBoundingClientRect();
        if (box.top > window.innerHeight - 140 || box.top < 0) {
          try { next.scrollIntoView({ behavior: 'smooth', block: 'center' }); } catch (e) {}
        }
      }
      return;
    }

    if (input.name === 'rating-student' || input.name === 'rating-guest') {
      mirrorRating(input.value);
      paintChoice();
      paintCaption(activeKey());
    }

    var box = input.closest ? input.closest('.sv-q') : null;
    if (box) box.classList.remove('is-error');
    setStatus('');
  });

  // 라벨을 눌렀을 때도 캡션이 바로 따라오도록 (change가 늦게 오는 브라우저 대비)
  form.addEventListener('click', function (event) {
    var label = event.target.closest ? event.target.closest('label.sv-score, label.sv-opt') : null;
    if (!label) return;
    window.setTimeout(function () {
      paintChoice();
      paintCaption(activeKey());
    }, 0);
  });

  // ── 글자 수 ─────────────────────────────────────────────────
  Array.prototype.forEach.call(document.querySelectorAll('[data-counter-for]'), function (counter) {
    var field = document.getElementById(counter.getAttribute('data-counter-for'));
    if (!field) return;
    var max = field.getAttribute('maxlength') || '500';
    var update = function () {
      counter.textContent = String(field.value.length) + ' / ' + max;
    };
    field.addEventListener('input', update);
    update();
  });

  // ── 보내기 ──────────────────────────────────────────────────
  function newKey() {
    var stamp = Date.now().toString(36);
    var rand = Math.random().toString(36).slice(2, 8);
    return KEY_PREFIX + stamp + rand;
  }

  function collect() {
    var key = activeKey();
    var map = TRACKS[key];
    var src = '';
    try {
      src = new URLSearchParams(window.location.search).get('src') || '';
    } catch (e) {}

    return {
      key: newKey(),
      data: {
        v: 2,
        form: FORM_ID,
        track: key,
        role: checkedRadio('role'),
        rating: Number(checkedRadio(map.ratingName)) || null,
        q3: clean(fieldValue(map.q3)).slice(0, 500),
        q4: clean(fieldValue(map.q4)).slice(0, 500),
        q5: clean(fieldValue(map.q5)).slice(0, 500),
        q6: clean(fieldValue(map.q6)).slice(0, 500),
        name: clean(fieldValue(map.name)).slice(0, 20),
        t: new Date().toISOString(),
        src: src.slice(0, 30)
      }
    };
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

  // ── 전송 실패분 담아 두기 ───────────────────────────────────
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

  // ── 완료 화면 ───────────────────────────────────────────────
  function showDone(name) {
    if (doneLine) {
      doneLine.textContent = name
        ? name + '님, 남겨 주신 의견은 다음 무대와 수업을 준비하는 데에 소중히 쓰겠습니다.'
        : '남겨 주신 의견은 다음 무대와 수업을 준비하는 데에 소중히 쓰겠습니다.';
    }
    form.hidden = true;
    if (doneBox) {
      doneBox.hidden = false;
      var title = doneBox.querySelector('.sv-done-title');
      if (title) {
        title.setAttribute('tabindex', '-1');
        try { title.focus({ preventScroll: false }); } catch (e) {}
      }
      if (doneBox.scrollIntoView) {
        try { doneBox.scrollIntoView({ behavior: 'smooth', block: 'center' }); } catch (e) {}
      }
    }
    setStatus('');
    if (card) card.classList.add('is-done');
  }

  function resetForm() {
    form.reset();
    if (doneBox) doneBox.hidden = true;
    form.hidden = false;
    if (card) card.classList.remove('is-done');
    paintChoice();
    showTrack('');
    paintCaption('student');
    paintCaption('guest');
    Array.prototype.forEach.call(document.querySelectorAll('[data-counter-for]'), function (counter) {
      var field = document.getElementById(counter.getAttribute('data-counter-for'));
      if (field) counter.textContent = '0 / 500';
    });
    setStatus('');
    var first = document.getElementById('q-role');
    if (first) {
      try { first.scrollIntoView({ behavior: 'smooth', block: 'start' }); } catch (e) {}
    }
    track('survey_again', { form: FORM_ID });
  }

  if (againBtn) againBtn.addEventListener('click', resetForm);

  // ── 검사 ────────────────────────────────────────────────────
  function validate() {
    var role = checkedRadio('role');
    var roleBox = document.getElementById('q-role');
    if (roleBox) roleBox.classList.toggle('is-error', !role);

    if (!role) {
      setStatus('1번에서 자리를 먼저 골라 주세요.', true);
      if (roleBox) {
        try { roleBox.scrollIntoView({ behavior: 'smooth', block: 'center' }); } catch (e) {}
        var firstRole = roleBox.querySelector('input[type="radio"]');
        if (firstRole) {
          try { firstRole.focus({ preventScroll: true }); } catch (e) {}
        }
      }
      return false;
    }

    var map = TRACKS[role];
    var ratingBox = document.getElementById(map.ratingBox);
    var rating = checkedRadio(map.ratingName);
    if (ratingBox) ratingBox.classList.toggle('is-error', !rating);

    if (!rating) {
      setStatus('2번 점수만 골라 주시면 보낼 수 있어요.', true);
      if (ratingBox) {
        try { ratingBox.scrollIntoView({ behavior: 'smooth', block: 'center' }); } catch (e) {}
        var firstRating = ratingBox.querySelector('input[type="radio"]');
        if (firstRating) {
          try { firstRating.focus({ preventScroll: true }); } catch (e) {}
        }
      }
      return false;
    }

    return true;
  }

  form.addEventListener('submit', function (event) {
    event.preventDefault();
    if (busy) return;
    if (!validate()) return;

    var payload = collect();
    setBusy(true);
    setStatus('');

    if (!isProd) {
      // 미리보기: 어디에도 보내지 않고 화면 흐름만 확인합니다.
      try { window.sessionStorage.setItem('imap.survey.preview.last', JSON.stringify(payload)); } catch (e) {}
      window.setTimeout(function () {
        showDone(payload.data.name);
        setBusy(false);
        track('survey_submit_preview', {
          form: FORM_ID,
          track: payload.data.track,
          rating: payload.data.rating
        });
      }, 350);
      return;
    }

    send(payload)
      .then(function () {
        showDone(payload.data.name);
        track('survey_submit', {
          form: FORM_ID,
          track: payload.data.track,
          rating: payload.data.rating
        });
      })
      .catch(function (err) {
        console.warn('[SURVEY] 저장 실패:', err);
        enqueue(payload);
        setStatus('지금은 응답을 보내지 못했어요. 조금 뒤에 다시 보내 주시면 고맙겠습니다.', true);
      })
      .then(function () {
        setBusy(false);
      });
  });

  // 처음 상태: 갈래는 닫아 두고, 1번 안내만 보여 줍니다.
  showTrack('');
  paintCaption('student');
  paintCaption('guest');

  // 페이지를 다시 열었을 때, 못 보낸 응답이 있으면 조용히 한 번 더 시도합니다.
  flushQueue();
})();
