-- Run manually AFTER 015 and Edge Function deployment.
-- Enable pg_cron, pg_net in Database > Extensions first.
-- Create the two Vault secrets via Dashboard > Vault:
-- szengine_push_worker_url = https://YOUR_PROJECT.supabase.co/functions/v1/send-department-push
-- szengine_push_worker_secret = the same random secret as PUSH_WORKER_SECRET in Edge Function secrets.
-- Never put the secret value in this file or the Git repository.
select cron.schedule('szengine-department-push','* * * * *',$job$
 select net.http_post(
   url:=(select decrypted_secret from vault.decrypted_secrets where name='szengine_push_worker_url'),
   headers:=jsonb_build_object('Content-Type','application/json','x-push-worker-secret',(select decrypted_secret from vault.decrypted_secrets where name='szengine_push_worker_secret')),
   body:='{}'::jsonb,
   timeout_milliseconds:=55000
 )
 where exists(select 1 from public.push_deliveries where
  (next_attempt_at<=now() and coalesce(lease_until,'-infinity')<=now()) or created_at<now()-interval '24 hours')
 and exists(select 1 from vault.decrypted_secrets where name='szengine_push_worker_url')
 and exists(select 1 from vault.decrypted_secrets where name='szengine_push_worker_secret');
$job$);
