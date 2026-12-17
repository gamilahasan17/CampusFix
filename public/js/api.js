// HTTP adapter: the only client module that calls fetch().
// It always returns { ok, status, data } so callers can react to the real
// HTTP outcome instead of assuming success (Lectures 7 and 8).

async function call(method, url, { body, csrfToken } = {}) {
  const headers = { Accept: 'application/json' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (csrfToken) headers['X-CSRF-Token'] = csrfToken;

  let response;
  try {
    response = await fetch(url, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      credentials: 'same-origin',
    });
  } catch {
    return { ok: false, status: 0, data: { error: 'Network error: the server could not be reached.' } };
  }

  let data = null;
  if (response.status !== 204) {
    try { data = await response.json(); } catch { data = null; }
  }
  return { ok: response.ok, status: response.status, data };
}

export function listRequests(filters = {}) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) if (value) params.set(key, value);
  const query = params.toString();
  return call('GET', `/api/requests${query ? `?${query}` : ''}`);
}

export const getRequest = (id) => call('GET', `/api/requests/${encodeURIComponent(id)}`);
export const createRequest = (values) => call('POST', '/api/requests', { body: values });
export const updateStatus = (id, status, csrfToken) =>
  call('PATCH', `/api/requests/${encodeURIComponent(id)}`, { body: { status }, csrfToken });
export const deleteRequest = (id, csrfToken) =>
  call('DELETE', `/api/requests/${encodeURIComponent(id)}`, { csrfToken });

export const login = (username, password) => call('POST', '/api/auth/login', { body: { username, password } });
export const me = () => call('GET', '/api/auth/me');
export const logout = (csrfToken) => call('POST', '/api/auth/logout', { csrfToken });
