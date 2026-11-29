// Run with node tests/issue-datetime.cjs after npm ci.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
process.env.TZ = 'Europe/Budapest';
const src = fs.readFileSync(path.join(__dirname,'../src/lib/issueDateTime.ts'),'utf8');
const js = ts.transpileModule(src,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText;
const mod = {exports:{}};
new Function('exports','module',js)(mod.exports,mod);
const {toLocalDateTimeInput} = mod.exports;
assert.equal(toLocalDateTimeInput(null),'');
assert.equal(toLocalDateTimeInput('invalid'),'');
assert.equal(toLocalDateTimeInput('2026-11-15T01:24:00Z'),'2026-11-15T02:24');
assert.equal(toLocalDateTimeInput('2026-07-15T01:24:00Z'),'2026-07-15T03:24');
assert.equal(new Date(toLocalDateTimeInput('2026-11-15T01:24:00Z')).toISOString(),'2026-11-15T01:24:00.000Z');
console.log('5 local datetime checks passed');
