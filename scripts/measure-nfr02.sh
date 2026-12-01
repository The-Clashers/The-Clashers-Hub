#!/usr/bin/env bash
# NFR-02 measurement harness (T-M4-2): loads the clan detail screen on the
# local preview (vite preview over the built bundle, tier on 8788, mock
# upstream on 8787) and reports the median over ten loads for the warm
# (tier cache HIT, the NFR's "cached responses") and cold (tier restarted
# per load, the NFR's "cold uncached responses") scenarios.
#
# The render mark is the /api/clan/:tag fetch's responseEnd from the
# page's own resource-timing entries: React Query renders the roster the
# moment that response resolves, so responseEnd + commit (~a few ms) is
# the honest data-driven render time without CLI round-trip noise. The
# script also prints the JS payload the route actually fetched, so the
# route-splitting numbers are page evidence, not build guesses.
#
# Usage (mock + preview already running; the script manages the tier):
#   MOCK_ROSTER_SIZE=50 MOCK_PORT=8787 node scripts/mock-upstream.mjs &
#   npx vite preview --port 4173 &
#   bash scripts/measure-nfr02.sh
#
# What this cannot reproduce: real upstream latency (the mock answers
# instantly), so the cold numbers measure the cold-path pipeline, not the
# live proxy's round trips. The deployed-site check stays with the owner
# on the Vercel production domain, same as every session's note.

BASE_URL="http://localhost:4173/clan/MOCKCLAN"
WARM_RUNS=10
COLD_RUNS=10
TIER_PIDFILE=/tmp/nfr02-tier.pid

start_tier() {
  COC_API_BASE_URL=http://localhost:8787/v1 COC_API_TOKEN=mock \
    node scripts/dev-api.mjs >/tmp/nfr02-tier.log 2>&1 &
  echo $! > "$TIER_PIDFILE"
  sleep 2
}

stop_tier() {
  if [ -f "$TIER_PIDFILE" ]; then
    kill "$(cat "$TIER_PIDFILE")" 2>/dev/null
    rm -f "$TIER_PIDFILE"
    sleep 1
  fi
}

# One load: navigate, wait for the roster tab (always present), then read
# the page's own timing entries. Emits: load_ms<TAB>clan_ms<TAB>js_kb
# where clan_ms is responseEnd of the clan API fetch (relative to
# navigation start, ms) and js_kb is the decoded JS payload this route
# fetched (cache-independent: decodedBodySize, so repeat visits still
# report the route's real cost).
one_load() {
  agent-browser open "$BASE_URL" >/dev/null 2>&1
  agent-browser wait --text "Needs Attention" --timeout 20000 >/dev/null 2>&1
  agent-browser eval "(() => {
    const nav = performance.getEntriesByType('navigation')[0];
    const clanFetch = performance.getEntriesByType('resource')
      .filter((e) => e.name.includes('/api/clan/'))
      .map((e) => e.responseEnd)
      .sort((a, b) => a - b)[0] ?? 0;
    const jsBytes = performance.getEntriesByType('resource')
      .filter((e) => e.name.endsWith('.js'))
      .reduce((sum, e) => sum + (e.decodedBodySize ?? 0), 0);
    return [
      Math.round(nav.loadEventEnd),
      Math.round(clanFetch),
      Math.round(jsBytes / 1024),
    ].join('|');
  })()" 2>/dev/null | tail -1 | tr -d '"' | tr '|' '\t'
}

median() { python3 -c "
import statistics, sys
vals = [float(x) for x in sys.argv[1:] if x.strip()]
print(f'{statistics.median(vals):.0f}' if vals else '-')
" "$@"; }

maxval() { python3 -c "
import sys
vals = [float(x) for x in sys.argv[1:] if x.strip()]
print(f'{max(vals):.0f}' if vals else '-')
" "$@"; }

echo "=== NFR-02 clan detail screen, $WARM_RUNS warm loads (tier cache) ==="
stop_tier; start_tier
# Prime the tier's cache once so every measured load is a HIT.
curl -s -o /dev/null "http://localhost:8788/api/clan/%23MOCKCLAN"
warm_loads=""
warm_clan=""
warm_js=""
for i in $(seq 1 "$WARM_RUNS"); do
  row="$(one_load)"
  load_ms="$(echo "$row" | cut -f1)"
  clan_ms="$(echo "$row" | cut -f2)"
  js_kb="$(echo "$row" | cut -f3)"
  warm_loads="$warm_loads $load_ms"
  warm_clan="$warm_clan $clan_ms"
  warm_js="$warm_js $js_kb"
  echo "  warm $i: load=${load_ms}ms clan-data=${clan_ms}ms js=${js_kb}kB"
done

echo "  warm median: clan-data=$(median $warm_clan)ms  load=$(median $warm_loads)ms"
echo "  warm first-visit JS (decoded, max over runs): $(maxval $warm_js)kB"

echo
echo "=== NFR-02 clan detail screen, $COLD_RUNS cold loads (tier restarted each load) ==="
cold_loads=""
cold_clan=""
cold_js=""
for i in $(seq 1 "$COLD_RUNS"); do
  stop_tier; start_tier
  row="$(one_load)"
  load_ms="$(echo "$row" | cut -f1)"
  clan_ms="$(echo "$row" | cut -f2)"
  js_kb="$(echo "$row" | cut -f3)"
  cold_loads="$cold_loads $load_ms"
  cold_clan="$cold_clan $clan_ms"
  cold_js="$cold_js $js_kb"
  echo "  cold $i: load=${load_ms}ms clan-data=${clan_ms}ms js=${js_kb}kB"
done
echo "  cold median: clan-data=$(median $cold_clan)ms  load=$(median $cold_loads)ms"

stop_tier
echo
echo "NFR-02 budget: cached render < 1000ms, cold render < 5000ms (median of ten)"
