-- Empty preview project only. Existing names deliberately cause a transaction rollback.
begin;
create table public.planner_data (
 user_id uuid primary key references auth.users(id),
 data jsonb not null,
 updated_at timestamptz not null
);
alter table public.planner_data enable row level security;
revoke all on public.planner_data from anon,authenticated;
grant select,insert,update on public.planner_data to authenticated;
create policy own_planner on public.planner_data for all to authenticated
 using (user_id=auth.uid()) with check (user_id=auth.uid());
create table public.planner_reservations (
 user_id uuid primary key references auth.users(id),
 day date not null, daily integer not null default 0, total integer not null default 0
);
alter table public.planner_reservations enable row level security;
revoke all on public.planner_reservations from public,anon,authenticated;
create function public.reserve_planner_ai(amount integer) returns jsonb
 language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid(); today date:=(now() at time zone 'UTC')::date; used integer;
begin
 if uid is null or amount is null or amount not in (3000,30000) then
   raise exception 'Invalid reservation';
 end if;
 insert into public.planner_reservations as r (user_id,day,daily,total)
 values(uid,today,amount,amount)
 on conflict (user_id) do update set
   total=r.total+amount,
   daily=(case when r.day=today then r.daily else 0 end)+amount, day=today
 where r.total+amount<=4000000 and (case when r.day=today then r.daily else 0 end)+amount<=100000
 returning total into used;
 return jsonb_build_object('allowed',used is not null,'total',coalesce(used,0));
end; $$;
revoke all on function public.reserve_planner_ai(integer) from public,anon;
grant execute on function public.reserve_planner_ai(integer) to authenticated;
commit;
