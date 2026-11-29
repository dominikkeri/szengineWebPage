-- Run after 004_departments.sql. Preserve all history and fault-stop associations.
begin;
alter table public.issues add column deleted_at timestamptz;
alter table public.issues add column deleted_by uuid references public.profiles(id);
alter table public.issues add constraint issue_deleted_metadata_check
  check ((deleted_at is null) = (deleted_by is null));

-- No direct client DELETE or modification of deletion metadata.
revoke delete on public.issues from anon, authenticated;
revoke update (deleted_at, deleted_by) on public.issues from anon, authenticated;
alter policy issues_update on public.issues
  using (public.is_operator() and deleted_at is null)
  with check (public.is_operator() and deleted_at is null);

-- Archived rows stay visible to members through existing SELECT RLS so linked
-- runs retain their documented faults. Only admins can mark an issue deleted.
create function public.soft_delete_issue(p_issue_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() then
    raise exception 'Csak adminisztrator torolhet hibajegyet' using errcode = '42501';
  end if;
  update public.issues set deleted_at = now(), deleted_by = (select auth.uid())
    where id = p_issue_id and deleted_at is null;
  if not found then
    raise exception 'A hibajegy nem talalhato vagy mar torolt';
  end if;
end;
$$;
revoke all on function public.soft_delete_issue(uuid) from public, anon, authenticated;
grant execute on function public.soft_delete_issue(uuid) to authenticated;
commit;
