import type { ArchiveExport } from './historyArchive';

type Cell = string | number | boolean | null;
type Row = Record<string,Cell>;
type Sheet = { name:string; rows:Row[] };
const encoder=new TextEncoder();
const xmlEntities:Record<string,string>={'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'};
const xml=(v:string)=>v.replace(/[&<>"']/g,c=>xmlEntities[c]);
// Escape literal OOXML escape sequences and XML-forbidden characters losslessly.
const cellText=(v:string)=>xml(v.replace(/_x[0-9a-f]{4}_/gi,m=>'_x005F_'+m.slice(1)).replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\uFFFE\uFFFF]/g,c=>'_x'+c.charCodeAt(0).toString(16).padStart(4,'0')+'_').replace(/\r/g,'_x000D_'));
const declaration='<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const ns='http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const rel='http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const pkg='http://schemas.openxmlformats.org/package/2006/relationships';
const types='http://schemas.openxmlformats.org/package/2006/content-types';
const obj=(x:unknown):Record<string,unknown>=>x!==null&&typeof x==='object'&&!Array.isArray(x)?x as Record<string,unknown>:{};
function flat(x:unknown,prefix='',out:Row={}):Row {
  if(x===null||typeof x==='string'||typeof x==='number'||typeof x==='boolean'){
    out[prefix||'value']=x;
  }else if(Array.isArray(x)){
    out[prefix+'._length']=x.length;
    x.forEach((v,i)=>flat(v,prefix+'.'+i,out));
  }else if(x&&typeof x==='object'){
    const entries=Object.entries(x);
    if(!entries.length)out[prefix||'value']='[üres objektum]';
    for(const [k,v] of entries)flat(v,prefix?prefix+'.'+k:k,out);
  }
  return out;
}
export function archiveSheets(backup:ArchiveExport):Sheet[]{
  const a=backup.data;
  const runs:Row[]=[],points:Row[]=[],pauses:Row[]=[],templates:Row[]=[],templatePoints:Row[]=[];
  for(const entry of a.workflow_runs){
    const {pre_items,post_items,pauses:runPauses,...run}=obj(entry);
    if(Array.isArray(runPauses))runPauses.forEach((p,i)=>pauses.push({...flat(p),run_id:String(run.id??''),run_number:Number(run.number),position:i+1}));
    runs.push(flat(run));
    for(const [stage,items] of [['pre_start',pre_items],['shutdown',post_items]] as const){
      if(Array.isArray(items))items.forEach((p,i)=>points.push({...flat(p),run_id:String(run.id??''),run_number:Number(run.number),checklist:stage,position:i+1}));
    }
  }
  for(const entry of a.workflow_templates){
    const {items,...t}=obj(entry);
    templates.push(flat(t));
    if(Array.isArray(items))items.forEach((p,i)=>templatePoints.push({...flat(p),template_kind:String(t.kind??''),template_revision:Number(t.revision),position:i+1}));
  }
  const sheet=(name:string,rows:unknown[]):Sheet=>({name,rows:rows.map(x=>flat(x))});
  return [
    {name:'Mentés adatai',rows:[{exported_at:backup.exported_at,format_version:a.format_version,fingerprint:backup.fingerprint.length<=32767?backup.fingerprint:'Demó mentés'}]},
    sheet('Hibajegyek',a.issues),sheet('Kommentek és események',a.issue_activity),
    {name:'Járatások',rows:runs},{name:'Checklist eredmények',rows:points},{name:'Járatási szünetek',rows:pauses},
    sheet('Üzemóra előzmények',a.engine_hour_events),sheet('Motorlog',a.motor_log??[]),sheet('Motorok',a.engine_counters),
    sheet('Fékpad állapotnapló',a.status_events),sheet('Régi járatások',a.bench_runs),
    sheet('Régi checklistek',a.checklist_runs),sheet('Régi checklist eredmények',a.checklist_run_items),
    sheet('Régi checklist pontok',a.checklist_items),
    {name:'Checklist sablonok',rows:templates},{name:'Sablon pontok',rows:templatePoints}
  ];
}
function col(n:number):string{
  let s='';for(n++;n>0;n=Math.floor((n-1)/26))s=String.fromCharCode(65+(n-1)%26)+s;return s;
}
function worksheet(s:Sheet):string {
  const keys=[...new Set(s.rows.flatMap(r=>Object.keys(r)))];
  if(keys.length>16384||s.rows.length>1048575)throw Error('Az Excel munkalap mérethatára túllépve. A törlés előtt más mentés szükséges.');
  const cell=(value:Cell|undefined,r:number,c:number)=>{
    if(value===null||value===undefined)return '';
    const ref=col(c)+r;
    if(typeof value==='number'&&Number.isFinite(value))return '<c r="'+ref+'"><v>'+value+'</v></c>';
    if(typeof value==='boolean')return '<c r="'+ref+'" t="b"><v>'+(value?1:0)+'</v></c>';
    const v=String(value);
    if(v.length>32767)throw Error('Egy exportmező meghaladja az Excel cellaméretét. A törlés előtt más mentés szükséges.');
    // Explicit inline strings: comments beginning with =,+,-,@ cannot become formulas.
    return '<c r="'+ref+'" t="inlineStr"><is><t xml:space="preserve">'+cellText(v)+'</t></is></c>';
  };
  if(!keys.length)keys.push('Nincs adat');
  const row=(n:number,values:(Cell|undefined)[])=>'<row r="'+n+'">'+values.map((v,i)=>cell(v,n,i)).join('')+'</row>';
  const last=col(keys.length-1)+(s.rows.length+1);
  const widths=keys.map((k,i)=>'<col min="'+(i+1)+'" max="'+(i+1)+'" width="'+(/description|body|purpose|attendees|note|reason|title/i.test(k)?48:Math.max(14,Math.min(32,k.length+3)))+'" customWidth="1"/>').join('');
  return declaration+'<worksheet xmlns="'+ns+'"><dimension ref="A1:'+last+'"/><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><sheetFormatPr defaultRowHeight="15"/><cols>'+widths+'</cols><sheetData>'+row(1,keys)+s.rows.map((r,i)=>row(i+2,keys.map(k=>r[k]))).join('')+'</sheetData><autoFilter ref="A1:'+last+'"/></worksheet>';
}
const crcTable=Uint32Array.from({length:256},(_,i)=>{let c=i;for(let j=0;j<8;j++)c=c&1?0xedb88320^(c>>>1):c>>>1;return c>>>0;});
function crc32(bytes:Uint8Array){let c=0xffffffff;for(const b of bytes)c=crcTable[(c^b)&255]^(c>>>8);return (c^0xffffffff)>>>0;}
function zip(files:[string,string][]):ArrayBuffer {
  const entries=files.map(([name,content])=>({name:encoder.encode(name),data:encoder.encode(content)}));
  const localSize=entries.reduce((n,e)=>n+30+e.name.length+e.data.length,0);
  const centralSize=entries.reduce((n,e)=>n+46+e.name.length,0);
  if(localSize+centralSize+22>=0xffffffff||entries.length>65535)throw Error('Az Excel export túl nagy.');
  const buffer=new ArrayBuffer(localSize+centralSize+22),bytes=new Uint8Array(buffer),v=new DataView(buffer);
  let p=0,q=localSize;
  const u16=(at:number,n:number)=>v.setUint16(at,n,true);
  const u32=(at:number,n:number)=>v.setUint32(at,n,true);
  for(const e of entries){
    const crc=crc32(e.data),size=e.data.length,n=e.name.length;
    u32(p,0x04034b50);u16(p+4,20);u16(p+6,0x800);u16(p+12,33);u32(p+14,crc);u32(p+18,size);u32(p+22,size);u16(p+26,n);
    bytes.set(e.name,p+30);bytes.set(e.data,p+30+n);
    u32(q,0x02014b50);u16(q+4,20);u16(q+6,20);u16(q+8,0x800);u16(q+14,33);u32(q+16,crc);u32(q+20,size);u32(q+24,size);u16(q+28,n);u32(q+42,p);bytes.set(e.name,q+46);
    p+=30+n+size;q+=46+n;
  }
  u32(q,0x06054b50);u16(q+8,entries.length);u16(q+10,entries.length);u32(q+12,centralSize);u32(q+16,localSize);
  return buffer;
}
// Standard uncompressed OOXML package, no third-party dependency or CDN.
export function makeHistoryWorkbook(backup:ArchiveExport):ArrayBuffer {
  const sheets=archiveSheets(backup);
  const files:[string,string][]=[
    ['[Content_Types].xml',declaration+'<Types xmlns="'+types+'"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'+sheets.map((_,i)=>'<Override PartName="/xl/worksheets/sheet'+(i+1)+'.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>').join('')+'</Types>'],
    ['_rels/.rels',declaration+'<Relationships xmlns="'+pkg+'"><Relationship Id="rId1" Type="'+rel+'/officeDocument" Target="xl/workbook.xml"/></Relationships>'],
    ['xl/workbook.xml',declaration+'<workbook xmlns="'+ns+'" xmlns:r="'+rel+'"><bookViews><workbookView/></bookViews><sheets>'+sheets.map((s,i)=>'<sheet name="'+xml(s.name)+'" sheetId="'+(i+1)+'" r:id="rId'+(i+1)+'"/>').join('')+'</sheets></workbook>'],
    ['xl/_rels/workbook.xml.rels',declaration+'<Relationships xmlns="'+pkg+'">'+sheets.map((_,i)=>'<Relationship Id="rId'+(i+1)+'" Type="'+rel+'/worksheet" Target="worksheets/sheet'+(i+1)+'.xml"/>').join('')+'</Relationships>']
  ];
  sheets.forEach((s,i)=>files.push(['xl/worksheets/sheet'+(i+1)+'.xml',worksheet(s)]));
  return zip(files);
}
