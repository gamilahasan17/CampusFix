// Repository: the only module that contains SQL.
// Every value is bound through a ? placeholder; SQL is never built from user input.

const REQUEST_COLUMNS = `id, requester_name AS name, email, location, category,
  description, status, created_at AS createdAt, updated_at AS updatedAt`;

// Escape LIKE wildcards so a search for "100%" means the literal text.
const likePattern = (text) => `%${text.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;

export function createRepository(db) {
  const statements = {
    byId: db.prepare(`SELECT ${REQUEST_COLUMNS} FROM requests WHERE id = ?`),
    insert: db.prepare(`INSERT INTO requests
      (requester_name, email, location, category, description, status)
      VALUES (?, ?, ?, ?, ?, 'Pending')`),
    updateStatus: db.prepare(`UPDATE requests
      SET status = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
      WHERE id = ?`),
    addHistory: db.prepare(`INSERT INTO status_history
      (request_id, from_status, to_status, changed_by) VALUES (?, ?, ?, ?)`),
    history: db.prepare(`SELECT from_status AS "from", to_status AS "to",
      changed_by AS changedBy, changed_at AS changedAt
      FROM status_history WHERE request_id = ? ORDER BY id`),
    remove: db.prepare('DELETE FROM requests WHERE id = ?'),
    staffByName: db.prepare('SELECT id, username, role, salt, hash FROM staff WHERE username = ?'),
    insertStaff: db.prepare('INSERT INTO staff (username, role, salt, hash) VALUES (?, ?, ?, ?)'),
  };

  return {
    transaction: (work) => db.transaction(work),

    // J1: list with optional filters. Only the WHERE clauses are chosen in code;
    // every user-supplied value is bound as a parameter.
    list({ status, category, q } = {}) {
      const where = [];
      const params = [];
      if (status) { where.push('status = ?'); params.push(status); }
      if (category) { where.push('category = ?'); params.push(category); }
      if (q) {
        where.push(`(description LIKE ? ESCAPE '\\' OR location LIKE ? ESCAPE '\\'
          OR requester_name LIKE ? ESCAPE '\\')`);
        const p = likePattern(q);
        params.push(p, p, p);
      }
      const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';
      return db.prepare(`SELECT ${REQUEST_COLUMNS} FROM requests ${clause}
        ORDER BY created_at DESC, id DESC`).all(...params);
    },

    findById: (id) => statements.byId.get(id),
    history: (id) => statements.history.all(id),

    // J2: new rows always start as Pending (fixed in the SQL, not taken from input).
    create({ name, email, location, category, description }) {
      const { lastInsertRowid } = statements.insert.run(name, email, location, category, description);
      return statements.byId.get(Number(lastInsertRowid));
    },

    // J3: returns the number of changed rows so callers can verify the write.
    updateStatus(id, from, to, changedBy) {
      const { changes } = statements.updateStatus.run(to, id);
      if (changes === 1) statements.addHistory.run(id, from, to, changedBy);
      return changes;
    },

    remove: (id) => statements.remove.run(id).changes,

    findStaff: (username) => statements.staffByName.get(username),
    createStaff: (username, role, salt, hash) => statements.insertStaff.run(username, role, salt, hash),
  };
}
