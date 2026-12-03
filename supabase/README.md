# Supabase Database & Retention

Migrations for Milestone 5 live in `supabase/migrations/` and implement
[docs/concept/10-database-and-isr-architecture.md](../docs/concept/10-database-and-isr-architecture.md).

## Applying Migrations

Using `psql` against the project's `POSTGRES_URL`:

```bash
psql "$POSTGRES_URL" -f supabase/migrations/20261202000001_m5_schema_and_retention.sql
```

The migration is idempotent and can be re-run safely.

## Storage Guardrails (500 MB Free Tier)

- **Budgeted ceiling:** `303.5 MB` across all tables (`~196.5 MB` free buffer).
- **Row-cap triggers:**
  - `user_saved_entities`: max `25` bookmarks, `10` compare pairs, and `10` recent searches (ring buffer) per user.
  - `player_progression_snapshots`: max `90` daily scalar snapshots per bound `player_tag` (ring buffer).
- **3-tier watermark RPC (`public.run_storage_maintenance()`):**
  - **Green (`< 350 MB`):** prune expired `api_cache`, cap `search` at `2,000`, cap `api_cache` at `20,000`, keep `90` snapshots/tag.
  - **Yellow (`350-425 MB`):** purge `search` + `war` cache immediately and cap `api_cache` at `10,000`.
  - **Red (`> 425 MB`):** purge `search` + `war` + `warlog`, cap `api_cache` at `2,500`, cap snapshots at `30`/tag, prune stale 1-view `entity_stats`.
- **Keepalive:** `pg_cron` runs maintenance daily at `03:00 UTC`, and `.github/workflows/supabase-keepalive.yml` runs every 3 days so the free-tier project never pauses after 7 days of inactivity.
