// 魔物娘角色声线智能映射 + 五档兴奋度->三档参考音选择 + 多后端台词朗读调度（本地 GPT-SoVITS 2000h ASMR -> 在线女声 -> 浏览器本地无缝降级）
import type { AppSettings, MonstGirl } from '@/lib/types'
import type { SpeechBand } from '@/lib/arousal'
import { getSettings } from '@/lib/storage'

export type VoicePersona = 'ara_onee' | 'sleepy_soft' | 'playful_genki' | 'shy_whisper' | 'cool_knight'
export type VoiceEmotionStage = 'pure' | 'shaken' | 'climax'

export interface VoiceProfile {
  persona: VoicePersona
  slug?: string
  label: string
  rate: number
  pitch: number
  voiceId: string
}

const VOICE_PROFILES: Record<VoicePersona, VoiceProfile> = {
  ara_onee: { persona: 'ara_onee', label: '温柔御姐', rate: 0.94, pitch: 0.96, voiceId: 'nova' },
  sleepy_soft: { persona: 'sleepy_soft', label: '慵懒低柔', rate: 0.86, pitch: 0.9, voiceId: 'shimmer' },
  playful_genki: { persona: 'playful_genki', label: '俏皮元气', rate: 1.04, pitch: 1.14, voiceId: 'alloy' },
  shy_whisper: { persona: 'shy_whisper', label: '轻细弱气', rate: 0.92, pitch: 1.08, voiceId: 'shimmer' },
  cool_knight: { persona: 'cool_knight', label: '凛然端庄', rate: 0.97, pitch: 0.95, voiceId: 'nova' },
}

/** 12 位预设魔物娘及常见同源角色声线映射（优先命中 F:\GPT-SoVITS\voices 专属声优包，未单独打包的角色自动落入对应声优母包） */
const CHARACTER_VOICE_META: Record<string, { persona: VoicePersona; slug: string }> = {
  千雪: { persona: 'ara_onee', slug: 'kashino' },
  桑山千雪: { persona: 'ara_onee', slug: 'kashino' },
  娜露梅亚: { persona: 'ara_onee', slug: 'ara_onee' },
  露埃拉: { persona: 'cool_knight', slug: 'belfast' },
  文香: { persona: 'shy_whisper', slug: 'shy_whisper' },
  鹭泽文香: { persona: 'shy_whisper', slug: 'shy_whisper' },
  志希: { persona: 'playful_genki', slug: 'new-jersey' },
  一之濑志希: { persona: 'playful_genki', slug: 'new-jersey' },
  柴郡: { persona: 'playful_genki', slug: 'cheshire' },
  爱宕: { persona: 'ara_onee', slug: 'atago' },
  赤城: { persona: 'ara_onee', slug: 'akagi' },
  大凤: { persona: 'playful_genki', slug: 'taihou' },
  金狮: { persona: 'ara_onee', slug: 'illustrious' },
  筑摩: { persona: 'ara_onee', slug: 'amagi' },
  今泉影狼: { persona: 'cool_knight', slug: 'noshiro' },
  信浓: { persona: 'sleepy_soft', slug: 'shinano' },
  樫野: { persona: 'shy_whisper', slug: 'kashino' },
  贝尔法斯特: { persona: 'cool_knight', slug: 'belfast' },
  高雄: { persona: 'cool_knight', slug: 'takao' },
  能代: { persona: 'cool_knight', slug: 'noshiro' },
  新泽西: { persona: 'playful_genki', slug: 'new-jersey' },
}

/** 为市场随机生成或自建魔物娘根据性格+种族自动推断最贴合的声线母包 */
export function inferPersonaFromGirl(girl?: Pick<MonstGirl, 'personality' | 'race' | 'speechStyle'>): VoicePersona {
  if (!girl) return 'ara_onee'
  const text = `${girl.personality ?? ''} ${girl.speechStyle ?? ''} ${girl.race ?? ''}`
  if (/害羞|内向|胆小|弱气|怯生生|小声|文静|纯情/.test(text)) return 'shy_whisper'
  if (/慵懒|困倦|迷糊|催眠|睡|微醺|慢吞吞/.test(text)) return 'sleepy_soft'
  if (/高傲|冷淡|凛然|端庄|女王|骑士|严肃|嘴硬|倔强|龙娘|狼娘/.test(text)) return 'cool_knight'
  if (/俏皮|元气|活泼|小恶魔|撒娇|粘人|猫娘|兔娘|哈比/.test(text)) return 'playful_genki'
  return 'ara_onee'
}

export function voiceProfileFor(characterName?: string, girl?: Pick<MonstGirl, 'name' | 'personality' | 'race' | 'speechStyle'>): VoiceProfile {
  const key = (characterName || girl?.name || '').trim()
  const meta = key ? CHARACTER_VOICE_META[key] : undefined
  if (meta) {
    return { ...VOICE_PROFILES[meta.persona], slug: meta.slug }
  }
  const inferred = inferPersonaFromGirl(girl)
  return VOICE_PROFILES[inferred]
}

/** 按当前说话档位（从容/动摇/慌乱/临界/高潮）或淫乱/快感值映射参考音三档：矜持 / 羞耻喘息 / 哭腔绝顶 */
export function emotionStageForBand(band?: SpeechBand, fallbackPleasure = 0): VoiceEmotionStage {
  if (band === '高潮' || band === '临界') return 'climax'
  if (band === '慌乱' || band === '动摇') return 'shaken'
  if (band === '从容') return 'pure'
  if (fallbackPleasure >= 80) return 'climax'
  if (fallbackPleasure >= 40) return 'shaken'
  return 'pure'
}

/** 多魔物娘同场时，根据台词所在自然段的上下文名字自动识别说话人（缺省取主位魔物娘） */
export function pickSpeakerGirl<T extends Pick<MonstGirl, 'id' | 'name'>>(
  girls: T[] | undefined,
  paragraphText: string,
  quoteIndexInParagraph = 0,
): T | undefined {
  if (!girls || girls.length === 0) return undefined
  if (girls.length === 1) return girls[0]
  const before = paragraphText.slice(0, Math.max(0, quoteIndexInParagraph))
  // 优先匹配台词前离引号最近出现的魔物娘名字
  let best: { girl: T; pos: number } | null = null
  for (const g of girls) {
    if (!g.name) continue
    const pos = before.lastIndexOf(g.name)
    if (pos >= 0 && (!best || pos > best.pos)) {
      best = { girl: g, pos }
    }
  }
  if (best) return best.girl
  // 再看整段是否提及某位魔物娘
  for (const g of girls) {
    if (g.name && paragraphText.includes(g.name)) return g
  }
  return girls[0]
}

/** 清理引号与符号，保留自然停顿，避免语音引擎念出“红心”等符号名。 */
export function cleanDialogueForSpeech(raw: string): string {
  return raw
    .replace(/^[「『“"']+|[」』”"']+$/g, '')
    .replace(/[❤♥♡✦★☆♪♫]+/g, '，')
    .replace(/——+/g, '，')
    .replace(/(?:…|\.{2,})+/g, '，')
    .replace(/～+/g, '')
    .replace(/，{2,}/g, '，')
    .replace(/，([。！？!?])/g, '$1')
    .replace(/^，+|，+$/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

export function extractFirstDialogue(markdownText: string): string | null {
  const m = markdownText.match(/「([^」]{2,140})」|『([^』]{2,140})』|“([^”]{2,140})”/)
  if (!m) return null
  return m[0]
}

let sharedAudio: HTMLAudioElement | null = null
let audioUnlocked = false
let activeObjectUrl: string | null = null
let activeAbort: AbortController | null = null
let activeKey: string | null = null
let activeCleanup: (() => void) | null = null
let activeSeq = 0

// 10ms 极短静音 WAV，用于在点击事件同步栈内解锁 Audio 实例，防止长耗时推理（>5s）后浏览器拦截 play()
const SILENT_UNLOCK_WAV =
  'data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA'

function releaseObjectUrl(): void {
  if (activeObjectUrl) {
    try {
      URL.revokeObjectURL(activeObjectUrl)
    } catch {}
    activeObjectUrl = null
  }
}

export function stopActiveSpeech(): void {
  activeSeq += 1
  if (activeAbort) {
    activeAbort.abort()
    activeAbort = null
  }
  if (sharedAudio) {
    try {
      // 必须先摘除事件回调再清空音源，否则置空 src 会异步触发旧 audio.onerror 导致误调浏览器棒读女声！
      sharedAudio.onended = null
      sharedAudio.onerror = null
      sharedAudio.pause()
      sharedAudio.removeAttribute('src')
    } catch {}
  }
  releaseObjectUrl()
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    try {
      window.speechSynthesis.cancel()
    } catch {}
  }
  if (activeCleanup) {
    const fn = activeCleanup
    activeCleanup = null
    fn()
  }
  activeKey = null
}

function speakWithBrowserSynthesis(text: string, profile: VoiceProfile, onDone: () => void): boolean {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return false
  try {
    const synth = window.speechSynthesis
    synth.cancel()
    const utter = new SpeechSynthesisUtterance(text)
    utter.lang = 'zh-CN'
    utter.rate = profile.rate
    utter.pitch = profile.pitch
    const voices = synth.getVoices()
    const zhFemale =
      voices.find((v) => /zh[-_]?CN/i.test(v.lang) && /Xiaoxiao|Xiaoyi|Yunxi|Huihui|Yaoyao|Tingting|Meijia|Female/i.test(v.name)) ||
      voices.find((v) => /zh/i.test(v.lang))
    if (zhFemale) utter.voice = zhFemale
    utter.onend = onDone
    utter.onerror = onDone
    synth.speak(utter)
    return true
  } catch {
    return false
  }
}

export interface SpeakOptions {
  characterName?: string
  girl?: Pick<MonstGirl, 'name' | 'personality' | 'race' | 'speechStyle'>
  band?: SpeechBand
  pleasure?: number
  settings?: AppSettings
  onStateChange?: (playing: boolean) => void
}

export async function speakDialogueLine(rawQuote: string, opts: SpeakOptions = {}): Promise<void> {
  const cleaned = cleanDialogueForSpeech(rawQuote)
  if (!cleaned) return
  const speakerName = opts.characterName ?? opts.girl?.name ?? ''
  const key = `${speakerName}:${cleaned}`
  if (activeKey === key) {
    stopActiveSpeech()
    return
  }
  stopActiveSpeech()
  const mySeq = ++activeSeq
  const settings = opts.settings ?? getSettings()
  const profile = voiceProfileFor(speakerName, opts.girl)
  const stage = emotionStageForBand(opts.band, opts.pleasure ?? 0)
  const mode = settings.ttsMode ?? 'sovits'
  activeKey = key
  opts.onStateChange?.(true)

  let finished = false
  const isStale = () => finished || mySeq !== activeSeq
  const done = () => {
    if (finished) return
    finished = true
    if (mySeq === activeSeq) {
      if (sharedAudio) {
        sharedAudio.onended = null
        sharedAudio.onerror = null
      }
      releaseObjectUrl()
      activeKey = null
      activeCleanup = null
    }
    opts.onStateChange?.(false)
  }
  activeCleanup = () => {
    finished = true
    opts.onStateChange?.(false)
  }

  if (mode === 'browser') {
    if (!speakWithBrowserSynthesis(cleaned, profile, done)) done()
    return
  }

  // 首次点击同步调用栈中预先创建并静音解锁单例 Audio，防止推理超过 5 秒后被浏览器自动播放策略拦截回退棒读
  if (typeof window !== 'undefined' && typeof Audio !== 'undefined') {
    if (!sharedAudio) sharedAudio = new Audio()
    if (!audioUnlocked) {
      audioUnlocked = true
      try {
        sharedAudio.src = SILENT_UNLOCK_WAV
        const unlockPromise = sharedAudio.play()
        if (unlockPromise) {
          unlockPromise
            .then(() => {
              if (mySeq === activeSeq && sharedAudio?.src === SILENT_UNLOCK_WAV) sharedAudio.pause()
            })
            .catch(() => {})
        }
      } catch {}
    }
  }

  const controller = new AbortController()
  activeAbort = controller
  try {
    const res = await fetch('/api/tts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({
        text: cleaned,
        mode,
        characterName: speakerName || undefined,
        speechStyle: opts.girl?.speechStyle || undefined,
        personality: opts.girl?.personality || undefined,
        slug: profile.slug,
        persona: profile.persona,
        stage,
        rate: profile.rate,
        pitch: profile.pitch,
        voice: settings.ttsVoice?.trim() || profile.voiceId,
        customVoice: settings.ttsVoice?.trim() || '',
        endpoint: settings.ttsEndpoint?.trim() || '',
        apiKey: settings.ttsApiKey?.trim() || '',
        grokApiKey: settings.grokApiKey?.trim() || '',
        voicesDir: settings.sovitsVoicesDir?.trim() || '',
      }),
    })
    if (isStale() || controller.signal.aborted) return
    const contentType = res.headers.get('content-type') || ''
    if (res.ok && contentType.startsWith('audio/')) {
      const blob = await res.blob()
      if (isStale() || controller.signal.aborted) return
      releaseObjectUrl()
      const url = URL.createObjectURL(blob)
      activeObjectUrl = url
      const audio = sharedAudio ?? new Audio()
      sharedAudio = audio
      audio.onended = () => {
        if (isStale()) return
        done()
      }
      audio.onerror = () => {
        if (isStale()) return
        if (!speakWithBrowserSynthesis(cleaned, profile, done)) done()
      }
      audio.src = url
      await audio.play()
      return
    }
  } catch {
    if (isStale() || controller.signal.aborted) return
  }

  if (isStale()) return
  if (!speakWithBrowserSynthesis(cleaned, profile, done)) {
    done()
  }
}
