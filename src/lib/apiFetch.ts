import { auth } from './firebase';

/**
 * Authenticated fetch wrapper for all protected /api/* routes.
 * Attaches a fresh Firebase Auth ID token in the Authorization header.
 */
export async function authFetch(input: string, init: RequestInit = {}): Promise<Response> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Niet ingelogd.');
  }
  const token = await user.getIdToken();
  const headers = new Headers(init.headers);
  headers.set('Authorization', `Bearer ${token}`);
  if (init.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  return fetch(input, {
    ...init,
    headers,
    credentials: 'same-origin',
  });
}
