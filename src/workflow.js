/* Candidate workflow engine. Works in Node (require) and in the browser (window.Workflow).
 * No dependencies. Practice data only. */
(function (root) {
  'use strict';

  const FIELDS = ['application_id', 'role', 'status', 'submitted_date', 'reviewer_role'];
  const ENUMS = {
    role: ['owner', 'agent', 'requester'],
    status: ['pending', 'open', 'closed'],
    reviewer_role: ['recruiter', 'viewer'],
  };
  const ID_RE = /^APPLICATION-[0-9]{4}$/;
  const ISO_RE = /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?)?$/;
  const PLACEHOLDER_DATE_RE = /^Submitted Date [0-9]+$/;

  // Minimal RFC-4180 CSV parser (handles quotes, commas and newlines in quotes).
  function parseCSV(text) {
    const rows = [];
    let row = [], field = '', q = false;
    text = String(text || '').replace(/^﻿/, '');
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (q) {
        if (c === '"' && text[i + 1] === '"') { field += '"'; i++; }
        else if (c === '"') q = false;
        else field += c;
      } else if (c === '"') q = true;
      else if (c === ',') { row.push(field); field = ''; }
      else if (c === '\n' || c === '\r') {
        if (c === '\r' && text[i + 1] === '\n') i++;
        row.push(field); rows.push(row); row = []; field = '';
      } else field += c;
    }
    if (field !== '' || row.length) { row.push(field); rows.push(row); }
    const nonEmpty = rows.filter(r => r.some(v => v.trim() !== ''));
    if (!nonEmpty.length) return { header: [], records: [] };
    const header = nonEmpty[0].map(h => h.trim());
    const records = nonEmpty.slice(1).map(r => {
      const o = {};
      header.forEach((h, i) => { o[h] = r[i] === undefined ? '' : r[i]; });
      return o;
    });
    return { header, records };
  }

  function toCSV(header, records) {
    const esc = v => {
      const s = v == null ? '' : String(v);
      return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
    };
    return [header.map(esc).join(',')]
      .concat(records.map(r => header.map(h => esc(r[h])).join(',')))
      .join('\n') + '\n';
  }

  // Validate one record. Values are checked as-is; nothing is trimmed or replaced.
  function validateRecord(rec) {
    const errors = [], warnings = [];
    for (const f of FIELDS) {
      if (rec[f] === undefined || rec[f] === null || String(rec[f]).trim() === '') {
        errors.push({ code: 'E_REQUIRED', field: f, message: f + ' is missing or empty' });
      }
    }
    for (const k of Object.keys(rec)) {
      if (!FIELDS.includes(k)) warnings.push({ code: 'W_UNKNOWN_FIELD', field: k, message: 'Unexpected field ' + k });
    }
    const present = f => rec[f] !== undefined && rec[f] !== null && String(rec[f]).trim() !== '';
    if (present('application_id') && !ID_RE.test(rec.application_id)) {
      errors.push({ code: 'E_ID_FORMAT', field: 'application_id', message: 'Expected APPLICATION-NNNN, got "' + rec.application_id + '"' });
    }
    for (const f of Object.keys(ENUMS)) {
      if (present(f) && !ENUMS[f].includes(rec[f])) {
        errors.push({ code: 'E_ENUM', field: f, message: f + ' "' + rec[f] + '" not in [' + ENUMS[f].join(', ') + ']' });
      }
    }
    if (present('submitted_date')) {
      if (ISO_RE.test(rec.submitted_date)) { /* ok */ }
      else if (PLACEHOLDER_DATE_RE.test(rec.submitted_date)) {
        warnings.push({ code: 'W_DATE_PLACEHOLDER', field: 'submitted_date', message: 'Placeholder "' + rec.submitted_date + '" is not ISO 8601; preserved as-is' });
      } else {
        errors.push({ code: 'E_DATE_FORMAT', field: 'submitted_date', message: 'Not ISO 8601 or known placeholder: "' + rec.submitted_date + '"' });
      }
    }
    if (rec.status === 'open' && rec.reviewer_role === 'viewer') {
      warnings.push({ code: 'W_OPEN_NO_RECRUITER', field: 'reviewer_role', message: 'Application is open but only a viewer is assigned; nobody can progress it' });
    }
    return { valid: errors.length === 0, errors, warnings };
  }

  // Validate a whole dataset (adds file-level checks).
  function validateDataset(header, records) {
    const fileErrors = [];
    if (!header.length) fileErrors.push({ code: 'E_EMPTY_FILE', message: 'File is empty (no header row)' });
    else {
      const missingCols = FIELDS.filter(f => !header.includes(f));
      if (missingCols.length) fileErrors.push({ code: 'E_MISSING_COLUMNS', message: 'Missing columns: ' + missingCols.join(', ') });
      if (!records.length) fileErrors.push({ code: 'E_NO_RECORDS', message: 'Header present but no data rows' });
    }
    const seen = new Map();
    const results = records.map((r, i) => {
      const v = validateRecord(r);
      const id = r.application_id;
      if (id) {
        if (seen.has(id)) {
          v.errors.push({ code: 'E_DUPLICATE_ID', field: 'application_id', message: 'Duplicate of row ' + seen.get(id) });
          v.valid = false;
        } else seen.set(id, i + 2); // +2: 1-based and header row
      }
      return v;
    });
    const count = (key, code) => results.reduce((n, r) => n + r[key].filter(x => x.code === code).length, 0);
    return {
      fileErrors,
      results,
      summary: {
        records: records.length,
        valid: results.filter(r => r.valid).length,
        invalid: results.filter(r => !r.valid).length,
        warnings_date_placeholder: count('warnings', 'W_DATE_PLACEHOLDER'),
        warnings_open_no_recruiter: count('warnings', 'W_OPEN_NO_RECRUITER'),
      },
    };
  }

  function sideOfRole(role) {
    if (ENUMS.role.includes(role)) return 'candidate_side';
    if (ENUMS.reviewer_role.includes(role)) return 'recruiter_side';
    return null;
  }

  // Decide whether actorRole may move rec to toStatus. Returns a decision object; never mutates rec.
  function checkTransition(config, rec, actorRole, toStatus) {
    const deny = (code, message) => ({ allowed: false, code, message, from: rec && rec.status, to: toStatus, actor: actorRole });
    const v = validateRecord(rec || {});
    if (!v.valid) return deny('INVALID_RECORD', 'Record fails validation: ' + v.errors.map(e => e.code + '(' + e.field + ')').join(', '));
    const side = sideOfRole(actorRole);
    if (!side) return deny('UNKNOWN_ACTOR', 'Unknown actor role "' + actorRole + '"');
    if (!config.states[toStatus]) return deny('UNKNOWN_STATE', 'Unknown target status "' + toStatus + '"');
    const from = rec.status;
    if (from === toStatus) return deny('NO_CHANGE', 'Already ' + from);
    if (config.states[from].terminal) return deny('TERMINAL_STATE', '"' + from + '" is terminal; it cannot be reopened');
    const assigned = side === 'candidate_side' ? rec.role : rec.reviewer_role;
    if (assigned !== actorRole) return deny('NOT_ASSIGNED', actorRole + ' is not the ' + (side === 'candidate_side' ? 'candidate-side role' : 'assigned reviewer') + ' on this application (record has ' + assigned + ')');
    const rule = config.transitions.find(t => t.from === from && t.to === toStatus && t.side === side && t.allowed_roles.includes(actorRole));
    if (!rule) {
      const exists = config.transitions.some(t => t.from === from && t.to === toStatus);
      return deny(exists ? 'ROLE_NOT_PERMITTED' : 'NO_SUCH_TRANSITION',
        exists ? actorRole + ' may not move ' + from + ' -> ' + toStatus : 'No transition ' + from + ' -> ' + toStatus + ' exists');
    }
    return { allowed: true, code: 'OK', action: rule.action, message: actorRole + ' performed ' + rule.action + ': ' + from + ' -> ' + toStatus, from, to: toStatus, actor: actorRole };
  }

  // Apply a transition: returns a NEW record (input untouched) plus the decision.
  function applyTransition(config, rec, actorRole, toStatus) {
    const decision = checkTransition(config, rec, actorRole, toStatus);
    const record = decision.allowed ? Object.assign({}, rec, { status: toStatus }) : Object.assign({}, rec);
    return { decision, record };
  }

  // Actions available to a given role right now.
  function availableActions(config, rec, actorRole) {
    return Object.keys(config.states)
      .map(s => checkTransition(config, rec, actorRole, s))
      .filter(d => d.allowed)
      .map(d => d.action + '->' + d.to);
  }

  // Original -> output: keep every original column untouched, append derived columns.
  function deriveOutput(config, header, records) {
    const ds = validateDataset(header, records);
    const outHeader = header.concat(['candidate_view', 'recruiter_view', 'candidate_actions', 'reviewer_actions', 'is_valid', 'issues']);
    const out = records.map((r, i) => {
      const res = ds.results[i];
      const st = config.states[r.status];
      return Object.assign({}, r, {
        candidate_view: st ? st.candidate_label : '',
        recruiter_view: st ? st.recruiter_label : '',
        candidate_actions: res.valid ? (availableActions(config, r, r.role).join(' | ') || 'none') : 'blocked',
        reviewer_actions: res.valid ? (availableActions(config, r, r.reviewer_role).join(' | ') || 'none') : 'blocked',
        is_valid: res.valid ? 'yes' : 'no',
        issues: res.errors.concat(res.warnings).map(x => x.code).join(' | '),
      });
    });
    return { header: outHeader, records: out, validation: ds };
  }

  const api = { FIELDS, ENUMS, parseCSV, toCSV, validateRecord, validateDataset, checkTransition, applyTransition, availableActions, deriveOutput };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Workflow = api;
})(typeof window !== 'undefined' ? window : globalThis);
