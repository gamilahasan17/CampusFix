// Shared CampusFix domain rules.
// This module is pure: no DOM, no HTTP, no SQL. The browser imports it for fast
// feedback (UX); the server imports the SAME rules and is the only authority
// that decides whether data may be stored (Lectures 2, 6, 8 and 9).

export const STATUSES = ['Pending', 'In Progress', 'Resolved'];

export const CATEGORIES = {
  furniture: 'Broken furniture',
  electrical: 'Electrical fault',
  plumbing: 'Plumbing issue',
  internet: 'Internet problem',
};

export const UNIVERSITY_EMAIL_DOMAIN = 'msa.edu.eg';

export const LIMITS = {
  nameMin: 2,
  nameMax: 80,
  locationMin: 2,
  locationMax: 120,
  descriptionMin: 20,
  descriptionMax: 1000,
  emailMax: 120,
  searchMax: 100,
};

// Workflow: Pending -> In Progress -> Resolved. Resolved is final.
const NEXT_STATUS = {
  Pending: 'In Progress',
  'In Progress': 'Resolved',
  Resolved: null,
};

export function nextStatus(current) {
  return NEXT_STATUS[current] ?? null;
}

// Business rule used by the service before any UPDATE.
// Returns null when the transition is allowed, otherwise a stable reason code.
export function checkTransition(current, requested) {
  if (!STATUSES.includes(requested)) return 'INVALID_STATUS';
  if (current === requested) return 'NO_CHANGE';
  if (NEXT_STATUS[current] !== requested) return 'INVALID_TRANSITION';
  return null;
}

// Normalise raw input into the shape we validate and store (trim strings).
export function normalizeRequest(values = {}) {
  const text = (v) => (typeof v === 'string' ? v.trim() : v);
  return {
    name: text(values.name),
    email: typeof values.email === 'string' ? values.email.trim().toLowerCase() : values.email,
    location: text(values.location),
    category: text(values.category),
    description: text(values.description),
  };
}

const EMAIL_PATTERN = /^[a-z0-9._%+-]+@([a-z0-9-]+\.)+[a-z]{2,}$/;

// Input validation for a new maintenance request.
// Returns an object of field -> message; an empty object means valid.
export function validateRequest(raw) {
  const v = normalizeRequest(raw);
  const errors = {};

  if (typeof v.name !== 'string' || v.name.length === 0) {
    errors.name = 'Name is required.';
  } else if (v.name.length < LIMITS.nameMin || v.name.length > LIMITS.nameMax) {
    errors.name = `Name must be ${LIMITS.nameMin}–${LIMITS.nameMax} characters.`;
  }

  if (typeof v.email !== 'string' || v.email.length === 0) {
    errors.email = 'University email is required.';
  } else if (v.email.length > LIMITS.emailMax || !EMAIL_PATTERN.test(v.email)) {
    errors.email = 'Enter a valid email address.';
  } else if (!v.email.endsWith(`@${UNIVERSITY_EMAIL_DOMAIN}`)) {
    errors.email = `Use your university email ending in @${UNIVERSITY_EMAIL_DOMAIN}.`;
  }

  if (typeof v.location !== 'string' || v.location.length === 0) {
    errors.location = 'Location is required.';
  } else if (v.location.length < LIMITS.locationMin || v.location.length > LIMITS.locationMax) {
    errors.location = `Location must be ${LIMITS.locationMin}–${LIMITS.locationMax} characters.`;
  }

  if (typeof v.category !== 'string' || !Object.hasOwn(CATEGORIES, v.category)) {
    errors.category = 'Choose one of the listed categories.';
  }

  if (typeof v.description !== 'string' || v.description.length === 0) {
    errors.description = 'Description is required.';
  } else if (v.description.length < LIMITS.descriptionMin) {
    errors.description = `Description must be at least ${LIMITS.descriptionMin} characters (currently ${v.description.length}).`;
  } else if (v.description.length > LIMITS.descriptionMax) {
    errors.description = `Description must be at most ${LIMITS.descriptionMax} characters.`;
  }

  return errors;
}
