import type { Department, Issue } from './types';
export const visibleIssues = (issues: Issue[]) => issues.filter(i => !i.deleted_at);
export const openIssues = (issues: Issue[]) => visibleIssues(issues).filter(i => i.status !== 'done');
const priorityRank = { high: 0, medium: 1, low: 2 } as const;
// Open issues first, then completed issues; within each group highest priority first.
// Return a copy so sorting never changes the snapshot used by other views.
export function sortIssues(issues: readonly Issue[]): Issue[] {
  return [...issues].sort((a,b) =>
    Number(a.status === 'done') - Number(b.status === 'done') ||
    priorityRank[a.priority] - priorityRank[b.priority] ||
    Date.parse(b.created_at) - Date.parse(a.created_at)
  );
}
export function relevantIssues(issues: Issue[], department: Department | null | undefined, admin: boolean): Issue[] {
  return sortIssues(openIssues(issues)
    .filter(i => department === 'leadership' || (department ? i.responsible_department === department : admin)));
}
