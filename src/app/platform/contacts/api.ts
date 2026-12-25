import { apiFetch } from '@/app/lib/api'

/** Calls a contacts route and throws its own words when something is wrong. */
export async function call<T>(url: string, method = 'GET', body?: unknown): Promise<T> {
  const res = await apiFetch(url, {
    method,
    cache: 'no-store',
    ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
  })
  const data = await res.json().catch(() => null)
  if (!res.ok || !data) throw new Error(data?.error ?? 'Something went wrong. Try again.')
  return data as T
}

export const people = (n: number) => `${n.toLocaleString()} ${n === 1 ? 'person' : 'people'}`

export const shortDate = (iso: string) => new Date(iso).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric' })
