import { call } from './api'

export type Progress = { queued: number; sending: number; sent: number; failed: number; skipped: number; error: string | null }

/**
 * Sends an email to its group, a batch at a time, until nobody is left in the
 * queue. Closing the page part way is safe: the rest stay queued, and Contacts
 * shows a Finish sending button.
 */
export async function sendAll(id: string, step: 'start' | 'next' | 'retry', expected?: number, onProgress?: (p: Progress) => void): Promise<Progress> {
  let next: string = step
  for (;;) {
    const { progress } = await call<{ progress: Progress }>(`/api/admin/campaigns/${id}/send`, 'POST', { step: next, people: expected })
    onProgress?.(progress)
    // A refusal (a daily limit, say) would refuse the next batch too.
    if (progress.queued === 0 || progress.failed > 0) return progress
    next = 'next'
    // Resend allows a couple of requests a second.
    await new Promise((r) => setTimeout(r, 700))
  }
}
