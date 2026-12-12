// LOCAL ONLY, never committed. Tells the harness which screen to show, so
// App Store captures can switch screens from the shell without touching the app.
import { readFileSync } from 'node:fs'

export const dynamic = 'force-dynamic'

const FILE = `${process.cwd()}/marketing/appstore/capture/.screen`

export function GET() {
  let screen = ''
  try {
    screen = readFileSync(FILE, 'utf8').trim()
  } catch {}
  return new Response(screen, { headers: { 'content-type': 'text/plain', 'cache-control': 'no-store' } })
}
