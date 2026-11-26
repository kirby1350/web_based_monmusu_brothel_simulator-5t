// 生成后的代码侧质检护栏（移植自 web-based-erotic-dungeon-keeper，适配本馆 STATS/ACTIONS 协议）：
// 检查重油字数越界、台词行数失控、「不是X是Y」否定转折泛滥、英文计划词泄漏、男性词误用与数据块缺失。
import { DENSE_LENGTH, negationTurns, textureWordsUsed } from './prose-bank'
import { needsTrailerRescue } from './trailer-rescue'

export interface GuardSpec {
  dense: boolean
  /** 服务步骤（0 迎客 … 4 清洗）或调教阶段；null = 不按步骤分档 */
  stepIndex?: number | null
  /** 是否要求末尾具备合法的 <!--STATS:...--> 与 <!--ACTIONS:...--> */
  expectTrailer?: boolean
}

export interface GuardResult {
  /** 严格阈值下未通过的项（统计/提示用） */
  failures: string[]
  /** 明显越界、值得触发 1 次自动重写的项 */
  clear: string[]
  score: number
  length: number
  dialogue: number
  negations: number
  trailerOk: boolean
}

export const DENSE_DIALOGUE = { min: 4, max: 7 }
export const NEGATION_MAX = 1
export const TEXTURE_MIN = 5
export const LENGTH_TOLERANCE = 0.25
export const DIALOGUE_CLEAR = { min: 2, max: 10 }

/** 按步骤给出重油目标字数档：迎客/清洗略收束，接触与正戏步走完整重油篇幅 */
export function denseStepLength(stepIndex?: number | null): { min: number; max: number } {
  if (stepIndex === 0 || stepIndex === 4) return { min: 450, max: 1000 }
  return { min: DENSE_LENGTH.min, max: 1400 }
}

/** 只算正文：去掉 HTML 注释数据块、方括号标记块 */
export function proseBody(text: string): string {
  return text.replace(/<!--[\s\S]*?-->/g, '').replace(/\[(OPTIONS|SCENE|STATS|DESC|PARTNER)[\s\S]*$/i, '')
}

export function proseLength(text: string): number {
  return proseBody(text).replace(/\s|\*/g, '').length
}

/** 每一行以引号开头的算一行独立台词；段内引号对白也合并计入，兼容本馆段内穿插对白写法 */
export function dialogueLines(text: string): number {
  const body = proseBody(text)
  const lineLeading = body.split('\n').filter((line) => /^\s*\*?\s*[“「"『]/.test(line)).length
  const inlineQuotes = (body.match(/[「“][^」”\n]{2,}[」”]/g) ?? []).length
  return Math.max(lineLeading, inlineQuotes)
}

const ALLOWED_LATIN = new Set(['play', 'plays', 'ahegao', 'nsfw', 'sm', 'vip', 'sp', 'lv'])

/** 正文混入的连续拉丁字母词数（排除 play / ahegao / B95 / Lv2 等游戏内合法词） */
export function leakedLatinWords(text: string): number {
  const body = proseBody(text)
  const matches = body.match(/\b[A-Za-z]{3,}\b/g) ?? []
  return matches.filter((w) => !ALLOWED_LATIN.has(w.toLowerCase())).length
}

export function checkReply(text: string, spec: GuardSpec): GuardResult {
  const length = proseLength(text)
  const dialogue = dialogueLines(text)
  const negations = negationTurns(text).length
  const trailerOk = spec.expectTrailer ? !needsTrailerRescue(text) : true
  const failures: string[] = []
  const clear: string[] = []
  let score = 0

  if (spec.dense) {
    const tier = denseStepLength(spec.stepIndex)
    const isFullStep = spec.stepIndex !== 0 && spec.stepIndex !== 4
    if (length > tier.max) {
      const f = `正文 ${length} 字，超过上限 ${tier.max}`
      failures.push(f)
      if (length > tier.max * (1 + LENGTH_TOLERANCE)) clear.push(f)
      score += (length - tier.max) / 100
    } else if (length < tier.min) {
      const f = `正文 ${length} 字，少于下限 ${tier.min}`
      failures.push(f)
      if (length < tier.min * (1 - LENGTH_TOLERANCE)) clear.push(f)
      score += (tier.min - length) / 100
    }
    if (isFullStep) {
      const t = textureWordsUsed(proseBody(text))
      if (t < TEXTURE_MIN) failures.push(`词库质地词只用了 ${t} 个，少于 ${TEXTURE_MIN}`)
      if (dialogue > DENSE_DIALOGUE.max) {
        const f = `台词 ${dialogue} 句，超过 ${DENSE_DIALOGUE.max} 句`
        failures.push(f)
        if (dialogue > DIALOGUE_CLEAR.max) clear.push(f)
        score += dialogue - DENSE_DIALOGUE.max
      } else if (dialogue < DENSE_DIALOGUE.min) {
        const f = `台词 ${dialogue} 句，少于 ${DENSE_DIALOGUE.min} 句`
        failures.push(f)
        if (dialogue < DIALOGUE_CLEAR.min) clear.push(f)
        score += DENSE_DIALOGUE.min - dialogue
      }
    }
  }

  if (negations > NEGATION_MAX) {
    const f = `「不是X，是Y」句 ${negations} 处，最多 ${NEGATION_MAX} 处`
    failures.push(f)
    if (negations >= NEGATION_MAX + 2) clear.push(f)
    score += negations - NEGATION_MAX
  }
  const leaked = leakedLatinWords(text)
  if (leaked >= 4) {
    const f = `正文混进了 ${leaked} 个英文计划词`
    failures.push(f)
    clear.push(f)
    score += 10
  }
  const male = (proseBody(text).match(/屌肉/g) ?? []).length
  if (male) {
    const f = `女性角色身上误用男性词「屌肉」${male} 处，应写屄肉或穴肉`
    failures.push(f)
    clear.push(f)
    score += 5
  }
  if (!trailerOk) {
    failures.push('缺少或损坏 STATS/ACTIONS 数据块')
    score += 8
  }

  return { failures, clear, score, length, dialogue, negations, trailerOk }
}

/** 重生成时追加在最后一条玩家消息后的修正提示 */
export function retryNote(result: GuardResult, spec: GuardSpec): string {
  const tier = spec.dense ? denseStepLength(spec.stepIndex) : null
  const isFullStep = spec.stepIndex !== 0 && spec.stepIndex !== 4
  return (
    `\n\n【重写校正：上一版未通过质检】${result.failures.join('；')}。` +
    `请按同一条玩家指令重新写出本回合正文${tier ? `（控制 ${tier.min}–${tier.max} 字）` : ''}` +
    `${tier && isFullStep ? `，穿插 ${DENSE_DIALOGUE.min}–${DENSE_DIALOGUE.max} 句符合人设的台词` : ''}，` +
    `「不是……是……」最多一处，主部位保持质地叠词浓度，直接从正文第一句写起，严禁输出计划/英文词，正文末尾照常紧接 STATS 与 ACTIONS 两行隐藏数据块。`
  )
}

export function withRetryNote<T extends { role: string; content: string }>(messages: T[], note: string): T[] {
  const out = messages.map((m) => ({ ...m }))
  const last = out.map((m) => m.role).lastIndexOf('user')
  if (last >= 0) out[last] = { ...out[last], content: out[last].content + note }
  return out
}

/** 两版择优：优先可用版 → 明显越界项更少 → 扣分更低；平分保留第一版 */
export function pickBetter<T extends { text: string; check: GuardResult; usable: boolean }>(a: T, b: T): T {
  if (a.usable !== b.usable) return a.usable ? a : b
  if (a.check.clear.length !== b.check.clear.length) return b.check.clear.length < a.check.clear.length ? b : a
  return b.check.score < a.check.score ? b : a
}
