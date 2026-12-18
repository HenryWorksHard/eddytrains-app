/**
 * The CMPD wordmark with its yellow line, drawn the same way as the loader
 * (src/components/loaderOverlay.ts) finishes, so the sign-in screen and the
 * loader show the identical logo. No box behind it, so it sits on the aurora.
 */
export default function CmpdWordmark({ width = 150, className = '' }: { width?: number; className?: string }) {
  return (
    <div className={`cmpd-loader-logo ${className}`} style={{ width }} role="img" aria-label="CMPD">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/cmpd-wordmark.png" alt="" draggable={false} />
      <div className="cmpd-loader-line">
        <div className="cmpd-loader-fill" style={{ transform: 'scaleX(1)' }} />
      </div>
    </div>
  )
}
