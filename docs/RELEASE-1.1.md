# CMPD Fitness 1.1: update pack

Everything for the update that follows the 1.0 approval: what ships, the
order to do it in, and every piece of App Store text and imagery, ready to
paste and upload.

The update has two halves:

- **The web update (no Apple review).** The iPhone app loads the live site,
  so merging [PR #69](https://github.com/HenryWorksHard/eddytrains-app/pull/69)
  puts the redesign and the meal feature on every phone and in the browser
  within a couple of minutes.
- **The 1.1 build (Apple review).** A new native build carries what only
  changes with a build: the camera and photo-library wording that mentions
  meal photos. It goes in with the new screenshots and listing text, straight
  after the web update, so the store matches the app.

---

## Launch status (19 Dec 2026)

**Done:**
- 1.0 approved and live on the App Store 19 Dec (released on approval):
  https://apps.apple.com/au/app/cmpd-fitness/id6839503828 (Australia and US).
- The two database changes ran 19 Dec, on Louis's go. 44 saved meals sorted,
  none left without a category at the merge, so no rerun was needed.
- PR #71 (security fixes) merged as 574e044. Then the launch package was
  pushed onto PR #69 and #69 merged as c14b76a, live on app.cmpdcollective.com
  (deployment eddytrains-r8ggl69yb). Checked: the Safari App Store banner
  tag, the new privacy page, no server errors. Rollback point if ever needed:
  `vercel rollback eddytrains-ljlknzt00-henrys-projects-15d20546.vercel.app`.
- Review account: nutrition on, a demo coach plan, one saved meal (Lunch).
- App Privacy: Other User Content added (App Functionality, linked, not
  tracking) and published, by Louis.
- Version 1.1 created through the API: build 10, the new subtitle, promo
  text, keywords, description, What's New, review note and the six new
  screenshots. Submitted 19 Dec 08:54 Adelaide time, waiting for review, set
  to release on approval.
- Landing live on cmpdcollective.com: cmpd-landing PR #24 (the Aurora look
  and App Store links; the local body map mockups left out) and PR #25 (the
  site's privacy policy now covers meal logs and Anthropic).
- Launch email sent 19 Dec 09:00 Adelaide time to 17 clients, none failed,
  after Louis's OK on the test and his unsubscribe check (none).
- Louis tested Forgot password end to end and the app on his phone.

**Open:**
- Louis: use the live app once for real (log a set, one meal estimate, the
  My meals tabs, move a meal, Past days). Claude then checks the new meal row
  stored its target:
  `select name, target_calories from public.meal_logs order by created_at desc limit 1;`
- Louis: the Stripe checks (Part 1, B).
- Louis: post the launch reel (Part 3, step 8) and tell Eddy.
- Apple reviews 1.1; it releases itself. Claude confirms it's live.
- Clean-up, on Louis's go: expire TestFlight builds 5, 7, 9, 11 and 12,
  `vercel alias rm cmpd-app-testflight.vercel.app`, delete the bypass secret
  in Vercel (Settings, Deployment Protection), delete `~/.cmpd-preview-bypass`.
- Later: cmpd-landing PR #23 (shorter program pages) predates the restyle and
  will need rebasing; the App Store seller name (Louis's own name) can only
  change by moving the developer account to a company.

---

## Ready now

| Item | State |
|---|---|
| Code: redesign, meal estimates, fixes | Done, on PR #69 (held) |
| Launch package on top of #69 (17 Dec) | Done, branch `feat/web-aurora`, local: web restyle, tap a meal, Safari App Store banner, workout saved feedback, Past days calendar, My meals categories, past days keep their own target, and (19 Dec) the home calendar's day sheet in the new design |
| Database changes for the package | Both run in production 19 Dec on Louis's go (Part 1, C). 44 saved meals sorted, none left without a category. Rerun the categories file just before the merge |
| Launch-day merge check (17 Dec) | PR #71 merged into the package with no conflicts; the result typechecks and the production build passes |
| Database migration for meals | Applied in production, 10 Dec |
| `ANTHROPIC_API_KEY` in Vercel production | Set, 10 Dec |
| Version 1.1, build 10 (the release) | Uploaded 11 Dec. Build 4 plus the new launch (letters from the tap, the yellow line drawing while the app loads) and no white screen on return (black web view; logo while the page reloads if iOS killed it). Attach this one |
| Builds 4, 6 and 8 | Superseded by build 10. Never attached; leave them unused |
| Camera and photo-library wording | Updated in `Info.plist` |
| Privacy policy (meal photos, Anthropic) | Updated, ships with the merge |
| 6 new App Store screenshots, 1320 x 2868 | Done: `marketing/appstore/out/slide-1.png` to `slide-6.png` |
| Subtitle, promo text, keywords, description, What's New, review note | Below, ready to paste |
| Production build | Passes locally (92 of 92 pages) and on Vercel |
| Account deletion fix | [PR #70](https://github.com/HenryWorksHard/eddytrains-app/pull/70), merged and live 10 Dec |

## Left to do

**Now, recommended, both independent of Apple:**

- ~~Apply the profiles lockdown.~~ **Done 10 Dec**, on Louis's go. Details in
  "Security" below.
- ~~Merge PR #70.~~ **Done 10 Dec**: merged as 791c2bc, live on
  app.cmpdcollective.com (production deployment confirmed). Delete my
  account works for clients.

**After 1.0 is approved:** all done on 19 Dec 2026, see "Launch status" at the top.

**TestFlight previews (builds 5, 7, 9, 11 and 12, testers only).** All are
the app pointed at the update's preview site, so Louis can use the new design
in the real app before the merge. Build 11 (11 Dec) is build 10 with that
preview setting, so it has the current native code; 5, 7 and 9 are older.
Build 12 (15 Dec) is the same native app pointed at
`cmpd-app-testflight.vercel.app`, a protected Vercel preview of
`feat/web-aurora` (everything in 1.1 plus the web restyle and tap-a-meal),
deployed from the CLI so the branch stays off GitHub. To update what build 12
shows without a new build: `git archive` the branch into a clean folder, copy
`.vercel/project.json` in, `vercel deploy` (never `--prod`), then
`vercel alias set <new deployment> cmpd-app-testflight.vercel.app`. All are
internal only (the TestFlight "Team" group: Louis and Annika; no Apple review) and
labelled "PREVIEW ONLY, DO NOT SUBMIT". They carry a
Vercel protection-bypass secret (Vercel > project > Settings > Deployment
Protection > Protection Bypass for Automation; the local copy is
`~/.cmpd-preview-bypass`). They use the real database.
- Build 12 shows the whole launch package (deployed 19 Dec, commit 352ac01,
  deployment eddytrains-ig18uaasw), now that the two database changes are in
  production.
- **Never attach build 5, 7, 9, 11 or 12 to version 1.1.** The release is build 10.
- Preview builds are archived with a build-number override, so the project
  file says 10. Any later upload must be **13 or higher**.
- **After PR #69 is merged:** expire builds 5, 7, 9, 11 and 12 in TestFlight,
  remove the `cmpd-app-testflight.vercel.app` alias (`vercel alias rm`), delete
  the secret in Vercel, and delete `~/.cmpd-preview-bypass`.


---

## What's in it

**New design**
- Aurora look: black with soft yellow and orange light, see-through cards,
  one accent colour (yellow) for everything you tap or have finished.
- Home leads with today's session as a yellow card with one Start button,
  then the week, calories left, a goal, tomorrow and the month. The calories
  ring has a knife-and-fork icon and the goal ring a target, so each reads at
  a glance.
- Floating glass tab bar (Home, Workout, Nutrition), and a tile sheet for
  the menu.
- Tapping a day on Home's month calendar opens the same glass sheet as Past
  days (19 Dec, Louis spotted the old pop-up): a Done, Missed, Today or
  Coming up chip, the session and its program, a yellow Start workout, and
  View workout and View log on done days. Web only (`WorkoutCalendar.tsx`).
- One navigation rule: tab bar on every screen; the menu button on the main
  sections; a back button only on screens opened from inside another one.
- Sign in, reset password, set password, accept invite and access paused
  all in the new look. (The reset screen also lost an emoji.)

**Speed and feel** (speed pass, 11 Dec; times measured on a production
build in the simulator, before and after)
- Tabs open instantly: Home, Workout and Nutrition are loaded ahead, so a
  tap swaps the screen in the same frame (Nutrition was 0.73 s, Workout
  0.45 s, Home 0.13 s). Finishing a workout and saving a plan refresh them.
- The CMPD loader only shows when a load passes 0.6 s, and stays at least
  0.3 s once up so it never blinks. Anything quicker just appears, with the
  content fading in and the tab bar (and title) staying put.
- Cold start: the splash's full logo hands straight over to the loader's,
  with no line restarting from zero and no letters missing, then fades into
  Home. Home draws from a copy of today kept on the phone (per user, cleared
  on sign-out) while fresh data loads, and all its tiles arrive together
  instead of popping in and swapping.
- Workout screen: the session restore is one call instead of four in a row,
  and the list arrives with the current exercise already open, about 0.27 s
  after the tap (was 0.45 s to the screen, then a jump at about 1 s).
- Menu: opening it loads its screens and their data, and the tapped tile
  lights. The Workout log's first open went from over 1 s to under 0.2 s.
- Progress chart: no false "No volume logged" flash, the space is held so
  nothing below moves, and it loads with the page.
- Every button, link and card dips and springs back when pressed, even on a
  quick tap. Light haptic on the tab bar and the yellow main buttons.

**Workouts**
- Opens on your current exercise. Finished exercises fold away.
- Weight and reps are typed straight in, prefilled from your last set (shown
  dimmed until you change them), so repeating a set is one tap.
- A "Next: exercise" button after your last set, and the progress bar at
  the top jumps to any exercise.
- Typed sets you haven't logged are kept, and Complete asks before finishing
  without them.
- Finishing shows that it saved (15 Dec, Louis's ask): after Done or Skip on
  "How was it?", the card shows a small "Saving your workout" spinner (at
  least 0.7 s, longer if the save is still going), then a yellow check with
  "Workout saved" and the success buzz, then goes home about 1.4 s after
  the tap. Before, the save had usually finished during the rating, so the
  full-screen saving overlay flashed for a split second and the app jumped
  home. A failed save still closes the card and shows "Couldn't save. Tap to
  retry." Web only (`CompleteWorkoutButton.tsx`), so it ships with the
  merge, no new build.
- Workout log shows sessions the same way, with tap-to-edit sets.

**Nutrition: AI meal estimates**
- Photograph a meal (up to 4 photos) and add a note, or skip the photo and
  just describe what you ate (11 Dec, Louis's ask), and Claude (Anthropic)
  estimates calories, protein, carbs and fat. Edit anything, log it, and the
  ring shows what's left of your plan. Save meals to log again with one tap.
- Asks permission before the first estimate (Guideline 5.1.2(i)). CMPD keeps
  only the meal name and numbers, never the photos or what was typed.
  Limited to 25 estimates a day per client.
- Tap any meal, in Eaten today or My meals, to open it (15 Dec, Louis's
  ask): calories, protein, carbs and fat spelled out, then every food with
  its portion and its own numbers. One open at a time; tap again to close.
  Web only (`MealTracker.tsx`), so it ships with the merge, no new build.
- Past days (16 Dec, Louis's ask): a month calendar under My meals, and a
  calendar button in the Nutrition header. A day is solid green when the
  calories were at or under the target, outlined red when over. Tap a day for
  its calories and macros against the target and every meal, tap a meal for
  its foods, step to the day before or after. Each meal now keeps the target
  it was logged against, so a past day is judged by the plan it had, even
  after the coach changes it; days logged before this go by the current plan.
- My meals categories (17 Dec, Louis's ask): tabs All, Breakfast, Lunch,
  Dinner, Snacks, opening on the one for the time of day. See "My meals
  categories" below.

**Fixes**
- Delete my account works (also in PR #70, see below).
- Workout log keeps typed sets: they save when you leave the set by any
  route except Cancel (another set, collapsing, Complete, changing the date,
  leaving the page). Before, only Save set wrote them, so Complete could
  finish a workout without them. Save with nothing typed no longer writes an
  empty set.
- The Next button no longer points at an EMOM finisher it can't open.
- The Workout tab's lookup page falls back to Home if it can't load.
- The menu closes after Contact support or Instagram.
- "This week" can't read more sessions than scheduled (it said "4 of 3").
- Coaches see client profile photos again (private bucket, now signed).
- Photo links re-sign before they expire on a page left open.
- Profile: the Theme switch is gone. It was wired to a theme system that is
  never loaded, so it did nothing, and the new design is dark only.
- Profile shows the version as 1.1.
- Profile and progress photos load again. Both storage buckets are private,
  but the app had been rendering public links, so every photo was broken.
  They now load through short-lived signed links.
- Undoing a set skip, or a cardio "Mark complete", now saves.
- A set logged while a resumed session was still loading is no longer lost.
- A render loop on the workout log is gone.
- Calories read "cal" everywhere (meal rows said "kcal").

**Known, not in this update**
- Client profile photos on the coach screens (`users/[id]`) still use public
  links. Coaches see a placeholder.
- Going Back out of a workout with a typed-but-unlogged set drops it without
  asking. It shows dimmed, so it's visibly not saved.

---

## Order of operations, once 1.0 is approved

### Part 1: the web update

Before step 1 (added 15 Dec, Louis's launch package):

- **A. Rollback point.** Before any merge, note the live deploy:
  `vercel inspect app.cmpdcollective.com`. On 15 Dec it was
  `eddytrains-ljlknzt00-henrys-projects-15d20546.vercel.app` (from 10 Dec);
  check again on the day in case it moved. If the update breaks something,
  `vercel rollback <that url>` puts the old site back in about a minute, and
  the iOS app follows because it loads the live site. After a rollback Vercel
  stops promoting new production deploys until `vercel promote`. The 1.1
  migrations are already applied and only add things, so rolling the code
  back is safe.
- **B. Merge PR #71 (security fixes) first.** Server only, green, and checked
  15 Dec: it merges cleanly into #69 plus the restyle, and the combined code
  typechecks. It fixes Stripe events never reaching the app, clients being
  able to cancel the business subscription, trainers taking over the owner
  account, and enquiries visible across trainers. Then Louis checks Stripe:
  is the webhook endpoint still enabled, did anyone pay for a program and get
  nothing (fulfil by hand), and subscribe the endpoint to
  `checkout.session.async_payment_succeeded`.
- **C. The two database changes, before the merge. RUN 19 Dec 2026** on
  Louis's go (Supabase connector, CMPD project): 44 saved meals sorted into
  4 breakfast, 16 lunch, 19 dinner and 5 snacks. Left for launch day: run the
  first file again just before the merge (below). Both only add columns, are
  safe to run twice, and the live code keeps working after them:
  1. `supabase/migrations/pending/20261217_saved_meal_categories.sql`: the
     category column for My meals, and the one-off sort of meals already
     saved (each goes under the meal time it's most often logged at).
  2. `supabase/migrations/pending/20261217_meal_log_targets.sql`: the daily
     target kept on each logged meal, for Past days.
  Check: `select category, count(*) from public.saved_meals group by 1;`
  shows no nulls. If they ran well before the launch, run the first file
  again just before the merge: meals saved in between by the old app have no
  category yet, and it sorts only those.

1. **Merge PR #69** (with `feat/web-aurora` folded in: push it, merge it into
   #69's branch), then confirm the production deploy is live on
   `app.cmpdcollective.com`. On an iPhone, open the site in Safari and check
   the CMPD Fitness App Store banner shows at the top.
2. **Smoke test on production**, signed in as Louis: home, start a workout
   and log a set, Workout log, Nutrition, one meal estimate (Louis already
   ran real estimates on TestFlight build 9 on 11 Dec, so this is a quick
   repeat on production), Profile photo, sign out and back in. On Nutrition:
   My meals tabs open on the time of day, move a meal to another tab, open
   Past days and a day. After logging, the new meal row has its target:
   `select name, target_calories from public.meal_logs order by created_at desc limit 1;`
3. **Give the review account nutrition.** `appreview@cmpdcollective.com`
   has `can_access_nutrition = false` and no plan (checked 11 Dec), so the
   reviewer would hit "Nutrition isn't on yet". Not before the merge: 1.0 is
   being reviewed on that account. Either Claude does it (needs the Supabase
   connector on the CMPD project), or paste this into the Supabase SQL
   editor for the CMPD project (it is safe to run twice):

   ```sql
   -- 1.1 review account: nutrition on, a coach plan, one saved meal.
   begin;
   update public.profiles set can_access_nutrition = true
   where id = (select id from auth.users where email = 'appreview@cmpdcollective.com');

   insert into public.client_nutrition
     (client_id, custom_calories, custom_protein, custom_carbs, custom_fats, notes, is_active, created_by_type)
   select u.id, 2400, 170, 260, 70, 'Demo plan for App Review.', true, 'trainer'
   from auth.users u
   where u.email = 'appreview@cmpdcollective.com'
     and not exists (select 1 from public.client_nutrition c where c.client_id = u.id and c.is_active);

   insert into public.saved_meals (client_id, name, category, calories, protein, carbs, fats, items, times_logged)
   select u.id, 'Chicken, rice and broccoli', 'lunch', 566, 54, 60, 11,
     '[{"name":"Chicken breast","portion":"palm-sized (about 150 g)","calories":248,"protein":46,"carbs":0,"fats":5},
       {"name":"White rice, cooked","portion":"1 cup (about 190 g)","calories":247,"protein":5,"carbs":54,"fats":1},
       {"name":"Broccoli","portion":"1 cup (about 90 g)","calories":31,"protein":3,"carbs":6,"fats":0},
       {"name":"Olive oil","portion":"1 tsp (about 5 g)","calories":40,"protein":0,"carbs":0,"fats":5}]'::jsonb, 1
   from auth.users u
   where u.email = 'appreview@cmpdcollective.com'
     and not exists (select 1 from public.saved_meals m where m.client_id = u.id and m.name = 'Chicken, rice and broccoli');
   commit;
   ```

   The saved meal shows under My meals (Lunch tab, and All), one tap to log
   it, so the screen isn't empty on whatever day the reviewer opens it. It
   names the category column, so it runs after step C. The SQL editor runs as
   the database owner, so the profiles lockdown trigger lets the access
   change through (it only restricts signed-in app users).

### Part 2: the 1.1 build

4. ~~Point the native config back at production.~~ Done 10 Dec.
5. ~~Archive and upload build 4.~~ Done 10 Dec: archived (version 1.1,
   build 4, `server.url` https://app.cmpdcollective.com, meal-photo camera
   wording), exported with Apple Distribution, uploaded, processed VALID.
   Export compliance is answered in Info.plist, so it won't wait on that.
   (If the simulator is ever rebuilt for local testing, point
   `ios/App/App/capacitor.config.json` back at `http://localhost:3000`
   first, and run `npx cap copy ios` again before the next real build.)
   **Build 6, 11 Dec:** the same, plus the launch screen. iOS would not draw
   the old launch screen (a 2732px splash square), so a cold start was about
   two seconds of black before the logo. It is now the logo alone, cropped
   from the same splash at the same size and spot, and the app's first frame
   carries it too (`MainViewController` in `SceneDelegate.swift`), so the
   logo is on screen from the tap and never moves or blinks through the
   launch screen, the splash and the web loader. Checked on the simulator
   frame by frame: logo position identical from 1.95 s to Home.
   **Build 8, 11 Dec:** the launch screen shows the CMPD letters with no
   line, and from the app's first frame the native splash draws the yellow
   line on the web loader's curve (`MainViewController` and `LaunchLine` in
   `SceneDelegate.swift`). It tells the page when the app opened
   (`window.__cmpdLaunchAt`), so the web loader carries the line on from the
   same point; measured on the simulator, same position and thickness from
   native to web, no step. Build 6's still logo had looked static.
   **Build 10, 11 Dec:** no white screen when coming back to the app.
   iOS often kills the web view's process in the background, and Capacitor
   reloads the page; its web view is opaque after the first load, so the
   reload showed white for a few seconds (Louis hit it after 21 minutes
   away; Vercel logs: document request at 10:54:00, data at 10:54:04). The
   web view is now see-through over black for good, and a killed web view
   brings up the logo with its line building until the page is back
   (`WebViewTerminationProxy` and `webViewWasKilled` in
   `SceneDelegate.swift`; the page reports in with `window.__cmpdMounted`).
   Tested by killing the simulator's WebContent process: logo, then Home,
   no white. The web side no longer reloads the page after 30 minutes away
   either; it refreshes data in place.
6. **App Privacy** (App Store Connect, by hand). See below.
7. **Create version 1.1** in App Store Connect:
   - paste the text below;
   - in the 6.9 inch screenshot slot, delete the six 1.0 images and upload
     `slide-1.png` to `slide-6.png` in order;
   - attach **build 10** (not 4, 6 or 8, which it replaces, and not 5, 7, 9,
     11 or 12, the previews);
   - paste the review note;
   - submit.

### Part 3: launch day, once 1.1 is approved and live

8. **Landing page live.** Push `feat/aurora-restyle`, check the Vercel
   preview, merge on Louis's go (see "Landing page restyle" below). It now
   links to the App Store (`APP_STORE_URL` in `app/site.ts`): Get the iPhone
   app on the after-purchase welcome page and in the phone menu, iPhone app
   in the footer. Tap one on a phone and check it opens the live listing.
   - **Launch reel (Instagram, 9:16).** Final cut is take 3, in the CMPD hub
     at `media/launch-1-1-reel/remake/take3/` (README there): Eddy's footage,
     the snapgram song, look G (Natural contrast). Post
     `cmpd-launch-take3-4k.mp4` (2160 x 3840, 60 fps) or
     `cmpd-launch-take3-1080p.mp4` if the upload is slow; the poster is
     `cmpd-launch-take3-4k-poster.jpg`. It shows the 1.1 screens (Dumbbell
     Row workout and progress, meal estimate, Home), so it goes up once 1.1
     is live. Louis posts it himself.
   - **Tell Eddy (Louis).** The launch day, that the email is signed by him
     and replies land in the support inbox, and a look at the new trainer
     portal before clients ask him about it.
9. **Launch email to every client, last of all.** "The new CMPD is here":
   the Aurora look, the three app screens, how to get the app (download, sign
   in with the same email and password, start today's session), and what's
   new (new look, faster, a friendlier workout screen, and for clients with
   nutrition on, meal photos plus My meals sorted and the Past days
   calendar), plus the web link for Android and computers. Email approved by
   Louis 14 Dec 2026; the second nutrition card approved 19 Dec 2026 from a
   test in his inbox. The kit lives outside this repo
   because it reads the client list (CMPD hub, `tools/client-email`, README
   there). Order, per Louis:
   - every other launch step done first (web update, 1.1 live, landing);
   - put the real App Store link in `APP_STORE_URL` in `launch.mjs` (copy it
     from the live listing; it is used by the banner and the Download button)
     and check it opens CMPD Fitness 1.1 on a phone;
   - Louis downloads 1.1 from the App Store and tests it, including
     **Forgot password**: sign out, tap Forgot password, check the email
     arrives (and isn't in spam), the link opens, a new password saves, then
     sign in back in the app. 10 of the 16 clients hadn't signed in for 90+
     days (checked 15 Dec), so most will need this on day one. If the email
     doesn't arrive, hold the launch email until it's fixed;
   - **unsubscribes:** check cmpdcollective@gmail.com for "unsubscribe"
     replies (the teaser went out 14 Dec), add each address to
     `unsubscribed.txt` in the kit, and set its `# checked:` line to that
     day. `send.mjs --send` refuses to run unless it says today;
   - on his go, `node send.mjs launch --send` (one copy each, the Apple
     review account and everyone on `unsubscribed.txt` are always left out).

---

## Web app restyle (ships with 1.1)

Louis, 12 Dec 2026: the web version (trainer, company and platform pages)
follows the same design as the 1.1 app. Built and checked page by page
against a local mock backend. It's the first commit of `feat/web-aurora`,
the launch package on top of PR #69 (17 commits on 17 Dec), kept local until
launch.

- Aurora light behind every portal page, sized for laptop and wide screens.
- Cards see-through with the app's corners, raised glass controls and fields,
  the app's sheet for menus and modals, pill buttons. One class mapping in
  `globals.css` scoped to pages with the portal sidebar (or `.portal-page`).
- Glass sidebar with pill nav items and the app's yellow active state.
- One accent: yellow icons on glass circles, no per-category colours, no blue
  or green primary buttons. Table labels in sentence case.
- Light mode retired (it was already half broken, and the app is dark only).

## Landing page restyle (ships with 1.1)

Chosen by Louis on 12 Dec 2026: cmpdcollective.com moves to the app's Aurora
look, version "3B, centre stage". It shows the 1.1 screens, so it goes live
after PR #69 is merged and live, never before. Lives in the separate
`cmpd-landing` repo; the mockup is `mockups/app-style/o3b.html` there (local
only, kept out of git), with the motion videos in `mockups/app-style/out/`.

- **Look:** black with the yellow and orange glow, see-through cards, pill
  buttons, Sora headings, the yellow Today card. Same words and the same six
  programs as the current page.
- **Hero:** centred headline, the two buttons (Find your program, Injured? Get
  a custom program), then three real app screens fanned out: logging a set,
  Today in the middle, progress.
- **Scroll:** the page never stops. As the phones move up the screen the two
  side phones slide in behind the middle one, so only the Today phone is left
  by the time it nears the top. Scrolling back up fans them out again.
- **Hover (desktop only):** the phone under the mouse lifts and comes to the
  front, and the other two dim. Phones get the scroll only.
- **Below:** three cards cut from the real screens (before the gym, in the
  gym, over the weeks), how it works, the six programs, and a two-card ending:
  "Want an area strong?" or "Carrying an injury?".
- **Built** on branch `feat/aurora-restyle` in `cmpd-landing` (worktree
  `cmpd-landing/.claude/worktrees/aurora`), one local commit, not pushed. The
  quiz, custom, program, welcome and privacy pages share the same look.
- **To ship:** push the branch, check the Vercel preview, Louis gives the go,
  merge. Reduced motion keeps the phones still.

## App Privacy changes

1.0 already declares Email, Name, Photos, Health, Fitness and User ID
(Health covers the medical history fields on Profile). Meal logs fall under
Health and meal photos under Photos, both already there. The one addition:

| Data type | Why | Action |
|---|---|---|
| Other User Content | The note or description typed for a meal estimate, sent to Anthropic | **Add**: App Functionality, linked to the user, not used for tracking |

Anthropic processes meal photos and notes under its API terms, which let it
keep inputs for a limited time, which is why the note counts as collected.

**Then press Publish** at the top of the App Privacy page. Saving the card
alone does nothing; 1.0's submission was blocked until it was published.

---

## Listing text for 1.1

**Subtitle** (30 max, this is 28). Replaces "Coach-Led Gym & Workout Log"
so the subtitle covers meals too.

```
Coach-Led Workout & Meal Log
```

**Promotional text** (170 max, this is 138). Can be changed any time
without a build.

```
New: snap a photo of your meal and get the calories and macros, then log it against your plan. Plus a fresh new look across the whole app.
```

**Keywords** (100 max, this is 99). Single words, so Apple can combine them
("calorie" + "counter", "food" + "tracker", "workout" + "tracker"), and none
repeat a word already in the name or subtitle (those are indexed anyway).

```
gym,training,personal,trainer,strength,lifting,program,calorie,counter,tracker,macros,food,1rm,diet
```

**Description** (replaces the whole 1.0 text). One line per paragraph: the
1.0 text had hard line breaks every 76 characters, which show as ragged
breaks on a phone. Two 1.0 claims are gone because the app doesn't do them:
a marked previous best with an alert when you beat it, and side-by-side
photos.

```
CMPD Fitness is where your training actually gets done.

Your coach builds your program. You open the app at the gym, log every set against it, and you both see exactly what is happening week to week. No spreadsheets, no screenshots of notes, no guessing what you lifted last time.

WHAT YOU GET

Today's session, front and centre
Open the app and today's workout is right there with one Start button, along with your week, what's left to eat and your next goal.

Logging that keeps up with you
Type your weight and reps between sets. Each set starts with the numbers from your last one, so repeating it is one tap, and last week's numbers sit right there so you always know what you are chasing. A Next button takes you straight to your next exercise.

Snap your meals
Take a photo of a meal or just describe what you ate, and get an estimate of the calories, protein, carbs and fat. Check it, change anything, and log it against your daily plan to see what's left. Meals you eat often are saved for one tap next time, sorted into breakfast, lunch, dinner and snacks, and a calendar shows how every past day went against your plan. Estimates are a guide, not a measurement.

Progress you can actually see
Charts for every lift you train. Estimated one-rep maxes that update as you get stronger. A full history for any exercise, going back as far as you have been training.

Progress photos
Take them in the app and keep them in one place, so months of work are easy to see.

Goals that stay in front of you
Set what you are working toward, whether that's a lift, a number of sessions or a body weight, and track how close you are.

Reminders that fit your week
Pick the days and the time you train, and your phone will nudge you. Set on the device, so they work whether or not you have signal.

BUILT FOR THE GYM FLOOR

Big targets you can hit with chalky hands. A tap in your hand when a set is logged, so you know it landed without staring at the screen. And if the gym wifi drops out, the app tells you straight away rather than quietly losing your work.

FOR CLIENTS OF A CMPD COACH

If you train with a coach on CMPD, your account is set up for you and your invite arrives by email. Your training data is visible to your coach and to nobody else.

Questions: contact@cmpdcollective.com
```

**What's New** (4000 max)

```
A fresh look and meal photos.

New design: a cleaner app with today's session front and centre, a floating tab bar and a simpler menu.

Snap your meals: take a photo of what you're eating or just describe it, and get an estimate of the calories, protein, carbs and fat. Check it, log it, and see what's left for the day. Meals you eat often are saved, so next time it's one tap. Tap any meal to see everything in it: the calories, protein, carbs and fat for each food.

Your meals, sorted: saved meals sit under Breakfast, Lunch, Dinner and Snacks, and open on the one for the time of day. A calendar of past days shows which days you stayed within your calories. Tap a day to see what you ate.

Faster logging: type your weight and reps straight in. Each set starts with the numbers from your last one, and a Next button takes you to your next exercise.

Plus quicker page switching, a new loading screen, and progress photos that load properly again.
```

**Review notes** (App Review Information, Notes). Replace the whole 1.0
text: its first paragraph is about the build 3 crash fix. The demo login
under Sign-In Information carries over unchanged.

```
New in 1.1: a redesigned client app, and meal photo estimates. On the Nutrition tab, Add a meal lets a client photograph a meal, or describe it in words, to estimate its calories and macros. Before anything is sent, the app shows an in-app permission screen explaining that the photo and anything typed are sent to Anthropic (the maker of Claude) to make the estimate, and that CMPD does not keep them (Guideline 5.1.2(i)). The client can turn this off at any time on the Nutrition screen. The demo account has nutrition access and a plan, so the feature is reachable from the Nutrition tab.

CMPD Fitness is the iPhone client for a personal-training platform. Clients log every set of their program at the gym, and their trainer sees the results.

The app uses the following device capabilities that are not available to a website:

- Camera and photo library, via the native capture sheet, for progress photos and meal photos
- Scheduled local notifications for workout reminders, configured per weekday and time in Profile > Workout reminders
- Haptic feedback when a set is logged, with a distinct pattern for a session best
- Native network state detection, which warns the user that sets will not record when the gym wifi has no route to the internet
- Native share sheet for sharing a progress photo
- App lifecycle handling, which refreshes stale data on resume but never during an in-progress workout

Accounts are created by a trainer inviting a client, so a demo account is provided below. It has an assigned program and logged history so the full flow is reviewable.

Clients do not make purchases in the app. Trainers subscribe to the platform on the web, and all billing and upgrade UI is hidden in the iOS build.

Account deletion is available in-app under Profile > Danger zone > Delete my account.
```

---

## Security: profiles lockdown (APPLIED 10 Dec 2026)

Found by the independent review in this audit, confirmed against the live
database. It predates 1.1 and is live now.

- Any signed-in user can update their own profile row with no limits, and
  that includes `role`. One line from a browser console
  (`update({ role: 'super_admin' })`) makes a client a super admin, which
  opens every organisation's clients, photos and logs. The same goes for
  `can_access_*`, `access_paused`, `organization_id` and `trainer_id`.
- Any member of an organisation can update or delete any profile in it
  (a client could delete their trainer's profile), or insert one.

The fix (`supabase/migrations/20261210_lock_down_profiles.sql`, applied to
production 10 Dec; verified: rules and trigger live, a real client save of
My info still works, no rejected writes in the logs; only one super admin
exists, unchanged since February, so nothing suggests it was used):
a user's own session may only change the fields the app actually edits from
the browser (photo, goals, condition notes, password-changed flag,
timezone); only trainer-side staff can edit other profiles in their org;
inserts and deletes are super admin only. Every other profile change in the
app already goes through the server with the service key, which the rule
lets through, so nothing the app does is blocked. Rollback is at the bottom
of the file.

---

## Account deletion (PR #70)

Found in this audit. `profiles.id` references `auth.users` with no cascade,
and the delete route removed the login first, so the database refused and
every client got "Failed to delete account". Apple requires working in-app
deletion (5.1.1(v)) and the 1.0 notes point the reviewer at it. It also
would have left a deleted client's workout history and programs behind,
because those two tables have no link to the profile.

The fix uses the same order as the trainer-side "delete client", which
works: history and programs, then the profile (which cascades to everything
else, meals included), then the login. It deletes client accounts only:
coach and admin accounts are referenced from too many places to remove
safely here, so they get a message to email support instead. It's in PR #70
(server-only, can ship now) and in PR #69.

---

## Screenshots

Done. Six slides at **1320 x 2868** (the 6.9 inch size, which covers every
iPhone), in `marketing/appstore/out/`. Rebuild any time with
`node marketing/appstore/build-slides.mjs`.

| # | Headline | Screen |
|---|---|---|
| 1 | Today's session, ready to go | Home |
| 2 | Beat last week's numbers | Workout, mid-session |
| 3 | Snap your meal, get the macros | Add a meal, the estimate to check |
| 4 | Know what's left to eat | Nutrition |
| 5 | Watch your numbers climb | Progress |
| 6 | Set a target, close the gap | Goals |

They are real captures of the real app on the iPhone 17 Pro Max simulator,
filled with demo data (a demo client, Alex), so no real client's numbers are
on the listing. How they're made, and how to redo them, is in
`marketing/appstore/README.md`.

---

## My meals categories

Louis, 17 Dec 2026: saved meals had grown into one long list. My meals now has
tabs: All, Breakfast, Lunch, Dinner, Snacks. In the launch package
(`feat/web-aurora`). Web only, no new build.

- Opens on the tab for the time of day (breakfast 4:00 to 10:30, lunch to
  2:30 pm, a snack to 5 pm, dinner to 9 pm, snacks overnight). An empty one
  falls back to All until a tab is tapped.
- A new meal's category comes with its estimate: the AI judges it from the food
  and the phone's time, and it shows as "Save under" on the review step, where
  it can be changed. Saving over a meal already in My meals keeps its tab.
- Any saved meal can be moved: open it, then pick under Category.
- The meals people already saved are sorted once by the migration, into the
  band each is most often logged in on their own clock (profile timezone,
  Adelaide when unknown). Tested on a local database: right bands, Perth
  shifted correctly, ties go to the latest log, safe to run twice.
- My meals now loads up to 500 saved meals (was 100), so the tabs hold every one.
- Order to ship: migration first (Part 1, C), then the merge. The column is
  nullable, so the old code keeps working after the migration; a meal saved
  in that gap has no category until the file runs again (it only sorts
  meals with none).

