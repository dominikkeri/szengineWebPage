import type { Department, Issue, IssueActivity, IssueStatus, Profile } from './types';

export const progressStages: readonly IssueStatus[] = ['active', 'in_progress', 'done'];
export const progressIndex = (status: IssueStatus) => progressStages.indexOf(status);
export const MAX_ISSUE_COMMENT = 2000;

export function makeProgressEvents(issue: Issue, actor: Profile, expected: IssueStatus, next: IssueStatus, comment: string, timestamp: string, nextId: () => number): IssueActivity[] {
  if (!actor.is_active || actor.role === 'viewer') throw new Error('Nincs operátori jogosultság.');
  if (issue.deleted_at) throw new Error('A hibajegy törölt.');
  if (issue.status !== expected) throw new Error('A hibajegy állapota időközben változott. Frissítsd az adatokat.');
  if (!progressStages.includes(next)) throw new Error('Érvénytelen állapot.');
  const body = comment.trim();
  if ([...body].length > MAX_ISSUE_COMMENT) throw new Error('A komment legfeljebb 2000 karakter lehet.');
  if (next === expected && !body) throw new Error('Válassz új állapotot vagy írj kommentet.');
  const result: IssueActivity[] = [];
  const common = { issue_id: issue.id, actor_id: actor.id, actor_name: actor.username, created_at: timestamp };
  if (next !== expected) result.push({ ...common, id: nextId(), kind: 'status_changed', from_status: expected, to_status: next, body: '' });
  if (body) result.push({ ...common, id: nextId(), kind: 'comment', from_status: null, to_status: null, body });
  return result;
}

export function makeHandoffEvents(issue: Issue, actor: Profile, expectedDepartment: Department | null, expectedStatus: IssueStatus, target: Department, comment: string, timestamp: string, nextId: () => number): IssueActivity[] {
  if (!actor.is_active || actor.role === 'viewer') throw Error('Nincs operátori jogosultság.');
  if (issue.deleted_at) throw Error('A hibajegy törölt.');
  if (issue.responsible_department !== expectedDepartment || issue.status !== expectedStatus) throw Error('A hibajegy időközben változott. Frissítsd az adatokat.');
  if (issue.status === 'done') throw Error('A megoldott hibajegyet először nyisd újra.');
  if (!['application','testbench','electronics','leadership'].includes(target) || target === expectedDepartment) throw Error('Válassz másik részleget.');
  const body = comment.trim();
  if ([...body].length > MAX_ISSUE_COMMENT) throw Error('A komment legfeljebb 2000 karakter lehet.');
  const common = {issue_id:issue.id,actor_id:actor.id,actor_name:actor.username,created_at:timestamp};
  const events:IssueActivity[] = [];
  if (issue.status !== 'in_progress') events.push({...common,id:nextId(),kind:'status_changed',from_status:issue.status,to_status:'in_progress',body:''});
  events.push({...common,id:nextId(),kind:'department_changed',from_status:null,to_status:null,from_department:expectedDepartment,to_department:target,body});
  return events;
}
