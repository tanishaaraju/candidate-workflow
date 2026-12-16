// Builds the self-contained demo page: node demo/build.js  ->  index.html
// Run after tests/run-tests.js so the page shows the latest recorded results.
const fs = require('fs');
const path = require('path');
const W = require('../src/workflow');
const root = path.join(__dirname, '..');
const read = p => fs.readFileSync(path.join(root, p), 'utf8');
const safe = o => JSON.stringify(o).replace(/</g, '\\u003c');

const html = read('demo/template.html')
  .replace('/*__ENGINE__*/', () => read('src/workflow.js'))
  .replace('/*__CONFIG__*/', () => safe(JSON.parse(read('workflow/workflow.json'))))
  .replace('/*__DATA__*/', () => safe(W.parseCSV(read('input/practice-data.csv')).records))
  .replace('/*__TESTS__*/', () => safe(W.parseCSV(read('output/validation-results.csv')).records));
fs.writeFileSync(path.join(root, 'index.html'), html);
console.log('Wrote index.html (' + html.length + ' bytes)');
