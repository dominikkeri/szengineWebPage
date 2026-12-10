// Run after npm ci: node tests/history-workbook.cjs
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const ts=require('typescript');
const mod={exports:{}};
new Function('exports','module',ts.transpileModule(fs.readFileSync(path.join(__dirname,'../src/lib/historyWorkbook.ts'),'utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText)(mod.exports,mod);
const {archiveSheets,makeHistoryWorkbook}=mod.exports;
const data={format_version:1,issues:[{id:'i',description:'=1+1 & árvíz'}],issue_activity:[{issue_id:'i',body:'Megjegyzés'}],workflow_runs:[{id:'r',number:7,setup:{motor:'GEN1',engine_name:'Padi motor',initial_hours:6},final_hours:6.25,pre_items:[{id:'p',checked_at:'date'}],post_items:[{id:'s',skipped_at:'date'}]}],engine_hour_events:[],bench_runs:[],checklist_runs:[],checklist_run_items:[],status_events:[],engine_counters:[],checklist_items:[],workflow_templates:[]};
const backup={fingerprint:'abc',exported_at:'2026-11-30T00:00:00Z',data};
data.workflow_runs[0].pauses=[{id:'pause-1',started_at:'2026-11-30T00:00:00Z',ended_at:'2026-11-30T00:05:00Z',outcome:'resumed'}];
data.motor_log=[{id:'m1',motor:'GEN1',hours:12.5,description:'Szelep csere'}];
const sheets=archiveSheets(backup);
assert.equal(sheets.find(s=>s.name==='Motorlog').rows[0].hours,12.5);
assert.equal(sheets.find(s=>s.name==='Járatási szünetek').rows[0].id,'pause-1');
assert.equal(sheets.find(s=>s.name==='Járatási szünetek').rows[0].run_id,'r');
assert.equal(sheets.find(s=>s.name==='Járatások').rows[0]['setup.engine_name'],'Padi motor');
assert.equal(sheets.find(s=>s.name==='Checklist eredmények').rows.length,2);
assert.equal(sheets.find(s=>s.name==='Checklist eredmények').rows[1].run_id,'r');
const bytes=Buffer.from(makeHistoryWorkbook(backup));
let p=0;const files={};
while(bytes.readUInt32LE(p)===0x04034b50){const size=bytes.readUInt32LE(p+18),n=bytes.readUInt16LE(p+26),extra=bytes.readUInt16LE(p+28);const start=p+30+n+extra;files[bytes.subarray(p+30,p+30+n).toString()]=bytes.subarray(start,start+size).toString();p=start+size;}
assert.equal(bytes.readUInt32LE(p),0x02014b50);
assert(files['[Content_Types].xml']);
assert(files['xl/workbook.xml'].includes('Hibajegyek'));
assert(files['xl/worksheets/sheet2.xml'].includes('=1+1 &amp; árvíz'));
assert(!files['xl/worksheets/sheet2.xml'].includes('<f>'));
assert.throws(()=>makeHistoryWorkbook({...backup,data:{...data,issues:[{body:'a'.repeat(32768)}]}}));
console.log('Excel archive structure, linked checklist rows and safe text checks passed');
