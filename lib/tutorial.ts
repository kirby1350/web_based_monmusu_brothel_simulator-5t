// 第一天新手引导：纯逻辑。进度存在 save.tutorial，可逐步关闭或一键跳过。
import type { GameSave } from './types'

export interface TutorialStep { title: string; body: string }

export const TUTORIAL_STEPS: TutorialStep[] = [
  { title: '推开欢馆大门', body: '白昼与灯火皆归你执掌。每天拥有固定行动点（顶栏 ⚡）：安排接客赚取金币与名声，或带进暗室调教打磨身段；行动耗尽后点击「结束今天」入夜结算。' },
  { title: '挂牌迎客', body: '点「接客」为登门客人挑选魔物娘与装束。投其所好（种族、体型、衣橱与追加花样）能大幅抬升满意度——满 70 分以上的客人有机会流连忘返、成为常客。' },
  { title: '暗室调教', body: '「调教」消耗 1 点行动：驯服立威、放权勾欲、特训打磨口/胸/身等技艺。熟练度跨过 25 / 50 / 75 将晋升档位，让她在床笫间愈发游刃有余。' },
  { title: '温存与休养', body: '每场云雨与受训都会消耗体力，体力跌破 30 时动作会明显走样扣分。入夜回宿舍或赐下热餐滋补汤，才能让她们次日依旧容光焕发。' },
  { title: '帷幔已启', body: '底栏「市场」可物色新人、添置华服秘药与调教秘室；「设施」扩建馆舍与夜间安排；「经营」确立招牌主题与侍奉章法。愿今夜灯火长明、宾客尽欢。' },
]

export function isTutorialVisible(save: GameSave): boolean {
  return !!save.tutorial && !save.tutorial.dismissed && save.currentDay === 1
}

/** 下一步；最后一步再点即关闭 */
export function advanceTutorial(save: GameSave): GameSave {
  const t = save.tutorial ?? { step: 0, dismissed: false }
  const step = t.step + 1
  return { ...save, tutorial: step >= TUTORIAL_STEPS.length ? { step: t.step, dismissed: true } : { step, dismissed: false } }
}

export function dismissTutorial(save: GameSave): GameSave {
  return { ...save, tutorial: { step: save.tutorial?.step ?? 0, dismissed: true } }
}
