-- Store the authenticated creator's username as an immutable snapshot.
-- Apply after 005. The existing creator ID and RLS checks remain unchanged.
begin;
alter table public.issues add column created_name text;

-- Preserve the existing updated_at timestamps during historical backfill.
-- The ALTER TABLE lock and transaction prevent concurrent writes.
alter table public.issues disable trigger issue_updated_at;
update public.issues i
set created_name = p.username
from public.profiles p
where p.id = i.created_by;
alter table public.issues enable trigger issue_updated_at;

alter table public.issues alter column created_name set not null;

create function public.capture_issue_creator_name()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    -- created_by defaults to auth.uid(); the INSERT RLS policy additionally
    -- requires equality with auth.uid() for authenticated clients.
    select p.username into strict new.created_name
    from public.profiles p where p.id = new.created_by;
  elsif new.created_name is distinct from old.created_name then
    raise exception 'A rogzitett letrehozo neve nem modosithato' using errcode = '23514';
  end if;
  return new;
end;
$$;
revoke all on function public.capture_issue_creator_name() from public, anon, authenticated;
create trigger capture_issue_creator_name
before insert or update on public.issues
for each row execute function public.capture_issue_creator_name();
commit;
