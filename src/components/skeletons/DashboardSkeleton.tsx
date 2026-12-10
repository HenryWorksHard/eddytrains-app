import CmpdLoader from '@/components/CmpdLoader'

/**
 * Was a grey placeholder layout. Longer loads now all show the CMPD loader,
 * so this keeps its name for the pages that import it and renders that.
 */
export default function DashboardSkeleton() {
  return <CmpdLoader />
}
