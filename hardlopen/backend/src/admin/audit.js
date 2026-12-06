const fs = require('fs');
const path = require('path');

// Auditlog van schrijfacties op de admin-API: één JSON-regel per verzoek in
// <dataDir>/admin-audit.jsonl. Bewust zonder inhoud en zonder token.
// Bij 5 MB wordt het bestand naar .1 verschoven (één oud bestand).
const MAX_BYTES = 5 * 1024 * 1024;

function createAuditLog({ file, maxBytes = MAX_BYTES, log = console.log, warn = console.warn } = {}) {
  let disabled = !file;
  let warned = false;

  function rotateIfNeeded() {
    try {
      if (fs.statSync(file).size >= maxBytes) fs.renameSync(file, `${file}.1`);
    } catch (err) {
      if (err.code !== 'ENOENT') throw err;
    }
  }

  function write(entry) {
    const line = JSON.stringify(entry);
    log(`admin-api ${entry.method} ${entry.collection || '-'}${entry.id ? `/${entry.id}` : ''} ${entry.status} scope=${entry.scope || '-'} req=${entry.requestId}`);
    if (disabled) return;
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      rotateIfNeeded();
      fs.appendFileSync(file, `${line}\n`, { mode: 0o600 });
    } catch (err) {
      // Bv. een alleen-lezen bestandssysteem (standalone): dan alleen stdout.
      if (!warned) warn(`Kan auditlog ${file} niet schrijven (${err.message}); alleen nog naar de log.`);
      warned = true;
      disabled = true;
    }
  }

  return { write, file };
}

module.exports = { createAuditLog, MAX_BYTES };
