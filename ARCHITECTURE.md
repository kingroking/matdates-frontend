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


## Autonomous Google Cloud v2 Engine, 1-Read Cold Boot & Alert Guardrails (Dec 2026)

### 1. 100% Laptop-Free Google Cloud Scheduled Functions (`us-central1`, Python 3.14 2nd Gen)
- **`run_live_mat_alerts` (`*/2 6-22 * * 3,4,5,6,0` America/Chicago, 512 MB, 120s timeout):**
  - Executes every 2 minutes Wed–Sun across tournament hours directly via Google Cloud Scheduler + Cloud Run (`functions/main.py` -> `mat_alerts_worker.run_cloud_live_mat_pass()`).
  - Separates fast live mat harvesting (`harvest_bjjcompsystem_and_live_mats`), multi-day watch auto-enrollment, and urgent mat/on-deck/advancement/podium push dispatch (`<12s` pass) from heavy database scans.
  - **Zero-Wipe Shard Guard:** Never deletes `event_competitors/livemat_*` shards if an upstream federation returns 0 rows during a transient timeout/403; expires strictly past-day items (`dayIso < today_date`).
  - GitHub Actions `.github/workflows/mat_alerts.yml` cron is retired (`workflow_dispatch` manual backup only) so two schedulers never conflict.
- **`run_hourly_digest_and_cache` (`15 * * * *` America/Chicago, 512 MB, 300s timeout):**
  - Rebuilds the 1-document pre-compiled homepage feed (`scraper_meta/fast_events_v1`) every hour and dispatches non-urgent opponent/registration/bout-offer digests.
- **`run_daily_scraper` (`0 4 * * *` America/Chicago, 1024 MB, 540s timeout):**
  - Runs `master_scraper.run_all_scrapers()` followed immediately by `build_fast_events_cache()`.
- **Lean `<2 MB` Container Image:** `firebase.json` and `functions/.gcloudignore` exclude `venv/`, `__pycache__/`, and local service-account keys for fast Cloud Run cold starts.

### 2. Centralized Multi-Device Push Registry (`mat_watches/pushdev_<uid>`) & Native WebPush SW
- **Universal Token Resolution:** `resolve_all_fcm_tokens_for_watch(w)` resolves every active iPhone PWA, Android, tablet, and desktop token belonging to a user across `uid`, `ownerUid`, `email`, `ownerEmail`, and `coEmails`—delivering pushes even for watches created on desktop or via Squad Follow where `w.fcmToken` is empty.
- **Silent Session Self-Healing & Auto-Pruning:** `silentSyncGrantedPushDevice()` in `src/MatAlertModal.jsx` silently refreshes granted PWA/browser tokens once per session on app open, while `_prune_dead_fcm_token()` immediately purges `NotRegistered` tokens from Firestore.
- **Standards-Compliant Service Worker (`public/firebase-messaging-sw.js`):** Native `push` event listener guarantees `self.registration.showNotification(...)` renders reliably on iOS Home Screen WebKit PWAs, Android Chrome, and desktop browsers without swallowed background payloads.

### 3. Instant Mobile Cold Boot & Bundle Splitting
- **1-Read Cold Boot (`scraper_meta/fast_events_v1`):** `App.jsx` reads 1 compact pre-compiled Firestore document (`~335 KB`, read-only to browsers via `firestore.rules`) instead of streaming `1,250+` individual `live_events` documents on cold mobile boot, with automatic fallback to `live_events`.
- **Zero Dynamic-Import Collisions:** `src/LazyCalendarView.jsx` (`224 KB` `react-big-calendar`) and `src/EventSquadChips.jsx` decouple `proModals.jsx` and `phase4Tools.jsx` from initial homepage `index.js` (`53.8 KB` gzipped).

### 4. Dormant-by-Default Twilio SMS Engine & Hard Cost Caps
- **Dormant (`$0.00`) Until Activated:** Frontend SMS UI stays hidden unless `VITE_SMS_ENABLED=true`, and backend Twilio REST dispatch stays inactive unless `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, and `TWILIO_FROM_NUMBER` are set.
- **Three Hard Financial Guardrails:**
  1. **US & Canada (`+1` NANP) Only:** `_normalize_us_canada_e164()` and `normalizeUsCanadaPhone()` reject non-`+1` international prefixes so international users stay on `$0.00` Web Push + Email.
  2. **1-Segment GSM-7 (`<=158` ASCII chars):** `_to_gsm7_single_segment()` strips emojis/Unicode so every text bills strictly 1 carrier segment (`~1.3¢`) with optional `SMS_SPONSOR_TAG` attribution.
  3. **Persistent `6 SMS / Day / Phone` Quota:** `_claim_daily_sms_quota()` tracks daily counts in `scraper_meta/sms_quota_<YYYY-MM-DD>` across Cloud Run invocations (`~$0.07/day` max per phone).
