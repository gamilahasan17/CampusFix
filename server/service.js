// Service layer: coordinates validation, business rules and the repository.
// It knows nothing about HTTP; it returns stable outcome codes that the
// routes translate into status codes (Lecture 9: controller -> service -> repository).
import { validateRequest, normalizeRequest, checkTransition, STATUSES, CATEGORIES, LIMITS } from '../shared/rules.js';

export function createService(repo) {
  return {
    listRequests(query = {}) {
      const filters = {};
      const errors = {};
      if (query.status !== undefined && query.status !== '') {
        if (!STATUSES.includes(query.status)) errors.status = `status must be one of: ${STATUSES.join(', ')}`;
        else filters.status = query.status;
      }
      if (query.category !== undefined && query.category !== '') {
        if (!Object.hasOwn(CATEGORIES, query.category)) errors.category = 'Unknown category.';
        else filters.category = query.category;
      }
      if (query.q !== undefined) {
        const q = String(query.q).trim();
        if (q.length > LIMITS.searchMax) errors.q = `Search text must be at most ${LIMITS.searchMax} characters.`;
        else if (q) filters.q = q;
      }
      if (Object.keys(errors).length) return { ok: false, code: 'INVALID_INPUT', errors };
      return { ok: true, requests: repo.list(filters) };
    },

    getRequest(id) {
      const request = repo.findById(id);
      if (!request) return { ok: false, code: 'NOT_FOUND' };
      return { ok: true, request: { ...request, history: repo.history(id) } };
    },

    // J2. Any client-supplied "status" is ignored: the stored status is always Pending.
    createRequest(body) {
      const errors = validateRequest(body);
      if (Object.keys(errors).length) return { ok: false, code: 'INVALID_INPUT', errors };
      return { ok: true, request: repo.create(normalizeRequest(body)) };
    },

    // J3. Read the current status and write the new one inside ONE transaction,
    // so two staff members cannot both "start" the same request (Lecture 10).
    changeStatus(id, requested, actor) {
      if (!STATUSES.includes(requested)) {
        return { ok: false, code: 'INVALID_INPUT', errors: { status: `status must be one of: ${STATUSES.join(', ')}` } };
      }
      return repo.transaction(() => {
        const current = repo.findById(id);
        if (!current) return { ok: false, code: 'NOT_FOUND' };
        const reason = checkTransition(current.status, requested);
        if (reason) return { ok: false, code: reason, current: current.status };
        const changes = repo.updateStatus(id, current.status, requested, actor.username);
        if (changes !== 1) throw new Error(`Expected 1 updated row, got ${changes}`);
        return { ok: true, request: repo.findById(id) };
      });
    },

    deleteRequest(id) {
      return repo.remove(id) === 1 ? { ok: true } : { ok: false, code: 'NOT_FOUND' };
    },
  };
}
