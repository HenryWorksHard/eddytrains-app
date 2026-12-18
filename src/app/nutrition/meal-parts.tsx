import { ChevronDown } from 'lucide-react'

/**
 * Pieces shared by today's meal log and the nutrition calendar: the meal
 * types, the totals, and the meal row that opens to show what was in it.
 */

export type Macros = { calories: number; protein: number; carbs: number; fats: number }

export type Item = Macros & { name: string; portion: string }
export type MealLog = Macros & {
  id: string
  name: string
  items: Item[]
  source: string
  created_at: string
  logged_on?: string
  /** From the history only: the daily target the meal was logged against, null if none was kept. */
  target?: Macros | null
}

export const r = (n: number) => Math.round(n)

export function total(list: Macros[]): Macros {
  return list.reduce(
    (a, m) => ({
      calories: a.calories + (m.calories || 0),
      protein: a.protein + (m.protein || 0),
      carbs: a.carbs + (m.carbs || 0),
      fats: a.fats + (m.fats || 0),
    }),
    { calories: 0, protein: 0, carbs: 0, fats: 0 },
  )
}

export function macroLine(m: Macros): string {
  return `${r(m.calories)} cal · P ${r(m.protein)}g · C ${r(m.carbs)}g · F ${r(m.fats)}g`
}

export function loggedAt(iso: string): string {
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? '' : `Logged at ${d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`
}

const itemsOf = (meal: { items?: Item[] | null }): Item[] => (Array.isArray(meal.items) ? meal.items : [])

/**
 * The tappable part of a meal row. Closed, it shows the totals in one line;
 * open, those are spelled out underneath, so it says how many foods are in
 * the meal instead.
 */
export function MealToggle({
  meal,
  panelId,
  open,
  onToggle,
  className = '',
}: {
  meal: Macros & { name: string; items?: Item[] | null }
  panelId: string
  open: boolean
  onToggle: () => void
  className?: string
}) {
  const count = itemsOf(meal).length
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-expanded={open}
      aria-controls={panelId}
      className={`flex-1 min-w-0 flex items-center gap-2 text-left ${className}`}
    >
      <span className="flex-1 min-w-0">
        <span className={`block text-[15px] font-medium text-white ${open ? 'break-words' : 'truncate'}`}>{meal.name}</span>
        <span className="block text-zinc-500 text-[13px] tabular-nums mt-0.5">
          {open && count > 0 ? `${count} ${count === 1 ? 'item' : 'items'}` : macroLine(meal)}
        </span>
      </span>
      <ChevronDown
        aria-hidden
        className={`w-4 h-4 shrink-0 text-zinc-500 transition-transform duration-200 motion-reduce:transition-none ${open ? 'rotate-180' : ''}`}
      />
    </button>
  )
}

/**
 * What's in a meal: calories, protein, carbs and fat in full, then every food
 * with its portion and its own numbers. Always rendered so it can slide open,
 * and inert while closed so taps, focus and screen readers skip it.
 */
export function MealDetails({
  meal,
  panelId,
  open,
  footnote,
  children,
  className = '',
}: {
  meal: Macros & { items?: Item[] | null }
  panelId: string
  open: boolean
  footnote?: string
  /** Shown under the foods, like the category picker on a saved meal. */
  children?: React.ReactNode
  className?: string
}) {
  const items = itemsOf(meal)
  return (
    <div
      id={panelId}
      inert={!open}
      className={`grid transition-[grid-template-rows] duration-200 ease-out motion-reduce:transition-none ${open ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]'}`}
    >
      <div className="overflow-hidden">
        <div className={`pb-4 ${className}`}>
          <div className="grid grid-cols-4 rounded-2xl bg-white/[0.06] py-3 text-center">
            <MealStat value={r(meal.calories).toLocaleString()} label="calories" />
            <MealStat value={`${r(meal.protein)} g`} label="protein" />
            <MealStat value={`${r(meal.carbs)} g`} label="carbs" />
            <MealStat value={`${r(meal.fats)} g`} label="fat" />
          </div>
          {items.length > 0 && (
            <ul className="mt-1.5 divide-y divide-white/[0.07]">
              {items.map((item, i) => (
                <li key={i} className="flex items-start justify-between gap-3 py-2.5">
                  <div className="min-w-0">
                    <p className="text-[14px] text-white break-words">{item.name}</p>
                    {item.portion && <p className="text-[13px] text-zinc-500 break-words mt-0.5">{item.portion}</p>}
                  </div>
                  <div className="shrink-0 text-right tabular-nums">
                    <p className="text-[14px] text-white">{r(item.calories).toLocaleString()} cal</p>
                    <p className="text-[12.5px] text-zinc-500 mt-0.5">
                      P {r(item.protein)}g · C {r(item.carbs)}g · F {r(item.fats)}g
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          )}
          {footnote && <p className="text-zinc-500 text-[12.5px] mt-1.5">{footnote}</p>}
          {children}
        </div>
      </div>
    </div>
  )
}

export function MealStat({ value, label }: { value: string; label: string }) {
  return (
    <div>
      <div className="text-[17px] font-bold text-white tabular-nums">{value}</div>
      <div className="text-[12.5px] text-zinc-400 mt-0.5">{label}</div>
    </div>
  )
}
