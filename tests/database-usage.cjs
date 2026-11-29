// Run after npm ci: node tests/database-usage.cjs
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const ts=require('typescript');
const mod={exports:{}};
new Function('exports','module',ts.transpileModule(fs.readFileSync(path.join(__dirname,'../src/lib/databaseUsage.ts'),'utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText)(mod.exports,mod);
const {usagePercent,usageLevel}=mod.exports;
assert.equal(usagePercent(0),0);
assert.equal(usagePercent(125000000),25);
assert.equal(usagePercent(500000000),100);
assert.equal(usagePercent(600000000),120);
assert.equal(usageLevel(74.99),'normal');
assert.equal(usageLevel(75),'warning');
assert.equal(usageLevel(90),'critical');
console.log('7 database usage checks passed');
