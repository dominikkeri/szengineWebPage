// Run with node tests/issue-visibility.cjs after npm ci.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');
const path = require('node:path');
const src = fs.readFileSync(path.join(__dirname,'../src/lib/issueVisibility.ts'),'utf8');
const js = ts.transpileModule(src,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText;
const mod = {exports:{}};
new Function('exports','module',js)(mod.exports,mod);
const {visibleIssues,openIssues,relevantIssues,sortIssues}=mod.exports;
const item=(id,department,status='active',priority='medium',deleted_at=null)=>({id,responsible_department:department,status,priority,deleted_at,created_at:'2026-11-29T00:00:00Z'});
const issues=[item('a','application'),item('b','testbench'),item('c','electronics','in_progress','high'),item('d','electronics','done'),item('e','electronics','active','low','2026-11-29'),item('f',null),item('g','electronics')];
const ids=x=>x.map(i=>i.id);
assert.deepEqual(ids(relevantIssues(issues,'electronics',false)),['c','g']);
assert.deepEqual(ids(relevantIssues(issues,'leadership',false)),['c','a','b','f','g']);
assert.deepEqual(ids(relevantIssues(issues,'leadership',true)),['c','a','b','f','g']);
assert.deepEqual(ids(relevantIssues([...issues,item('lead','leadership')],'leadership',false)),['c','a','b','f','g','lead']);
assert.deepEqual(ids(relevantIssues(issues,'testbench',false)),['b']);
assert.deepEqual(ids(relevantIssues(issues,'application',true)),['a']);
assert.deepEqual(ids(relevantIssues(issues,null,false)),[]);
assert.deepEqual(ids(relevantIssues(issues,null,true)),['c','a','b','f','g']);
assert.equal(visibleIssues(issues).length,6);
assert.equal(openIssues(issues).length,5);
const mixed=[
  {...item('done-high','electronics','done','high'),created_at:'2026-12-03T11:00:00Z'},
  item('open-low','electronics','active','low'),
  item('open-medium','electronics','in_progress','medium'),
  item('open-high-old','electronics','active','high'),
  {...item('open-high-new','electronics','in_progress','high'),created_at:'2026-12-01T10:00:00Z'},
  item('done-low','electronics','done','low'),
  item('done-medium','electronics','done','medium')
];
const original=ids(mixed);
assert.deepEqual(ids(sortIssues(mixed)),['open-high-new','open-high-old','open-medium','open-low','done-high','done-medium','done-low']);
assert.deepEqual(ids(mixed),original);
assert.deepEqual(sortIssues([]),[]);
assert.deepEqual(ids(sortIssues(mixed.filter(i=>i.status==='done'))),['done-high','done-medium','done-low']);
assert.deepEqual(ids(sortIssues(mixed.map(i=>i.id==='open-high-new'?{...i,status:'done'}:i))),['open-high-old','open-medium','open-low','done-high','open-high-new','done-medium','done-low']);
console.log('15 issue visibility and sorting checks passed');
