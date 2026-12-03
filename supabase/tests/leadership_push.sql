-- Run in SQL Editor after 016. Read-only routing assertions.
do $$
declare recipient text; event_dept text; expected boolean;
begin
 foreach recipient in array array['application','testbench','electronics','leadership'] loop
  foreach event_dept in array array['application','testbench','electronics','leadership'] loop
   expected:=recipient='leadership' or recipient=event_dept;
   if public.push_department_matches(recipient,event_dept) is distinct from expected then
    raise exception 'Routing mismatch: % / %',recipient,event_dept;
   end if;
  end loop;
 end loop;
 if public.push_department_matches(null,'application') or public.push_department_matches('leadership',null) or public.push_department_matches('unknown','application') then
  raise exception 'Invalid department routing';
 end if;
end;
$$;
