export type DatabaseUsage = {
  database_bytes:number;
  measured_at:string;
  tables:{name:string;bytes:number}[];
};
export const FREE_DATABASE_LIMIT_BYTES=500_000_000;
export function usagePercent(bytes:number,limit=FREE_DATABASE_LIMIT_BYTES):number {
  return Math.max(0,bytes)/limit*100;
}
export function usageLevel(percent:number):'normal'|'warning'|'critical' {
  return percent>=90?'critical':percent>=75?'warning':'normal';
}
export const formatMB=(bytes:number)=> (bytes/1_000_000).toLocaleString('hu-HU',{minimumFractionDigits:2,maximumFractionDigits:2})+' MB';
