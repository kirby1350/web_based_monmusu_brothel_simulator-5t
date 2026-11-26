'use client'

import { useEffect, useState } from 'react'
import type { MonstGirl } from '@/lib/types'
import { resolvePortrait, type PortraitManifest, type PortraitStateOpts } from '@/lib/portraits'
import { PortraitImg } from '@/components/portrait-img'
import { cn } from '@/lib/utils'

let cached: PortraitManifest | null = null
let pending: Promise<PortraitManifest> | null = null

/** 读取一次 /portraits-manifest.json；缺失或失败时视为空清单并平滑回退到 /presets */
export function usePortraitManifest(): PortraitManifest | null {
  const [manifest, setManifest] = useState<PortraitManifest | null>(cached)
  useEffect(() => {
    if (cached) return
    pending ??= fetch('/portraits-manifest.json', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : {}))
      .catch(() => ({}))
    let live = true
    pending.then((m) => {
      cached = m
      if (live) setManifest(m)
    })
    return () => { live = false }
  }, [])
  return manifest
}

/** 动态多阶段立绘组件：自动按堕落档与场内快感档切换立绘，异常时回退 girl.imageUrl */
export function StatePortrait({
  girl,
  variant = 'full',
  stateOpts,
  className,
}: {
  girl: MonstGirl
  variant?: 'full' | 'avatar'
  stateOpts?: PortraitStateOpts
  className?: string
}) {
  const manifest = usePortraitManifest()
  const { src, state, focus } = resolvePortrait(girl, manifest, stateOpts)
  const [brokenSrc, setBrokenSrc] = useState<string | null>(null)
  const effective = src && brokenSrc === src ? (girl.imageUrl ?? null) : src

  if (!effective) {
    return (
      <div className={cn('flex items-center justify-center bg-muted/40 font-semibold text-muted-foreground', className)}>
        {girl.race?.slice(0, 1) || girl.name[0]}
      </div>
    )
  }

  // 原预设大图（/presets/*.jpg）继续走 PortraitImg 多尺寸缩略图优化；新生成的阶段 .webp 已轻量化直接渲染
  if (effective.startsWith('/presets/')) {
    return (
      <PortraitImg
        url={effective}
        size={variant === 'avatar' ? 'sm' : 'md'}
        alt={girl.name}
        className={cn('object-cover object-top', className)}
      />
    )
  }

  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={effective}
      alt={girl.name}
      data-portrait-state={state ?? 'preset'}
      onError={() => setBrokenSrc(src)}
      className={cn('object-cover transition-opacity duration-300', className)}
      style={{ objectPosition: variant === 'avatar' ? focus : '50% 14%' }}
    />
  )
}
