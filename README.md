# CMPD Fitness

The CMPD coaching app: https://app.cmpdcollective.com and CMPD Fitness on the
App Store. Clients log workouts, meals and progress; coaches build programs and
follow their clients; people who buy a rehab program on
https://cmpdcollective.com train here too.

Next.js 16 (App Router), React 19, Tailwind v4, Supabase, Vercel. The iPhone app
is a Capacitor shell that loads the live site, so **merging to `main` updates the
website and the iPhone app at the same time.**

## Where things are

| What | Where |
| --- | --- |
| Pages | `src/app/` (one folder per page; `users/`, `programs/`, `schedules/` are the coach's side, `platform/` is CMPD's own) |
| API routes | `src/app/api/` |
| Who gets in where | `src/middleware.ts` |
| Emails, one design for all of them | `src/app/lib/email-blocks.ts`, `email.ts`, `guide-emails.ts`, `campaigns.ts` |
| Meal estimates | `src/app/lib/meal-ai.ts` |
| Program purchases | `src/app/api/checkout/program`, `src/app/lib/fulfil-purchase.ts` |
| Database changes | `supabase/migrations/` (see `supabase/MIGRATIONS_STATUS.md`) |
| iPhone app | `ios/`, `docs/APP-STORE-SUBMISSION.md` |
| App Store pictures | `marketing/appstore/` |

## Working on it

```bash
npm install
npm run dev
npx tsc --noEmit
npx next build
```

After importing exercises: `npm run check:filters`. After changing how programs
are saved: `node --experimental-strip-types --no-warnings scripts/test-program-save.mjs`.

Settings live in `.env.local` and on Vercel, never in this repo.
