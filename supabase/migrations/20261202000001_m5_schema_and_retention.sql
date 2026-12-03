-- Milestone 5 (T-M5-1): Supabase schema, RLS policies, 1:1 CoC binding
-- constraints, row-cap triggers, 3-tier watermark eviction RPC, and pg_cron
-- daily maintenance schedule.
--
-- Reference: docs/concept/10-database-and-isr-architecture.md (§3 and §5)
-- Budget: <= 303.5 MB operational cap inside the 500 MB Supabase free tier.

-- ============================================================================
-- 1. Tables & Indexes
-- ============================================================================

-- 1.1 User profiles (1:1 with auth.users; cascades on delete)
create table if not exists public.profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null check (char_length(display_name) between 2 and 32),
  terms_accepted_at timestamptz not null,
  terms_version text not null default '2026-11-v1',
  show_on_community_stats boolean not null default true,
  preferences jsonb not null default '{"donationRatio": 1.0, "defaultVillage": "home", "theme": "system"}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create or replace function public.set_profiles_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists trg_profiles_updated_at on public.profiles;
create trigger trg_profiles_updated_at
  before update on public.profiles
  for each row
  execute function public.set_profiles_updated_at();

-- 1.2 Verified Clash of Clans account binding (strict 1:1 per user account)
create table if not exists public.linked_coc_accounts (
  user_id uuid primary key references auth.users(id) on delete cascade,
  player_tag text not null unique,
  player_name text not null,
  town_hall_level smallint not null,
  clan_tag text,
  clan_name text,
  verified_at timestamptz not null default now()
);

create index if not exists idx_linked_coc_tag
  on public.linked_coc_accounts (player_tag);

-- 1.3 Cloud-synced bookmarks, compare pairs, and recent searches
create table if not exists public.user_saved_entities (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null check (kind in ('player_bookmark', 'clan_bookmark', 'compare_pair', 'recent_search')),
  target_key text not null,
  label text,
  note text check (char_length(note) <= 48),
  updated_at timestamptz not null default now(),
  unique (user_id, kind, target_key)
);

create index if not exists idx_saved_user_kind
  on public.user_saved_entities (user_id, kind, updated_at desc);

-- 1.4 Compact scalar progression snapshots for bound tags (ring buffer max 90/tag)
create table if not exists public.player_progression_snapshots (
  player_tag text not null,
  snapshot_date date not null default current_date,
  town_hall_level smallint not null,
  rushed_pct numeric(5,2) not null,
  heroes_pct numeric(5,2),
  troops_pct numeric(5,2),
  spells_pct numeric(5,2),
  equipment_pct numeric(5,2),
  pets_siege_pct numeric(5,2),
  hero_levels_sum smallint not null default 0,
  trophies integer not null default 0,
  war_stars integer not null default 0,
  donations integer not null default 0,
  created_at timestamptz not null default now(),
  primary key (player_tag, snapshot_date)
);

-- 1.5 Shared L3 SWR Cache (server-only via service role)
create table if not exists public.api_cache (
  cache_key text primary key,
  route_kind text not null check (route_kind in ('search', 'clan', 'player', 'war', 'warlog')),
  status smallint not null,
  payload jsonb not null,
  byte_size integer not null,
  fetched_at timestamptz not null,
  fresh_until timestamptz not null,
  swr_until timestamptz not null,
  expires_at timestamptz not null,
  last_accessed_at timestamptz not null default now()
);

create index if not exists idx_api_cache_evict
  on public.api_cache (route_kind, last_accessed_at asc);

create index if not exists idx_api_cache_lru
  on public.api_cache (last_accessed_at asc);

create index if not exists idx_api_cache_expires
  on public.api_cache (expires_at asc);

-- 1.6 In-place entity & Town Hall benchmark aggregates (no raw event rows)
create table if not exists public.entity_stats (
  entity_key text primary key,
  kind text not null check (kind in ('player', 'clan')),
  tag text not null,
  name text not null,
  th_or_level smallint not null,
  rushed_pct numeric(5,2),
  donation_health_pct numeric(5,2),
  members_count smallint,
  view_count integer not null default 1,
  compare_count integer not null default 0,
  is_verified_bound boolean not null default false,
  last_seen_at timestamptz not null default now()
);

create index if not exists idx_entity_stats_trending
  on public.entity_stats (kind, view_count desc, last_seen_at desc);

create index if not exists idx_entity_stats_th
  on public.entity_stats (kind, th_or_level, rushed_pct)
  where rushed_pct is not null;

-- 1.7 Daily platform summary counters (1 row per UTC day)
create table if not exists public.platform_stats_daily (
  stat_date date primary key default current_date,
  player_audits integer not null default 0,
  clan_audits integer not null default 0,
  comparisons_run integer not null default 0,
  cache_hits integer not null default 0,
  upstream_calls integer not null default 0
);

-- ============================================================================
-- 2. Row-Level Security (RLS) Policies
-- ============================================================================

alter table public.profiles enable row level security;
drop policy if exists "Users manage own profile" on public.profiles;
create policy "Users manage own profile"
  on public.profiles
  for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

alter table public.linked_coc_accounts enable row level security;
drop policy if exists "Users read own binding" on public.linked_coc_accounts;
create policy "Users read own binding"
  on public.linked_coc_accounts
  for select
  using (auth.uid() = user_id);

drop policy if exists "Users delete own binding" on public.linked_coc_accounts;
create policy "Users delete own binding"
  on public.linked_coc_accounts
  for delete
  using (auth.uid() = user_id);
-- Inserts/rebinds are gated through POST /api/account/bind-coc (service role) after CoC verifytoken succeeds.

alter table public.user_saved_entities enable row level security;
drop policy if exists "Users manage own saved entities" on public.user_saved_entities;
create policy "Users manage own saved entities"
  on public.user_saved_entities
  for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

alter table public.player_progression_snapshots enable row level security;
drop policy if exists "Users read snapshots for own bound tags" on public.player_progression_snapshots;
create policy "Users read snapshots for own bound tags"
  on public.player_progression_snapshots
  for select
  using (
    exists (
      select 1
      from public.linked_coc_accounts a
      where a.player_tag = player_progression_snapshots.player_tag
        and a.user_id = auth.uid()
    )
  );

alter table public.api_cache enable row level security;
-- No public policies on api_cache: accessed solely by Vercel functions via SUPABASE_SERVICE_ROLE_KEY.

alter table public.entity_stats enable row level security;
drop policy if exists "Public read entity stats" on public.entity_stats;
create policy "Public read entity stats"
  on public.entity_stats
  for select
  using (true);

alter table public.platform_stats_daily enable row level security;
drop policy if exists "Public read daily platform stats" on public.platform_stats_daily;
create policy "Public read daily platform stats"
  on public.platform_stats_daily
  for select
  using (true);

-- ============================================================================
-- 3. Row-Cap Triggers (25 bookmarks, 10 compare pairs, 10 recents, 90 snapshots)
-- ============================================================================

create or replace function public.enforce_max_saved_entities()
returns trigger
language plpgsql
as $$
declare
  v_count integer;
begin
  -- Allow upserts updating an existing row for the same (user_id, kind, target_key).
  if exists (
    select 1
    from public.user_saved_entities
    where user_id = new.user_id
      and kind = new.kind
      and target_key = new.target_key
  ) then
    return new;
  end if;

  if new.kind in ('player_bookmark', 'clan_bookmark') then
    select count(*)
      into v_count
      from public.user_saved_entities
      where user_id = new.user_id
        and kind in ('player_bookmark', 'clan_bookmark');

    if v_count >= 25 then
      raise exception 'Maximum of 25 bookmarks per user reached'
        using errcode = 'check_violation';
    end if;
  elsif new.kind = 'compare_pair' then
    select count(*)
      into v_count
      from public.user_saved_entities
      where user_id = new.user_id
        and kind = 'compare_pair';

    if v_count >= 10 then
      raise exception 'Maximum of 10 saved compare pairs per user reached'
        using errcode = 'check_violation';
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_enforce_max_saved_entities on public.user_saved_entities;
create trigger trg_enforce_max_saved_entities
  before insert on public.user_saved_entities
  for each row
  execute function public.enforce_max_saved_entities();

create or replace function public.trim_recent_searches_ring_buffer()
returns trigger
language plpgsql
as $$
begin
  if new.kind = 'recent_search' then
    delete from public.user_saved_entities
    where id in (
      select id
      from public.user_saved_entities
      where user_id = new.user_id
        and kind = 'recent_search'
      order by updated_at desc, id desc
      offset 10
    );
  end if;
  return null;
end;
$$;

drop trigger if exists trg_trim_recent_searches on public.user_saved_entities;
create trigger trg_trim_recent_searches
  after insert on public.user_saved_entities
  for each row
  execute function public.trim_recent_searches_ring_buffer();

create or replace function public.trim_progression_ring_buffer()
returns trigger
language plpgsql
as $$
begin
  delete from public.player_progression_snapshots
  where player_tag = new.player_tag
    and snapshot_date in (
      select snapshot_date
      from public.player_progression_snapshots
      where player_tag = new.player_tag
      order by snapshot_date desc, created_at desc
      offset 90
    );
  return null;
end;
$$;

drop trigger if exists trg_trim_progression_snapshots on public.player_progression_snapshots;
create trigger trg_trim_progression_snapshots
  after insert on public.player_progression_snapshots
  for each row
  execute function public.trim_progression_ring_buffer();

-- ============================================================================
-- 4. Three-Tier Watermark Retention Engine: public.run_storage_maintenance()
-- ============================================================================

create or replace function public.run_storage_maintenance()
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_db_bytes bigint;
  v_db_mb numeric(10, 2);
  v_zone text;
  v_pressure text;
  v_green_bytes constant bigint := 350 * 1024 * 1024; -- 350 MB
  v_red_bytes constant bigint := 425 * 1024 * 1024;   -- 425 MB
  v_deleted_expired integer := 0;
  v_deleted_evicted integer := 0;
  v_deleted_snapshots integer := 0;
  v_deleted_entity_stats integer := 0;
  v_rows integer := 0;
  v_snapshot_cap integer := 90;
  v_cache_cap integer := 20000;
begin
  v_db_bytes := pg_database_size(current_database());
  v_db_mb := round((v_db_bytes::numeric / (1024 * 1024)), 2);

  if v_db_bytes < v_green_bytes then
    v_zone := 'green';
    v_pressure := 'normal';
    v_cache_cap := 20000;
    v_snapshot_cap := 90;
  elsif v_db_bytes <= v_red_bytes then
    v_zone := 'yellow';
    v_pressure := 'elevated';
    v_cache_cap := 10000;
    v_snapshot_cap := 90;
  else
    v_zone := 'red';
    v_pressure := 'high';
    v_cache_cap := 2500;
    v_snapshot_cap := 30;
  end if;

  -- 1. Always purge hard-expired api_cache rows.
  delete from public.api_cache
  where expires_at <= now();
  get diagnostics v_deleted_expired = row_count;

  -- 2. Zone-specific api_cache eviction.
  if v_zone = 'green' then
    -- Cap search cache at 2,000 rows.
    delete from public.api_cache
    where cache_key in (
      select cache_key
      from public.api_cache
      where route_kind = 'search'
      order by last_accessed_at desc
      offset 2000
    );
    get diagnostics v_rows = row_count;
    v_deleted_evicted := v_deleted_evicted + v_rows;
  elsif v_zone = 'yellow' then
    -- Purge all search & war entries immediately.
    delete from public.api_cache
    where route_kind in ('search', 'war');
    get diagnostics v_rows = row_count;
    v_deleted_evicted := v_deleted_evicted + v_rows;
  else
    -- Red zone: purge search, war, and warlog entries immediately.
    delete from public.api_cache
    where route_kind in ('search', 'war', 'warlog');
    get diagnostics v_rows = row_count;
    v_deleted_evicted := v_deleted_evicted + v_rows;
  end if;

  -- Enforce total api_cache LRU cap (20,000 / 10,000 / 2,500).
  delete from public.api_cache
  where cache_key in (
    select cache_key
    from public.api_cache
    order by last_accessed_at desc
    offset v_cache_cap
  );
  get diagnostics v_rows = row_count;
  v_deleted_evicted := v_deleted_evicted + v_rows;

  -- 3. Enforce per-tag snapshot ring buffer (90 in Green/Yellow, 30 in Red).
  with ranked_snapshots as (
    select
      player_tag,
      snapshot_date,
      row_number() over (
        partition by player_tag
        order by snapshot_date desc, created_at desc
      ) as rn
    from public.player_progression_snapshots
  )
  delete from public.player_progression_snapshots s
  using ranked_snapshots r
  where s.player_tag = r.player_tag
    and s.snapshot_date = r.snapshot_date
    and r.rn > v_snapshot_cap;
  get diagnostics v_deleted_snapshots = row_count;

  -- 4. Entity stats pruning.
  if v_zone = 'red' then
    delete from public.entity_stats
    where view_count <= 1
      and is_verified_bound = false
      and last_seen_at < now() - interval '14 days';
    get diagnostics v_rows = row_count;
    v_deleted_entity_stats := v_deleted_entity_stats + v_rows;
  end if;

  -- Keep entity_stats within 20,000 rows by pruning stale 1-view rows first.
  delete from public.entity_stats
  where entity_key in (
    select entity_key
    from public.entity_stats
    order by is_verified_bound desc, view_count desc, last_seen_at desc
    offset 20000
  );
  get diagnostics v_rows = row_count;
  v_deleted_entity_stats := v_deleted_entity_stats + v_rows;

  return jsonb_build_object(
    'dbBytes', v_db_bytes,
    'dbMb', v_db_mb,
    'zone', v_zone,
    'storagePressure', v_pressure,
    'deletedCacheExpired', v_deleted_expired,
    'deletedCacheEvicted', v_deleted_evicted,
    'deletedSnapshots', v_deleted_snapshots,
    'deletedEntityStats', v_deleted_entity_stats,
    'ranAt', now()
  );
end;
$$;

revoke all on function public.run_storage_maintenance() from public;
revoke all on function public.run_storage_maintenance() from anon;
revoke all on function public.run_storage_maintenance() from authenticated;
grant execute on function public.run_storage_maintenance() to service_role;

-- ============================================================================
-- 5. Daily pg_cron Maintenance Schedule (03:00 UTC)
-- ============================================================================

do $$
declare
  v_job_id bigint;
begin
  create extension if not exists pg_cron with schema extensions;

  for v_job_id in
    select jobid
    from cron.job
    where jobname = 'the-clashers-hub-daily-maintenance'
  loop
    perform cron.unschedule(v_job_id);
  end loop;

  perform cron.schedule(
    'the-clashers-hub-daily-maintenance',
    '0 3 * * *',
    'select public.run_storage_maintenance();'
  );
exception
  when others then
    raise notice 'Skipping pg_cron schedule setup: %', sqlerrm;
end;
$$;
