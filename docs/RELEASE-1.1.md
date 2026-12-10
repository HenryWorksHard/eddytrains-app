# CMPD Fitness 1.1: update pack

Everything for the update that follows the 1.0 approval: what ships, the
order to do it in, and every piece of App Store text, ready to paste.

The update has two halves:

- **The web update (no Apple review).** The iPhone app loads the live site,
  so merging [PR #69](https://github.com/HenryWorksHard/eddytrains-app/pull/69)
  puts the redesign and the meal feature on every phone and in the browser
  within a couple of minutes.
- **The 1.1 build (Apple review).** A new native build carries the things
  that only change with a build: the camera and photo-library wording that
  mentions meal photos, plus new screenshots and listing text. Submit it
  straight after the web update so the store matches the app.

---

## What's in it

**New design**
- Aurora look: black with soft yellow and orange light, see-through cards,
  one accent colour (yellow) for everything you tap or have finished.
- Home leads with today's session as a yellow card with one Start button,
  then the week, calories left, a goal or photo nudge, tomorrow and the month.
- Floating glass tab bar (Home, Workout, Nutrition), and a tile sheet for
  the menu.
- One navigation rule: tab bar on every screen; the menu button on the main
  sections; a back button only on screens opened from inside another one.
- The CMPD loader (wordmark with the yellow line filling) on longer loads
  only. Ordinary page switches have no loading screen.

**Workouts**
- Opens on your current exercise. Finished exercises fold away.
- Weight and reps are typed straight in, prefilled from your last set (shown
  dimmed until you change them), so repeating a set is one tap.
- A "Next: exercise" button after your last set, and the progress bar at
  the top jumps to any exercise.
- Typed sets you haven't logged are kept, and Complete asks before finishing
  without them.
- Workout log shows sessions the same way, with tap-to-edit sets.

**Nutrition: AI meal estimates**
- Photograph a meal (up to 4 photos), add a note, and Claude (Anthropic)
  estimates calories, protein, carbs and fat. Edit anything, log it, and the
  ring shows what's left of your plan. Save meals to log again with one tap.
- Asks permission before the first photo is sent (Guideline 5.1.2(i)).
  Photos and notes are not stored. Limited to 25 estimates a day per client.

**Fixes**
- Profile and progress photos load again. Both storage buckets are private,
  but the app had been rendering public links, so every photo was broken.
  They now load through short-lived signed links.
- Undoing a set skip, or a cardio "Mark complete", now saves.
- A set logged while a resumed session was still loading is no longer lost.
- A render loop on the workout log is gone.

**Known and not in this update**
- Client profile photos on the coach screens (users/[id]) still use public
  links. Coaches see a placeholder.
- Going Back out of a workout with a typed-but-unlogged set drops it without
  asking. It shows dimmed, so it's visibly not saved.

---

## Order of operations, once 1.0 is approved

### Part 1: the web update

1. **Merge PR #69**, then confirm the production deploy is live on
   `app.cmpdcollective.com` (Claude does this on Louis's go).
2. **Smoke test on production**, signed in as Louis: home, start a workout
   and log a set, Workout log, Nutrition, one AI meal estimate, Profile
   photo. The database migration and the `ANTHROPIC_API_KEY` in Vercel are
   already done (10 Dec).

### Part 2: the 1.1 build

3. **Point the native config back at production.** The local
   `ios/App/App/capacitor.config.json` was pointed at `http://localhost:3000`
   for simulator testing. Run `npx cap copy ios` (it regenerates the file
   from `capacitor.config.ts`, which still says
   `https://app.cmpdcollective.com`), then check `server.url`. Building with
   the localhost URL would ship an app that can't load.
4. **Version 1.1, build 4.** Set `MARKETING_VERSION = 1.1` and
   `CURRENT_PROJECT_VERSION = 4` in `ios/App/App.xcodeproj`.
5. **Archive and upload** with the App Store Connect API key (see "Archive
   and upload" in `APP-STORE-SUBMISSION.md`).
6. **Give the review account nutrition access.** `appreview@cmpdcollective.com`
   currently has `can_access_nutrition = false` and no nutrition plan, so the
   reviewer could not reach the meal feature. Turn access on, give it a plan,
   and log one meal so the screen isn't empty. Do this after the merge, not
   while 1.0 is in review.
7. **App Privacy** (App Store Connect, UI only). See the table below.
8. **Create version 1.1** in App Store Connect, paste the text below, upload
   the new screenshots, attach build 4, add the review note, and submit.

---

## App Privacy changes

Anthropic receives meal photos and notes to produce the estimate. Apple
counts data a provider processes for you as collected, so declare it. Every
row: **App Functionality**, **linked to the user**, **not used for tracking**.

| Data type | Why | Status |
|---|---|---|
| Photos or Videos (User Content) | Meal photos sent for the estimate; progress photos | Already declared. Confirm it's still there |
| Other User Content | The optional note typed with a meal photo | **Add** |
| Health | Meal logs, calories and macros against a nutrition plan | **Add** if only Fitness is ticked |
| Fitness | Workout logs, 1RMs, body weight | Already declared |

Nothing else changes: no tracking, no analytics or advertising SDKs.

---

## Listing text for 1.1

**What's New** (4000 max)

```
A fresh look and a smarter nutrition tab.

New design: a cleaner app with today's session front and centre on the home screen, a floating tab bar and a simpler menu.

Snap your meals: take a photo of what you're eating, add a note if it's a mixed dish, and get an estimate of the calories and macros. Edit anything, log it, and see what's left for the day. Meals you eat often are saved, so next time it's one tap.

Faster logging: type your weight and reps straight in. Each set starts with the numbers from your last one, so repeating a set is one tap, and a Next button takes you to your next exercise.

Plus quicker page switching, and progress photos that load properly again.
```

**Promotional text** (170 max, this is 149). Can be changed any time without
a build.

```
New: snap a photo of your meal and see the calories and macros in seconds, then log it against your plan. Plus a fresh new look across the whole app.
```

**Keywords** (100 max, this is 100). Drops "progress" and "fitness log"
(both weak) for the three nutrition terms people actually search.

```
gym,workout,training,personal trainer,coach,strength,lifting,program,calorie counter,macros,meal log
```

**Description**: keep the 1.0 description, with these two changes.

Replace the "Logging that keeps up with you" paragraph with:

```
Logging that keeps up with you
Type your weight and reps between sets. Each set starts with the numbers from your last one, so repeating it is one tap, and last week's numbers sit right there so you always know what you are chasing.
```

Add this section after "Progress photos":

```
Snap your meals
Take a photo of a meal, add a note if it helps, and get an estimate of the calories, protein, carbs and fat. Check it, change anything, and log it against your daily plan to see what's left. Meals you eat often are saved for one tap next time. Estimates are a guide, not a measurement.
```

**Review note** (App Review Information, Notes)

```
New in 1.1: Nutrition > Add a meal lets a client photograph a meal to estimate calories and macros. Before any photo is sent, the app shows an in-app permission screen explaining that the photo and any note are sent to Anthropic (Claude) to make the estimate and are not stored (Guideline 5.1.2(i)). The client can turn this off at any time under My meals. The demo account has nutrition access and a plan, so the feature is reachable from the Nutrition tab.
```

---

## Screenshots

Required: **6.9 inch iPhone, 1320 x 2868 portrait**, taken on the iPhone 17
Pro Max simulator. One set covers every iPhone size. The 1.0 set shows the
old design (and mentions Pascal, which is gone), so replace it.

Order (the first three are what people see in search):

1. **Home**: today's session card, the week strip, calories left
2. **Workout**: mid-session, typed set boxes, Log set
3. **Nutrition**: the ring with two meals logged
4. **Add a meal**: the AI estimate review screen with items and totals
5. **Progress**: charts populated
6. **Workout log** or **Schedule**

Captions on an Aurora background read better in search than bare screens.
Claude can frame them from real simulator captures once a Pro Max simulator
is signed in with populated data (Louis signs in himself).
