// 魔物娘娼馆里的称呼与专属部位叫法接线（参考 web-based-erotic-dungeon-keeper）：
// 堕落 = 服从和淫乱的均值；淫纹体质（药剂 / 天生 / 作弊）算道具，档位 +1，解药能清。
import type { MonstGirl } from './types'
import { hasBodyTrait } from './body-traits'
import { addOverrides, detectTermCommands, resolveTerms, termsLine, type ResolvedTerms, type TermSlot } from './terms'
import { mmProfile } from './terms-canon'
import { BODY_STAGES, MM_BODY_TERMS, type BodyStage, type BodyStageTerms } from './body-terms-mm'

export function corruptionOf(g: Pick<MonstGirl, 'obedience' | 'lewdness' | 'terms'>): number {
  return Math.max(0, Math.min(100, Math.round(((g.obedience ?? 0) + (g.lewdness ?? 0)) / 2) + (g.terms?.corruptionBonus ?? 0)))
}

/** 说话档（从容…高潮）换成快感值，好和 DK 共用同一套档位 */
export const BAND_PLEASURE: Record<string, number> = { 从容: 0, 动摇: 45, 慌乱: 65, 临界: 85, 高潮: 99 }

export function mmTerms(g: MonstGirl, opts: { band?: string; day?: number } = {}): ResolvedTerms {
  return resolveTerms(mmProfile(g), g.terms, {
    corruption: corruptionOf(g), pleasure: BAND_PLEASURE[opts.band ?? '从容'] ?? 0, now: opts.day ?? 0,
    boost: hasBodyTrait(g, 'crest', opts.day),
  })
}

/** 部位叫法槽位：胸、乳头、阴蒂、私处、后庭，泌乳角色另有乳汁 */
export type BodySlot = 'breast' | 'nipple' | 'clitoris' | 'pussy' | 'anus' | 'milk'
export const BODY_SLOT_LABEL: Record<BodySlot, string> = {
  breast: '胸', nipple: '乳头', clitoris: '阴蒂', pussy: '私处', anus: '后庭', milk: '乳汁',
}

/** 阶段：快感到「高潮」档就是 climax，否则按堕落四档（淫纹 +1 档） */
export function bodyStageOf(r: ResolvedTerms): BodyStage {
  if (r.arousalTier >= 4) return 'climax'
  return BODY_STAGES[Math.min(3, r.corruptTier + (r.boosted ? 1 : 0))]
}

export interface MmBodyTerms {
  stage: BodyStage
  style: string
  terms: Partial<Record<BodySlot, string>>
  alts?: string[]
  line: string
  lactation: boolean
}

/**
 * 角色当前阶段的专属部位叫法；非预设角色（或自建同名不同种族）返回 null，照旧用通用称呼。
 * 玩家命令 / 锁定 / 作弊改写过的胸、私处与后庭以玩家覆盖为准。
 * 若后天喝了催乳药（lactation 体质），即使原本不泌乳也允许写乳汁。
 */
export function mmBodyTerms(
  g: MonstGirl,
  opts: { band?: string; day?: number } = {},
  r: ResolvedTerms = mmTerms(g, opts),
): MmBodyTerms | null {
  const p = MM_BODY_TERMS[g.name]
  if (!p || (g.race && p.race && g.race !== p.race)) return null
  const stage = bodyStageOf(r)
  const s: BodyStageTerms = p.stages[stage]
  const lactates = p.lactation || hasBodyTrait(g, 'lactation', opts.day)
  const terms: Partial<Record<BodySlot, string>> = {
    breast: r.breast.source === 'default' || r.breast.source === 'item' ? s.breast : r.breast.value,
    nipple: s.nipple,
    ...(s.clitoris ? { clitoris: s.clitoris } : {}),
    pussy: r.pussy.source === 'default' || r.pussy.source === 'item' ? s.pussy : r.pussy.value,
    anus: r.anus.source === 'default' || r.anus.source === 'item' ? (s.anus ?? r.anus.value) : r.anus.value,
  }
  if (lactates) terms.milk = s.milk ?? '温热甜腻的乳汁'
  return { stage, style: p.style, terms, alts: s.alts, line: s.line, lactation: lactates }
}

const STAGE_LABEL: Record<BodyStage, string> = {
  pure: '矜持', shaken: '动摇', fallen: '沦陷', broken: '崩坏', climax: '高潮',
}

/** 注入系统提示词末尾的专属部位叫法与示例口吻段（同 DK 的 dkBodyTermsLine） */
export function mmBodyTermsLine(
  g: MonstGirl,
  opts: { band?: string; day?: number } = {},
  r: ResolvedTerms = mmTerms(g, opts),
): string {
  const b = mmBodyTerms(g, opts, r)
  if (!b) {
    return hasBodyTrait(g, 'lactation', opts.day)
      ? ''
      : `【泌乳边界·${g.name}】她当前没有泌乳体质，胸部只写丰满软弹与汗湿，不要凭空写乳汁、产奶或喷奶。`
  }
  const slots = (Object.keys(BODY_SLOT_LABEL) as BodySlot[]).filter((k) => b.terms[k])
  const list = slots.map((k) => `${BODY_SLOT_LABEL[k]}叫「${b.terms[k]}」`).join('｜')
  const altText = b.alts?.length
    ? `同阶段可穿插轮换的口语指代：${b.alts.map((w) => `「${w}」`).join('、')}（避免多句台词死板复读同一个词）。`
    : ''
  const milk = b.lactation ? '' : '她不泌乳，不要写乳汁、产奶或喷奶。'
  return `【部位叫法·${g.name}·${STAGE_LABEL[b.stage]}】说话风格：${b.style}。此刻${list}。${altText}示例口吻：${b.line}（只学口吻，不要照抄）。${milk}这些是${g.name}自己的专属说法，别的角色不要借用。`
}

/** 每回合附在玩家消息末尾的简短称呼行（合并专属部位词） */
export function mmTermsLine(g: MonstGirl, opts: { band?: string; day?: number } = {}): string {
  const r = mmTerms(g, opts)
  const b = mmBodyTerms(g, opts, r)
  const merged: ResolvedTerms = b
    ? {
        ...r,
        breast: { ...r.breast, value: b.terms.breast ?? r.breast.value },
        pussy: { ...r.pussy, value: b.terms.pussy ?? r.pussy.value },
        anus: { ...r.anus, value: b.terms.anus ?? r.anus.value },
      }
    : r
  return termsLine(g.name, merged).replace('叫你', '叫馆主')
}

/** 玩家这句话里的改称呼命令落到谁身上：点了名的人；都没点名就落到主位 */
export function termCommandsFor(cast: MonstGirl[], input: string): { girlId: string; cmds: { slot: TermSlot; value: string }[] }[] {
  const out: { girlId: string; cmds: { slot: TermSlot; value: string }[] }[] = []
  for (const sentence of input.split(/[。！!？?\n；;]/)) {
    const cmds = detectTermCommands(sentence)
    if (!cmds.length) continue
    const named = cast.filter((g) => sentence.includes(g.name))
    for (const g of named.length ? named : cast.slice(0, 1)) {
      const cur = out.find((o) => o.girlId === g.id)
      if (cur) cur.cmds.push(...cmds); else out.push({ girlId: g.id, cmds: [...cmds] })
    }
  }
  return out
}

export function applyTermCommands(g: MonstGirl, cmds: { slot: TermSlot; value: string }[], source: 'command' | 'training'): MonstGirl {
  return cmds.length ? { ...g, terms: addOverrides(g.terms, cmds, source) } : g
}
