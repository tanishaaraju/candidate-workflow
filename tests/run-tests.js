// Validation tests. Usage: node tests/run-tests.js
// Writes output/validation-results.csv (same columns as validation-template.csv) and output/test-log.txt.
// A test is marked PASS only when the observed result equals the expected result.
const fs = require('fs');
const path = require('path');
const W = require('../src/workflow');

const root = path.join(__dirname, '..');
const config = JSON.parse(fs.readFileSync(path.join(root, 'workflow', 'workflow.json'), 'utf8'));
const practice = W.parseCSV(fs.readFileSync(path.join(root, 'input', 'practice-data.csv'), 'utf8'));
const byId = id => practice.records.find(r => r.application_id === id);

const log = [];
const L = s => log.push(s);
const decisionStr = d => (d.allowed ? 'ALLOWED ' : 'DENIED ') + d.code;

const tests = [
  {
    id: 'T01', name: 'Normal input',
    detail: 'Assigned recruiter starts review on APPLICATION-0001 (pending, reviewer_role=recruiter)',
    expected: 'ALLOWED OK; status pending -> open; original record unchanged',
    run() {
      const rec = byId('APPLICATION-0001');
      const { decision, record } = W.applyTransition(config, rec, 'recruiter', 'open');
      return { observed: decisionStr(decision) + '; status ' + rec.status + ' -> ' + record.status + (rec.status === 'pending' ? '; original record unchanged' : '; ORIGINAL MUTATED'), raw: { decision, record } };
    },
  },
  {
    id: 'T02', name: 'Missing or empty input',
    detail: 'SYNTHETIC record SYN-T02 = APPLICATION-0001 with status set to "" (empty); recruiter tries to start review',
    expected: 'DENIED INVALID_RECORD; E_REQUIRED(status); empty value not replaced',
    run() {
      const rec = Object.assign({}, byId('APPLICATION-0001'), { status: '' });
      const v = W.validateRecord(rec);
      const d = W.checkTransition(config, rec, 'recruiter', 'open');
      return { observed: decisionStr(d) + '; ' + v.errors.map(e => e.code + '(' + e.field + ')').join(', ') + (rec.status === '' ? '; empty value not replaced' : '; VALUE REPLACED'), raw: { validation: v, decision: d } };
    },
  },
  {
    id: 'T03', name: 'Constraint violation',
    detail: 'viewer tries to start review on APPLICATION-0002 (pending, reviewer_role=viewer)',
    expected: 'DENIED ROLE_NOT_PERMITTED; status stays pending',
    run() {
      const rec = byId('APPLICATION-0002');
      const { decision, record } = W.applyTransition(config, rec, 'viewer', 'open');
      return { observed: decisionStr(decision) + '; status stays ' + record.status, raw: { decision } };
    },
  },
  {
    id: 'T04', name: 'Constraint violation: reopen closed',
    detail: 'Assigned recruiter tries closed -> open on APPLICATION-0004',
    expected: 'DENIED TERMINAL_STATE',
    run() { const d = W.checkTransition(config, byId('APPLICATION-0004'), 'recruiter', 'open'); return { observed: decisionStr(d), raw: d }; },
  },
  {
    id: 'T05', name: 'Constraint violation: unassigned reviewer',
    detail: 'recruiter tries to start review on APPLICATION-0003, whose assigned reviewer is viewer',
    expected: 'DENIED NOT_ASSIGNED',
    run() { const d = W.checkTransition(config, byId('APPLICATION-0003'), 'recruiter', 'open'); return { observed: decisionStr(d), raw: d }; },
  },
  {
    id: 'T06', name: 'Candidate permission: owner withdraws',
    detail: 'owner withdraws APPLICATION-0016 (open)',
    expected: 'ALLOWED OK; action withdraw; status open -> closed',
    run() {
      const rec = byId('APPLICATION-0016');
      const { decision, record } = W.applyTransition(config, rec, 'owner', 'closed');
      return { observed: decisionStr(decision) + '; action ' + decision.action + '; status ' + rec.status + ' -> ' + record.status, raw: decision };
    },
  },
  {
    id: 'T07', name: 'Candidate permission: agent cannot withdraw from open',
    detail: 'agent tries to withdraw APPLICATION-0011 (open)',
    expected: 'DENIED ROLE_NOT_PERMITTED',
    run() { const d = W.checkTransition(config, byId('APPLICATION-0011'), 'agent', 'closed'); return { observed: decisionStr(d), raw: d }; },
  },
  {
    id: 'T08', name: 'Candidate permission: requester is read-only',
    detail: 'requester tries to withdraw APPLICATION-0006 (pending)',
    expected: 'DENIED ROLE_NOT_PERMITTED',
    run() { const d = W.checkTransition(config, byId('APPLICATION-0006'), 'requester', 'closed'); return { observed: decisionStr(d), raw: d }; },
  },
  {
    id: 'T09', name: 'Invalid value',
    detail: 'SYNTHETIC record SYN-T09 = APPLICATION-0008 with status "hired" (not in enum)',
    expected: 'invalid; E_ENUM(status)',
    run() {
      const v = W.validateRecord(Object.assign({}, byId('APPLICATION-0008'), { status: 'hired' }));
      return { observed: (v.valid ? 'valid' : 'invalid') + '; ' + v.errors.map(e => e.code + '(' + e.field + ')').join(', '), raw: v };
    },
  },
  {
    id: 'T10', name: 'Empty file',
    detail: 'SYNTHETIC empty CSV (zero bytes) passed to the dataset validator',
    expected: '0 records; E_EMPTY_FILE',
    run() {
      const p = W.parseCSV('');
      const ds = W.validateDataset(p.header, p.records);
      return { observed: ds.summary.records + ' records; ' + ds.fileErrors.map(e => e.code).join(', '), raw: ds.fileErrors };
    },
  },
  {
    id: 'T11', name: 'Duplicate id',
    detail: 'SYNTHETIC dataset: practice data + a second copy of APPLICATION-0005',
    expected: '24 valid, 1 invalid; E_DUPLICATE_ID',
    run() {
      const recs = practice.records.concat([Object.assign({}, byId('APPLICATION-0005'))]);
      const ds = W.validateDataset(practice.header, recs);
      const dup = ds.results.flatMap(r => r.errors).filter(e => e.code === 'E_DUPLICATE_ID').map(e => e.code);
      return { observed: ds.summary.valid + ' valid, ' + ds.summary.invalid + ' invalid; ' + dup.join(', '), raw: ds.summary };
    },
  },
  {
    id: 'T12', name: 'Full practice dataset',
    detail: 'Validate all rows of input/practice-data.csv',
    expected: '24 records, 24 valid, 0 invalid; 24 W_DATE_PLACEHOLDER; 3 W_OPEN_NO_RECRUITER',
    run() {
      const s = W.validateDataset(practice.header, practice.records).summary;
      return { observed: s.records + ' records, ' + s.valid + ' valid, ' + s.invalid + ' invalid; ' + s.warnings_date_placeholder + ' W_DATE_PLACEHOLDER; ' + s.warnings_open_no_recruiter + ' W_OPEN_NO_RECRUITER', raw: s };
    },
  },
];

const rows = [];
L('Candidate workflow - validation log');
L('Run at: ' + new Date().toISOString() + ' | Node ' + process.version);
L('Input: input/practice-data.csv (' + practice.records.length + ' rows)');
L('');
for (const t of tests) {
  let observed, raw, pass;
  try { ({ observed, raw } = t.run()); pass = observed === t.expected; }
  catch (e) { observed = 'ERROR: ' + e.message; raw = String(e.stack); pass = false; }
  L('[' + t.id + '] ' + t.name + ' -> ' + (pass ? 'PASS' : 'FAIL'));
  L('  input   : ' + t.detail);
  L('  expected: ' + t.expected);
  L('  observed: ' + observed);
  L('  raw     : ' + JSON.stringify(raw));
  L('');
  rows.push({ test_id: t.id, test_case: t.name, expected: t.expected, observed, pass_fail: pass ? 'PASS' : 'FAIL', evidence: 'output/test-log.txt [' + t.id + ']; input: ' + t.detail });
}
const passed = rows.filter(r => r.pass_fail === 'PASS').length;
L('Result: ' + passed + '/' + rows.length + ' passed');

const outDir = path.join(root, 'output');
fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(path.join(outDir, 'validation-results.csv'), W.toCSV(['test_id', 'test_case', 'expected', 'observed', 'pass_fail', 'evidence'], rows));
fs.writeFileSync(path.join(outDir, 'test-log.txt'), log.join('\n') + '\n');
console.log(log.join('\n'));
process.exitCode = passed === rows.length ? 0 : 1;
