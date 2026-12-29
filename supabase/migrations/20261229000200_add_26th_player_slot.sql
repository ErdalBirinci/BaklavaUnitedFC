-- Add the 26th placeholder player slot to the baseline league.
-- Existing leagues that already have jersey 26 (for example with real player names) are unchanged.
insert into public.players (league_id, full_name, short_name, jersey_number, position, is_active)
select l.id, 'Oyuncu 26', 'Oyuncu 26', 26, 'FWD', true
from public.leagues l
where l.slug = 'baklava-united-fc'
  and not exists (
    select 1
    from public.players p
    where p.league_id = l.id and p.jersey_number = 26
  );
