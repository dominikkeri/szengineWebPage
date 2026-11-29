import type { Department, Issue } from './types';
export const visibleIssues = (issues: Issue[]) => issues.filter(i => !i.deleted_at);
export const openIssues = (issues: Issue[]) => visibleIssues(issues).filter(i => i.status !== 'done');
const priorityRank = { high: 0, medium: 1, low: 2 } as const;
export function relevantIssues(issues: Issue[], department: Department | null | undefined, admin: boolean): Issue[] {
  return openIssues(issues)
    .filter(i => department ? i.responsible_department === department : admin)
    .sort((a,b) => priorityRank[a.priority] - priorityRank[b.priority] || b.created_at.localeCompare(a.created_at));
}
