import type { Run, WorkflowTemplate, DirectoryMember, EngineCounter, MotorLogEntry } from "./workflowTypes";
export type Role = 'admin' | 'operator' | 'viewer';
export const departments = ['application', 'testbench', 'electronics', 'leadership'] as const;
export type Department = typeof departments[number];
export const departmentName: Record<Department, string> = { application: 'Aplikatőr', testbench: 'Fékpad', electronics: 'Elektró', leadership: 'Vezetőség' };
export const isDepartment = (value: unknown): value is Department => departments.some(d => d === value);
export const departmentLabel = (value: Department | null | undefined): string => value ? departmentName[value] : 'Nincs hozzárendelve';
export type BenchStatus = 'idle' | 'running' | 'maintenance' | 'fault';
export type IssueStatus = 'active' | 'in_progress' | 'done';
export type Priority = 'low' | 'medium' | 'high';
export type ChecklistKind = 'pre_start' | 'shutdown';
export type ChecklistRunStatus = 'in_progress' | 'completed';

export interface Profile {
  id: string;
  username: string;
  email: string;
  role: Role;
  department: Department | null;
  is_active: boolean;
  created_at: string;
}
export interface BenchState {
  id: number;
  status: BenchStatus;
  note: string;
  last_run_at: string | null;
  updated_at: string;
  updated_by: string | null;
}
export interface Issue {
  id: string;
  workflow_run_id?: string | null;
  workflow_pause_id?: string | null;
  responsible_department: Department | null;
  deleted_at?: string | null;
  deleted_by?: string | null;
  title: string;
  description: string;
  priority: Priority;
  status: IssueStatus;
  estimated_fix_at: string | null;
  created_by: string;
  created_name?: string;
  created_at: string;
  updated_at: string;
}
export interface IssueActivity {
  id: number;
  issue_id: string;
  kind: 'created' | 'baseline' | 'status_changed' | 'comment' | 'department_changed';
  from_department?: Department | null;
  to_department?: Department | null;
  from_status: IssueStatus | null;
  to_status: IssueStatus | null;
  body: string;
  actor_id: string | null;
  actor_name: string | null;
  created_at: string;
}
export interface ChecklistItem {
  id: string;
  kind: ChecklistKind;
  position: number;
  title: string;
  description: string;
}
export interface ChecklistRun {
  id: string;
  kind: ChecklistKind;
  status: ChecklistRunStatus;
  started_at: string;
  completed_at: string | null;
  started_by: string;
}
export interface ChecklistRunItem {
  id: string;
  run_id: string;
  item_id: string;
  is_checked: boolean;
  checked_at: string | null;
  checked_by: string | null;
}
export interface StatusEvent {
  id: string;
  from_status: BenchStatus;
  to_status: BenchStatus;
  note: string;
  changed_at: string;
  changed_by: string;
}
export interface Snapshot {
  state: BenchState;
  issues: Issue[];
  issueActivity: IssueActivity[];
  currentDepartment?: Department | null;
  events: StatusEvent[];
  members: Profile[];
  workflowRuns: Run[];
  engineCounters: EngineCounter[];
  motorLog: MotorLogEntry[];
  workflowTemplates: WorkflowTemplate[];
  directory: DirectoryMember[];
}
export const roleName: Record<Role, string> = { admin: 'Admin', operator: 'Operátor', viewer: 'Megfigyelő' };
export const statusName: Record<BenchStatus, string> = { idle: 'Leállítva', running: 'Üzemel', maintenance: 'Karbantartás', fault: 'Hiba miatt áll' };
export const issueName: Record<IssueStatus, string> = { active: 'Aktív', in_progress: 'Folyamatban', done: 'Megoldva' };
export const priorityName: Record<Priority, string> = { low: 'Alacsony', medium: 'Közepes', high: 'Magas' };
export const checklistName: Record<ChecklistKind, string> = { pre_start: 'Indítás előtti ellenőrzés', shutdown: 'Leállítási ellenőrzés' };
