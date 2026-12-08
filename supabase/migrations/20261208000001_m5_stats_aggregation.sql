-- T-M5-3: in-place stats aggregation RPCs (docs/concept/10 section 7.1).
--
-- Three functions, all service-role only (the proxy tier calls them over
-- PostgREST with SUPABASE_SERVICE_ROLE_KEY):
--
--   bump_entity_stat(...)      one atomic upsert per audited player/clan;
--                              view_count increments in place, no raw event rows
--   bump_platform_stats(...)   one atomic upsert per calendar day; the five
--                              daily counters increment in place
--   get_platform_stats()      the one-read aggregation GET /api/stats serves
--
-- Nothing here writes a raw analytics event log: every table update is an
-- in-place counter bump on a fixed-size summary row (the 10 section 3.5
-- storage arithmetic depends on that).

-- 1. Per-entity audit counter: INSERT on first sight, +1 view on every later
-- audit, refreshing the identity/denormalized snapshot columns so the row
-- always reads the latest payload state. NULL payload columns (a clan has
-- no rushed %, a player has no donation health) keep their prior value on
-- conflict so a later audit of one kind never erases the other's.
create or replace function public.bump_entity_stat(
  p_kind text,
  p_tag text,
  p_name text,
  p_th_or_level smallint,
  p_rushed_pct numeric default null,
  p_donation_health_pct numeric default null,
  p_members_count smallint default null
)
returns void
language plpgsql
as $$
begin
  insert into public.entity_stats (
    entity_key, kind, tag, name, th_or_level,
    rushed_pct, donation_health_pct, members_count,
    view_count, last_seen_at
  ) values (
    p_kind || ':' || p_tag, p_kind, p_tag, p_name,
    greatest(0, least(32767, p_th_or_level)),
    case when p_rushed_pct is null then null
         else greatest(0, least(100, round(p_rushed_pct, 2))) end,
    case when p_donation_health_pct is null then null
         else greatest(0, least(100, round(p_donation_health_pct, 2))) end,
    case when p_members_count is null then null
         else greatest(0, least(32767, p_members_count)) end,
    1, now()
  )
  on conflict (entity_key) do update set
    name = excluded.name,
    th_or_level = excluded.th_or_level,
    rushed_pct = coalesce(excluded.rushed_pct, public.entity_stats.rushed_pct),
    donation_health_pct = coalesce(excluded.donation_health_pct, public.entity_stats.donation_health_pct),
    members_count = coalesce(excluded.members_count, public.entity_stats.members_count),
    view_count = public.entity_stats.view_count + 1,
    last_seen_at = now();
end;
$$;

revoke all on function public.bump_entity_stat(text, text, text, smallint, numeric, numeric, smallint) from public;
revoke all on function public.bump_entity_stat(text, text, text, smallint, numeric, numeric, smallint) from anon;
revoke all on function public.bump_entity_stat(text, text, text, smallint, numeric, numeric, smallint) from authenticated;
grant execute on function public.bump_entity_stat(text, text, text, smallint, numeric, numeric, smallint) to service_role;

-- 2. Daily platform counters: one row per UTC day, five counters incremented
-- in place by the tier (player audits, clan audits, comparisons, cache
-- hits, upstream calls). The single-row upsert is atomic; concurrent
-- function invocations serialize on the row and add, never overwrite.
create or replace function public.bump_platform_stats(
  p_player_audits integer default 0,
  p_clan_audits integer default 0,
  p_comparisons_run integer default 0,
  p_cache_hits integer default 0,
  p_upstream_calls integer default 0
)
returns void
language plpgsql
as $$
begin
  insert into public.platform_stats_daily (
    stat_date, player_audits, clan_audits, comparisons_run, cache_hits, upstream_calls
  ) values (
    current_date, p_player_audits, p_clan_audits, p_comparisons_run, p_cache_hits, p_upstream_calls
  )
  on conflict (stat_date) do update set
    player_audits = public.platform_stats_daily.player_audits + excluded.player_audits,
    clan_audits = public.platform_stats_daily.clan_audits + excluded.clan_audits,
    comparisons_run = public.platform_stats_daily.comparisons_run + excluded.comparisons_run,
    cache_hits = public.platform_stats_daily.cache_hits + excluded.cache_hits,
    upstream_calls = public.platform_stats_daily.upstream_calls + excluded.upstream_calls;
end;
$$;

revoke all on function public.bump_platform_stats(integer, integer, integer, integer, integer) from public;
revoke all on function public.bump_platform_stats(integer, integer, integer, integer, integer) from anon;
revoke all on function public.bump_platform_stats(integer, integer, integer, integer, integer) from authenticated;
grant execute on function public.bump_platform_stats(integer, integer, integer, integer, integer) to service_role;

-- 3. The aggregation GET /api/stats serves. One call, one jsonb: platform
-- totals, the per-Town-Hall rushed benchmarks (average, median, and a 10-wide
-- histogram of rushed buckets so the player screen can place one profile's
-- rushed % against its TH peers without a per-player query), the clan
-- donation benchmark, and the top-5 trending entities per kind.
--
-- cacheHitRatePct reads the last 30 days of daily counters; storagePressure
-- reads the database size against the 3-tier watermark (10 section 3.4).
create or replace function public.get_platform_stats()
returns jsonb
language plpgsql
as $$
declare
  v_cache_hits integer;
  v_upstream_calls integer;
  v_hit_rate numeric;
  v_db_bytes bigint;
  v_pressure text;
begin
  select coalesce(sum(cache_hits), 0), coalesce(sum(upstream_calls), 0)
    into v_cache_hits, v_upstream_calls
    from public.platform_stats_daily
    where stat_date >= current_date - 30;

  if v_cache_hits + v_upstream_calls > 0 then
    v_hit_rate := round(v_cache_hits * 100.0 / (v_cache_hits + v_upstream_calls), 1);
  else
    v_hit_rate := null;
  end if;

  v_db_bytes := pg_database_size(current_database());
  v_pressure := case
    when v_db_bytes > 425 * 1024 * 1024 then 'red'
    when v_db_bytes > 350 * 1024 * 1024 then 'yellow'
    else 'green'
  end;

  return jsonb_build_object(
    'platform', jsonb_build_object(
      'totalPlayerAudits', coalesce((select sum(view_count) from public.entity_stats where kind = 'player'), 0),
      'totalClanAudits', coalesce((select sum(view_count) from public.entity_stats where kind = 'clan'), 0),
      'totalComparisons', coalesce((select sum(comparisons_run) from public.platform_stats_daily), 0)
        + coalesce((select sum(compare_count) from public.entity_stats), 0),
      'verifiedBoundVillages', coalesce((select count(*) from public.entity_stats where is_verified_bound), 0),
      'cacheHitRatePct', v_hit_rate,
      'storagePressure', v_pressure
    ),
    'benchmarksByTh', coalesce((
      select jsonb_agg(th_row)
      from (
        select jsonb_build_object(
          'townHallLevel', th_or_level,
          'sampleCount', count(*),
          'avgRushedPct', round(avg(rushed_pct), 2),
          'medianRushedPct', round(percentile_cont(0.5) within group (order by rushed_pct), 2),
          'rushedBuckets', jsonb_build_array(
            count(*) filter (where rushed_pct >= 0 and rushed_pct < 10),
            count(*) filter (where rushed_pct >= 10 and rushed_pct < 20),
            count(*) filter (where rushed_pct >= 20 and rushed_pct < 30),
            count(*) filter (where rushed_pct >= 30 and rushed_pct < 40),
            count(*) filter (where rushed_pct >= 40 and rushed_pct < 50),
            count(*) filter (where rushed_pct >= 50 and rushed_pct < 60),
            count(*) filter (where rushed_pct >= 60 and rushed_pct < 70),
            count(*) filter (where rushed_pct >= 70 and rushed_pct < 80),
            count(*) filter (where rushed_pct >= 80 and rushed_pct < 90),
            count(*) filter (where rushed_pct >= 90 and rushed_pct <= 100)
          )
        ) as th_row
        from public.entity_stats
        where kind = 'player' and rushed_pct is not null
        group by th_or_level
        order by th_or_level
      ) th
    ), '[]'::jsonb),
    'clanBenchmark', (
      select case when count(*) > 0 then jsonb_build_object(
        'sampleCount', count(*),
        'avgDonationHealthPct', round(avg(donation_health_pct), 2)
      ) else null end
      from public.entity_stats
      where kind = 'clan' and donation_health_pct is not null
    ),
    'trending', jsonb_build_object(
      'clans', coalesce((
        select jsonb_agg(jsonb_build_object('tag', tag, 'name', name, 'viewCount', view_count))
        from (
          select tag, name, view_count
          from public.entity_stats
          where kind = 'clan'
          order by view_count desc, last_seen_at desc
          limit 5
        ) top_clans
      ), '[]'::jsonb),
      'players', coalesce((
        select jsonb_agg(jsonb_build_object('tag', tag, 'name', name, 'viewCount', view_count))
        from (
          select tag, name, view_count
          from public.entity_stats
          where kind = 'player'
          order by view_count desc, last_seen_at desc
          limit 5
        ) top_players
      ), '[]'::jsonb)
    )
  );
end;
$$;

revoke all on function public.get_platform_stats() from public;
revoke all on function public.get_platform_stats() from anon;
revoke all on function public.get_platform_stats() from authenticated;
grant execute on function public.get_platform_stats() to service_role;
