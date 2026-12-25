# App Store screenshot set

Six slides at 1320x2868, the 6.9 inch iPhone size. One set at that size covers
every iPhone, because Apple scales down but never up.

**Current set: 1.1 (December 2026).** The new look: the app's aurora behind
the captions, sentence-case headlines, and the AI meal estimates in slot 3.
It replaces the 1.0 set, which showed the old design and mentioned Pascal.

The screens are real captures of the real app, running in the iPhone 17 Pro
Max simulator: the actual components, fonts, blur and status bar. They are
filled with demo data (a demo client, Alex) instead of a real person's
training, so every screen is populated and no client's numbers end up on a
public listing.

## Build them

```
node marketing/appstore/build-slides.mjs
```

Renders to `marketing/appstore/out/` (git-ignored). Each slide uses the
capture at `marketing/appstore/screenshots/<n>.png`. If a capture is missing
the slide renders with a placeholder naming the screen, and the script says
the set is not upload-ready. **A slide with a placeholder must not be
uploaded.**

Edit the copy in `slides.json` and re-run. Nothing else needs touching.

## What the research said

- Leading fitness apps keep headlines between three and six words in heavy sans-serif type so shoppers can read every caption directly from the search results grid without tapping.
- Captions sit in the top 20 to 25 percent of the canvas above the device bezel because users scan horizontally across the top third of the gallery first.
- Pure workout loggers like Strong, Hevy, and Fitbod bleed the bottom quarter of the iPhone off the lower edge so small set tables and weight inputs scale up to readable sizes.
- Serious training tools like Whoop, Fitbod, and Ladder rely on near-black backgrounds to signal intensity and make bright data lines pop at thumbnail scale.
- Apps like Caliber, MyFitnessPal, and Hevy pull one crucial UI row or metric out of the device as a zoomed floating callout card to prove utility without visual clutter.
- High-converting sets pair a restrained dark UI with a single high-contrast accent color reserved strictly for active buttons, personal record tags, and upward chart lines.
- Coach-led platforms like Ladder, Peloton, Centr, and Nike Training Club establish trainer structure on slide one, whereas self-serve loggers open straight on the live set sheet.
- Habit-driven apps like Freeletics and Whoop favor self-contained compositions over split cross-slide panoramas so the first three thumbnails read cleanly side by side in search.
- Top trackers populate every screen with realistic working weights, familiar compound lifts, and multi-week trend curves instead of empty states or placeholder zeros.
- Slide one always sells the daily workout workflow, while slides four through six handle retention mechanics like lift history, body photos, streaks, and reminders.

**The first three slides carry it.** Most App Store visitors decide whether to download from the three portrait thumbnails visible in search results or on initial page load without ever swiping right. Slides one through three must therefore close the deal alone by showing coach-built structure on slide one, inline set logging on slide two, and hard strength progress on slide three.

**Caption voice.** Top-performing fitness captions use blunt imperative verbs and concrete gym nouns that state what the lifter actually does rather than pitching vague lifestyle promises. Every line reads like a direct cue on the gym floor, cutting filler words so the message lands in under two seconds.

## The slides (1.1)

The first three carry the listing, so they are the daily loop: today's
session, logging it, and the new meal photos.

| # | Headline | Line under it | Screen |
|---|---|---|---|
| 1 | Today's session, ready to go | Your coach's plan, your week and what's left to eat, the moment you open the app. | Home |
| 2 | Beat last week's numbers | Type your weight and reps. Last week's sit right above them. | Workout, mid-session |
| 3 | Snap your meal, get the macros | Take a photo and get the calories, protein, carbs and fat. Check it, then log it. | Add a meal, the estimate to check |
| 4 | Know what's left to eat | Every meal counts against your daily plan. The ones you eat often are one tap. | Nutrition |
| 5 | Watch your numbers climb | Lift charts and estimated 1RMs that you and your coach both see. | Progress, Exercise chart, 3M |
| 6 | Set a target, close the gap | Add lift and session goals and see exactly how close you are. | Goals |

Every line was checked against the code: "last week" is the hint above each
set, prefills come from the last set, the estimate covers calories, protein,
carbs and fat, saved meals re-log in one tap, goals cover lifts and session
counts. Slide 3 says "get", not "in seconds": an estimate takes 10 to 20
seconds.

## Listing copy

Subtitle, promotional text, keywords, description, What's New and the review
note for 1.1 are in `docs/archive/RELEASE-1.1.md`, ready to paste.

## Recapturing the screens

The demo screens live in `capture/`. They render the real components with
fixture data, pin the clock to Thursday 10 December, 9:41 am, and answer every
`/api` call from fixtures, so nothing needs a login or touches the database.

1. Copy them into the app, at a path that is kept out of git (it must never
   deploy):
   ```
   mkdir -p src/app/privacy/design-preview/screen
   cp marketing/appstore/capture/Harness.tsx marketing/appstore/capture/page.tsx src/app/privacy/design-preview/
   cp marketing/appstore/capture/route.ts src/app/privacy/design-preview/screen/
   echo 'src/app/privacy/design-preview/' >> .git/info/exclude
   ```
2. Run the dev server, and build the app for the iPhone 17 Pro Max
   simulator with `server.url` set to
   `http://localhost:3000/privacy/design-preview` (copy the built `App.app`,
   edit its `capacitor.config.json`, re-sign it with `codesign --force
   --sign - App.app`, and `xcrun simctl install` it, so the repo's config is
   never touched).
3. Clean status bar:
   ```
   xcrun simctl status_bar booted override --time 9:41 --dataNetwork wifi --wifiBars 3 --cellularBars 4 --batteryState charged --batteryLevel 100
   ```
4. Pick a screen by writing its name to `marketing/appstore/capture/.screen`
   (`home`, `workout`, `meal`, `nutrition`, `progress`, `goals`), then
   capture:
   ```
   xcrun simctl io booted screenshot marketing/appstore/screenshots/1.png
   ```
   - Slide 3: on `meal`, tap Add a meal, add any photo, tap Estimate this
     meal (the demo answers with a sample estimate), then scroll the sheet
     until Log meal shows.
   - Slide 5: on `progress`, tap Exercise, then 3M.
5. Put the real app back: reinstall the normal build and run
   `xcrun simctl status_bar booted clear`.

## Corrections

### 1.1

- **The 1.0 description promised a previous-best marker and an alert when
  you beat it.** The celebration is switched off in the code
  (`ExerciseCard.tsx`, "PR celebration disabled for now"), and nothing marks a
  previous best on the workout screen. The 1.1 description drops both. What
  is real, and kept, is the haptic tap when a set is logged.
- **The 1.0 description said progress photos sit "side by side".** There is
  no comparison view (see the 1.0 notes below). Dropped.
- **The 1.0 description was hard-wrapped at about 76 characters**, so the
  App Store shows ragged line breaks mid-sentence on a phone. The 1.1 text is
  one line per paragraph.

### 1.0

Gemini's first pass claimed two things the app does not do. Both were caught by
checking the source, and both would have been worse than embarrassing on a live
listing.

**Slide 6 claimed offline logging.** The original headline was BUILT FOR BAD GYM
WIFI, with "keep logging in dead zones". There is no offline queue. `saveProgress`
posts straight to Supabase and a set entered without a connection is lost. The app
only warns you. Shipping that claim would have been a straight lie to customers and
a stream of support mail. Replaced with the real differentiator against Strong and
Hevy: the coach is on the other end.

**Slide 4 claimed a side by side photo comparison.** There is no comparison
view. Then the capture showed the demo account has no photos at all, and
fabricating someone's progress photos for a store listing is not on. Slide 4 is
now purely the Goals screen, which is real and reads well.

**Slide 5 was about Pascal, which no longer exists.** That one is on me: I
briefed the model from a stale note. There is no Pascal anywhere in `src/`, and
`supabase/migrations/pending/20261027_drop_pascal.sql` says plainly that the app
stopped reading those columns when the character went. Slide 5 is now the
workout reminders screen, which is real, native, and a better Guideline 4.2
argument anyway.

If the offline outbox ever gets built, slide 6 becomes true and is worth
revisiting. Until then it stays out.
