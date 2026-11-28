/**
 * IMAP Studio · JI.Stage — 방문자 누적 카운터 (Visitor Counter)
 * ──────────────────────────────────────────────────────────────
 * 저장 위치: 기존 Supabase 프로젝트(kntrffydktjflvgttnlt)의 studio_schedule 테이블
 *   - 방문 1건 = 1행(append-only)
 *   - key  : visit.<siteKey>.<KST YYYYMMDD>.<고유값>
 *   - data : { t: 방문 시각(ISO), p: 경로 }
 *   - 오늘  = key 가 visit.<siteKey>.<오늘>.* 인 행 수
 *   - 전체  = key 가 visit.<siteKey>.* 인 행 수
 * (같은 기기·같은 날은 localStorage 기록으로 1회만 기록합니다.)
 *
 * 이 파일은 두 사이트에서 함께 씁니다. HTML 쪽에
 *   <div class="visitor-counter" data-visitor-counter data-site-key="imap">…</div>
 * 를 두면 자동으로 동작합니다.
 */
(function () {
  'use strict';

  var SUPABASE_URL = 'https://kntrffydktjflvgttnlt.supabase.co';
  var SUPABASE_KEY = 'sb_publishable_WBNiCS21h_NTVBLOnKNJiw_o0R8BPc3';
  var TABLE = 'studio_schedule';
  var KEY_PREFIX = 'visit.';

  // 실제 방문으로 집계하는 도메인 (로컬·미리보기에서는 집계하지 않음)
  var PROD_HOSTS = ['imap.jistage.kr', 'www.imap.jistage.kr'];

  var root = document.querySelector('[data-visitor-counter]');
  if (!root) return;

  var siteKey = root.getAttribute('data-site-key') || 'imap';
  var todayEl = root.querySelector('[data-vc-today]');
  var totalEl = root.querySelector('[data-vc-total]');

  var params = new URLSearchParams(window.location.search);
  var testMode = params.get('countertest') === '1';
  var isProdHost = PROD_HOSTS.indexOf(window.location.hostname) !== -1;
  // ?countertest=1 로 미리보기에서 시험할 때는 운영 숫자를 건드리지 않도록 별도 저장소를 씁니다.
  var namespace = isProdHost ? siteKey : siteKey + '-preview';
  var shouldCount = isProdHost || testMode;

  function kstToday() {
    var d = new Date(Date.now() + 9 * 60 * 60 * 1000);
    return d.toISOString().slice(0, 10).replace(/-/g, '');
  }

  function headers(prefer) {
    var h = {
      apikey: SUPABASE_KEY,
      Authorization: 'Bearer ' + SUPABASE_KEY
    };
    if (prefer) h.Prefer = prefer;
    return h;
  }

  function store() {
    try {
      if (window.localStorage) return window.localStorage;
    } catch (e) {}
    try {
      if (window.sessionStorage) return window.sessionStorage;
    } catch (e) {}
    return null;
  }

  function seenToday(ns, day) {
    var s = store();
    if (!s) return false;
    try {
      return s.getItem('imap.vc.' + ns + '.' + day) === '1';
    } catch (e) {
      return false;
    }
  }

  function markSeen(ns, day) {
    var s = store();
    if (!s) return;
    try {
      s.setItem('imap.vc.' + ns + '.' + day, '1');
    } catch (e) {}
  }

  function recordVisit() {
    if (!shouldCount) return Promise.resolve();
    var day = kstToday();
    if (seenToday(namespace, day)) return Promise.resolve();
    markSeen(namespace, day);

    var uniq = Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
    var payload = [{
      key: KEY_PREFIX + namespace + '.' + day + '.' + uniq,
      data: { t: new Date().toISOString(), p: window.location.pathname },
      updated_at: new Date().toISOString()
    }];

    return fetch(SUPABASE_URL + '/rest/v1/' + TABLE, {
      method: 'POST',
      headers: Object.assign(headers('return=minimal'), { 'Content-Type': 'application/json' }),
      body: JSON.stringify(payload),
      keepalive: true
    }).catch(function () {
      // 기록 실패는 화면에 알리지 않습니다(다음 방문에 다시 시도).
    });
  }

  // key like 'visit.<ns>.*' 인 행 수를 exact count 로 조회
  function countRows(keyPattern) {
    var url = SUPABASE_URL + '/rest/v1/' + TABLE +
      '?select=key&key=like.' + encodeURIComponent(keyPattern) + '&limit=1';
    return fetch(url, {
      headers: headers('count=exact'),
      cache: 'no-store'
    }).then(function (res) {
      if (!res.ok) throw new Error('HTTP ' + res.status);
      var range = res.headers.get('Content-Range') || '';
      var m = range.match(/\/(\d+)\s*$/);
      if (!m) throw new Error('no count');
      return Number(m[1]);
    });
  }

  function paint(today, total) {
    var fmt = function (n) { return Number(n).toLocaleString('ko-KR'); };
    if (todayEl) todayEl.textContent = fmt(today);
    if (totalEl) totalEl.textContent = fmt(total);
    root.setAttribute('aria-label', '방문자 수: 오늘 ' + fmt(today) + '명, 전체 ' + fmt(total) + '명');
    root.classList.add('is-ready');
  }

  function fail() {
    // 값을 못 읽어오면 어중간한 숫자 대신 배지를 감춥니다.
    root.classList.remove('is-ready');
    root.classList.add('is-hidden');
  }

  function load() {
    var day = kstToday();
    var base = KEY_PREFIX + namespace + '.';
    recordVisit().then(function () {
      return Promise.all([
        countRows(base + day + '.*'),
        countRows(base + '*')
      ]);
    }).then(function (r) {
      paint(r[0], r[1]);
    }).catch(fail);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', load);
  } else {
    load();
  }
})();
