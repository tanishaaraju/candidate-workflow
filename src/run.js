// Original -> output pipeline. Usage: node src/run.js [input.csv] [output.csv]
const fs = require('fs');
const path = require('path');
const W = require('./workflow');

const root = path.join(__dirname, '..');
const inPath = process.argv[2] || path.join(root, 'input', 'practice-data.csv');
const outPath = process.argv[3] || path.join(root, 'output', 'applications-output.csv');
const config = JSON.parse(fs.readFileSync(path.join(root, 'workflow', 'workflow.json'), 'utf8'));

const { header, records } = W.parseCSV(fs.readFileSync(inPath, 'utf8'));
const out = W.deriveOutput(config, header, records);
fs.mkdirSync(path.dirname(outPath), { recursive: true });
fs.writeFileSync(outPath, W.toCSV(out.header, out.records));

console.log('Input :', path.relative(root, inPath));
console.log('Output:', path.relative(root, outPath));
if (out.validation.fileErrors.length) console.log('File errors:', out.validation.fileErrors);
console.log('Summary:', out.validation.summary);
