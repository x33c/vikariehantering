create table public.shift_extensions (
  id uuid primary key default gen_random_uuid(),
  pass_id uuid not null references public.vikariepass on delete cascade,
  vikarie_id uuid not null references public.vikarier on delete cascade,
  datum date not null,
  original_start time not null,
  original_end time not null,
  new_start time not null,
  new_end time not null,
  status text not null default 'pending' check (status in ('pending','accepted','declined','withdrawn','expired')),
  created_at timestamptz not null default now(),
  resolved_at timestamptz,
  check (new_start <= original_start and new_end >= original_end and
         (new_start < original_start or new_end > original_end) and new_start < new_end)
);
create unique index shift_extensions_pending on public.shift_extensions(pass_id) where status='pending';
create index shift_extensions_owner on public.shift_extensions(vikarie_id,datum);
create index shift_extensions_history on public.shift_extensions(pass_id,created_at desc);
alter table public.shift_extensions enable row level security;
revoke all on public.shift_extensions from public, anon, authenticated;
grant select on public.shift_extensions to authenticated;
create policy read_shift_extensions on public.shift_extensions for select to authenticated using (
  exists (select 1 from public.profiler p where p.id=(select auth.uid()) and p.aktiv and
    (p.roll='admin' or (p.roll='vikarie' and exists (
      select 1 from public.vikarier v where v.id=shift_extensions.vikarie_id and v.profil_id=p.id and v.aktiv
    ))))
);

create schema if not exists private;
grant usage on schema private to authenticated;

-- Invalidate even if an old assignment or time is later restored.
create function private.expire_shift_extensions() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  update public.shift_extensions set status='expired', resolved_at=now()
    where pass_id=new.id and status='pending';
  return new;
end;
$$;
revoke all on function private.expire_shift_extensions() from public, anon, authenticated;
create trigger expire_shift_extensions after update on public.vikariepass
for each row when (new.vikarie_id is distinct from old.vikarie_id or new.datum is distinct from old.datum
  or new.tid_från is distinct from old.tid_från or new.tid_till is distinct from old.tid_till
  or new.status not in ('bokat','bekräftat'))
execute function private.expire_shift_extensions();

-- Lock the booking first for every action. Only the server can apply stored times.
create function private.handle_shift_extension(
  p_pass uuid, p_action text, p_request uuid, p_version timestamptz, p_start time, p_end time
) returns public.shift_extensions
language plpgsql security definer set search_path='' as $$
declare
  actor uuid := auth.uid();
  actor_role text;
  shift public.vikariepass;
  req public.shift_extensions;
  local_now timestamp := now() at time zone 'Europe/Stockholm';
  note text;
begin
  select roll into actor_role from public.profiler where id=actor and aktiv;
  if actor is null or actor_role is null or p_action is null or not (
    (actor_role='admin' and p_action in ('request','withdraw')) or
    (actor_role='vikarie' and p_action in ('accept','decline'))
  ) then raise exception 'Du kan inte utföra den här åtgärden.' using errcode='42501'; end if;

  if p_action='accept' then
    -- Other booking writers do not take advisory locks. Serialize the overlap check.
    lock table public.vikariepass in share row exclusive mode;
  end if;
  select * into shift from public.vikariepass where id=p_pass for update;
  if shift.id is null or shift.status not in ('bokat','bekräftat') or shift.vikarie_id is null
    or not exists (select 1 from public.vikarier v join public.profiler p on p.id=v.profil_id
      where v.id=shift.vikarie_id and v.aktiv and p.aktiv and p.roll='vikarie'
      and (actor_role='admin' or p.id=actor))
  then raise exception 'Passet saknar en aktiv bokning för detta konto.'; end if;
  if shift.datum + shift.tid_till <= local_now and p_action <> 'withdraw' then
    raise exception 'Passet har redan slutat.';
  end if;

  if p_action='request' then
    if shift.updated_at is distinct from p_version or p_version is null then
      raise exception 'Passet har ändrats. Öppna passet igen.';
    end if;
    if p_start is null or p_end is null or p_start > shift.tid_från or p_end < shift.tid_till
       or (p_start=shift.tid_från and p_end=shift.tid_till) then
      raise exception 'Välj en tidigare start eller ett senare slut.';
    end if;
    if exists (select 1 from public.shift_extensions where pass_id=p_pass and status='pending') then
      raise exception 'Det finns redan en förfrågan för passet.';
    end if;
    insert into public.shift_extensions(pass_id,vikarie_id,datum,original_start,original_end,new_start,new_end)
    values (shift.id,shift.vikarie_id,shift.datum,shift.tid_från,shift.tid_till,p_start,p_end)
    returning * into req;
    note := 'Förlängning föreslagen';
  else
    select * into req from public.shift_extensions where id=p_request and pass_id=p_pass
      and status='pending' and vikarie_id=shift.vikarie_id and datum=shift.datum
      and original_start=shift.tid_från and original_end=shift.tid_till for update;
    if not found then raise exception 'Förfrågan är inte längre aktuell.'; end if;
    update public.shift_extensions set status=case p_action when 'accept' then 'accepted'
      when 'decline' then 'declined' else 'withdrawn' end, resolved_at=now()
      where id=req.id returning * into req;
    note := case p_action when 'accept' then 'Vikarien tackade ja till förlängning'
      when 'decline' then 'Vikarien tackade nej till förlängning' else 'Förlängning återkallad' end;
  end if;

  if p_action in ('request','accept') then
    if req.new_start < req.original_start and req.datum + req.new_start <= local_now then
      raise exception 'Den föreslagna starttiden har passerat.';
    end if;
    if exists (select 1 from public.vikariepass s where s.vikarie_id=req.vikarie_id
      and s.datum=req.datum and s.id<>p_pass and s.status<>'avbokat'
      and s.tid_från<req.new_end and s.tid_till>req.new_start) then
      raise exception 'Förlängningen krockar med ett annat pass.';
    end if;
  end if;
  if p_action='accept' then
    update public.vikariepass set tid_från=req.new_start, tid_till=req.new_end where id=p_pass;
  end if;
  insert into public.passhistorik(pass_id,händelse,utförd_av,metadata,anteckning)
    values (p_pass,'pass_uppdaterat',actor,jsonb_build_object('extension_id',req.id,'extension_status',req.status,
      'vikarie_id',req.vikarie_id),note||': '||to_char(req.original_start,'HH24:MI')||'-'||to_char(req.original_end,'HH24:MI')
      ||' till '||to_char(req.new_start,'HH24:MI')||'-'||to_char(req.new_end,'HH24:MI'));
  return req;
end;
$$;
create function public.handle_shift_extension(
  p_pass uuid, p_action text, p_request uuid default null, p_version timestamptz default null,
  p_start time default null, p_end time default null
) returns public.shift_extensions language sql security invoker set search_path='' as $$
  select private.handle_shift_extension(p_pass,p_action,p_request,p_version,p_start,p_end);
$$;
revoke all on function private.handle_shift_extension(uuid,text,uuid,timestamptz,time,time),
  public.handle_shift_extension(uuid,text,uuid,timestamptz,time,time) from public, anon;
grant execute on function private.handle_shift_extension(uuid,text,uuid,timestamptz,time,time),
  public.handle_shift_extension(uuid,text,uuid,timestamptz,time,time) to authenticated;

-- Delete exactly the previewed rows, including long selections, in one transaction.
create function public.clear_availability(p_sub uuid, p_ids uuid[]) returns integer
language plpgsql security invoker set search_path='' as $$
declare n integer;
begin
  if not exists (select 1 from public.vikarier where id=p_sub and profil_id=auth.uid() and aktiv)
    then raise exception 'Du kan bara rensa din egen tillgänglighet.'; end if;
  delete from public.vikarie_tillgänglighet where vikarie_id=p_sub and id=any(p_ids);
  get diagnostics n = row_count;
  if n is distinct from cardinality(p_ids) then
    raise exception 'Tillgängligheten har ändrats. Ladda om sidan och försök igen.';
  end if;
  return n;
end;
$$;
revoke all on function public.clear_availability(uuid,uuid[]) from public, anon;
grant execute on function public.clear_availability(uuid,uuid[]) to authenticated;
