-- Baklava United FC — matches are played on Friday between 21:00 and 22:00 Helsinki time.
-- The roster deadline stays Thursday 15:00 Helsinki.

create or replace function public._helsinki_deadline(p_match_date timestamptz)
returns timestamptz
language plpgsql
stable
set search_path = public
as $$
declare
  v_local timestamp;
  v_deadline_local timestamp;
begin
  v_local := p_match_date at time zone 'Europe/Helsinki';
  if extract(isodow from v_local) <> 5 then
    raise exception 'Maç günü Cuma olmalıdır.' using errcode = '22023';
  end if;
  if v_local::time < time '21:00' or v_local::time > time '22:00' then
    raise exception 'Maç saati Cuma günü 21.00-22.00 arasında olmalıdır (Helsinki saati).' using errcode = '22023';
  end if;
  -- Friday match -> Thursday 15:00 in Helsinki local time. Postgres resolves the
  -- correct UTC offset for the date, including Finnish daylight saving time.
  v_deadline_local := (v_local::date - 1) + time '15:00';
  return v_deadline_local at time zone 'Europe/Helsinki';
end;
$$;
