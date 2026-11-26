import { logService, currentDayLog } from './day-summary'
import { applyPartners } from './multi-service'
import { serviceFailIncident } from './incidents'
// 接客结算写档（纯函数）：把 resolveService 的结果落进存档
import type { GameSave, Guest } from './types'
import { resolveService, serviceStaminaCost, type ServiceInput, type ServiceResult } from './resolve-service'
import type { TrainingResult } from './resolve-training'
import { applyReputationDelta, calcServiceReward, MAX_ACTIONS_PER_DAY } from './game-engine'
import { LIVE_SERVICE_STAMINA_LONG, LIVE_SERVICE_STAMINA_SHORT, MAX_STAMINA } from './catalog'
import { sceneRiskIncident } from './scenes'
import { recordService, recordTraining, addEvent } from './girl-memory'
import { growProficiency, SERVICE_PROF_CAP, type ProfChange, type Proficiency } from './proficiency'
import { PARTNER_PROF_MULT } from './multi-service'
import { ESTRUS_LEWD, hasBodyTrait } from './body-traits'
import { isContractFulfilled } from './house-events'
import { VIP_BANQUET_BONUS_GOLD, VIP_BANQUET_BONUS_REP } from './milestones'

/** 预览：收入区间（亲自上场最差到最好的大致范围）与体力 */
export function previewService(input: Omit<ServiceInput, 'skip'> & { partners?: import('./types').MonstGirl[] }) {
  const skip = applyPartners(resolveService({ ...input, skip: true }), input)
  const live = applyPartners(resolveService({ ...input, skip: false }), input)
  const rewards = [calcServiceReward({ ...input.guest, satisfaction: 0 }), skip.reward, live.reward]
  return {
    skip,
    live,
    rewardRange: [Math.min(...rewards), Math.max(...rewards)] as [number, number],
    liveStamina: [serviceStaminaCost(LIVE_SERVICE_STAMINA_SHORT, { ...live, staminaRefund: 0 }), serviceStaminaCost(LIVE_SERVICE_STAMINA_LONG, { ...live, staminaRefund: 0 })] as [number, number],
  }
}


export interface SettleInfo {
  /** 本场「不满」后新记的接客失败事件 */
  incident?: import('./types').Incident
  reward: number
  /** 达成常客专属指名契约时的额外赏金说明 */
  contractFulfilled?: boolean
  /** 双周大贵族包场夜达成极乐时的额外封赏 */
  vipBanquetBonus?: boolean
  tierLabel: string
  /** 熟练度实际变化 */
  profChanges?: ProfChange[]
  becameTwoSided?: boolean
  reputationDelta: number
  becameRegular: boolean
  staminaBefore: number
  staminaAfter: number
}

/** 把一场接客写进存档：金币、体力、好感、行动、出场、客人离池、声望、回头客、指名契约 */
export function applyServiceToSave(
  save: GameSave,
  girlId: string,
  guest: Guest,
  result: ServiceResult,
  rng: () => number = Math.random,
  sessionUsed?: { outfit?: import('./types').OutfitId; playIds?: string[] },
): { save: GameSave; info: SettleInfo } {
  const girl = save.girls.find((g) => g.id === girlId)
  if (!girl) throw new Error('girl not found')
  const before = girl.stamina ?? MAX_STAMINA
  const after = Math.max(0, before - result.staminaCost)
  const tier = result.tier
  const contractOk = isContractFulfilled(guest, girl, result.satisfaction, {
    outfit: sessionUsed?.outfit,
    playIds: sessionUsed?.playIds ?? result.plays.map((p) => p.id),
  })
  const vipEcstatic = !!guest.isVipBanquet && tier.key === 'ecstatic'
  const finalReward = (contractOk ? Math.round(result.reward * (guest.contract?.bonusMult ?? 1.5)) : result.reward)
    + (vipEcstatic ? VIP_BANQUET_BONUS_GOLD : 0)
  const rawRepDelta = tier.reputationDelta + (contractOk ? 2 : 0) + (vipEcstatic ? VIP_BANQUET_BONUS_REP : 0)
  const becameRegular = rng() < tier.regularChance
  let regulars = save.regulars ?? []
  if (becameRegular || (guest.visits ?? 0) > 0) {
    const existing = regulars.find((r) => r.id === guest.id)
    if (becameRegular || existing) {
      // 回池时清除单次契约，下次登门重新判定
      const { contract: _drop, ...cleanGuest } = guest
      void _drop
      const regular: Guest = {
        ...cleanGuest,
        satisfaction: Math.max(existing?.satisfaction ?? 0, result.satisfaction),
        visits: (guest.visits ?? existing?.visits ?? 0) + 1,
        memories: existing?.memories ?? guest.memories,
      }
      regulars = [regular, ...regulars.filter((r) => r.id !== guest.id)].slice(0, 20)
    }
  }
  const appeared = save.appearedToday ?? []
  const incident = serviceFailIncident(girl, guest, tier.key, save.currentDay, rng)
  const grown = growProficiency(girl, result.profGains ?? {}, SERVICE_PROF_CAP)
  const pNames = save.girls.filter((g) => (result.partnerStamina ?? {})[g.id] !== undefined).map((g) => g.name)
  const logged = logService(save, { girl: [girl.name, ...pNames].join('+'), guest: guest.name, tier: tier.label, sat: result.satisfaction, pay: finalReward, regular: becameRegular, rep: applyReputationDelta(save.player.reputation, rawRepDelta) - (save.player.reputation ?? 0) })
  // 多人服务：协同按各自体力扣、记一笔接客记忆、熟练度拿一半、好感同主位、记出场
  const partnerIds = Object.keys(result.partnerStamina ?? {})
  const halfGains = Object.fromEntries(Object.entries(result.profGains ?? {}).map(([k, v]) => [k, Math.round((v as number) * PARTNER_PROF_MULT)])) as Proficiency
  const partnerAfter = (g: import('./types').MonstGirl) => {
    const cost = result.partnerStamina![g.id]
    const st = Math.max(0, (g.stamina ?? MAX_STAMINA) - cost)
    const pg = growProficiency(g, halfGains, SERVICE_PROF_CAP)
    return {
      ...recordService(g, guest, { tier: tier.label, sat: result.satisfaction, reward: finalReward }, save.currentDay),
      proficiency: pg.girl.proficiency, inclination: pg.girl.inclination,
      stamina: st, exhausted: st === 0 ? true : g.exhausted,
      affection: Math.min(100, g.affection + result.affectionDelta),
      lewdness: Math.min(100, g.lewdness + (hasBodyTrait(g, 'estrus') ? ESTRUS_LEWD : 0)),
    }
  }
  const appearedAll = [girlId, ...partnerIds].reduce((acc, id) => acc.includes(id) ? acc : [...acc, id], appeared)
  const nextTitles = vipEcstatic && !(save.player.titles ?? []).includes('夜宴宠臣')
    ? [...(save.player.titles ?? []), '夜宴宠臣']
    : save.player.titles
  return {
    info: { profChanges: grown.changes, becameTwoSided: grown.becameTwoSided, incident: incident ?? undefined, reward: finalReward, ...(contractOk ? { contractFulfilled: true } : {}), ...(vipEcstatic ? { vipBanquetBonus: true } : {}), tierLabel: tier.label, reputationDelta: rawRepDelta, becameRegular, staminaBefore: before, staminaAfter: after },
    save: {
      ...logged,
      player: {
        ...save.player,
        gold: save.player.gold + finalReward,
        day: save.currentDay,
        reputation: applyReputationDelta(save.player.reputation, rawRepDelta),
        ...(nextTitles ? { titles: nextTitles } : {}),
      },
      girls: save.girls.map((g) => {
        if (partnerIds.includes(g.id)) return partnerAfter(g)
        if (g.id !== girlId) return g
        let mainAfter: import('./types').MonstGirl = {
          ...recordService(g, guest, { tier: tier.label, sat: result.satisfaction, reward: finalReward }, save.currentDay),
          proficiency: grown.girl.proficiency,
          inclination: grown.girl.inclination,
          stamina: after,
          exhausted: after === 0 ? true : g.exhausted,
          affection: Math.min(100, g.affection + result.affectionDelta + (contractOk ? 1 : 0)),
          lewdness: Math.min(100, g.lewdness + (result.lewdnessDelta ?? 0)),
          ...(incident ? { incident } : {}),
        }
        if (contractOk) {
          mainAfter = addEvent(mainAfter, { day: save.currentDay, kind: 'service', text: `完美达成了熟客${guest.name}的专属指名契约`, w: 2, guestId: guest.id })
        }
        return mainAfter
      }),
      actionsUsedToday: Math.min(MAX_ACTIONS_PER_DAY, (save.actionsUsedToday ?? 0) + 1),
      appearedToday: appearedAll,
      dailyGuests: (save.dailyGuests ?? []).filter((g) => g.id !== guest.id),
      regulars,
    },
  }
}

/**
 * 把一场调教写进存档：魔物娘数值/三围/敏感带/体力、塑形药出背包、行动 +1、已出场；金币不变。
 * 场景：公开调教台加声望；有风险的场景在这里掷骰记事件（rng 只在有风险时消耗）。
 */
export function applyTrainingToSave(save: GameSave, result: TrainingResult, potionId?: string, rng: () => number = Math.random): GameSave {
  if (!result.ok) return save
  const inv = { ...(save.player.inventory ?? {}) }
  if (potionId && inv[potionId]) { inv[potionId] -= 1; if (inv[potionId] <= 0) delete inv[potionId] }
  const appeared = save.appearedToday ?? []
  const id = result.girl.id
  const before = save.girls.find((g) => g.id === id) ?? result.girl
  const risk = sceneRiskIncident(result.scene, before, result.girl, save.currentDay, rng)
  // 记忆以存档里的为准（亲自上场时可能刚「让她记住」了一句）
  const base = { ...result.girl, memory: before.memory, terms: before.terms, ...(risk ? { incident: risk } : {}) }
  const girlAfter = recordTraining(base, before, result, save.currentDay)
  return {
    ...save,
    dayLog: currentDayLog(save),  // 调教前先拍当天快照，小结里才看得到数值变化
    player: {
      ...save.player, inventory: inv,
      ...(result.reputationDelta ? { reputation: applyReputationDelta(save.player.reputation, result.reputationDelta) } : {}),
    },
    girls: save.girls.map((g) => (g.id === id ? girlAfter : g)),
    actionsUsedToday: Math.min(MAX_ACTIONS_PER_DAY, (save.actionsUsedToday ?? 0) + 1),
    appearedToday: appeared.includes(id) ? appeared : [...appeared, id],
  }
}
