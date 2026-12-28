-- Baklava United FC — scheduled roster deadlines and push dispatch
-- pg_cron locks rosters every minute. pg_net invokes the send-push Edge Function.
-- Push dispatch is skipped safely until Vault secrets `project_url` and `service_role_key` exist.

do $$
begin
  begin
    execute 'create extension if not exists pg_cron with schema pg_cron';
  exception when others then
    raise notice 'pg_cron could not be enabled: %', sqlerrm;
  end;
  begin
    execute 'create extension if not exists pg_net with schema extensions';
  exception when others then
    raise notice 'pg_net could not be enabled: %', sqlerrm;
  end;
end;
$$;

create or replace function public._dispatch_push_notifications()
returns bigint
language plpgsql
security definer
set search_path = public, extensions, vault
as $$
declare
  v_url text;
  v_key text;
  v_pending integer;
  v_request_id bigint;
begin
  select count(*) into v_pending
  from public.notifications
  where push_sent_at is null and push_attempts < 5 and created_at > now() - interval '2 days';
  if v_pending = 0 then
    return null;
  end if;

  select decrypted_secret into v_url from vault.decrypted_secrets where name = 'project_url' limit 1;
  select decrypted_secret into v_key from vault.decrypted_secrets where name = 'service_role_key' limit 1;
  if v_url is null or v_key is null then
    return null;
  end if;

  begin
    select net.http_post(
      url := rtrim(v_url, '/') || '/functions/v1/send-push',
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'Authorization', 'Bearer ' || v_key
      ),
      body := jsonb_build_object('source', 'cron'),
      timeout_milliseconds := 5000
    ) into v_request_id;
  exception when others then
    raise notice 'Push dispatch failed: %', sqlerrm;
    return null;
  end;
  return v_request_id;
end;
$$;

revoke all on function public._dispatch_push_notifications() from public, anon, authenticated;
grant execute on function public._dispatch_push_notifications() to service_role;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    if not exists (select 1 from cron.job where jobname = 'baklava-roster-deadlines') then
      perform cron.schedule('baklava-roster-deadlines', '* * * * *', 'select public.process_roster_deadlines();');
    end if;
    if not exists (select 1 from cron.job where jobname = 'baklava-push-dispatch') then
      perform cron.schedule('baklava-push-dispatch', '* * * * *', 'select public._dispatch_push_notifications();');
    end if;
  end if;
exception when others then
  raise notice 'pg_cron scheduling skipped: %', sqlerrm;
end;
$$;
