-- Departments are independent of admin/operator/viewer access roles.
-- Run after 001, 002, 003. Existing rows retain NULL (unassigned).
begin;
alter table public.profiles add column department text
  check (department in ('application','testbench','electronics'));
alter table public.issues add column responsible_department text
  check (responsible_department in ('application','testbench','electronics'));

-- Preserve legacy unassigned tickets, but require a department for every new
-- ticket (including fault-stop tickets) and prevent clearing an assignment.
create function public.require_issue_department()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.responsible_department is null then
    if tg_op = 'INSERT' then
      raise exception 'Felelos reszleg megadasa kotelezo' using errcode = '23514';
    elsif old.responsible_department is not null then
      raise exception 'A felelos reszleg nem torolheto' using errcode = '23514';
    end if;
  end if;
  return new;
end;
$$;
create trigger require_issue_department before insert or update on public.issues
for each row execute function public.require_issue_department();

-- Existing RLS rules still restrict profile edits to admins and ticket
-- creation/updates to active operators/admins. Do not grant any access to anon.
grant update (department) on public.profiles to authenticated;
grant update (department) on public.profiles to service_role;
grant insert (responsible_department) on public.issues to authenticated;
grant update (responsible_department) on public.issues to authenticated;
create index issues_department_idx on public.issues (responsible_department);
commit;
