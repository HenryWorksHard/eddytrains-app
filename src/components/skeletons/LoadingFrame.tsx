'use client'

import CmpdLoader from '@/components/CmpdLoader'
import BottomNav from '@/app/components/BottomNav'
import PageHeader from '@/app/components/PageHeader'

/**
 * What a screen shows while its data loads. The tab bar stays put (and the
 * title, where the screen uses the standard header), so moving between
 * screens never blanks the whole page. If the load is quick the content just
 * fades in here; if it's slow the CMPD loader comes up over it.
 */
export default function LoadingFrame({ title }: { title?: string }) {
  return (
    <div className="min-h-screen pb-nav">
      {title && <PageHeader title={title} />}
      <CmpdLoader />
      <BottomNav />
    </div>
  )
}
