// Staff page (J3): sign in, review requests, move them through the workflow.
// Hiding buttons is only a convenience: the server re-checks identity, CSRF
// token, role and the workflow rule on every write (Lecture 11).
import * as api from './api.js';
import { renderRequestList, showMessage, fillOptions, countText, el } from './ui.js';
import { STATUSES, nextStatus } from '/shared/rules.js';

const state = {
  user: null,          // { username, role } from the server session
  csrfToken: null,     // sent in X-CSRF-Token on every write
  requests: [],
  filters: { q: '', status: '' },
  busyId: null,        // request currently being updated
  expandedIds: new Set(),
  detailsById: new Map(),
};

const els = {
  signin: document.querySelector('#signin'),
  loginForm: document.querySelector('#login-form'),
  loginMessage: document.querySelector('#login-message'),
  dashboard: document.querySelector('#dashboard'),
  who: document.querySelector('#who'),
  role: document.querySelector('#role'),
  logout: document.querySelector('#logout'),
  filters: document.querySelector('#staff-filters'),
  search: document.querySelector('#staff-search'),
  status: document.querySelector('#staff-status'),
  message: document.querySelector('#staff-message'),
  count: document.querySelector('#staff-count'),
  list: document.querySelector('#staff-list'),
};

const ACTION_LABEL = { 'In Progress': 'Start work', Resolved: 'Mark resolved' };

function actionsFor(request) {
  const nodes = [];
  const next = nextStatus(request.status);
  if (next) {
    const button = el('button', 'button small', ACTION_LABEL[next]);
    button.type = 'button';
    button.dataset.action = 'advance';
    button.dataset.status = next;
    button.disabled = state.busyId === request.id;
    button.setAttribute('aria-label', `${ACTION_LABEL[next]} on request #${request.id}`);
    nodes.push(button);
  }
  if (state.user?.role === 'admin') {
    const remove = el('button', 'button small danger', 'Delete');
    remove.type = 'button';
    remove.dataset.action = 'delete';
    remove.setAttribute('aria-label', `Delete request #${request.id}`);
    nodes.push(remove);
  }
  return nodes;
}

function render() {
  const signedIn = Boolean(state.user);
  els.signin.hidden = signedIn;
  els.dashboard.hidden = !signedIn;
  if (!signedIn) return;
  els.who.textContent = state.user.username;
  els.role.textContent = state.user.role;
  els.count.textContent = countText(state.requests.length, Object.values(state.filters).some(Boolean));
  renderRequestList(els.list, state.requests, {
    actions: actionsFor,
    expandedIds: state.expandedIds,
    detailsById: state.detailsById,
  });
}

async function loadRequests() {
  const result = await api.listRequests(state.filters);
  if (result.ok) state.requests = result.data;
  else showMessage(els.message, result.data?.error ?? `Could not load requests (HTTP ${result.status}).`, 'error');
  render();
}

function signedOut(message, kind = 'info') {
  state.user = null;
  state.csrfToken = null;
  state.requests = [];
  render();
  showMessage(els.loginMessage, message, kind);
  document.querySelector('#username').focus();
}

// ---------- sign in / sign out
els.loginForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const { username, password } = Object.fromEntries(new FormData(els.loginForm));
  showMessage(els.loginMessage, 'Signing in…');
  const result = await api.login(username, password);
  els.loginForm.reset();
  if (!result.ok) {
    showMessage(els.loginMessage, result.data?.error ?? `Sign-in failed (HTTP ${result.status}).`, 'error');
    return;
  }
  state.user = result.data.user;
  state.csrfToken = result.data.csrfToken;
  showMessage(els.loginMessage, '');
  await loadRequests();
  showMessage(els.message, `Welcome, ${state.user.username}.`, 'success');
  els.dashboard.querySelector('h2').focus();
});

els.logout.addEventListener('click', async () => {
  await api.logout(state.csrfToken);
  signedOut('You have signed out.');
});

// ---------- filters
let timer;
els.search.addEventListener('input', () => {
  clearTimeout(timer);
  timer = setTimeout(() => { state.filters.q = els.search.value.trim(); loadRequests(); }, 250);
});
els.status.addEventListener('change', () => { state.filters.status = els.status.value; loadRequests(); });
els.filters.addEventListener('submit', (event) => {
  event.preventDefault();
  clearTimeout(timer);
  state.filters.q = els.search.value.trim();
  loadRequests();
});

// ---------- J3: delegated actions on the list
els.list.addEventListener('click', async (event) => {
  const button = event.target.closest('button[data-action]');
  if (!button) return;
  const id = Number(button.closest('article').dataset.id);
  const action = button.dataset.action;

  if (action === 'toggle-details') {
    if (state.expandedIds.has(id)) state.expandedIds.delete(id);
    else {
      state.expandedIds.add(id);
      const result = await api.getRequest(id);
      state.detailsById.set(id, result.ok ? result.data : { error: result.data?.error });
    }
    render();
    return;
  }

  let result;
  if (action === 'advance') {
    state.busyId = id;
    render();
    result = await api.updateStatus(id, button.dataset.status, state.csrfToken);
    state.busyId = null;
  } else if (action === 'delete') {
    if (!window.confirm(`Delete request #${id}? This cannot be undone.`)) return;
    result = await api.deleteRequest(id, state.csrfToken);
  } else {
    return;
  }

  if (result.status === 401) return signedOut('Your session has ended. Please sign in again.', 'error');

  if (result.ok) {
    const text = action === 'delete'
      ? `Request #${id} was deleted.`
      : `Request #${id} is now ${result.data.status}.`;
    showMessage(els.message, text, 'success');
    state.detailsById.delete(id);
  } else {
    showMessage(els.message, result.data?.error ?? `Update failed (HTTP ${result.status}).`, 'error');
  }
  // Re-read from the server so the screen shows the stored state, not a guess.
  await loadRequests();
  els.list.querySelector(`article[data-id="${id}"] button`)?.focus();
});

// ---------- start: restore an existing session if the cookie is still valid
fillOptions(els.status, STATUSES.map((s) => [s, s]));
const session = await api.me();
if (session.ok) {
  state.user = session.data.user;
  state.csrfToken = session.data.csrfToken;
  await loadRequests();
} else {
  render();
}
