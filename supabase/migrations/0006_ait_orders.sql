-- Apps-in-Toss orders share the web plans, but have smaller input/call budgets.
-- Identity is encrypted by the server; no conversation or model output is stored.
alter table public.orders add column if not exists ait_purchaser_hash text;
alter table public.orders add column if not exists ait_anon_key_encrypted text;
alter table public.orders add column if not exists ait_sku text;
alter table public.orders add column if not exists ait_completed_at timestamptz;
alter table public.orders add column if not exists ait_synth_ready_at timestamptz;
alter table public.orders add column if not exists ait_synth_hash text;
alter table public.orders add column if not exists ait_chunk_hashes jsonb not null default '{}';
alter table public.orders add column if not exists ait_chunk_attempts jsonb not null default '{}';
alter table public.orders add column if not exists ait_chunk_total int;
alter table public.orders add column if not exists ait_input_bytes bigint not null default 0;

create or replace function public.consume_ait_order(
  p_id text, p_kind text, p_bytes bigint, p_from bigint, p_to bigint,
  p_max_bytes bigint, p_max_chunks int, p_retries int, p_max_span bigint,
  p_index int, p_total int, p_hash text
) returns text language plpgsql security definer set search_path = public as $$
declare
  o public.orders%rowtype;
  is_new boolean;
  attempts int;
begin
  select * into o from public.orders where id = p_id for update;
  if not found or o.id not like 'AIT-%' or o.ait_purchaser_hash is null
     or o.status not in ('paid', 'used') or o.ait_completed_at is not null
     or o.use_expires_at is null or o.use_expires_at <= now()
     or (o.status = 'used' and (o.used_at is null or o.used_at <= now() - interval '3 hours')) then
    return 'unavailable';
  end if;
  if p_hash !~ '^[0-9a-f]{64}$' then return 'input'; end if;

  if p_kind = 'synth' then
    if o.ait_chunk_total is null or (select count(*) from jsonb_object_keys(o.ait_chunk_hashes)) <> o.ait_chunk_total then return 'input'; end if;
    if o.ait_synth_hash is not null and o.ait_synth_hash <> p_hash then return 'input'; end if;
    if o.synth_calls >= 2 then return 'synth'; end if;
    update public.orders set synth_calls = synth_calls + 1, ait_synth_hash = p_hash where id = p_id;
    return 'ok';
  end if;

  if p_kind <> 'chunk' or p_total < 1 or p_total > p_max_chunks or p_index < 0 or p_index >= p_total
     or p_bytes < 1 or p_to < p_from then return 'input'; end if;
  if o.ait_chunk_total is not null and o.ait_chunk_total <> p_total then return 'input'; end if;
  if o.ait_synth_hash is not null then return 'input'; end if;
  is_new := not (o.ait_chunk_hashes ? p_index::text);
  if not is_new and o.ait_chunk_hashes ->> p_index::text <> p_hash then return 'input'; end if;
  attempts := coalesce((o.ait_chunk_attempts ->> p_index::text)::int, 0);
  if attempts >= p_retries then return 'calls'; end if;
  if (is_new and o.ait_input_bytes + p_bytes > p_max_bytes) or o.chunk_bytes + p_bytes > p_max_bytes * p_retries then return 'bytes'; end if;
  if greatest(coalesce(o.span_to, p_to), p_to) - least(coalesce(o.span_from, p_from), p_from) > p_max_span then return 'span'; end if;
  update public.orders set
    status = 'used', used_at = coalesce(used_at, now()),
    chunk_bytes = chunk_bytes + p_bytes,
    ait_input_bytes = ait_input_bytes + case when is_new then p_bytes else 0 end,
    ait_chunk_total = p_total,
    ait_chunk_hashes = jsonb_set(ait_chunk_hashes, array[p_index::text], to_jsonb(p_hash)),
    ait_chunk_attempts = jsonb_set(ait_chunk_attempts, array[p_index::text], to_jsonb(attempts + 1)),
    span_from = least(coalesce(span_from, p_from), p_from),
    span_to = greatest(coalesce(span_to, p_to), p_to)
  where id = p_id;
  return 'ok';
end;
$$;

create or replace function public.complete_ait_order(p_id text)
returns text language plpgsql security definer set search_path = public as $$
declare o public.orders%rowtype;
begin
  select * into o from public.orders where id = p_id for update;
  if not found or o.id not like 'AIT-%' or o.status <> 'used' or o.ait_synth_ready_at is null then return 'unavailable'; end if;
  update public.orders set ait_completed_at = coalesce(ait_completed_at, now()) where id = p_id;
  return 'ok';
end;
$$;

revoke all on function public.consume_ait_order(text, text, bigint, bigint, bigint, bigint, int, int, bigint, int, int, text) from public, anon, authenticated;
grant execute on function public.consume_ait_order(text, text, bigint, bigint, bigint, bigint, int, int, bigint, int, int, text) to service_role;
revoke all on function public.complete_ait_order(text) from public, anon, authenticated;
grant execute on function public.complete_ait_order(text) to service_role;

-- Created last so pre-payment readiness fails until the complete migration is installed.
create or replace function public.ait_ready() returns boolean language sql security invoker set search_path = public as $$
  select to_regprocedure('public.consume_ait_order(text,text,bigint,bigint,bigint,bigint,integer,integer,bigint,integer,integer,text)') is not null
    and to_regprocedure('public.complete_ait_order(text)') is not null;
$$;
revoke all on function public.ait_ready() from public, anon, authenticated;
grant execute on function public.ait_ready() to service_role;
