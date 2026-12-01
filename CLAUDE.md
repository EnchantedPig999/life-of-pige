# Life of Pige: project context

Personal daily-activity tracker for Cameron, built phone-first. Single self-contained HTML file (vanilla JS, no framework, no build step). Hosted as a standalone site on GitHub Pages; data is saved in Firebase (Firestore + email/password sign-in). The old claude.ai Artifact (https://claude.ai/artifact/LqkiUahsWwYCXzR6F2ioTU) was the previous home; its data was migrated over.

## History
1. Started as a gamified Google Sheet (8 skills, XP, levels). Obsolete.
2. Rebuilt as an XP/level web dashboard. Scrapped.
3. Now a plain daily activity tracker. No XP, levels, or targets. Do not bring the game theme back.

## Files
- `index.html`: the whole app (source of truth). The Firebase web config sits in the `<script type="module">` at the bottom
- `icon-180.png`, `icon-512.png`: home-screen icons (pig snout on pink gradient); `manifest.webmanifest` makes it open full-screen from the home screen
- `sw.js`: service worker, only shows push notifications (no caching)
- `reminders/send.mjs` + `.github/workflows/reminders.yml`: streak reminders (see below)
- `privacy.html`: privacy policy page (required by YNAB for the OAuth app)
- `firestore.rules`: database security rules, locked to the owner's UID only (paste into Firebase console → Firestore → Rules after any change)

## Look and feel
- Calm futuristic dark theme, warm pink accent `#ff6f9f`, warm dark background `#0d0810`, glass-like cards, plus pastel tiles (`PAL`: mint `#a9d6c9`, pink `#ffb3cc`, yellow `#f6dc8d`, lilac `#cdbdf0`, peach `#ffc9a8`, sky `#a8d4f0`) with dark text. Chosen design: "style C" (hybrid of dark theme + pastel tiles)
- Gradients everywhere (see "Gradients & polish" CSS block): glowing multi-color page background (pink/purple/orange), gradient cards, glossy sheen on pastel tiles (`.t` background-image overlay with `!important` so it sits on top of the inline tile color), gradient buttons/toggles/bars/calendar days, pink-to-purple gauge stroke (gold when 100%), gradient "LIFE OF PIGE" title text
- Fonts: Sora (headings, numbers) + Outfit (body), from Google Fonts, with tabular numbers. Orbitron/Rajdhani were dropped because the numbers were hard to read
- Colors with meaning: orange `#ffb454` for streaks, gold `#ffd45e` for PRs, red-tint for the streak warning
- Phone-first (iPhone, Safari). Safe-area padding is in place. Add to home screen from Safari (Share → Add to Home Screen); opens full-screen
- Units: lbs, miles, weeks start Monday. Page title/header: "Life of Pige"
- User prefers short responses. Call the user "big dog". Only free solutions (no paid APIs/AI). Interview before big builds and ask "ready to build?"

## Storage layer
Firebase JS SDK (v10.12.2, loaded from gstatic) in the module script at the bottom of `index.html`. Email/password auth (sign-up is turned off in Firebase and there is no Create account button; single user only); Firestore with offline cache. Data lives at `users/<uid>/<collection>/<docId>`. The module calls `startApp(col, email)`; `col(name)` returns an object with `.doc(id).set/update/delete` and `.onSnapshot(cb)`, where `cb` gets `{docs:[{id,data()}], fresh, changed}`. Seeding only happens once the server (not the offline cache) confirms `grp`, `act`, `cfg` are empty. Footer has Back up (downloads JSON of all collections) and Restore (two taps; replaces all data with a backup file). Backup format: `{app:"life-of-pige", v:1, exported, data:{<collection>:[{id,...fields}]}}`.

| Collection | Doc id | Fields |
|---|---|---|
| `grp` | `g0..g4` seeded, else `g<uid>` | `name`, `o` (sort order) |
| `act` | `a<g>_<i>` seeded, else `a<uid>` | `name`, `g` (group id), `o`, optional `auto:"sleep"`, optional `nt:true` (no time tracking) |
| `log` | `<YYYY-MM-DD>_<actId>` | `date`, `act`, `mins` (existence of the doc = done; mins may be 0) |
| `cfg` | `seeded` | `v:1` (first-run seed marker) |
| `sleep` | `<date>` | `hours` |
| `weight` | `<date>` | `lbs` |
| `pr` | `p<uid>` | run: `type:"run", date, dist (mi), secs, ts`. lift: `type:"lift", date, name, w (lbs), reps, ts` |
| `acct` | `c<uid>` manual, `y<ynabAccountId>` from YNAB | `name`, `kind:"asset"|"debt"`, `o`, `ynab:true` on YNAB-linked accounts |
| `bal` | `<YYYY-MM>_<acctId>` | `m`, `acct`, `amt` |
| `goal` | `q<uid>` | `name`, `target`, `acct` ("" = manual), `manual`, `o` |
| `mood` | `<date>` | optional `m` (1–5), optional `note` (doc deleted when both empty) |
| `bill` | `b<uid>` | `name`, `amt` (for "twice": the monthly total), `freq:"monthly"|"twice"|"every"|"yearly"`, `day` (1–31, clamped to short months), `day2` (twice only), `every` (2–11) + `start` ("YYYY-MM" first due month) for "every", `month` (1–12, yearly only), `cat`, `auto` (autopay), optional `extra` (planned extra principal per payment), optional loan fields `lbal` (balance left as of `lasof`, ms timestamp), `lstart` (largest balance entered, for % paid), `apr` (interest rate %), `since` (date added), `o` |
| `ev` | `e<uid>` | `title`, `date` (start date), `allDay`, `start`/`end` ("HH:MM", timed only), `rep` (""/"weekly"/"biweekly"/"monthly"/"yearly"), `cat` (Personal/Work/Social/Health/Family/Other), optional `loc`, `note`, `src:"import"` on imported events, `o` |
| `paid` | `<billId>_<dueDate>` | `bill`, `name`, `due`, `amt` (base payment), optional `extra` (extra principal paid), `at` (date marked paid), `ts` (ms timestamp) |
| `book` | `k<uid>` | `title`, `author`, `pages`, `cover` (URL), `status:"want"|"reading"|"read"`, `started`, `prog` (page or %), `mode:"page"|"pct"`, `dateRead`, `rating` (1–5), optional `review`, `cvk:1` (cover checked), `src` ("ol" Open Library / "gr" Goodreads / manual), `o` |
| `rlog` | `r<uid>` | `book`, `date`, `pages` (delta), `mins`, `ts` (reading progress entries) |
| `quote` | `u<uid>` | `text`, `book` (id, "" = other), `title`, optional `page`, `o` |
| `review` | `<monday>` | `wk`, `good`, `slip`, `next`, `focus` (act ids), `at` |
| `focus` | `<monday>` | `acts` (up to 3 act ids for that week) |
| `rudl` | `d<uid>` | `rud` (index in `RUDS`, PAS 40), `bpm`, `date`, `ts` |
| `song` | `s<uid>` | `title`, `artist`, `status` (learning/solid/…; `SGNEXT` cycles), `notes`, `o` |
| `sess` | `x<uid>` | `date`, `mins`, `blocks`, optional `note`, `ts` (drum practice sessions) |
| `film` | `f<uid>` | `title`, `kind:"movie"|"tv"|"song"|"album"`, music: `artist`, `album` (songs), optional `mb` (MusicBrainz id) / `sp` (Spotify track URI), `year`, `poster` (URL), `genres` (array), `status:"seen"|"want"`, `score` (1–10), `review`, `added`, `seen` (date scored), `src` ("wiki"/"tvmaze"/"mb"/"spotify"/"manual"), optional `wd` (Wikidata id), `o` |
| `wo` | `w<date>_<exercise-slug>` | Liftoff workouts, one doc per exercise per day: `date`, `ex`, `sets`, `w` (best set lbs), `reps` (of best set), `vol`, `src:"liftoff"` (re-importing overwrites) |
| `diet` | `<date>` | `cal`, `pro` (g), `water` (oz); from Apple Health sync or typed |
| `cfg` | `prefs` | `pin` (4 pinned phone tabs), `htgt` ({cal, pro, water} daily targets), `prk` (kept PR lift keys), `prk2` (prk migrated), `mmap` ({exercise lowercase: [muscles]} user tags; [] = not a lift), `hol` (show US holidays), `blocks` (drum session blocks), `ffix1` (film repair done) |

Old `events` collection from the XP version is unused. The app seeds defaults once, when `grp`, `act`, `cfg` are all empty: Fitness (Run, Lift), Practice (Drums, Songwriting, Intentional Game), Learning (Reading), Vitality (Creatine, Water goal, Hit sleep goal), Work (empty). "Hit sleep goal" has `auto:"sleep"`. Creatine and Water goal have `nt:true`.

## Streak reminders (Web Push, no paid plan)
- App: "🔔 Streak reminders" card at the bottom of the Today tab (after the calendar). Turn on asks for notification permission (iPhone needs iOS 16.4+ and the app opened from the home-screen icon), subscribes with the public VAPID key and saves `users/<uid>/push/main` = `{on, sub (JSON string), tz, hour, lastSent}`. `push` is not part of Back up/Restore
- GitHub Actions runs `reminders/send.mjs` hourly (minute 7). It reads Firestore with a service account, works out the local date/hour from `tz`, and runs two daily checks. Morning (`evHour`, default 7, tracked by `lastEv`): one "📅" summary of today's calendar events and US holidays (tag `events`; same repeat rules as the app's `evOn`, keep in sync). Evening (`hour`, tracked by `lastSent`): up to two notifications (tags `streak` and `bill`): streaks at risk (same rules as the app) and bills that are unpaid, not autopay, and due within 3 days or overdue (same due-date rules as the app; keep both copies in sync). Then it sets `lastSent`. Noon nudge (`nudgeHour`, 12–17, `lastNudge`): "🐷 Nothing logged yet today" only if no logs today. Sunday review (`revHour` 19, `lastRev`): "📝 Your weekly review is ready" if `review/<monday>` is missing. Expired subscriptions (404/410) set `on:false`
- Secrets in GitHub (Settings → Secrets → Actions): `FIREBASE_SA` (service account JSON), `VAPID_PRIVATE`. Public VAPID key and owner UID are in the workflow file and `index.html`
- Manual test: Actions → Streak reminders → Run workflow (force = sends a test notification even if nothing is at risk)
- A keep-alive step re-enables the workflow each run so GitHub doesn't pause it after 60 days

## Views (`#bnav`: Today, Health, Calendar, Books, Ratings, Drums, Trends, Bills, Networth; `VIEW` holds the current one)
Phone tab bar = 4 pinned tabs (`cfg/prefs.pin`, default `PIN0` Today/Calendar/Bills/Books) + "••• More" (`#bmore`) opening a sheet (`#msheet`) with the rest; "Edit" in the sheet picks pins (max 4). Unpinned buttons get `.unp` (hidden on phones). Desktop sidebar shows all tabs.
The "LIFE OF PIGE" header shows only on Today; other tabs have a page title (`.pg`). Footer (signed in as, Back up, Restore, Sign out) sits under every tab.

**Today**
- "Today's progress" card: half-gauge (share of all tasks done on the open date, gold at 100%) with the day's mood face in the middle, tasks done and time logged under it. Date navigator in the card header (‹ date ›; tapping the date opens a date picker); "Back to today" when on another day
- "📅 Today's events" card (`tev`, right after the progress card, always shown): events on the open date; with none, "Nothing planned" plus the next upcoming event ("Next up · Tomorrow" or the date, searching up to a year ahead); with no events at all, a "+ Add an event" button. Tapping an event or "Calendar ›" opens the Calendar tab on that day
- "How's today?" mood card: 5 emoji faces (😫😕😐🙂😄, tap again to clear) plus an optional note (saves on blur; skips re-render while the note is focused)
- Red "last day to save your streak" box
- Group tiles (pastel, one per group): done/total, top current streak in that group, progress bar, ⚠️ when a task in it is at risk. Tapping a tile selects it (`GSEL`) and the checklist shows only that group. "Edit lists" shows all groups for editing
- Checklist: tap the box to mark done; "+ time" opens Hrs/Min. Edit lists: add, rename, move, delete groups and tasks (delete needs two taps), toggle ⏱ time per task. Per-task streak badge with warning
- Sleep and weight: two small cards with input + Save
- Month calendar (replaced the 17-week heatmap): `CM` = shown month, follows the open date; ‹ › change month; tap a day to open it. Small dot under days with a bill due (sky = unpaid, mint = paid/autopay)

- Accountability cards (top of Today): "🎯 This week's focus" (`#tfocus`, up to 3 habits picked in the review, dots per day) and Sunday "📝 Weekly review" (`#trev`; on Sunday reviews the current week, other days last week): week stats, 3 prompts (went well / slipped / next week), pick focus habits → saves `review/<monday>` + `focus/<next monday>`
- "📖 Currently reading" (`#tread`) and "💬 Quote of the day" (`#tquote`) cards after Today's events

**💪 Health** (view id `health`; the PRs tab was merged in, saved pins with "prs" map to "health")
- Readiness score 0–100 (`hReady`): last night's sleep (SL[today]; <4h −62, <5 −45, <6 −28, <7 −14, <8 −4), sleep debt (avg of the 3 nights before < 6.5h, −8), muscles still recovering (−5 each, max −18), yesterday's diet under targets (protein/calories < 70% −7 each, water < 60% −5). Labels: ≥80 Ready to push, ≥60 moderate, ≥40 take it easy, else rest day; each reason listed with advice
- Body map: front + back stylized SVG (`FRONT`/`BACK` shapes with `data-mus`), 14 muscles (`MUS`). Switch (`HMODE`): Recovery = sets × factor fading over 3 days (`hLoad().rec`; ≥1 light, ≥3 worked, ≥6 recovering) / Volume = sets in the last 7 days. Exercise → muscles via regex list `EXM` (first match wins, 1 main / .5 helper) or user tags `cfg/prefs.mmap` (chips under the map for unknown exercises). Tap a muscle for its recent sets (`HMUS`)
- 📅 Lift calendar (`liftCal`, `#hcal`, under What to train today): GitHub-style year grid (Mon-start week columns, scrolls sideways, opens scrolled to now; ‹ › years via `LY`). One square per day with `wo` data: hue = split with the most sets (`liftDays`: Push pink, Pull sky, Legs mint, Core yellow, Mixed lilac when no split has ≥50%); activity-only days use Jiu Jitsu orange `#ffb454`, Cardio teal `#4fd1c5`, Sports `#8ea3c7` (`SPC`, `ACTN`); stat counts "active days", brightness = total sets (1–5, 6–11, 12–19, 20+). Stats: workouts this year, this month, vs last year by the same date; legend counts days per split. Tap a day (`LDAY`) for its exercises, sets, best sets and lbs moved
- 📈 Strength progress (`hProg`, `#hpsel` dropdown of kept lifts with data, `HPK`): line chart of each workout day's estimated 1-rep max (Epley w×(1+reps/30), from the day's best set; reps for bodyweight lifts), gold dot = best, change since first session. The user asked for this, so it overrides the old "no PR progress graphs" rule for this card only
- ⚖️ Muscle balance (`hBal`, last 30 days): Push/Pull/Legs/Core share of sets with tips (legs < 20%, core < 5%, push/pull ratio > 1.5)
- 💤 Neglected lifts (`hNeg`): exercises done on 5+ days whose last session is 30+ days ago, top 8 by count
- What to train today: Push/Pull/Legs/Core groups whose muscles are all below "worked", least trained this week first; rest day when readiness < 40
- ⇩ Liftoff: flexible CSV import (`loParse`: finds date / exercise / weight (kg converted) / reps / sets columns by name; each row = 1 set unless there's a Sets column), preview, saved to `wo`; walks all workouts by date and adds a lift PR (`pr/pl<date>_<slug>`, `src:"liftoff"`) whenever a set beats the best so far. Does not check off the Lift habit and doesn't log duration (user's choice). Real Liftoff export columns: Date ("YYYY-MM-DD HH:MM:SS"), Duration ("00 hours 41 minutes 56 seconds"), Workout Name, Exercise Name, Set Order, Weight (lbs), Reps, Distance (km), Seconds, RPE, Notes; one row per set. Activities (`ACTK`/`actOf`: Jiu Jitsu → `act:"bjj"`, Walking/Running/Hiking/Sprints → `cardio`, Golf/Pickleball/Football → `sport`; Drumming / yoga poses are skipped) are saved to `wo` with `act`, `secs` (Seconds column, else Duration) and `dist` (km → mi); they never hit the body map, unknown-exercise tags or PRs
- Nutrition card: yesterday's (or today's) calories / protein / water vs targets with nudges; Edit = log a day by hand + set targets. Tiles: sleep (last night, 7-night avg), weight (latest, 30-day change)
- 📲 Apple Health sync: an iPhone Shortcut (setup steps in the card; MyNetDiary writes food + weight to Apple Health) opens `<site>#hk&s=SLEEP&w=WEIGHT&cal=CAL&pro=PROTEIN&h2o=WATER` (optional `sd`/`wd`/`dd` dates). `HKQ` reads and strips the hash on load; `hkApply` (after sign-in) saves sleep → `sleep/<today>` (minutes/seconds converted), weight → `weight/<today>`, food → `diet/<yesterday>` (mL water converted), writes `sync/health`, opens Health and toasts what came through. "Copy my sync link" button
- Kept lifts: only movements in `cfg/prefs.prk` (default `PRK0`: Push ups, Pull ups, Dumbbell Curls, Seated DB Curl (separate from Dumbbell Curls), Lateral Raises (dumbbell, not machine/cable/seated), Dumbbell Bench Press, Incline DB Bench Press, Bench Press, Squat, Deadlift, Seated DB Shoulder Press; Overhead Press was swapped out. `prMig` updates an older saved `prk` once, flag `prk2`) get PRs. `liftKey()` maps any name to a canonical key with main-lift-only rules (`LIFTK`; e.g. "Bench Press (Barbell)" → bench, "Incline Bench Press" / "Goblet Squat" / "Romanian Deadlift" stay separate as `x:<name>`). Other lifts are hidden from tiles, the log and Trends (PR docs kept). "Edit lifts" checkbox list (`PREDIT`). Liftoff import only creates PRs for kept lifts; re-import to build PRs for a newly ticked one. The "+ Log lift" form was removed (lifts come from Liftoff); "Log a run" stays
- PRs section (bottom of Health): current PRs as pastel tiles (running: longest, time, pace; one tile per lift). Log sorted by date with All/Runs/Lifts filters. Runs: miles + min/sec. Lifts: movement, lbs, reps; suggested movements Pull ups, Push ups, Dumbbell bench press, Dumbbell curls, Lateral raises; names group case-insensitively. Run PRs: longest distance, longest time, fastest pace (runs ≥ 1 mi). Lift PR: heaviest weight, reps break ties (weight 0 = most reps wins). Badges mark entries that were a PR when logged; 👑 marks the current record

**Books** (view id `books`)
- Tiles: read this year, pages this year, pages/day (30d), reading now. Currently reading (cover, progress bar, Log progress / + Quote / Finished 🎉 with stars + review), Want to read, Read (by year), Favorite quotes, This year by month
- + Add book: Open Library search (covers from covers.openlibrary.org) or manual. Logging progress writes `rlog` and adds the minutes to the "Reading" habit for today (`logTime`)
- ⇩ Goodreads: import the Goodreads CSV export (My Books → Import and export → Export library), preview with checkboxes, saved via `FB.batchSet`
- Missing covers fill themselves (`coverFix`, runs after the `book` snapshot): books with no cover or an ISBN cover that fails to load get an Open Library search (title+author, then shorter title); marks `cvk:1` so each book is checked once. Favorite quotes card (`#bkq`) scrolls inside (max 440px)

**⭐ Ratings** (view id still `film`, collection `film`; was "Film & TV". Movies, TV shows, songs and albums, one 1–10 scale. No artists, on purpose)
- Music: + Add has a mode switch (`FMODE`: 🎬 Movie / TV, 🎵 Song, 💿 Album). Songs/albums search MusicBrainz (`mbFind`: recording / release-group search, deduped by title+artist, genres from MusicBrainz tags via `gClean`), cover art from coverartarchive.org/release-group/<id>/front-250 (square tiles, `.fpo.sq`). Manual add has an artist box. Duplicate key `fKey`: title+artist+kind for music, title+year+kind for screen
- **⇩ Spotify**: import an Exportify CSV (exportify.app → Export a playlist). `spParse` reads Track Name, Artist Name(s), Album Name, Album Release Date, Album Image URL, Genres; preview (`SPI`) with checkboxes and a score dropdown per song (default 10); saved as rated songs with `FB.batchSet`, then the view jumps to Music → Songs. Meant for the user's 10/10 playlist
- Filters: All / Movies / TV / Music (`FF`), Music adds All music / Songs / Albums (`FM2`, `#fm2w`); `inF()` drives the Top 10, genre list and grid. "⭐ Rated" grid; "🔖 Want to watch / listen" list ("Listened · Rate" for music). Song detail card has "🥁 Learn on drums" (adds to the Drums `song` collection as Learning; shows "On your Drums song list" when the title is already there)
- Movies & TV (below):
- + Add: one search box. Movies from Wikipedia (search API, `pilicense=any` thumbnails for posters, results kept only when the description says "film" and isn't a person/soundtrack/etc.), shows from TVMaze (posters, genres). Movie genres are fetched after adding from Wikidata P136 (`wdGenres`, cleaned by `gClean`: "science fiction film" → "Sci-fi"). Or type it in (title, year, movie/TV, seen/want). **⇩ Paste list** (`fpParse`/`fpRun`): one title per line, score at the end ("Inception (2010) 9/10", "Breaking Bad [TV] 10"; decimals round; no score = watchlist); each line is looked up: unmarked lines are movies only (Wikipedia; exact normalized title, then a near match, then the top result, shown as "you typed …" in the preview), lines marked TV use TVMaze only, preview with checkboxes, unmatched lines are added as typed, saved with `FB.batchSet`, then genres fetched. Duplicates (title+year+kind) open the existing entry
- Detail card (`#fmdet`, `FSEL`): Movie / TV show switch (`data-fkind`), editable genres, 1–10 score buttons (`FSC`), short review, Move to watchlist, Delete (two taps). Saving a score marks it seen
- 🏆 Top 10 strip (by score), "Watched" poster grid with score badges (gold 9–10, mint 7–8, yellow 5–6, pink below), All/Movies/TV filter (`FF`), genre filter (`FG`), sort by score/date added/title (`FSORT`). 🔖 Watchlist with "Watched it · Rate"
- One-time repair `filmFix1` (flag `cfg/prefs.ffix1`): the first paste version matched some movies to TV shows; every `kind:"tv"` entry saved before the fix was turned back into a movie and re-looked up on Wikipedia (near match only, else kept as typed)
- Posters must not blink: Top 10, grid and watchlist render through `keyed()` (reuses each item's DOM node when its HTML is unchanged, so snapshots don't reload images); the detail card only re-renders when its HTML changes; no `loading=lazy` on posters

**Drums** (view id `drums`)
- Practice session timer with editable blocks (`cfg/prefs.blocks`, default `BLK0`), start/pause/next/end; state kept in localStorage `pige_sess`; saving writes `sess` and adds minutes to the Drums habit
- Rudiment of the day (`rodIdx`: least-practiced, counting logs before today), log clean BPM; all 40 PAS rudiments in 4 groups with 👑 best BPM and history. Songs grouped by status with notes. Session history (`#dhw`) sits under Songs on desktop and under Rudiments on phones (moved by `dhPlace` with a matchMedia check)

**Calendar** (view id `calv`)
- Month grid (`#ecg`, `EM` = shown month, `ESEL` = selected day) with up to 3 category-colored dots per day; ‹ Today › navigation; tap a day to list its events below with "+ Add on this day". Right column (desktop) / below (phone): "Upcoming · next 14 days" grouped by day
- Events: title, date, all-day or start/end time, repeats (none, weekly, every 2 weeks, monthly (same day, clamped to short months), yearly), category color (`ECATS` mapped onto `PAL`), location, note. Add/edit form (`EFORM`) opens from "+ Add event" or by tapping an event; Delete needs two taps. Editing or deleting a repeating event changes the whole series
- Occurrences are computed (`evOn`), not stored
- **🇺🇸 US federal holidays** (built-in, computed per year by `holidays(y)`, not stored): New Year's Day, MLK Day (3rd Mon Jan), Presidents' Day (3rd Mon Feb), Memorial Day (last Mon May), Juneteenth, Independence Day, Labor Day (1st Mon Sep), Columbus Day (2nd Mon Oct), Veterans Day, Thanksgiving (4th Thu Nov), Christmas. Shown on the actual date (not the observed weekday), in blue `#7fb2ff`, as all-day "🇺🇸 Name" (`cat:"US holiday"`, `hol:true`) everywhere `evsOn` is used (month grid, day list, Upcoming, Today card, morning reminder). Tapping one just opens its day (not editable). "Hide/Show" toggle under the month grid saves `cfg/prefs.hol` (default shown); `send.mjs` has the same list and respects the toggle
- **⇩ Import** (one-time): pick `.ics` and/or `.vcf` files; parsed entirely in the browser, then an "Import preview" (`EIMP`) with checkboxes, Select all / None / Only repeating, and "already in calendar" marking (same title + date + time). `.ics`: SUMMARY, DTSTART/DTEND (all-day, local, TZID taken as local, UTC "Z" converted to device time), LOCATION, RRULE mapped to yearly / monthly / weekly / every 2 weeks; weekly on several days (BYDAY=MO,WE) becomes one weekly event per day; daily and unusual repeats, ended series (UNTIL in the past) and past one-time events are skipped and counted. `.vcf`: only name + BDAY are kept, saved as yearly all-day "🎂 Name's birthday" (Family); the birth year is never kept: birthdays always start in the current year (Feb 29 → 2024, the last leap year), so the calendar shows them this year and every year after. An on-load fix (`EVFIX`) moves any imported yearly birthday dated in an earlier year to the current year. Saving an event keeps the calendar on the day being viewed when the event happens there (repeating events never jump back to their series start); the date field reads "Starts" for repeating events. Imported events get `src:"import"`

**Trends** (Recap was merged in; there is no Recap tab. Saved pins with "recap" map to "trends")
- Week / Month / Year switch (`.dp`, `PER`) with ‹ › arrows (`RO` = periods back). Everything follows the chosen period; compared with the same number of days from the start of the previous period
- Tiles (`#ttiles`, 5 across on desktop), each with ▲▼ vs last period: days active, check-offs, time logged, PRs hit, plus avg sleep, avg mood, weight change, best day, pages read, books finished when data exists
- Left column: "Per activity" ▲▼ (tasks without time get a days-only row), "Streaks & consistency" table (current, best ever, last 30 days; not period-based). Right column: 🏆 PRs hit in the period (`#rprs`), weight line graph (whole history), 📝 Weekly reviews (`#revh`)

**Bills** (own tab, not locked)
- Tiles: next up, due in 7 days (unpaid, not autopay), per month (average), per year
- "Upcoming" list grouped by category (`bgroup`; header `.bch` = large category name in its category color with a colored bar, plus bill count and $/mo; same header style in Yearly cost; groups ordered by their soonest due bill, rows by next due date). Each bill (`.bi`): name with the due label right under it (red overdue, orange within 3 days), amount (+ extra) and Paid button on the right (no button for autopay), then readable pill tags (`btags`: "📅 Monthly · 26th" / "1st & 15th · $2,000/mo" / "Every 3 mo · Jan/Apr/Jul/Oct · 15th" / "Yearly · Dec 5", "🔁 Autopay", "🏦 $X left"). "Edit bills" (`BE`) turns rows into inputs (name, amount, monthly/yearly, month, day, category, autopay) and ✕ (two taps)
- Add form: name, amount, Monthly / Twice a month (+ 2nd day) / Yearly (+ month), due day, category, autopay
- **Extra principal**: optional per-payment `extra` on a bill (add form / Edit bills). Row shows "+ $X extra"; Paid on such a bill opens a confirm row (`PAYX`) with the extra prefilled and editable, saved as `paid.extra`. "💪 Extra principal" card: paid this year, all-time, and per bill (planned per payment and per year, total paid). Yearly cost card adds a "planned extra principal" line. Reminders show "+ $X extra"
- **Loans**: any bill can carry a loan balance (add form "Loan balance left" + "Rate %", or Edit bills). Remaining balance is computed, not stored: `lbal` minus every payment since `lasof` (paid docs by `ts`, plus past autopay cycles), each period adding interest `apr/100/payments-per-year` (`loanSim`). Editing the balance resets `lasof` to now (use it to match the lender's statement). "🏦 Loans" card: remaining, % paid bar (vs `lstart`), payoff estimate (`loanProj`, paying base + extra each cycle; "doesn't cover the interest" if it never pays off), and how much time and interest the extra principal saves. Row meta shows "🏦 $X left". Without a rate, payoff assumes no interest
- **Every X months** (`freq:"every"`): due on `day` every `every` months counting from `start` (e.g. quarterly). Add form: "Every # months" + next due month (`bstart`: that month this year, or next year if already past). Row label lists the months when the spacing divides 12 ("Jan, Apr, Jul, Oct"). Yearly cost = amount × 12/N
- **Twice a month** (e.g. mortgage split in two): one bill, amount entered per month, each payment is half (`bpay`), due on `day` and `day2` every month; paying rolls to the other half. Yearly cost = monthly total × 12
- Next due = earliest unpaid cycle on or after `since`; autopay cycles before today count as paid. Paying writes `paid/<billId>_<due>` and the bill rolls to the next cycle
- "Yearly cost" grouped by category, sorted by yearly total: each category has a big name + yearly total and ONE bar = its share of all yearly bills (with %, "<1%" for tiny ones); its bills are listed indented underneath in smaller, lighter text with no bars (name, how the yearly number is made, e.g. "$80/mo × 12", and amount). Big grand total at the bottom, plus planned extra principal. "Paid history" (last 20, ✕ to undo, two taps)

**Networth** (tab labeled "Networth", internal view id still `fin`; hidden behind a 🔒 Unhide button by default; re-locks when leaving the tab or reloading. This is not real security, no passcode)
- **YNAB sync** (card at the top of the unlocked view): "Sync YNAB" uses YNAB's OAuth implicit grant, read-only scope, with a random `state` kept in sessionStorage. YNAB redirects back with `#access_token` (2-hour token), which is kept only in memory (`YTOK`) and stripped from the URL, never saved. A token is accepted only if this browser started the sign-in. Sync reads `/v1/plans` (default plan, else most recently modified) and `/plans/{id}/accounts`, then writes each account as `acct/y<id>` (checking/savings/cash/otherAsset = asset, everything else = debt; balances are milliunits, debts stored as positive amounts owed) and this month's `bal` doc. Linked accounts missing from YNAB (deleted) get 0 for the month; closed zero-balance accounts are skipped. Manual accounts are never touched. Last sync info in `users/<uid>/sync/ynab` (Apple Health sync writes `sync/health` = {at, got}) (`at`, `plan`, `n`; not backed up). `YNAB_CLIENT_ID` in `index.html` is the public OAuth app id (app.ynab.com/settings/developer, redirect URI = the site URL); empty = card shows "Not set up yet". YNAB-linked rows show a "YNAB" chip in the checkpoint
- Accounts are Assets or Debts. Monthly checkpoint: enter each account's balance for a chosen month; empty boxes keep the previous value (carry-forward)
- Net worth tile (big), Assets and Debts tiles, line graph by month. 🔒 Hide button in the page header; the Networth tab icon shows 🔒/🔓. Savings goals link to an asset account or a manual amount, with progress bars (gold at 100%). Amounts are always shown once unhidden

## Rules and decisions (keep these)
- **Best streak:** longest chain ever under the same GAP rule (past chains count first to last done day; the current one counts through today)
- **Streak:** alive if done at least once every 3 days (`GAP=3`). A streak ends after 3 full days with nothing. The number counts days elapsed from the first day of the chain through today. Warning when the task was not done today, yesterday, or the day before
- **Hit sleep goal:** checks itself when logged sleep for that date is 8+ hours (`GOAL=8`), cannot be tapped manually
- **Calendar colors** by share of all tasks done that day: under 20% faint pink, up to 40% medium pink, up to 60% solid pink `#ff6f9f`, over 60% gold `#ffd45e`. Blank if none. Dashed outline = the open date
- Creatine and Water goal have no time tracking

## Removed on purpose (do not re-add unless asked)
XP, levels, skills, quick-log chips and duration scaling, PR progress graphs (except Health's Strength progress card, which the user asked for), Recap tab (merged into Trends), Recap "By activity" card, "time per week" chart and weekly table, a hide/show amounts toggle on Finance.

## Known limits
- Reminders arrive up to ~30 min late (GitHub schedule delays)
- The GitHub repo is public (needed for free GitHub Pages), so the code and this file are visible to anyone. Data is private behind sign-in and the Firestore rules

## Implementation notes
- Re-rendering on snapshots would wipe typed input, so the Finance checkpoint skips re-render while one of its inputs is focused. Generally: snapshot renders set `SNAP`, and `guard(el)` skips re-rendering a section the user is typing in (Books, Drums, review)
- Tab/filter buttons use class `.tb`; the Week/Month toggle on Trends uses `.dp`. Don't mix them. Segmented switches are `.seg` wrappers around those buttons
- Elements with a CSS `display` rule need an explicit `[hidden]{display:none}` (see `#bnav`) and `.cols[hidden]`)
- **Desktop layout** lives only in the `@media (min-width:1000px)` blocks at the end of the CSS (plus a compact 1000–1499px block). Full-height sidebar pinned left (240px; 200px on laptops; brand via `#bnav::before`, `#brand` hidden). Today: desktop-only greeting header `#dhead` ("Good morning/afternoon/evening, Cameron 👋", date, chips for done / best streak / at risk; class `.dsk` = hidden on phones), two columns that stretch to the bottom of the screen (mood note and checklist grow to fill), and the third column (sleep & weight, calendar, reminders) becomes a fixed full-height right panel (400px; 340px on laptops). Today fits the screen with no page scrolling (`#today` height = viewport; the note box and checklist shrink/scroll inside instead). Footer (signed in as, Back up, Restore, Sign out) is a small pill pinned to the bottom middle of the main area on every tab (centered between the sidebar and right panel via `--sl`/`--rr`). Other tabs: top-aligned, 2 columns via `.cols`/`.col`. On phones the wrappers are plain blocks, so the phone look is unchanged. Rule: desktop tweaks must not change the phone view; check by comparing 390px-wide screenshots before/after
- Delete buttons use an `ARM` variable for tap-twice confirmation; ids are prefixed per kind (`a`, `g`, `p`, `c`, `q`)

## Ideas not built
Nutrition tracking, a PIN for Finance, logging a run on the PRs page also checking off "Run" on the dashboard.
