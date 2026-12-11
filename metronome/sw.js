// 홈 화면 앱 설치에 필요한 최소 서비스 워커. 캐시를 쓰지 않고 항상 네트워크에서 받아옵니다.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  e.respondWith(fetch(e.request).catch(() => caches.match(e.request)));
});
