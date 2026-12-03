import { AppSettings, DEFAULT_SETTINGS, IMAGE_STYLES, IMAGE_MODELS, TENSORART_MODELS, GameSave, Guest } from '@/lib/types'

// ─── 安全写入封装（捕获 QuotaExceededError，优先驱逐非关键缓存） ──────────────────

export type StorageLike = Pick<Storage, 'setItem' | 'removeItem'>
export type SafeWriteResult =
  | { ok: true; evicted?: boolean }
  | { ok: false; quota: boolean; error: string }

function isQuotaError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false
  const e = err as { name?: string; code?: number; message?: string }
  return (
    e.name === 'QuotaExceededError' ||
    e.name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
    e.code === 22 ||
    e.code === 1014 ||
    /quota/i.test(e.message ?? '')
  )
}

const EVICTABLE_KEYS = ['hub_opening_cache']

export function safeSetItem(key: string, value: string, store?: StorageLike): SafeWriteResult {
  const target = store ?? (typeof window !== 'undefined' ? window.localStorage : null)
  if (!target) return { ok: true }
  try {
    target.setItem(key, value)
    return { ok: true }
  } catch (err) {
    if (!isQuotaError(err)) {
      return { ok: false, quota: false, error: err instanceof Error ? err.message : '本地存储写入失败' }
    }
    // 空间不足：先清理可再生的开场白缓存后重试一次
    try {
      for (const k of EVICTABLE_KEYS) {
        if (k !== key) target.removeItem(k)
      }
      target.setItem(key, value)
      return { ok: true, evicted: true }
    } catch {
      return {
        ok: false,
        quota: true,
        error: '浏览器本地存储空间已满，请前往「设置 → 存档数据 → 导出 JSON」备份存档',
      }
    }
  }
}

// ─── 设置 ─────────────────────────────────────────────────────────────────────

const SETTINGS_KEY = 'app_settings'

const VALID_IMAGE_STYLES = Object.keys(IMAGE_STYLES)
const VALID_IMAGE_MODELS = Object.keys(IMAGE_MODELS)
const VALID_TENSORART_MODELS = Object.keys(TENSORART_MODELS)

export function getSettings(): AppSettings {
  if (typeof window === 'undefined') return { ...DEFAULT_SETTINGS }
  try {
    const raw = localStorage.getItem(SETTINGS_KEY)
    if (!raw) return { ...DEFAULT_SETTINGS }
    const parsed = JSON.parse(raw)
    const merged = { ...DEFAULT_SETTINGS, ...parsed }
    if (!VALID_IMAGE_STYLES.includes(merged.imageStyle)) merged.imageStyle = 'none'
    if (!VALID_IMAGE_MODELS.includes(merged.imageModel)) merged.imageModel = 'tsubaki_v3'
    if (!VALID_TENSORART_MODELS.includes(merged.tensorartModel)) merged.tensorartModel = 'wai_nsfw_v16'
    if (merged.proseStyle !== 'standard' && merged.proseStyle !== 'dense') merged.proseStyle = 'standard'
    if (typeof merged.proseGuard !== 'boolean') merged.proseGuard = true
    if (typeof merged.soundMuted !== 'boolean') merged.soundMuted = false
    if (typeof merged.sfxVolume !== 'number' || !Number.isFinite(merged.sfxVolume)) merged.sfxVolume = 0.45
    if (typeof merged.ttsAutoRead !== 'boolean') merged.ttsAutoRead = false
    if (!['sovits', 'edge', 'browser', 'custom'].includes(merged.ttsMode ?? '')) {
      merged.ttsMode = 'sovits'
    }
    if ((merged.ttsModeVersion ?? 0) < 2) {
      if (!parsed.ttsMode || parsed.ttsMode === 'edge') merged.ttsMode = 'sovits'
      if (!merged.ttsEndpoint) merged.ttsEndpoint = 'http://127.0.0.1:9880/tts'
      if (!merged.sovitsVoicesDir) merged.sovitsVoicesDir = 'F:\\GPT-SoVITS\\voices'
      merged.ttsModeVersion = 2
    }
    return merged
  } catch {
    return { ...DEFAULT_SETTINGS }
  }
}

export function saveSettings(settings: AppSettings): SafeWriteResult {
  return safeSetItem(SETTINGS_KEY, JSON.stringify(settings))
}

// ─── 游戏主存档 ────────────────────────────────────────────────────────────────

const GAME_KEY = 'game_save'

export function getGameSave(): GameSave | null {
  if (typeof window === 'undefined') return null
  try {
    const raw = localStorage.getItem(GAME_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw)
    // 校验是否为合法的游戏存档对象
    if (!parsed || typeof parsed !== 'object' || !parsed.player || !Array.isArray(parsed.girls)) {
      // 清除无效数据，防止反复报错
      localStorage.removeItem(GAME_KEY)
      return null
    }
    return parsed as GameSave
  } catch {
    // JSON 解析失败，清除脏数据
    try { localStorage.removeItem(GAME_KEY) } catch { /* ignore */ }
    return null
  }
}

export function saveGameSave(save: GameSave): SafeWriteResult {
  return safeSetItem(GAME_KEY, JSON.stringify(save))
}

export function clearGameSave(): void {
  if (typeof window === 'undefined') return
  try { localStorage.removeItem(GAME_KEY) } catch { /* ignore */ }
}

// ─── 存档槽（最多 3 个，带名称和时间戳） ─────────────────────────────────────

const SAVE_SLOTS_KEY = 'game_save_slots'
const MAX_SLOTS = 3

export interface SaveSlot {
  id: number
  name: string
  savedAt: string
  preview: {
    day: number
    playerName: string
    girlCount: number
    gold: number
  }
  data: GameSave
}

export function getSaveSlots(): SaveSlot[] {
  if (typeof window === 'undefined') return []
  try {
    const raw = localStorage.getItem(SAVE_SLOTS_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed as SaveSlot[]
  } catch {
    return []
  }
}

export function writeSaveSlot(slotId: number, save: GameSave, name?: string): SaveSlot {
  const slots = getSaveSlots().filter((s) => s.id !== slotId)
  const slot: SaveSlot = {
    id: slotId,
    name: name ?? `存档 ${slotId}`,
    savedAt: new Date().toISOString(),
    preview: {
      day: save.currentDay,
      playerName: save.player.name,
      girlCount: save.girls.length,
      gold: save.player.gold,
    },
    data: save,
  }
  const updated = [...slots, slot].sort((a, b) => a.id - b.id).slice(0, MAX_SLOTS)
  safeSetItem(SAVE_SLOTS_KEY, JSON.stringify(updated))
  return slot
}

export function deleteSaveSlot(slotId: number): void {
  if (typeof window === 'undefined') return
  const updated = getSaveSlots().filter((s) => s.id !== slotId)
  safeSetItem(SAVE_SLOTS_KEY, JSON.stringify(updated))
}

// ─── 导出存档为 JSON 文件 ──────────────────────────────────────────────────────

export function exportSaveToFile(save: GameSave): void {
  const json = JSON.stringify(save, null, 2)
  const blob = new Blob([json], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  const date = new Date().toISOString().slice(0, 10)
  a.href = url
  a.download = `monmusu_save_${date}.json`
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  URL.revokeObjectURL(url)
}

// ─── 从文件导入存档 ────────────────────────────────────────────────────────────

export function importSaveFromFile(): Promise<GameSave> {
  return new Promise((resolve, reject) => {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = '.json,application/json'
    input.onchange = () => {
      const file = input.files?.[0]
      if (!file) return reject(new Error('未选择文件'))
      const reader = new FileReader()
      reader.onload = (e) => {
        try {
          const data = JSON.parse(e.target?.result as string) as GameSave
          if (!data.player || !data.girls) throw new Error('存档格式无效')
          resolve(data)
        } catch (err) {
          reject(err)
        }
      }
      reader.onerror = () => reject(new Error('文件读取失败'))
      reader.readAsText(file)
    }
    document.body.appendChild(input)
    input.click()
    document.body.removeChild(input)
  })
}

// ─── 已保存的客人 ─────────────────────────────────────────────────────────────

const SAVED_GUESTS_KEY = 'saved_guests'

export function getSavedGuests(): Guest[] {
  if (typeof window === 'undefined') return []
  try {
    const raw = localStorage.getItem(SAVED_GUESTS_KEY)
    if (!raw) return []
    return JSON.parse(raw) as Guest[]
  } catch {
    return []
  }
}

export function saveGuest(guest: Guest): void {
  if (typeof window === 'undefined') return
  const existing = getSavedGuests()
  const updated = [guest, ...existing.filter((g) => g.id !== guest.id)].slice(0, 20)
  safeSetItem(SAVED_GUESTS_KEY, JSON.stringify(updated))
}

export function deleteSavedGuest(id: string): void {
  if (typeof window === 'undefined') return
  const updated = getSavedGuests().filter((g) => g.id !== id)
  safeSetItem(SAVED_GUESTS_KEY, JSON.stringify(updated))
}

// ─── 主界面开场白缓存 ─────────────────────────────────────────────────────────

const OPENING_CACHE_KEY = 'hub_opening_cache'

interface OpeningCache {
  day: number
  text: string
}

export function getOpeningCache(): OpeningCache | null {
  if (typeof window === 'undefined') return null
  try {
    const raw = localStorage.getItem(OPENING_CACHE_KEY)
    if (!raw) return null
    return JSON.parse(raw) as OpeningCache
  } catch {
    return null
  }
}

export function saveOpeningCache(day: number, text: string): void {
  safeSetItem(OPENING_CACHE_KEY, JSON.stringify({ day, text }))
}

export function clearOpeningCache(): void {
  if (typeof window === 'undefined') return
  try { localStorage.removeItem(OPENING_CACHE_KEY) } catch { /* ignore */ }
}

// ─── 客人偏好 ─────────────────────────────────────────────────────────────────

const GUEST_PREF_KEY = 'guest_preference'

export function getGuestPreference(): string {
  if (typeof window === 'undefined') return ''
  return localStorage.getItem(GUEST_PREF_KEY) ?? ''
}

export function saveGuestPreference(pref: string): void {
  safeSetItem(GUEST_PREF_KEY, pref)
}
