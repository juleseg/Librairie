-- 25. Notifications réglées dans le dashboard nuagepean (0.29.0, D-librairie-12)
-- Le service d'envoi est maintenant réveillé pour chaque notification, même si la personne n'a aucun appareil
-- abonné : elle a peut-être choisi l'e-mail dans le dashboard. Rien d'autre ne change.
create or replace function private.push_signal()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform pg_notify('librairie_push', new.id::text);
  return new;
end;
$$;
revoke all on function private.push_signal() from public;
