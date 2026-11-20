let onUnauthorized: (() => void) | undefined;

export function configureUnauthorized(actions: {
  logOut: () => void; clear: () => void; navigate: () => void;
}) {
  const handler = () => { actions.logOut(); actions.clear(); actions.navigate(); };
  onUnauthorized = handler;
  return () => { if (onUnauthorized === handler) onUnauthorized = undefined; };
}

export async function authFetch(input: RequestInfo | URL, init: RequestInit = {}) {
  const headers = new Headers(init.headers);
  const token = headers.get("Authorization");
  if (token) headers.set("Authorization", `Bearer ${token.replace(/^Bearer\s+/i, "")}`);
  else headers.delete("Authorization");
  const response = await fetch(input, { ...init, headers });
  if (response.status === 401) {
    onUnauthorized?.();
    throw new Error("Session expired. Please sign in again.");
  }
  return response;
}
