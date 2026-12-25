import { auth } from './firebase';

/**
 * Authenticated fetch wrapper for all protected /api/* routes.
 * Attaches a fresh Firebase Auth ID token in the Authorization header.
 */
export async function authFetch(input: string, init: RequestInit = {}): Promise<Response> {
  if (typeof auth.authStateReady === 'function') {
    await auth.authStateReady();
  }
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Niet ingelogd.');
  }

  const doRequest = async (forceRefresh: boolean): Promise<Response> => {
    const token = await user.getIdToken(forceRefresh);
    const headers = new Headers(init.headers);
    headers.set('Authorization', `Bearer ${token}`);
    headers.set('X-Firebase-Id-Token', token);
    if (init.body && !headers.has('Content-Type')) {
      headers.set('Content-Type', 'application/json');
    }
    return fetch(input, {
      ...init,
      headers,
      cache: 'no-store',
      credentials: 'same-origin',
    });
  };

  const first = await doRequest(false);
  if (first.status === 401) {
    try {
      return await doRequest(true);
    } catch {
      return first;
    }
  }
  return first;
}
