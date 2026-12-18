import Harness from './Harness'
export default async function Page({ searchParams }: { searchParams: Promise<{ s?: string }> }) {
  const { s } = await searchParams
  return <Harness screen={s || 'home'} />
}
