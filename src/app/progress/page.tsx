'use client'

import { useEffect } from 'react'
import { useRouter } from 'next/navigation'
import useSWR from 'swr'
import BottomNav from '../components/BottomNav'
import PageHeader from '../components/PageHeader'
import ProgressClient, { chartFetcher, volumeChartKey } from './ProgressClient'
import ProgressSkeleton from '@/components/skeletons/ProgressSkeleton'
import { useFadeInOnLoad } from '../lib/useFadeInOnLoad'

const fetcher = (url: string) => fetch(url).then(res => {
  if (!res.ok) throw new Error('Failed to fetch')
  return res.json()
})

export default function ProgressPage() {
  const router = useRouter()
  
  const tz = typeof window !== 'undefined' ? Intl.DateTimeFormat().resolvedOptions().timeZone : 'UTC'
  const { data, error, isLoading } = useSWR(`/api/progress?tz=${encodeURIComponent(tz)}`, fetcher, {
    revalidateOnFocus: false,
    revalidateOnReconnect: false,
    dedupingInterval: 300000,
  })
  // The chart's first view (this month's volume) starts loading now too,
  // alongside the page's data, not after it.
  useSWR(typeof window !== 'undefined' ? volumeChartKey('month', tz) : null, chartFetcher, {
    revalidateOnFocus: false,
    dedupingInterval: 300000,
  })
  const fadeIn = useFadeInOnLoad(!!data)

  useEffect(() => {
    if (error) {
      fetch('/api/progress').then(res => {
        if (res.status === 401) router.push('/login')
      })
    }
  }, [error, router])

  if (!data) {
    return <ProgressSkeleton />
  }

  return (
    <div className="min-h-screen pb-nav">
      <PageHeader title="Progress" />
      <div className={fadeIn}>
      <ProgressClient
        oneRMs={data.oneRMs}
        estimated1RMs={data.estimated1RMs || []}
        progressImages={data.progressImages}
        weeklyTonnage={data.weeklyTonnage}
        tonnageTrendPct={data.tonnageTrendPct ?? null}
        monthCompletions={data.monthCompletions ?? 0}
        monthScheduled={data.monthScheduled ?? 0}
        streak={data.streak ?? 0}
        longestStreak={data.longestStreak ?? 0}
      />
      </div>
      <BottomNav />
    </div>
  )
}
