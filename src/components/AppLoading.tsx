import CmpdLoader from './CmpdLoader'

type Props = {
  /** Kept for existing callers; the loader shows the logo only. */
  message?: string
}

/** Full-screen loading state. Same as every other longer load: the CMPD loader. */
export default function AppLoading(_props: Props) {
  return <CmpdLoader />
}
