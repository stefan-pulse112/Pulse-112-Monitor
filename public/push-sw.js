// Custom Web Push handler imported into the Workbox Service Worker
self.addEventListener('push', (event) => {
  if (!event.data) return;
  let payload = {
    title: 'Pulse 112 Monitor',
    body: 'Nieuwe melding ontvangen',
    tag: 'pulse112-push',
    url: '/',
  };
  try {
    const parsed = event.data.json();
    payload = {
      title: typeof parsed.title === 'string' && parsed.title ? parsed.title : payload.title,
      body: typeof parsed.body === 'string' && parsed.body ? parsed.body : payload.body,
      tag: typeof parsed.tag === 'string' && parsed.tag ? parsed.tag : payload.tag,
      url: typeof parsed.url === 'string' && parsed.url.startsWith('/') ? parsed.url : '/',
    };
  } catch {
    try {
      const txt = event.data.text();
      if (txt) payload.body = txt;
    } catch {
      // Keep default payload
    }
  }

  event.waitUntil(
    self.registration.showNotification(payload.title, {
      body: payload.body,
      icon: '/pwa-192x192.png',
      badge: '/pwa-192x192.png',
      tag: payload.tag,
      data: { url: payload.url },
      renotify: true,
    })
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetUrl =
    event.notification.data && typeof event.notification.data.url === 'string' && event.notification.data.url.startsWith('/')
      ? event.notification.data.url
      : '/';

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if ('focus' in client) {
          return client.focus();
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
      return undefined;
    })
  );
});
