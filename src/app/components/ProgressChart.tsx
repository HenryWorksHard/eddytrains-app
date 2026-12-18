'use client'

import { useMemo } from 'react'

interface DataPoint {
  date: string
  value: number
}

interface ProgressChartProps {
  data: DataPoint[]
  label: string
  color?: string
  unit?: string
}

export default function ProgressChart({ data, label, color = '#facc15', unit = 'kg' }: ProgressChartProps) {
  const chartData = useMemo(() => {
    if (data.length === 0) return { points: [], min: 0, max: 100 }
    
    const values = data.map(d => d.value)
    const min = Math.floor(Math.min(...values) * 0.9)
    const max = Math.ceil(Math.max(...values) * 1.1)
    
    return { points: data, min, max }
  }, [data])

  if (data.length === 0) {
    return (
      <div className="rounded-3xl bg-white/[0.075] p-5 text-center">
        <p className="text-zinc-500 text-sm">No data yet for {label}</p>
      </div>
    )
  }

  const { points, min, max } = chartData
  const range = max - min || 1
  
  // Chart dimensions. The SVG only draws the line and area; the labels and
  // dots are HTML on top, so text stays a readable size and dots stay round
  // however wide the card is.
  const height = 96 // px
  const padding = { top: 8, right: 3, bottom: 8, left: 3 }
  
  // Create SVG path
  const getY = (value: number) => {
    const normalized = (value - min) / range
    return height - padding.bottom - (normalized * (height - padding.top - padding.bottom))
  }
  
  const getX = (index: number) => {
    if (points.length === 1) return 50
    return padding.left + (index / (points.length - 1)) * (100 - padding.left - padding.right)
  }
  
  // Build SVG path
  const pathD = points
    .map((point, i) => {
      const x = getX(i)
      const y = getY(point.value)
      return `${i === 0 ? 'M' : 'L'} ${x} ${y}`
    })
    .join(' ')

  // Format date for display
  const formatDate = (dateStr: string) => {
    const date = new Date(dateStr)
    return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
  }

  // Get latest value and change
  const latestValue = points[points.length - 1]?.value || 0
  const previousValue = points.length > 1 ? points[points.length - 2]?.value : latestValue
  const change = latestValue - previousValue
  const changePercent = previousValue > 0 ? ((change / previousValue) * 100).toFixed(1) : '0'

  const mid = (min + max) / 2
  const yLabels = [max, Math.round(mid), min]
  const topPct = (value: number) => `${(getY(value) / height) * 100}%`

  return (
    <div className="rounded-3xl bg-white/[0.075] overflow-hidden">
      {/* Header */}
      <div className="px-5 pt-4 flex items-baseline justify-between gap-3">
        <span className="text-white font-semibold text-[15px] truncate">{label}</span>
        <div className="flex items-baseline gap-2 shrink-0">
          <span className="text-white font-bold text-[15px] tabular-nums">{latestValue}{unit}</span>
          {change !== 0 && (
            <span className={`text-[13px] font-medium tabular-nums ${change > 0 ? 'text-yellow-400' : 'text-zinc-400'}`}>
              {change > 0 ? '+' : ''}{changePercent}%
            </span>
          )}
        </div>
      </div>
      
      {/* Chart */}
      <div className="px-4 pt-3 pb-4">
        <div className="flex gap-2">
          {/* Y-axis labels */}
          <div className="relative w-9 shrink-0" style={{ height: `${height}px` }}>
            {yLabels.map((value, i) => (
              <span
                key={i}
                className="absolute right-0 -translate-y-1/2 text-[12.5px] leading-none text-zinc-500 tabular-nums"
                style={{ top: topPct(i === 1 ? mid : value) }}
              >
                {value}
              </span>
            ))}
          </div>

          <div className="relative flex-1 min-w-0" style={{ height: `${height}px` }}>
            <svg 
              viewBox={`0 0 100 ${height}`} 
              className="absolute inset-0 w-full h-full"
              preserveAspectRatio="none"
            >
              {/* Grid lines */}
              {[max, mid, min].map((value, i) => (
                <line
                  key={i}
                  x1={0}
                  y1={getY(value)}
                  x2={100}
                  y2={getY(value)}
                  stroke="rgba(255,255,255,0.1)"
                  strokeWidth="1"
                  vectorEffect="non-scaling-stroke"
                />
              ))}
              
              {/* Area fill */}
              <path
                d={`${pathD} L ${getX(points.length - 1)} ${height - padding.bottom} L ${getX(0)} ${height - padding.bottom} Z`}
                fill={color}
                fillOpacity="0.12"
              />
              
              {/* Line */}
              <path
                d={pathD}
                fill="none"
                stroke={color}
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                vectorEffect="non-scaling-stroke"
              />
            </svg>

            {/* Points */}
            {points.map((point, i) => (
              <span
                key={i}
                className="absolute w-2 h-2 rounded-full -translate-x-1/2 -translate-y-1/2"
                style={{ left: `${getX(i)}%`, top: topPct(point.value), backgroundColor: color }}
                title={`${point.value}${unit}, ${formatDate(point.date)}`}
              />
            ))}
          </div>
        </div>

        {/* X-axis labels: first and last date */}
        <div className="flex items-center justify-between ml-11 mt-2 text-[12.5px] text-zinc-500">
          <span>{formatDate(points[0].date)}</span>
          {points.length > 1 && <span>{formatDate(points[points.length - 1].date)}</span>}
        </div>
      </div>
    </div>
  )
}
