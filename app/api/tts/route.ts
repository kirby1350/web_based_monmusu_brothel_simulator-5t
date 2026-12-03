import fs from 'node:fs'
import path from 'node:path'
import { NextRequest, NextResponse } from 'next/server'

const DEFAULT_SOVITS_ENDPOINT = 'http://127.0.0.1:9880/tts'
const DEFAULT_VOICES_DIR = 'F:\\GPT-SoVITS\\voices'
const GROK_ENDPOINT = 'https://api.x.ai/v1/chat/completions'
const GROK_TRANSLATE_MODEL = 'grok-4.3'

interface ResolvedRefAudio {
  wavPath: string
  promptText: string
  promptLang: 'zh' | 'ja' | 'en'
  source: string
}

// 内存级台词日译缓存（同一句重复点击 0 延迟、0 Token 消耗）
const JA_TRANSLATION_CACHE = new Map<string, { ja: string; via: 'grok' | 'gtx' }>()
const MAX_JA_CACHE = 400

const CHARACTER_JA_QUIRKS: Record<string, string> = {
  千雪: '一人称「私」、相手を「館主様」または「お客さま」と呼び、柔らかく上品で母性のあるお姉さん口調（〜ね、〜なの、ふふっ）',
  桑山千雪: '一人称「私」、柔らかく上品なお姉さん口調（〜ね、〜なの）',
  娜露梅亚: '一人称「お姉ちゃん」、面倒見がよく甘やかす優しいお姉さん口調（〜よ、〜ね）',
  露埃拉: '一人称「私」、気高く凛とした竜姫・お嬢様口調だが快感に弱い（〜わ、〜よ、くっ…）',
  文香: '一人称「私」、小声で内気な文学少女口調（あ、あの…、〜です…）',
  鹭泽文香: '一人称「私」、小声で内気な文学少女口調（あ、あの…、〜です…）',
  志希: '一人称「あたし」、気まぐれで蠱惑的な小悪魔口調（〜だよぉ、ふふっ、にゃは〜）',
  一之濑志希: '一人称「あたし」、気まぐれで蠱惑的な小悪魔口調（〜だよぉ、ふふっ）',
  柴郡: '一人称「チェシャー」、相手を「ダンナさま」と呼び、甘えん坊な猫系口調（〜にゃ、〜だにゃ）',
  爱宕: '一人称「お姉さん」、相手を「あなた」または「お客さま」と呼び、包容力と色気のある甘いお姉さん口調（〜わよ、〜ね、〜かしら）',
  赤城: '一人称「赤城」または「私」、独占欲と妖艶さの混じるお姉さん口調（〜ですわ、〜ますわね）',
  大凤: '一人称「大鳳」、甘えきった献身的で色っぽい口調（〜ですわ、〜ますのよ）',
  金狮: '一人称「私」、優雅で余裕のある包容力たっぷりなお姉さん口調（〜わ、〜かしら、ふふ）',
  筑摩: '一人称「私」、からかうような色気と余裕のあるお姉さん口調（〜わね、〜かしら）',
  今泉影狼: '一人称「私」、真面目で少し古風だが照れ屋な狼娘口調（〜わ、〜じゃない…！）',
}

const PERSONA_JA_QUIRKS: Record<string, string> = {
  ara_onee: '包容力と色気のある優しいお姉さん口調（一人称「お姉さん」または「私」、〜わ、〜よ）',
  sleepy_soft: '眠たげで柔らかく甘い吐息混じりの口調（〜ね…、〜わ…）',
  playful_genki: '甘えん坊で小悪魔な明るい少女口調（〜だよ、〜もん！）',
  shy_whisper: '気弱で恥ずかしがり屋な小声の丁寧口調（あ、あの…、〜ですぅ…）',
  cool_knight: '凛として誇り高いが快感に耐える気高い少女口調（くっ…、〜だ、〜わ…！）',
}

function detectLang(text: string): 'zh' | 'ja' | 'en' {
  if (/[\u3040-\u30ff]/.test(text)) return 'ja'
  if (/[\u4e00-\u9fff]/.test(text)) return 'zh'
  return 'en'
}

function sanitizeJapaneseForSovits(raw: string): string {
  const base = raw
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .replace(/^[「『"']+|[」』"']+$/g, '')
    .replace(/\*[^*]*\*/g, '')
    .replace(/（[^）]*）|\([^)]*\)/g, '')
    .replace(/[❤♥♡✦★☆♪♫〜~]+/g, '、')
    .replace(/…+/g, '、')
    .replace(/([\u3040-\u30ff\u4e00-\u9fff])\s+([\u3040-\u30ff\u4e00-\u9fff])/g, '$1、$2')
    .replace(/、{2,}/g, '、')
    .replace(/^[、。\s]+|[、\s]+$/g, '')
    .replace(/、([。！？!?])/g, '$1')
    .trim()
  return base && !/[。！？!?]$/.test(base) ? `${base}。` : base
}

/** 免 Key 极速兜底：先将中文娇喘拟声映射为地道日文假名，再调用极速在线日译与口吻微调 */
async function translateFallbackGtx(text: string, stage: 'pure' | 'shaken' | 'climax'): Promise<string> {
  const prepped = text
    .replace(/齁+[哦噢啊噫咿]+/g, 'お゛っ、あぁっ、')
    .replace(/咿+啊+/g, 'ひゃあっ、')
    .replace(/嗯+啊+/g, 'んあっ、')
    .replace(/哈+啊+/g, 'はぁっ、')
    .replace(/唔+嗯+|呜+嗯+/g, 'んぅっ、')
    .replace(/^呜[，、…\s]*/g, 'んっ、')
    .replace(/馆主大人|主人大人/g, 'ご主人様')
    .replace(/客人大人/g, 'お客さま')

  try {
    const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=zh-CN&tl=ja&dt=t&q=${encodeURIComponent(prepped)}`
    const res = await fetch(url, {
      headers: { 'User-Agent': 'Mozilla/5.0' },
      signal: AbortSignal.timeout(3500),
    })
    if (res.ok) {
      const data = await res.json()
      const joined = Array.isArray(data?.[0])
        ? data[0].map((seg: unknown[]) => (typeof seg?.[0] === 'string' ? seg[0] : '')).join('')
        : ''
      let out = sanitizeJapaneseForSovits(joined)
        .replace(/館長様|館主様/g, 'ご主人様')
        .replace(/^うわー/g, 'んっ')
      if (out) {
        if (stage === 'climax' && !/^(?:ん|あ|はぁ|ひゃ|や)/.test(out)) out = `あっ、はぁっ、${out}`
        else if (stage === 'shaken' && !/^(?:ん|あ|はぁ)/.test(out)) out = `んっ、${out}`
        return out
      }
    }
  } catch {}
  return prepped
}

/** 将中文台词转换为适合 2000h DLsite ASMR 模型朗读的地道角色口癖日语 */
async function translateChineseToJapaneseAsmrs(opts: {
  text: string
  characterName?: string
  speechStyle?: string
  personality?: string
  persona: string
  stage: 'pure' | 'shaken' | 'climax'
  grokKey: string
}): Promise<{ ja: string; via: 'grok' | 'gtx' }> {
  const { text, characterName, speechStyle, personality, persona, stage, grokKey } = opts
  if (detectLang(text) === 'ja') return { ja: sanitizeJapaneseForSovits(text), via: 'grok' }

  const cacheKey = `${characterName || persona}|${stage}|${text}`
  const hit = JA_TRANSLATION_CACHE.get(cacheKey)
  if (hit) return hit

  const presetQuirk = characterName ? CHARACTER_JA_QUIRKS[characterName.trim()] : undefined
  const customHint = !presetQuirk && (speechStyle || personality)
    ? `（参考キャラ設定：${[personality, speechStyle?.replace(/\s+/g, ' ')].filter(Boolean).join(' / ').slice(0, 110)}）`
    : ''
  const quirk = `${presetQuirk || PERSONA_JA_QUIRKS[persona] || PERSONA_JA_QUIRKS.ara_onee}${customHint}`

  const stageHint =
    stage === 'climax'
      ? '現在は快感80以上の絶頂寸前〜絶頂状態。DLsiteのR18同人音声のように、短い甘い吐息・喘ぎ（「んっ、」「あっ、」「はぁっ、」「んぁっ、」）を1〜2箇所だけ自然に織り交ぜ、色気たっぷりに崩れた話し言葉にしてください。'
      : stage === 'shaken'
        ? '現在は快感で息が乱れ動揺している状態。文頭や合間に短い吐息（「んっ、」「はぁっ、」「やっ、」）を1〜2箇所だけ自然に入れてください。'
        : '現在はまだ理性を保っている状態。喘ぎは入れず、キャラクターらしい自然な話し言葉にしてください。'

  if (grokKey) {
    try {
      const resp = await fetch(GROK_ENDPOINT, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${grokKey}`,
        },
        body: JSON.stringify({
          model: GROK_TRANSLATE_MODEL,
          reasoning_effort: 'none',
          temperature: 0.3,
          max_tokens: 140,
          stream: false,
          messages: [
            {
              role: 'system',
              content:
                'あなたは日本の商業R18音声作品（DLsite ASMR・エロゲ）の台本翻訳者です。入力された中国語のセリフを、声優がそのまま読み上げる自然な日本語の話し言葉1行に翻訳してください。\n' +
                `【キャラ口調】${quirk}\n` +
                `【感情・快感段階】${stageHint}\n` +
                '【厳守事項】翻訳後の日本語セリフ1行のみを出力すること。「…」やスペースを連発せず、読点「、」と句点「。」で自然に区切ること。カギ括弧「」、ハート記号、ト書き、ふりがな括弧、解説は一切出力しないこと。',
            },
            {
              role: 'user',
              content: text,
            },
          ],
        }),
        signal: AbortSignal.timeout(8500),
      })
      if (resp.ok) {
        const json = await resp.json()
        const rawJa = json?.choices?.[0]?.message?.content
        if (typeof rawJa === 'string') {
          const cleanedJa = sanitizeJapaneseForSovits(rawJa)
          if (cleanedJa && /[\u3040-\u30ff]/.test(cleanedJa)) {
            const entry = { ja: cleanedJa, via: 'grok' as const }
            if (JA_TRANSLATION_CACHE.size >= MAX_JA_CACHE) {
              const oldest = JA_TRANSLATION_CACHE.keys().next().value
              if (oldest) JA_TRANSLATION_CACHE.delete(oldest)
            }
            JA_TRANSLATION_CACHE.set(cacheKey, entry)
            return entry
          }
        }
      }
    } catch {}
  }

  const gtxJa = await translateFallbackGtx(text, stage)
  const fallbackEntry = { ja: gtxJa, via: 'gtx' as const }
  if (JA_TRANSLATION_CACHE.size >= MAX_JA_CACHE) {
    const oldest = JA_TRANSLATION_CACHE.keys().next().value
    if (oldest) JA_TRANSLATION_CACHE.delete(oldest)
  }
  JA_TRANSLATION_CACHE.set(cacheKey, fallbackEntry)
  return fallbackEntry
}

/** 按优先级查找参考音频：<slug>/<stage>.wav -> <slug>/pure.wav -> <persona>/<stage>.wav -> <persona>/pure.wav -> default/<stage>.wav -> default/pure.wav */
function resolveSovitsReference(
  voicesDir: string,
  slug: string | undefined,
  persona: string,
  stage: 'pure' | 'shaken' | 'climax',
): ResolvedRefAudio | null {
  if (!voicesDir || !fs.existsSync(voicesDir)) return null
  const folders = [...(slug ? [slug] : []), persona, 'default']
  const stageFallbacks: ('pure' | 'shaken' | 'climax')[] =
    stage === 'climax' ? ['climax', 'shaken', 'pure'] : stage === 'shaken' ? ['shaken', 'pure'] : ['pure']

  for (const folder of folders) {
    const dir = path.join(voicesDir, folder)
    if (!fs.existsSync(dir)) continue
    let manifest: Record<string, { text?: string; lang?: 'zh' | 'ja' | 'en'; file?: string }> = {}
    const manifestPath = path.join(dir, 'manifest.json')
    if (fs.existsSync(manifestPath)) {
      try {
        manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'))
      } catch {}
    }
    for (const st of stageFallbacks) {
      const customFile = manifest[st]?.file ? path.join(dir, manifest[st].file!) : null
      const candidates = [
        ...(customFile ? [customFile] : []),
        path.join(dir, `${st}.wav`),
        path.join(dir, `${st}.mp3`),
        path.join(dir, `${st}.ogg`),
      ]
      const wavPath = candidates.find((p) => fs.existsSync(p))
      if (!wavPath) continue
      const txtPath = wavPath.replace(/\.[^.]+$/, '.txt')
      const promptText = (
        manifest[st]?.text ||
        (fs.existsSync(txtPath) ? fs.readFileSync(txtPath, 'utf8').trim() : '')
      ).trim()
      const promptLang = manifest[st]?.lang || (promptText ? detectLang(promptText) : 'ja')
      return { wavPath, promptText, promptLang, source: `${folder}/${st}` }
    }
  }
  return null
}

/** GET /api/tts：检测本地 GPT-SoVITS 服务在线状态、已放入的声线包与环境 Grok Key 状态 */
export async function GET(req: NextRequest) {
  const endpoint = (req.nextUrl.searchParams.get('endpoint') || process.env.SOVITS_API_ENDPOINT || DEFAULT_SOVITS_ENDPOINT).trim()
  const voicesDir = (req.nextUrl.searchParams.get('voicesDir') || process.env.SOVITS_VOICES_DIR || DEFAULT_VOICES_DIR).trim()
  let packs: string[] = []
  if (fs.existsSync(voicesDir)) {
    try {
      packs = fs
        .readdirSync(voicesDir, { withFileTypes: true })
        .filter((d) => d.isDirectory() && fs.readdirSync(path.join(voicesDir, d.name)).some((f) => /\.(?:wav|mp3|ogg)$/i.test(f)))
        .map((d) => d.name)
    } catch {}
  }
  const baseOrigin = endpoint.replace(/\/tts\/?$/i, '')
  let online = false
  try {
    const probe = await fetch(`${baseOrigin}/docs`, { signal: AbortSignal.timeout(1500) })
    online = probe.ok
  } catch {}
  const hasEnvGrokKey = Boolean(process.env.GROK_API_KEY?.trim())
  return NextResponse.json({ online, endpoint, voicesDir, packs, hasEnvGrokKey })
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json()
    const text = typeof body?.text === 'string' ? body.text.trim().slice(0, 320) : ''
    if (!text) return NextResponse.json({ error: '缺少台词文本' }, { status: 400 })

    const mode: string = body?.mode || 'sovits'
    const voice: string = body?.voice || 'nova'
    const characterName: string | undefined = typeof body?.characterName === 'string' ? body.characterName : undefined
    const speechStyle: string | undefined = typeof body?.speechStyle === 'string' ? body.speechStyle : undefined
    const personality: string | undefined = typeof body?.personality === 'string' ? body.personality : undefined
    const slug: string | undefined = typeof body?.slug === 'string' ? body.slug : undefined
    const persona: string = typeof body?.persona === 'string' ? body.persona : 'ara_onee'
    const stage: 'pure' | 'shaken' | 'climax' =
      body?.stage === 'climax' || body?.stage === 'shaken' ? body.stage : 'pure'
    const rate: number = typeof body?.rate === 'number' ? body.rate : 1.0
    const grokKey: string = (typeof body?.grokApiKey === 'string' && body.grokApiKey.trim()) || (process.env.GROK_API_KEY || '').trim()

    // 1) 本地 GPT-SoVITS（2000h DLsite ASMR 同人音声模型 + 日服三档声优参考音）：自动将中文台词译为角色口癖日语后合成
    if (mode === 'sovits') {
      const sovitsEndpoint = (body?.endpoint || process.env.SOVITS_API_ENDPOINT || DEFAULT_SOVITS_ENDPOINT).trim() || DEFAULT_SOVITS_ENDPOINT
      const voicesDir = (body?.voicesDir || process.env.SOVITS_VOICES_DIR || DEFAULT_VOICES_DIR).trim() || DEFAULT_VOICES_DIR
      const ref = resolveSovitsReference(voicesDir, slug, persona, stage)
      if (ref) {
        let synthText = text
        let synthLang: 'ja' | 'zh' | 'all_zh' = /[a-zA-Z]/.test(text) ? 'zh' : 'all_zh'
        let transVia = 'direct'

        if (ref.promptLang === 'ja') {
          const translated = await translateChineseToJapaneseAsmrs({
            text,
            characterName,
            speechStyle,
            personality,
            persona,
            stage,
            grokKey,
          })
          synthText = translated.ja
          synthLang = 'ja'
          transVia = translated.via
        }

        const temp = stage === 'climax' ? 0.88 : stage === 'shaken' ? 0.84 : 0.78
        const sovitsPayload: Record<string, unknown> = {
          text: synthText,
          text_lang: synthLang,
          ref_audio_path: ref.wavPath,
          prompt_text: ref.promptText,
          prompt_lang: ref.promptLang,
          speed_factor: rate,
          temperature: temp,
          top_k: 8,
          top_p: 0.9,
          repetition_penalty: 1.35,
          text_split_method: 'cut1',
          media_type: 'wav',
          streaming_mode: false,
        }
        const upstream = await fetch(sovitsEndpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(sovitsPayload),
          signal: AbortSignal.timeout(45_000),
        }).catch(() => null)

        if (upstream && upstream.ok && (upstream.headers.get('content-type') || '').includes('audio')) {
          const buf = await upstream.arrayBuffer()
          if (buf.byteLength > 256) {
            return new NextResponse(buf, {
              status: 200,
              headers: {
                'Content-Type': upstream.headers.get('content-type') || 'audio/wav',
                'X-Sovits-Voice': ref.source,
                'X-Sovits-Trans': transVia,
                'X-Sovits-Ja': encodeURIComponent(synthText),
              },
            })
          }
        }
      }
      // 若本地 GPT-SoVITS 尚未启动或未放参考音，自动平滑回退到免配置在线女声 -> 浏览器女声
    }

    // 2) 自定义外部 TTS API（原生适配 Fish Audio S2 / SiliconFlow CosyVoice2 / OpenAI /v1/audio/speech）
    const customEndpoint: string = (body?.endpoint || process.env.TTS_API_ENDPOINT || '').trim()
    const customKey: string = (body?.apiKey || process.env.TTS_API_KEY || '').trim()
    if (mode === 'custom' && customEndpoint) {
      const isFish = /fish\.audio/i.test(customEndpoint)
      const isSilicon = /siliconflow\.(?:cn|com)/i.test(customEndpoint)
      const headers: Record<string, string> = { 'Content-Type': 'application/json' }
      if (customKey) headers.Authorization = `Bearer ${customKey}`

      const fishPrefix = stage === 'climax' ? '[gasping] [panting] ' : stage === 'shaken' ? '[sigh] [whisper] ' : ''
      const siliconPresetMap: Record<string, string> = {
        ara_onee: 'claire',
        sleepy_soft: 'anna',
        playful_genki: 'bella',
        shy_whisper: 'diana',
        cool_knight: 'claire',
      }
      const rawCustomVoice = typeof body?.customVoice === 'string' ? body.customVoice.trim() : ''
      const sfModel = rawCustomVoice.includes('/') && rawCustomVoice.includes(':')
        ? rawCustomVoice.split(':')[0]
        : 'FunAudioLLM/CosyVoice2-0.5B'
      const sfVoice = rawCustomVoice
        ? (rawCustomVoice.startsWith('speech:') || rawCustomVoice.includes(':') ? rawCustomVoice : `${sfModel}:${rawCustomVoice}`)
        : `${sfModel}:${siliconPresetMap[persona] || 'claire'}`
      const cosyPrefix = stage === 'climax' ? '[breath] ' : stage === 'shaken' ? '[sigh] ' : ''

      const payload = isFish
        ? {
            text: `${fishPrefix}${text}`,
            reference_id: rawCustomVoice || (voice !== 'nova' && voice !== 'shimmer' && voice !== 'alloy' ? voice : undefined),
            format: 'mp3',
            prosody: { speed: rate },
          }
        : isSilicon
          ? {
              model: sfModel,
              input: `${cosyPrefix}${text}`,
              voice: sfVoice,
              response_format: 'mp3',
              speed: rate,
              stream: false,
            }
          : /gpt-sovits|127\.0\.0\.1:9880|localhost:9880/i.test(customEndpoint)
            ? { text, text_lang: 'all_zh', speed_factor: rate }
            : { model: 'tts-1', input: text, voice: rawCustomVoice || voice, speed: rate, response_format: 'mp3' }

      let upstream = await fetch(customEndpoint, {
        method: 'POST',
        headers,
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(18_000),
      }).catch(() => null)
      if (isFish && upstream && upstream.status === 402) {
        upstream = await fetch(customEndpoint, {
          method: 'POST',
          headers: { ...headers, model: 's2.1-pro-free' },
          body: JSON.stringify(payload),
          signal: AbortSignal.timeout(18_000),
        }).catch(() => null)
      }
      if (upstream && upstream.ok && (upstream.headers.get('content-type') || '').includes('audio')) {
        const buf = await upstream.arrayBuffer()
        if (buf.byteLength > 256) {
          return new NextResponse(buf, {
            status: 200,
            headers: { 'Content-Type': upstream.headers.get('content-type') || 'audio/mpeg' },
          })
        }
      }
      return NextResponse.json({ fallback: true })
    }

    // 3) 免配置在线女声回退（若离线则立即返回 fallback: true 交由浏览器本地女声瞬时播报）
    const googleTtsUrl = `https://translate.googleapis.com/translate_tts?ie=UTF-8&client=tw-ob&tl=zh-CN&q=${encodeURIComponent(text.slice(0, 180))}`
    const res = await fetch(googleTtsUrl, {
      headers: { 'User-Agent': 'Mozilla/5.0' },
      signal: AbortSignal.timeout(3200),
    }).catch(() => null)

    if (res && res.ok && (res.headers.get('content-type') || '').includes('audio')) {
      const buf = await res.arrayBuffer()
      if (buf.byteLength > 256) {
        return new NextResponse(buf, {
          status: 200,
          headers: { 'Content-Type': 'audio/mpeg', 'Cache-Control': 'private, max-age=3600' },
        })
      }
    }

    return NextResponse.json({ fallback: true })
  } catch {
    return NextResponse.json({ fallback: true })
  }
}
