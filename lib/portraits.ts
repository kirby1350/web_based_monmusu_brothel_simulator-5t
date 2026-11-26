// 魔物娘五阶动态立绘解析（同步并适配自 web-based-erotic-dungeon-keeper）：
// 目录结构：public/portraits/<slug>/<state>.webp（state = pure | shaken | fallen | broken | climax）
// 构建/开发前由 scripts/build-portraits-manifest.cjs 生成 public/portraits-manifest.json，前端零 404 回退。
import type { MonstGirl } from './types'
import type { SpeechBand } from './arousal'
import { corruptTierOf } from './terms'
import { corruptionOf } from './terms-mm'
import { hasBodyTrait } from './body-traits'

export const PORTRAIT_TIERS = ['pure', 'shaken', 'fallen', 'broken'] as const
export type PortraitTier = (typeof PORTRAIT_TIERS)[number]

export const PORTRAIT_STAGE_ITEMS = [
  { id: 'pure', label: '矜持' },
  { id: 'shaken', label: '动摇' },
  { id: 'fallen', label: '沉溺' },
  { id: 'broken', label: '淫堕' },
  { id: 'climax', label: '绝顶' },
] as const
export type PortraitStageId = (typeof PORTRAIT_STAGE_ITEMS)[number]['id']

/** slug → 该角色已生成的阶段文件名（.webp 带后缀，.png 不带后缀） */
export type PortraitManifest = Record<string, string[]>

/** 12 位预设魔物娘名称+种族 → 标准立绘目录 slug */
export const PRESET_PORTRAIT_SLUGS: Record<string, { race: string; slug: string; focus: string }> = {
  千雪: { race: '牛娘', slug: 'qianxue', focus: '50% 18%' },
  娜露梅亚: { race: '牛娘', slug: 'narumeiya', focus: '50% 18%' },
  露埃拉: { race: '龙娘', slug: 'lueira', focus: '50% 18%' },
  文香: { race: '蜘蛛娘', slug: 'wenxiang', focus: '50% 17%' },
  志希: { race: '拉米亚', slug: 'zhixi', focus: '50% 18%' },
  柴郡: { race: '猫娘', slug: 'cheshire', focus: '50% 20%' },
  爱宕: { race: '犬娘', slug: 'atago', focus: '50% 20%' },
  赤城: { race: '狐娘', slug: 'akagi', focus: '50% 19%' },
  大凤: { race: '哈比', slug: 'taihou', focus: '50% 18%' },
  金狮: { race: '精灵', slug: 'goudenleeuw', focus: '50% 18%' },
  筑摩: { race: '兔娘', slug: 'chikuma', focus: '50% 18%' },
  今泉影狼: { race: '狼娘', slug: 'kagerou', focus: '50% 18%' },
}

export const DEFAULT_PORTRAIT_FOCUS = '50% 18%'

/** 从 imageUrl 或预设名+种族提取立绘 slug；自建角色或已替换成自定义外链立绘时返回 null */
export function portraitSlug(g: Pick<MonstGirl, 'name' | 'race' | 'imageUrl'>): string | null {
  if (g.imageUrl) {
    const mPreset = g.imageUrl.match(/^\/presets\/([\w-]+)\.(png|jpe?g|webp)$/i)
    if (mPreset) return mPreset[1]
    const mStage = g.imageUrl.match(/^\/portraits\/([\w-]+)\//i)
    if (mStage) return mStage[1]
    // 玩家在场内手动把定格画面设为了立绘（http/data URL），优先尊重玩家选定的新立绘
    return null
  }
  const canon = PRESET_PORTRAIT_SLUGS[g.name]
  return canon && (!g.race || canon.race === g.race) ? canon.slug : null
}

export function portraitFocus(slug: string | null): string {
  if (!slug) return DEFAULT_PORTRAIT_FOCUS
  const hit = Object.values(PRESET_PORTRAIT_SLUGS).find((x) => x.slug === slug)
  return hit?.focus ?? DEFAULT_PORTRAIT_FOCUS
}

export interface PortraitStateOpts {
  /** 场内实时说话档（接客 / 调教时传入，可随刺激实时推进立绘） */
  band?: SpeechBand
  /** 当前服务步骤（0 迎客时收敛外衣完整度，避免刚进门就全裸） */
  stepIndex?: number
  day?: number
}

/** 计算当前应展示的阶段档位与是否绝顶态 */
export function portraitState(g: MonstGirl, opts: PortraitStateOpts = {}): { tier: PortraitTier; climax: boolean } {
  const boost = hasBodyTrait(g, 'crest', opts.day) ? 1 : 0
  let idx = Math.min(3, corruptTierOf(corruptionOf(g)) + boost)

  if (opts.band === '高潮') {
    return { tier: PORTRAIT_TIERS[Math.max(idx, 2)], climax: true }
  }
  if (opts.band === '临界') {
    idx = Math.max(idx, 2)
  } else if (opts.band === '慌乱') {
    idx = Math.max(idx, 1)
  } else if (opts.band === '动摇' && opts.stepIndex !== 0) {
    idx = Math.max(idx, 1)
  }

  // 迎客步（stepIndex === 0）：保持衣衫尚整的微醺/动摇上限，进挑逗/前戏后再随档位展开
  if (opts.stepIndex === 0) {
    idx = Math.min(idx, 1)
  }

  return { tier: PORTRAIT_TIERS[idx] ?? 'pure', climax: false }
}

/** 候选回退顺序：<档>-climax → climax → 当前档 → 低一档 … → pure */
export function portraitCandidates(tier: PortraitTier, climax: boolean): string[] {
  const i = PORTRAIT_TIERS.indexOf(tier)
  const down = PORTRAIT_TIERS.slice(0, i + 1).reverse()
  return [...(climax ? [`${tier}-climax`, 'climax'] : []), ...down]
}

/** 解析最终立绘路径：清单命中时返回对应阶段图，否则平稳回退至 girl.imageUrl */
export function resolvePortrait(
  g: MonstGirl,
  manifest: PortraitManifest | null,
  opts: PortraitStateOpts = {},
): { src: string | null; state: string | null; focus: string } {
  const slug = portraitSlug(g)
  const focus = portraitFocus(slug)
  const have = slug ? manifest?.[slug] : undefined
  if (slug && have?.length) {
    const { tier, climax } = portraitState(g, opts)
    for (const s of portraitCandidates(tier, climax)) {
      if (have.includes(`${s}.webp`)) return { src: `/portraits/${slug}/${s}.webp`, state: s, focus }
      if (have.includes(s)) return { src: `/portraits/${slug}/${s}.png`, state: s, focus }
    }
  }
  return { src: g.imageUrl || null, state: null, focus }
}

/** 返回该角色在清单中已拥有的全部阶段立绘（按 矜持→动摇→沉溺→淫堕→绝顶 排序），供档案页画廊与全屏赏图切换 */
export function availablePortraitStages(
  g: Pick<MonstGirl, 'name' | 'race' | 'imageUrl'>,
  manifest: PortraitManifest | null,
): { id: PortraitStageId; label: string; src: string }[] {
  const slug = portraitSlug(g)
  const have = slug ? manifest?.[slug] : undefined
  if (!slug || !have?.length) return []
  const out: { id: PortraitStageId; label: string; src: string }[] = []
  for (const item of PORTRAIT_STAGE_ITEMS) {
    if (have.includes(`${item.id}.webp`)) out.push({ ...item, src: `/portraits/${slug}/${item.id}.webp` })
    else if (have.includes(item.id)) out.push({ ...item, src: `/portraits/${slug}/${item.id}.png` })
  }
  return out
}
