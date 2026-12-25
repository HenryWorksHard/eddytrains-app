'use client'

import { useEffect } from 'react'
import { useRouter } from 'next/navigation'
import useSWR from 'swr'
import { Dumbbell } from 'lucide-react'
import BottomNav from '../components/BottomNav'
import PageHeader from '../components/PageHeader'
import ProgramEnded from '../components/ProgramEnded'
import ClientProgramsContent from './ClientProgramsContent'
import ProgramsSkeleton from '@/components/skeletons/ProgramsSkeleton'
import { useFadeInOnLoad } from '../lib/useFadeInOnLoad'

const fetcher = (url: string) => fetch(url).then(res => {
  if (!res.ok) throw new Error('Failed to fetch')
  return res.json()
})

export default function ClientPrograms() {
  const router = useRouter()
  
  const { data, error, isLoading } = useSWR('/api/programs', fetcher, {
    revalidateOnFocus: false,
    revalidateOnReconnect: false,
    dedupingInterval: 300000,
  })
  const fadeIn = useFadeInOnLoad(!!data)

  useEffect(() => {
    if (error) {
      fetch('/api/programs').then(res => {
        if (res.status === 401) router.push('/login')
      })
    }
  }, [error, router])

  if (!data) {
    return <ProgramsSkeleton />
  }

  if (data.clientPrograms.length === 0) {
    return (
      <div className="min-h-screen pb-nav">
        <PageHeader title="Programs" />
        <main className={`px-4 pt-5 pb-4 ${fadeIn ?? ''}`}>
          {data.ended ? <ProgramEnded ended={data.ended} /> : (
          <div className="rounded-3xl bg-white/[0.075] p-7 text-center">
            <div className="w-14 h-14 bg-white/10 rounded-full flex items-center justify-center mx-auto mb-4">
              <Dumbbell className="w-7 h-7 text-yellow-400" />
            </div>
            <h3 className="text-[17px] font-semibold text-white mb-1">No active program</h3>
            <p className="text-zinc-400 text-[15px]">Your coach will assign your next program soon.</p>
          </div>
          )}
        </main>
        <BottomNav />
      </div>
    )
  }

  return (
    <div className="min-h-screen pb-nav">
      <PageHeader title="Programs" />
      <main className={`px-4 pt-5 pb-4 ${fadeIn ?? ''}`}>
        <ClientProgramsContent 
          clientPrograms={data.clientPrograms}
          programWorkoutsMap={data.programWorkoutsMap}
        />
      </main>
      <BottomNav />
    </div>
  )
}
