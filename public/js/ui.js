// Rendering helpers. Every user-supplied string is written with textContent,
// never innerHTML, so it is displayed as text and cannot run as markup (XSS defence).
import { CATEGORIES } from '/shared/rules.js';

const el = (tag, className, text) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};

const STATUS_CLASS = { Pending: 'pending', 'In Progress': 'progress', Resolved: 'resolved' };

export function statusBadge(status) {
  const badge = el('span', `badge ${STATUS_CLASS[status] ?? ''}`, status);
  return badge;
}

export function formatDate(iso) {
  const date = new Date(iso);
  return Number.isNaN(date.getTime())
    ? iso
    : date.toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' });
}

export function fillOptions(select, entries) {
  for (const [value, label] of entries) select.append(new Option(label, value));
}

// One request object -> one <li><article> card.
// `actions` is an optional function that returns extra nodes (staff buttons).
export function requestCard(request, { expanded = false, details = null, actions = null } = {}) {
  const item = el('li');
  const article = el('article', 'card');
  article.dataset.id = String(request.id);

  const header = el('div', 'card-header');
  header.append(el('h3', 'card-title', `#${request.id} — ${CATEGORIES[request.category] ?? request.category}`), statusBadge(request.status));

  const meta = el('dl', 'card-meta');
  meta.append(el('dt', null, 'Location'), el('dd', null, request.location));
  meta.append(el('dt', null, 'Reported'), el('dd', null, formatDate(request.createdAt)));

  const description = el('p', 'card-description', request.description);

  const panelId = `details-${request.id}`;
  const toggle = el('button', 'button link', expanded ? 'Hide details' : 'Show details');
  toggle.type = 'button';
  toggle.dataset.action = 'toggle-details';
  toggle.setAttribute('aria-expanded', String(expanded));
  toggle.setAttribute('aria-controls', panelId);

  const panel = el('div', 'card-details');
  panel.id = panelId;
  panel.hidden = !expanded;
  if (expanded) panel.append(detailsContent(request, details));

  article.append(header, meta, description, toggle, panel);
  if (actions) {
    const bar = el('div', 'card-actions');
    bar.append(...actions(request));
    if (bar.childElementCount) article.append(bar);
  }
  item.append(article);
  return item;
}

function detailsContent(request, details) {
  const wrap = el('div');
  const meta = el('dl', 'card-meta');
  meta.append(el('dt', null, 'Reported by'), el('dd', null, request.name));
  meta.append(el('dt', null, 'Last updated'), el('dd', null, formatDate(request.updatedAt)));
  wrap.append(meta);

  if (details === 'loading') {
    wrap.append(el('p', 'muted', 'Loading history…'));
  } else if (details?.history) {
    wrap.append(el('h4', null, 'Status history'));
    if (details.history.length === 0) {
      wrap.append(el('p', 'muted', 'No status changes yet.'));
    } else {
      const list = el('ol', 'history');
      for (const step of details.history) {
        list.append(el('li', null, `${step.from} → ${step.to} (${formatDate(step.changedAt)})`));
      }
      wrap.append(list);
    }
  } else if (details?.error) {
    wrap.append(el('p', 'error-text', details.error));
  }
  return wrap;
}

// Replace the whole list from the current state (repeatable render).
export function renderRequestList(container, requests, options = {}) {
  const { expandedIds = new Set(), detailsById = new Map(), actions = null } = options;
  container.replaceChildren(...requests.map((request) => requestCard(request, {
    expanded: expandedIds.has(request.id),
    details: detailsById.get(request.id) ?? null,
    actions,
  })));
}

export function countText(count, filtered) {
  if (count === 0) return filtered ? 'No requests match your search or filters.' : 'No maintenance requests yet.';
  return `${count} request${count === 1 ? '' : 's'}${filtered ? ' match your filters' : ''}`;
}

export function showMessage(node, text, kind = 'info') {
  node.textContent = text;
  node.dataset.kind = kind;
}

// Show per-field messages next to the matching controls and mark them invalid.
export function renderFieldErrors(form, errors = {}) {
  for (const control of form.querySelectorAll('input, select, textarea')) {
    const message = errors[control.name];
    const box = form.querySelector(`#${control.id}-error`);
    if (message) control.setAttribute('aria-invalid', 'true');
    else control.removeAttribute('aria-invalid');
    if (box) {
      box.textContent = message ?? '';
      box.hidden = !message;
    }
  }
  const first = form.querySelector('[aria-invalid="true"]');
  if (first) first.focus();
}

export { el };
