/**
 * The app's one loading screen: the CMPD wordmark with its yellow line
 * filling in. Only longer loads use it: the first load of a screen's data,
 * and a navigation that's still pending after half a second (see
 * LinkPendingLoader). Ordinary page switches have no loading screen at all:
 * the current page stays up until the next one is ready.
 *
 * - The letters are /cmpd-wordmark.png (white, cut from public/logo.svg with
 *   the yellow line removed). The line is drawn here so it can fill.
 * - Sized and centred like the native splash, so a cold start hands over
 *   from the splash to this without the logo jumping.
 * - It fades in after 150ms, so quick loads never flash it.
 * - `cover` puts it over a page that is still showing (a slow navigation),
 *   with a dark blur behind so the logo isn't drawn over content.
 * - The fill eases towards the end and holds just short of full: a
 *   route can't report real progress, and a bar that hits 100% and keeps
 *   waiting reads as stuck.
 */
export default function CmpdLoader({ inline = false, cover = false }: { inline?: boolean; cover?: boolean }) {
  return (
    <div
      role="status"
      aria-label="Loading"
      className={`cmpd-loader flex items-center justify-center ${inline ? 'w-full min-h-[60vh]' : 'fixed inset-0 z-[60]'} ${
        cover ? 'bg-black/85 backdrop-blur-xl' : ''
      }`}
    >
      <div className="relative" style={{ width: 'min(44vw, 220px)', aspectRatio: '640 / 197' }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/cmpd-wordmark.png" alt="" className="absolute inset-0 w-full h-full select-none" draggable={false} />
        <div
          className="absolute overflow-hidden bg-white/10"
          style={{ left: '0.81%', top: '89.35%', width: '48.79%', height: '9.91%' }}
        >
          <div className="cmpd-loader-fill h-full w-full bg-yellow-400" />
        </div>
      </div>
    </div>
  )
}
