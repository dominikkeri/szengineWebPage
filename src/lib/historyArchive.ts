import { makeHistoryWorkbook } from './historyWorkbook';

export type HistoryArchive = {
  format_version: number;
  issues: unknown[];
  issue_activity: unknown[];
  workflow_runs: unknown[];
  engine_hour_events: unknown[];
  motor_log?: unknown[];
  bench_runs: unknown[];
  checklist_runs: unknown[];
  checklist_run_items: unknown[];
  status_events: unknown[];
  engine_counters: unknown[];
  checklist_items: unknown[];
  workflow_templates: unknown[];
};
export type ArchiveExport = { fingerprint: string; exported_at: string; data: HistoryArchive };
export const archiveRecordCount = (a:HistoryArchive) => a.issues.length+a.issue_activity.length+a.workflow_runs.length+a.engine_hour_events.length+a.bench_runs.length+a.checklist_runs.length+a.checklist_run_items.length+a.status_events.length;
export function downloadHistoryArchive(backup:ArchiveExport) {
  const blob=new Blob([makeHistoryWorkbook(backup)],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'});
  const url=URL.createObjectURL(blob);
  const a=document.createElement('a');
  a.href=url;
  a.download='SZEngine-archivum-'+backup.exported_at.replace(/[:.]/g,'-')+'.xlsx';
  document.body.appendChild(a);
  a.click();
  a.remove();
  // Safari needs the object URL to remain valid until the download starts.
  window.setTimeout(()=>URL.revokeObjectURL(url),60000);
}
