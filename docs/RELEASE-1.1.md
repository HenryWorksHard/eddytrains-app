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

## Ready now

| Item | State |
|---|---|
| Code: redesign, meal estimates, fixes | Done, on PR #69 (held) |
| Database migration for meals | Applied in production, 10 Dec |
| `ANTHROPIC_API_KEY` in Vercel production | Set, 10 Dec |
| Version 1.1, build 4 | Set in the Xcode project |
| Camera and photo-library wording | Updated in `Info.plist` |
| Privacy policy (meal photos, Anthropic) | Updated, ships with the merge |
| 6 new App Store screenshots, 1320 x 2868 | Done: `marketing/appstore/out/slide-1.png` to `slide-6.png` |
| Subtitle, promo text, keywords, description, What's New, review note | Below, ready to paste |

## Left to do, all after 1.0 is approved

1. Merge PR #69 and confirm the production deploy (Claude, on your go).
2. Give the review account nutrition access (Claude, on your go).
3. Archive and upload build 4.
4. App Privacy answers (App Store Connect, by hand).
5. Create version 1.1 in App Store Connect, paste, upload, submit.

Apple only allows one version in flight, so version 1.1 can't be created in
App Store Connect while 1.0 is waiting for review. Everything else is ready.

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
- One navigation rule: tab bar on every screen; the menu button on the main
  sections; a back button only on screens opened from inside another one.
- Sign in, reset password, set password, accept invite and access paused
  all in the new look. (The reset screen also lost an emoji.)

**Loading**
- Ordinary page switches have no loading screen; the current screen stays up
  until the next is ready.
- Longer loads show one CMPD loader: the wordmark with the yellow line
  growing under it, then finishing to the full logo when the load is done.
  No grey track behind the line.
- It's one shared loader, so a load that hands over to another (a cold
  start, then the screen's data) keeps one line growing instead of blinking
  out and starting again. Tested in WebKit on the simulator: no restart, the
  line never moves backwards, loads under 150 ms never show it.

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
- Asks permission before the first photo is sent (Guideline 5.1.2(i)). CMPD
  keeps only the meal name and numbers, never the photos or the note.
  Limited to 25 estimates a day per client.

**Fixes**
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

1. **Merge PR #69**, then confirm the production deploy is live on
   `app.cmpdcollective.com`.
2. **Smoke test on production**, signed in as Louis: home, start a workout
   and log a set, Workout log, Nutrition, one real AI meal estimate, Profile
   photo, sign out and back in.
3. **Give the review account nutrition.** `appreview@cmpdcollective.com`
   has `can_access_nutrition = false` and no plan, so the reviewer would hit
   "Nutrition isn't on yet". Turn access on, give it a plan, and log one meal
   so the screen isn't empty. Not before the merge: 1.0 is being reviewed on
   that account.

### Part 2: the 1.1 build

4. **Point the native config back at production.** The local
   `ios/App/App/capacitor.config.json` points at `http://localhost:3000` for
   simulator testing. Run `npx cap copy ios` (it regenerates the file from
   `capacitor.config.ts`, which says `https://app.cmpdcollective.com`), then
   check `server.url` and that `cleartext` is gone. A build with the
   localhost URL would ship an app that can't load.
5. **Archive and upload build 4.** Version 1.1 (4) is already set. In Xcode:
   Product, Archive, Distribute App, App Store Connect (the same way builds 1
   to 3 went up).
6. **App Privacy** (App Store Connect, by hand). See below.
7. **Create version 1.1** in App Store Connect:
   - paste the text below;
   - in the 6.9 inch screenshot slot, delete the six 1.0 images and upload
     `slide-1.png` to `slide-6.png` in order;
   - attach build 4 once it has processed;
   - paste the review note;
   - submit.

---

## App Privacy changes

Apple counts data as collected if it leaves the phone and is kept longer
than it takes to answer the request. Anthropic processes meal photos and
notes under its API terms, which allow it to keep inputs for a limited time,
so declare them. Every row: **App Functionality**, **linked to the user**,
**not used for tracking**.

| Data type | Why | Action |
|---|---|---|
| Photos or Videos | Meal photos for the estimate; progress photos | Already declared. Confirm it's still there |
| Other User Content | The optional note typed with a meal photo | **Add** |
| Health | Meals, calories and macros logged against a nutrition plan | **Add** |
| Fitness | Workout logs, 1RMs, body weight | Already declared |

Nothing else changes: no tracking, no analytics or advertising SDKs.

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
Take a photo of a meal, add a note if it helps, and get an estimate of the calories, protein, carbs and fat. Check it, change anything, and log it against your daily plan to see what's left. Meals you eat often are saved for one tap next time. Estimates are a guide, not a measurement.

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

Snap your meals: take a photo of what you're eating, add a note if it helps, and get an estimate of the calories, protein, carbs and fat. Check it, log it, and see what's left for the day. Meals you eat often are saved, so next time it's one tap.

Faster logging: type your weight and reps straight in. Each set starts with the numbers from your last one, and a Next button takes you to your next exercise.

Plus quicker page switching, a new loading screen, and progress photos that load properly again.
```

**Review note** (App Review Information, Notes)

```
New in 1.1: on the Nutrition tab, Add a meal lets a client photograph a meal to estimate its calories and macros. Before any photo is sent, the app shows an in-app permission screen explaining that the photo and any note are sent to Anthropic (the maker of Claude) to make the estimate, and that CMPD does not keep them (Guideline 5.1.2(i)). The client can turn this off at any time on the Nutrition screen. The demo account has nutrition access and a plan, so the feature is reachable from the Nutrition tab.
```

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
