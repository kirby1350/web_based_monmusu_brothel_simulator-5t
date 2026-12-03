// 浏览器原生 Web Audio API 程序化音效合成引擎（零外部音频资源体积，SSR 安全）
import type { AppSettings } from '@/lib/types'
import { getSettings } from '@/lib/storage'

let sharedCtx: AudioContext | null = null

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null
  const Ctor = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
  if (!Ctor) return null
  if (!sharedCtx) {
    try {
      sharedCtx = new Ctor()
    } catch {
      return null
    }
  }
  if (sharedCtx.state === 'suspended') {
    sharedCtx.resume().catch(() => {})
  }
  return sharedCtx
}

function effectiveVolume(settings?: Pick<AppSettings, 'soundMuted' | 'sfxVolume'>): number {
  const s = settings ?? getSettings()
  if (s.soundMuted) return 0
  const v = typeof s.sfxVolume === 'number' && Number.isFinite(s.sfxVolume) ? s.sfxVolume : 0.45
  return Math.max(0, Math.min(1, v))
}

/** 道具/衣扣/锁扣轻响：追加调教道具、换装或插入 play 时的清脆扣合音 */
export function playChainLatch(settings?: Pick<AppSettings, 'soundMuted' | 'sfxVolume'>): void {
  const vol = effectiveVolume(settings)
  if (vol <= 0) return
  const ctx = getAudioContext()
  if (!ctx) return
  try {
    const now = ctx.currentTime
    for (const [freq, delay] of [[920, 0], [680, 0.055]] as const) {
      const osc = ctx.createOscillator()
      const gain = ctx.createGain()
      osc.type = 'triangle'
      osc.frequency.setValueAtTime(freq, now + delay)
      osc.frequency.exponentialRampToValueAtTime(140, now + delay + 0.14)
      gain.gain.setValueAtTime(0.18 * vol, now + delay)
      gain.gain.exponentialRampToValueAtTime(0.001, now + delay + 0.16)
      osc.connect(gain)
      gain.connect(ctx.destination)
      osc.start(now + delay)
      osc.stop(now + delay + 0.17)
    }
  } catch {}
}

/** 魅惑心跳脉冲：魔物娘跨入「临界」档或触及敏感弱点时的双拍低频心跳声 */
export function playHeartPulse(settings?: Pick<AppSettings, 'soundMuted' | 'sfxVolume'>): void {
  const vol = effectiveVolume(settings)
  if (vol <= 0) return
  const ctx = getAudioContext()
  if (!ctx) return
  try {
    const now = ctx.currentTime
    for (const [startFreq, endFreq, offset, amp] of [
      [74, 38, 0, 0.28],
      [64, 34, 0.17, 0.22],
    ] as const) {
      const osc = ctx.createOscillator()
      const gain = ctx.createGain()
      osc.type = 'sine'
      osc.frequency.setValueAtTime(startFreq, now + offset)
      osc.frequency.exponentialRampToValueAtTime(endFreq, now + offset + 0.16)
      gain.gain.setValueAtTime(0.001, now + offset)
      gain.gain.linearRampToValueAtTime(amp * vol, now + offset + 0.025)
      gain.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.22)
      osc.connect(gain)
      gain.connect(ctx.destination)
      osc.start(now + offset)
      osc.stop(now + offset + 0.24)
    }
  } catch {}
}

/** 金币入账 / 送礼 / 结算晶音：接客结算、赠送礼物或升级设施时的清脆共鸣 */
export function playCoinChime(settings?: Pick<AppSettings, 'soundMuted' | 'sfxVolume'>): void {
  const vol = effectiveVolume(settings)
  if (vol <= 0) return
  const ctx = getAudioContext()
  if (!ctx) return
  try {
    const now = ctx.currentTime
    const notes = [587.33, 880, 1174.66] // D5 - A5 - D6
    notes.forEach((freq, idx) => {
      const t = now + idx * 0.055
      const osc = ctx.createOscillator()
      const gain = ctx.createGain()
      osc.type = 'sine'
      osc.frequency.setValueAtTime(freq, t)
      gain.gain.setValueAtTime(0.001, t)
      gain.gain.linearRampToValueAtTime(0.13 * vol, t + 0.015)
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.34)
      osc.connect(gain)
      gain.connect(ctx.destination)
      osc.start(t)
      osc.stop(t + 0.36)
    })
  } catch {}
}

/** 绝顶瞬态共鸣：魔物娘跨入「高潮」绝顶时的柔光高潮震颤声 */
export function playClimaxBurst(settings?: Pick<AppSettings, 'soundMuted' | 'sfxVolume'>): void {
  playHeartPulse(settings)
  const vol = effectiveVolume(settings)
  if (vol <= 0) return
  const ctx = getAudioContext()
  if (!ctx) return
  try {
    const now = ctx.currentTime
    for (const freq of [523.25, 659.25, 783.99]) {
      const osc = ctx.createOscillator()
      const gain = ctx.createGain()
      osc.type = 'triangle'
      osc.frequency.setValueAtTime(freq, now)
      osc.frequency.exponentialRampToValueAtTime(freq * 1.03, now + 0.42)
      gain.gain.setValueAtTime(0.001, now)
      gain.gain.linearRampToValueAtTime(0.08 * vol, now + 0.04)
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.45)
      osc.connect(gain)
      gain.connect(ctx.destination)
      osc.start(now)
      osc.stop(now + 0.47)
    }
  } catch {}
}
