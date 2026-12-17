// Student page: explicit state -> render(). Events change state, then render.
// (Lectures 4 and 5: event -> state -> derived data -> rendered interface.)
import * as api from './api.js';
import { renderRequestList, renderFieldErrors, showMessage, fillOptions, countText } from './ui.js';
import { CATEGORIES, STATUSES, validateRequest } from '/shared/rules.js';

const state = {
  requests: [],                       // last list returned by the server
  filters: { q: '', category: '', status: '' },
  loading: true,
  error: null,
  expandedIds: new Set(),             // cards whose details panel is open
  detailsById: new Map(),             // id -> 'loading' | {history} | {error}
};

const els = {
  filters: document.querySelector('#filters'),
  search: document.querySelector('#search'),
  filterCategory: document.querySelector('#filter-category'),
  filterStatus: document.querySelector('#filter-status'),
  count: document.querySelector('#result-count'),
  list: document.querySelector('#request-list'),
  form: document.querySelector('#request-form'),
  formMessage: document.querySelector('#form-message'),
  description: document.querySelector('#description'),
  descriptionCount: document.querySelector('#description-count'),
};

// ---------- render: the single place that turns state into visible UI
function render() {
  const filtered = Object.values(state.filters).some(Boolean);
  if (state.loading) els.count.textContent = 'Loading requests…';
  else if (state.error) els.count.textContent = state.error;
  else els.count.textContent = countText(state.requests.length, filtered);
  els.count.dataset.kind = state.error ? 'error' : 'info';

  renderRequestList(els.list, state.error ? [] : state.requests, {
    expandedIds: state.expandedIds,
    detailsById: state.detailsById,
  });
}

// ---------- data loading (server-side search and filtering)
let loadCounter = 0;
async function loadRequests() {
  const ticket = ++loadCounter;
  state.loading = true;
  render();
  const result = await api.listRequests(state.filters);
  if (ticket !== loadCounter) return; // a newer search already started
  state.loading = false;
  if (result.ok) {
    state.requests = result.data;
    state.error = null;
  } else {
    state.error = result.data?.error ?? `Could not load requests (HTTP ${result.status}).`;
  }
  render();
}

// ---------- J1 events: search, filter, clear, inspect
let searchTimer;
els.search.addEventListener('input', () => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => {
    state.filters.q = els.search.value.trim();
    loadRequests();
  }, 250);
});

els.filters.addEventListener('change', (event) => {
  if (event.target === els.search) return;
  state.filters.category = els.filterCategory.value;
  state.filters.status = els.filterStatus.value;
  loadRequests();
});

// Enter in the search box or the Search button: apply immediately.
els.filters.addEventListener('submit', (event) => {
  event.preventDefault();
  clearTimeout(searchTimer);
  state.filters.q = els.search.value.trim();
  loadRequests();
});

els.filters.addEventListener('reset', () => {
  state.filters = { q: '', category: '', status: '' };
  loadRequests();
});

// Event delegation: one listener handles every "Show details" button.
els.list.addEventListener('click', async (event) => {
  const button = event.target.closest('button[data-action="toggle-details"]');
  if (!button) return;
  const id = Number(button.closest('article').dataset.id);

  if (state.expandedIds.has(id)) {
    state.expandedIds.delete(id);
    render();
  } else {
    state.expandedIds.add(id);
    state.detailsById.set(id, 'loading');
    render();
    const result = await api.getRequest(id);
    state.detailsById.set(id, result.ok ? result.data : { error: result.data?.error ?? 'Could not load details.' });
    render();
  }
  els.list.querySelector(`article[data-id="${id}"] button[data-action="toggle-details"]`)?.focus();
});

// ---------- J2 events: submit a new request
els.description.addEventListener('input', () => {
  els.descriptionCount.textContent = String(els.description.value.trim().length);
});

els.form.addEventListener('submit', async (event) => {
  event.preventDefault();
  const values = Object.fromEntries(new FormData(els.form));

  // Client check = fast feedback only. The server repeats every check.
  const clientErrors = validateRequest(values);
  if (Object.keys(clientErrors).length) {
    renderFieldErrors(els.form, clientErrors);
    showMessage(els.formMessage, 'Please correct the highlighted fields.', 'error');
    return;
  }

  const submit = els.form.querySelector('button[type="submit"]');
  submit.disabled = true;
  showMessage(els.formMessage, 'Sending…', 'info');
  const result = await api.createRequest(values);
  submit.disabled = false;

  if (result.status === 201) {
    renderFieldErrors(els.form, {});
    els.form.reset();
    els.descriptionCount.textContent = '0';
    showMessage(els.formMessage, `Request #${result.data.id} was submitted. Status: ${result.data.status}.`, 'success');
    await loadRequests();
  } else if (result.status === 422) {
    renderFieldErrors(els.form, result.data.fields);
    showMessage(els.formMessage, 'The server rejected some fields. Please correct them.', 'error');
  } else {
    showMessage(els.formMessage, result.data?.error ?? `Request failed (HTTP ${result.status}).`, 'error');
  }
});

// ---------- start
fillOptions(els.filterCategory, Object.entries(CATEGORIES));
fillOptions(document.querySelector('#category'), Object.entries(CATEGORIES));
fillOptions(els.filterStatus, STATUSES.map((s) => [s, s]));
loadRequests();
