create or replace function public.swap_shift_assignments(
  p_first uuid, p_second uuid, p_first_version timestamptz, p_second_version timestamptz
) returns setof public.vikariepass
language plpgsql security invoker set search_path = public
as $$
declare
  a public.vikariepass;
  b public.vikariepass;
  old_shift public.vikariepass;
  new_shift public.vikariepass;
  i integer;
begin
  if not exists (select 1 from public.profiler where id=auth.uid() and roll='admin' and aktiv) then
    raise exception 'Endast aktiv administratör får byta vikarier.' using errcode='42501';
  end if;
  if p_first is null or p_second is null or p_first=p_second then
    raise exception 'Välj två olika pass.';
  end if;
  -- Briefly serialize all shift writers, including legacy booking endpoints that
  -- do not use advisory locks. Readers continue; no partial swap can commit.
  lock table public.vikariepass in share row exclusive mode;
  select * into a from public.vikariepass where id=p_first;
  select * into b from public.vikariepass where id=p_second;
  if a.id is null or b.id is null
     or not ((a.vikarie_id is not null and a.status in ('bokat','bekräftat')) or (a.vikarie_id is null and a.status in ('obokat','notifierat')))
     or not ((b.vikarie_id is not null and b.status in ('bokat','bekräftat')) or (b.vikarie_id is null and b.status in ('obokat','notifierat'))) then
    raise exception 'Passen måste vara aktiva bokade eller obokade pass.';
  end if;
  if p_first_version is null or p_second_version is null
     or a.updated_at<>p_first_version or b.updated_at<>p_second_version then
    raise exception 'Ett pass har ändrats. Stäng och öppna bytet igen för att kontrollera bokningarna.';
  end if;
  if a.vikarie_id is not distinct from b.vikarie_id then raise exception 'Välj pass med olika bemanning. Minst ett pass måste vara bokat.'; end if;
  if (select count(*) from public.vikarier where id in (a.vikarie_id,b.vikarie_id) and aktiv)
     <> (case when a.vikarie_id is null or b.vikarie_id is null then 1 else 2 end) then
    raise exception 'Berörda vikarier måste vara aktiva.';
  end if;
  -- Remove only the two assignments inside this transaction. Existing overlap
  -- triggers validate each new assignment against all other shifts.
  update public.vikariepass set vikarie_id=null where id in (a.id,b.id);
  update public.vikariepass set vikarie_id=b.vikarie_id, status=(case when b.vikarie_id is null then 'obokat' else 'bokat' end)::public.pass_status,
    riktad_till_vikarie_id=null, publicerad=false where id=a.id;
  update public.vikariepass set vikarie_id=a.vikarie_id, status=(case when a.vikarie_id is null then 'obokat' else 'bokat' end)::public.pass_status,
    riktad_till_vikarie_id=null, publicerad=false where id=b.id;
  update public.pass_forfragningar set status='aterkallad',svarat_kl=now()
    where pass_id in (a.id,b.id) and status='vantar';
  update public.pass_tidsandringar set status='avslagen',beslutad_av=auth.uid(),beslutad_kl=now(),updated_at=now()
    where pass_id in (a.id,b.id) and status='vantar';
  for i in 1..2 loop
    if i=1 then old_shift:=a; new_shift:=b; else old_shift:=b; new_shift:=a; end if;
    insert into public.passhistorik(pass_id,händelse,utförd_av,metadata,anteckning)
    values(old_shift.id,'pass_uppdaterat',auth.uid(),jsonb_build_object(
      'åtgärd','bytte_vikarier_mellan_pass','annat_pass_id',new_shift.id,
      'tidigare_vikarie_id',old_shift.vikarie_id,'vikarie_id',new_shift.vikarie_id),
      'Bemanning flyttades mellan pass. Passets tider och frånvarokoppling behölls.');
    if old_shift.vikarie_id is not null then
    insert into public.notiser(pass_id,vikarie_id,mottagare,kanal,status,ämne,innehåll,skickat_kl)
    values(new_shift.id,old_shift.vikarie_id,'vikarie','push','skickat','Din bokning har flyttats',
      'Admin har flyttat din bokning från ' || old_shift.datum::text || ' ' ||
      to_char(old_shift.tid_från,'HH24:MI') || '-' || to_char(old_shift.tid_till,'HH24:MI') ||
      coalesce(' (' || nullif(old_shift.grupp,'') || ')','') || ' till ' || new_shift.datum::text || ' ' ||
      to_char(new_shift.tid_från,'HH24:MI') || '-' || to_char(new_shift.tid_till,'HH24:MI') ||
      coalesce(' (' || nullif(new_shift.grupp,'') || ')','') ||
      '. Kontrollera ditt nya pass under Mina pass. Tidigare väntande tidsförslag på de bytta passen har avslutats.',now());
    end if;
  end loop;
  return query select * from public.vikariepass where id in (a.id,b.id) order by id;
end;
$$;
revoke all on function public.swap_shift_assignments(uuid,uuid,timestamptz,timestamptz) from public, anon;
grant execute on function public.swap_shift_assignments(uuid,uuid,timestamptz,timestamptz) to authenticated;
