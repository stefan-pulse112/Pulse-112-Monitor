import { useCallback, useEffect, useState } from 'react';
import { authFetch } from '../lib/apiFetch';

function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const output = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; i += 1) {
    output[i] = rawData.charCodeAt(i);
  }
  return output;
}

export interface WebPushState {
  supported: boolean;
  configured: boolean;
  subscribed: boolean;
  busy: boolean;
  checked: boolean;
  statusText: string;
  subscribe: () => Promise<boolean>;
  unsubscribe: () => Promise<boolean>;
  sendTest: () => Promise<boolean>;
}

export function useWebPush(): WebPushState {
  const supported =
    typeof window !== 'undefined' &&
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window;

  const [configured, setConfigured] = useState(false);
  const [publicKey, setPublicKey] = useState<string | null>(null);
  const [subscribed, setSubscribed] = useState(false);
  const [checked, setChecked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [statusText, setStatusText] = useState('');

  useEffect(() => {
    let active = true;
    const init = async () => {
      try {
        const res = await authFetch('/api/push/config');
        if (res.ok) {
          const data = (await res.json()) as {
            configured?: boolean;
            publicKey?: string | null;
            subscribed?: boolean;
          };
          if (active) {
            setConfigured(Boolean(data.configured && data.publicKey));
            setPublicKey(data.publicKey || null);
          }
        }
      } catch {
        // Server config check failed silently
      }

      if (supported) {
        try {
          const reg = await navigator.serviceWorker.getRegistration();
          if (reg) {
            const sub = await reg.pushManager.getSubscription();
            if (active) setSubscribed(Boolean(sub));
          }
        } catch {
          // Ignore SW lookup errors
        }
      }

      if (active) setChecked(true);
    };
    void init();
    return () => {
      active = false;
    };
  }, [supported]);

  const subscribe = useCallback(async (): Promise<boolean> => {
    if (!supported) {
      setStatusText('Deze browser ondersteunt geen Web Push op de achtergrond.');
      return false;
    }
    if (!configured || !publicKey) {
      setStatusText('Web Push op de server is nog niet geconfigureerd (VAPID-sleutels ontbreken).');
      return false;
    }
    setBusy(true);
    setStatusText('');
    try {
      let permission = Notification.permission;
      if (permission === 'default') {
        permission = await Notification.requestPermission();
      }
      if (permission !== 'granted') {
        setStatusText('Toestemming voor meldingen geweigerd in je browser.');
        return false;
      }

      const reg = await navigator.serviceWorker.ready;
      const existing = await reg.pushManager.getSubscription();
      const sub =
        existing ||
        (await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(publicKey),
        }));

      const res = await authFetch('/api/push/subscribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(sub.toJSON()),
      });
      if (!res.ok) {
        setStatusText('Registratie op de push-server mislukt.');
        return false;
      }
      setSubscribed(true);
      setStatusText('Achtergrond-push actief op dit apparaat.');
      return true;
    } catch {
      setStatusText('Kon achtergrond-push niet activeren.');
      return false;
    } finally {
      setBusy(false);
    }
  }, [supported, configured, publicKey]);

  const unsubscribe = useCallback(async (): Promise<boolean> => {
    if (!supported) return false;
    setBusy(true);
    setStatusText('');
    try {
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.getSubscription();
      if (sub) {
        await authFetch('/api/push/unsubscribe', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ endpoint: sub.endpoint }),
        }).catch(() => {});
        await sub.unsubscribe();
      }
      setSubscribed(false);
      setStatusText('Achtergrond-push uitgeschakeld voor dit apparaat.');
      return true;
    } catch {
      setStatusText('Kon abonnement niet opzeggen.');
      return false;
    } finally {
      setBusy(false);
    }
  }, [supported]);

  const sendTest = useCallback(async (): Promise<boolean> => {
    if (!supported || !subscribed) return false;
    setBusy(true);
    setStatusText('');
    try {
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.getSubscription();
      if (!sub) {
        setSubscribed(false);
        setStatusText('Geen actief push-abonnement gevonden.');
        return false;
      }
      const res = await authFetch('/api/push/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          endpoint: sub.endpoint,
          title: 'Pulse 112 Monitor',
          body: 'Testmelding ontvangen op de achtergrond.',
        }),
      });
      if (!res.ok) {
        setStatusText('Testmelding kon niet worden verzonden.');
        return false;
      }
      setStatusText('Testmelding verstuurd.');
      return true;
    } catch {
      setStatusText('Verzenden van testmelding mislukt.');
      return false;
    } finally {
      setBusy(false);
    }
  }, [supported, subscribed]);

  return {
    supported,
    configured,
    subscribed,
    busy,
    checked,
    statusText,
    subscribe,
    unsubscribe,
    sendTest,
  };
}
