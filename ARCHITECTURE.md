# MatDates End-to-End Architecture Blueprint (Source of Truth)

> **Golden Rule for Future Changes:** Always read the target frontend (`matdates/src/*`, `firestore.rules`) and backend (`MatDates - Scraper/*.py`, `functions/*.py`, `.github/workflows/*.yml`) files BEFORE modifying code, and always run `npm run build` (`scripts/smokeTest.mjs`) before deploying.

## 1. Firestore Collections & Tamper-Proof Shard Schema
- **`live_events/{id}`**: Active & upcoming Tournaments, SuperFights, and Seminars (`cleanup_past_events.py` retains 2-day grace window).
- **`event_competitors`** (Client-side shard writes strictly blocked via `firestore.rules`; written ONLY by Python Admin SDK):
  - **`__a2_{xx}__` (`a2_{xx}_{nn}`)**: Verified **2026** individual athlete podiums sharded across ALL 2-letter name tokens (`sa`, `ra`, `le`).
  - **`__m2_{hh}__` (`m2_{hh}_{nn}`)**: Verified **2026** academy medalist & club event summary rows sharded by FNV-1a 2-hex hash of `norm_gym_key_global(academy)`.
  - **`__alltime_a2_{xx}__` (`alltime_a2_{xx}_{nn}`)**: Verified **Pre-2026** historical podiums (IBJJFDB `1..3060`, JJWL archive, AGF/SC archive, BJJ Heroes Legends, academy-verified Youth Jits history).
  - **`__f2_{xx}__` (`f2_{xx}_{nn}`)**: Daily official Federation #Rankings (JJWL Hermes, IBJJF Kids/Juv/Adult/Master, ADCC #176 + Perfect Rumble, AGF #279).
  - **`__r2_{xx}__` & `__rg_{gg}__`**: Instant mobile shards of active upcoming bracket registrations by athlete token (`__r2_`) & gym prefix (`__rg_`).
  - **`__global_leaderboard__` (`lb_*`)**: Global Youth & Adult academy medal/point standings across IBJJF, JJWL, ADCC, AGF, AJP, UFC & Smoothcomp.
  - **`__public_bios__` (`pubbio_{slug}`)**: Public-safe mirror of claimed Athlete Trophy Rooms (excludes emails; `careerG/S/B` blocked from client writes).
- **`mat_watches`**: Active athlete watches, `bio_{slug}` (owner-locked via `firestore.rules`), `acad_ws_*`, `prom_ws_*`, `prom_cfg_*`, `pushdev_{uid}`, `oppq_*`.
- **`site_stats`**: Self-reconciling analytics (`__totals__`, `YYYY-MM-DD`, `month_YYYY-MM`) + 8-shard upcoming division headcounts (`div_headcounts_v2_0..7`).

## 2. Backend Pipelines & GitHub Workflows (`MatDates - Scraper`)
- **`mat_alerts.yml`** (Every 5m Fri–Sun + weekday morning): Runs `mat_alerts_worker.py` across **ALL federations** (Smoothcomp, NAGA/GI/Newbreed/Fuji, JJWL JSON API, ADCC Perfect Rumble REST API, AJP Tour, IBJJF/BJJCompSystem) with `MAX_BG_PUSHES_PER_TOKEN = 2` & 8:30 AM–9:00 PM CT quiet hours for non-urgent registration/opponent digests.
- **`scrapers.yml` (Daily) & `rankings_only.yml` (Sun/Mon Post-Weekend)**:
  1. Upcoming calendars & rosters: `functions/ibjjf_scraper.py`, `functions/jjwl_scraper.py`, `functions/bjj_scraper.py`, `functions/scrapers/smoothcomp.py`, `perfectrumble_scraper.py`, `ufc_scraper.py`, `ppv_scraper.py`, `one_scraper.py`.
  2. Verified Podium & Ranking Sync: `verify_result_urls.py`, `sync_jjwl_complete.py` (Gi/No-Gi split, all states, uncapped), `athlete_podiums.py` (IBJJF 2026), `premier_rankings.py` + `agf_ajp_discovery.py` + `sc_results_sync.py` (ADCC, UFC, AJP, AGF #279, NAGA, Grappling Ind., Newbreed, Fuji, Smoothcomp), `ibjjf_historical_archive.py`, `jits_career_sync.py`, `fed_athlete_rankings.py`.
  3. Search & Self-Audit: `build_athlete_index.py` + `reconcile_live_shards.py` (enforces 0 duplicate 1st/2nd bracket slots worldwide).

## 3. Frontend Identity & Anti-Collision Rules (`src/proHubData.js`)
- Abbreviated initials (`"S. Lee"`) **require two non-empty, compatible academies** (never match on `targetAcad = ""`).
- Youth profiles (`Grey–Green`, `Kids/Teen/Pee-Wee`, `age < 18`, `jits.gg`) strictly block Adult `Blue–Black` / `Master` divisions and ignore unverified summary integer floors.
- Gym switches automatically surface the newest active registered academy (`__r2_`) while preserving verified full-name medals across prior academies.

### Turbo Micro-Bucket Shards (`ap3_*` & `sr3_*`)
- **`ap3_000` .. `ap3_fff` (`__ap3_turbo__`):** 4,096 deterministic FNV-1a 1-read micro-buckets (~97 KB avg) bundling `items26`, `itemsHist`, and `itemsRank` for ~150ms Trophy Room & Head-to-Head loads.
- **`sr3_aaa` .. `sr3_zzz` (`__sr3_lookup__`):** 3-letter prefix pre-aggregated Athlete Lookup summary buckets (~12 KB avg) powering instant partial-name search.
