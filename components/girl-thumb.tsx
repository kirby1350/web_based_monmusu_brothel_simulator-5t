'use client'

import type { MonstGirl } from '@/lib/types'
import type { SpeechBand } from '@/lib/arousal'
import { StatePortrait } from '@/components/state-portrait'
import { cn } from '@/lib/utils'

const BAND_RING: Partial<Record<SpeechBand, string>> = {
  动摇: 'border-pink-400/60',
  慌乱: 'border-fuchsia-400/80 shadow-[0_0_8px_oklch(0.7_0.22_330/0.35)]',
  临界: 'border-rose-400 shadow-[0_0_10px_oklch(0.65_0.25_15/0.45)]',
  高潮: 'border-rose-500 shadow-[0_0_12px_oklch(0.65_0.26_15/0.65)]',
}

/** 选人行 / 流程页用的小立绘（44×58），自动切换五阶状态立绘并支持潮红档位边框与低体力/头牌微标 */
export function GirlThumb({ g, band }: { g: MonstGirl; band?: SpeechBand }) {
  const lowStamina = g.exhausted || (g.stamina ?? 100) < 30
  const ring = (band && BAND_RING[band]) || (g.isHeadliner ? 'border-amber-400/80 shadow-[0_0_8px_oklch(0.78_0.16_85/0.35)]' : lowStamina ? 'border-rose-500/50' : 'border-border')
  return (
    <div className={cn('relative w-11 h-[58px] shrink-0 rounded-md overflow-hidden border bg-muted/40 flex items-center justify-center transition-shadow', ring)} data-testid={`thumb-${g.name}`}>
      <StatePortrait girl={g} variant="avatar" stateOpts={{ band }} className="w-full h-full" />
      {g.isHeadliner && (
        <span className="absolute top-0 left-0 bg-amber-500/90 text-black text-[8px] font-bold px-1 rounded-br leading-tight">头牌</span>
      )}
      {lowStamina && (
        <span className="absolute bottom-0 inset-x-0 bg-rose-950/80 text-[9px] leading-tight text-rose-200 text-center">疲</span>
      )}
    </div>
  )
}
