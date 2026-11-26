// P5：周度商会评级挑战、双周「大贵族包场夜」与「本馆头牌」加冕终局闭环（纯函数）
import type { GameSave, Guest, MilestoneState, MonstGirl, Player, SkillKey } from './types'
import { SERVING_SKILL_LIST, getSkillRank, pickOutfitPref } from './catalog'
import { applyReputationDelta, GUEST_DESIRES } from './game-engine'
import { getDesireProfile } from './catalog'
import { currentDayLog } from './day-summary'
import { addEvent } from './girl-memory'

export const WEEK_DAYS = 7
export const VIP_INTERVAL_DAYS = 14
export const HEADLINER_SAT_BONUS = 4
export const VIP_BANQUET_BONUS_GOLD = 120
export const VIP_BANQUET_BONUS_REP = 6
export const HARD_CRISIS_FINE = 150

/** 计算第 week 周（1 起）的商会营收目标：随周次与娼馆等级温和抬升，按开局难度缩放 */
export function weeklyGuildTarget(week: number, brothelLevel = 1, difficulty = 'normal'): number {
  const w = Math.max(1, week)
  const lv = Math.max(1, brothelLevel)
  const raw = 240 + (w - 1) * 130 + (lv - 1) * 70
  const mult = difficulty === 'easy' ? 0.75 : difficulty === 'hard' ? 1.25 : 1
  return Math.round((raw * mult) / 10) * 10
}

/** 当前大厅顶栏/面板展示用的本周商会进度 */
export function weekProgressInfo(save: GameSave): {
  week: number
  dayInWeek: number
  earned: number
  target: number
  crisis: boolean
} {
  const week = Math.floor((save.currentDay - 1) / WEEK_DAYS) + 1
  const dayInWeek = ((save.currentDay - 1) % WEEK_DAYS) + 1
  const todayIncome = currentDayLog(save).services.reduce((a, s) => a + s.pay, 0)
  const earned = (save.milestones?.weekIncome ?? 0) + todayIncome
  const target = weeklyGuildTarget(week, save.player.level ?? 1, save.player.difficulty)
  return { week, dayInWeek, earned, target, crisis: !!save.milestones?.crisis }
}

function addTitle(player: Player, title: string): Player {
  const cur = player.titles ?? []
  return cur.includes(title) ? player : { ...player, titles: [...cur, title] }
}

/** 换天时累计本周收入；每满 7 天执行一次商会周度评级考核 */
export function advanceWeeklyMilestone(
  saveBeforeCharge: GameSave,
  chargedPlayer: Player,
): { player: Player; milestones?: MilestoneState; milestoneNote?: string } {
  const todayIncome = currentDayLog(saveBeforeCharge).services.reduce((a, s) => a + s.pay, 0)
  const prev = saveBeforeCharge.milestones
  const totalIncome = (prev?.weekIncome ?? 0) + todayIncome
  const isAssessmentDay = saveBeforeCharge.currentDay > 0 && saveBeforeCharge.currentDay % WEEK_DAYS === 0

  if (!isAssessmentDay) {
    if (!prev && totalIncome === 0) return { player: chargedPlayer }
    return {
      player: chargedPlayer,
      milestones: {
        weekIncome: totalIncome,
        missedWeeks: prev?.missedWeeks ?? 0,
        ...(prev?.crisis ? { crisis: true } : {}),
        ...(prev?.lastAssessedWeek !== undefined ? { lastAssessedWeek: prev.lastAssessedWeek } : {}),
        ...(prev?.vipAcceptedDay !== undefined ? { vipAcceptedDay: prev.vipAcceptedDay } : {}),
      },
    }
  }

  const week = Math.floor(saveBeforeCharge.currentDay / WEEK_DAYS)
  const diff = chargedPlayer.difficulty ?? 'normal'
  const target = weeklyGuildTarget(week, chargedPlayer.level ?? 1, diff)

  if (totalIncome >= target) {
    const inv = { ...(chargedPlayer.inventory ?? {}) }
    inv.vigor_potion = (inv.vigor_potion ?? 0) + 1
    let nextPlayer: Player = {
      ...chargedPlayer,
      reputation: applyReputationDelta(chargedPlayer.reputation, 5),
      inventory: inv,
    }
    nextPlayer = addTitle(nextPlayer, '黄金商会优等牌')
    return {
      player: nextPlayer,
      milestones: {
        weekIncome: 0,
        missedWeeks: 0,
        lastAssessedWeek: week,
        ...(prev?.vipAcceptedDay !== undefined ? { vipAcceptedDay: prev.vipAcceptedDay } : {}),
      },
      milestoneNote: `第 ${week} 周商会考评优等（营收 ${totalIncome}/${target}G）：声望 +5，获赐「精力药」×1`,
    }
  }

  // 未达标：轻松/标准模式仅做软挑战扣少量声望，不罚没金币、不触发破产；严苛模式连续 2 周违约触发危机罚金
  const missedWeeks = (prev?.missedWeeks ?? 0) + 1
  if (diff === 'hard') {
    const isCrisis = missedWeeks >= 2
    const fine = isCrisis ? Math.min(chargedPlayer.gold, HARD_CRISIS_FINE) : 0
    const nextPlayer: Player = {
      ...chargedPlayer,
      gold: chargedPlayer.gold - fine,
      reputation: applyReputationDelta(chargedPlayer.reputation, -6),
    }
    return {
      player: nextPlayer,
      milestones: {
        weekIncome: 0,
        missedWeeks,
        ...(isCrisis ? { crisis: true } : {}),
        lastAssessedWeek: week,
        ...(prev?.vipAcceptedDay !== undefined ? { vipAcceptedDay: prev.vipAcceptedDay } : {}),
      },
      milestoneNote: isCrisis
        ? `第 ${week} 周商会严苛考评连续两周未达标（${totalIncome}/${target}G）：触发破产稽查警告，罚没 ${fine}G、声望 −6`
        : `第 ${week} 周商会严苛考评未达标（${totalIncome}/${target}G）：声望 −6（再违约一周将触发商会稽查危机）`,
    }
  }

  const nextPlayer: Player = {
    ...chargedPlayer,
    reputation: applyReputationDelta(chargedPlayer.reputation, -3),
  }
  return {
    player: nextPlayer,
    milestones: {
      weekIncome: 0,
      missedWeeks,
      lastAssessedWeek: week,
      ...(prev?.vipAcceptedDay !== undefined ? { vipAcceptedDay: prev.vipAcceptedDay } : {}),
    },
    milestoneNote: `第 ${week} 周商会考评未达标（营收 ${totalIncome}/${target}G）：口碑小幅折损（声望 −3）`,
  }
}

// ─── 双周可选「王都大贵族包场夜」 ──────────────────────────────────────────────

export function canInviteVipBanquet(save: GameSave): boolean {
  if (save.currentDay < VIP_INTERVAL_DAYS || save.currentDay % VIP_INTERVAL_DAYS !== 0) return false
  if (save.milestones?.vipAcceptedDay === save.currentDay) return false
  if ((save.dailyGuests ?? []).some((g) => g.isVipBanquet)) return false
  return save.girls.length > 0
}

export function inviteVipBanquet(save: GameSave): { ok: true; save: GameSave; message: string } | { ok: false; error: string } {
  if (!canInviteVipBanquet(save)) return { ok: false, error: '当前不在大贵族包场夜档期，或今日已接下请帖' }
  const desires = GUEST_DESIRES[(save.currentDay * 3) % GUEST_DESIRES.length]
  const profile = getDesireProfile(desires)
  const rep = save.player.reputation ?? 0
  const targetGirl = [...save.girls].sort((a, b) => b.lewdness + b.obedience - (a.lewdness + a.obedience))[0]
  const vip: Guest = {
    id: `vip-banquet-d${save.currentDay}`,
    name: '奥蕾莉亚公爵特使',
    race: '大贵族·王都特使',
    personality: '眼界极高、挥金如土，只为最顶级的欢愉买单',
    traits: ['挥金如土', '挑剔入骨'],
    desires,
    desireKind: profile.kind,
    desireService: profile.service,
    prefRace: targetGirl?.race,
    prefOutfit: pickOutfitPref(() => 0.25),
    guestClass: 'noble',
    demand: 10,
    budget: 420 + Math.round(rep * 2.2),
    satisfaction: 0,
    visits: 0,
    isVipBanquet: true,
    imageTags: '1man, nobleman, aristocrat, luxurious clothes, gold trim, anime, masterpiece, best quality',
  }
  const ms: MilestoneState = {
    weekIncome: save.milestones?.weekIncome ?? 0,
    missedWeeks: save.milestones?.missedWeeks ?? 0,
    ...(save.milestones?.crisis ? { crisis: true } : {}),
    ...(save.milestones?.lastAssessedWeek !== undefined ? { lastAssessedWeek: save.milestones.lastAssessedWeek } : {}),
    vipAcceptedDay: save.currentDay,
  }
  return {
    ok: true,
    message: `已接下「${vip.name}」的包场请帖！若招待至「极乐」，将额外获赏 ${VIP_BANQUET_BONUS_GOLD}G 与「夜宴宠臣」称号`,
    save: {
      ...save,
      milestones: ms,
      dailyGuests: [vip, ...(save.dailyGuests ?? [])],
    },
  }
}

// ─── 「本馆头牌」评定与加冕仪式 ────────────────────────────────────────────────

export interface HeadlinerCheck {
  eligible: boolean
  masteredSkills: SkillKey[]
  affectionOk: boolean
  devotionOk: boolean
  reasons: string[]
}

const ALL_CHECK_SKILLS: SkillKey[] = [...SERVING_SKILL_LIST, 'M性', 'S性']

export function headlinerEligibility(girl: MonstGirl): HeadlinerCheck {
  const masteredSkills = ALL_CHECK_SKILLS.filter((sk) => getSkillRank(girl, sk) === '精通')
  const affectionOk = girl.affection >= 70
  const devotionOk = girl.obedience >= 70 || girl.lewdness >= 70
  const reasons: string[] = []
  if (masteredSkills.length < 2) reasons.push(`精通技能 ${masteredSkills.length}/2`)
  if (!affectionOk) reasons.push(`好感 ${girl.affection}/70`)
  if (!devotionOk) reasons.push(`服从或淫乱需一项满 70（当前 ${girl.obedience}/${girl.lewdness}）`)
  return {
    eligible: masteredSkills.length >= 2 && affectionOk && devotionOk,
    masteredSkills,
    affectionOk,
    devotionOk,
    reasons,
  }
}

export function coronationMonologue(girl: MonstGirl, playerName: string): string {
  const p = `${girl.personality} ${girl.personalityTags}`
  if (/病娇|独占|嫉妒|scheming|monopolizing/i.test(p)) {
    return `「从今往后，整座欢馆最耀眼的花冠归我，而我整个人都只归${playerName}一人……谁也别想越过我半步。」`
  }
  if (/母性|包容|温柔|宠溺|圣女|motherly/i.test(p)) {
    return `「能替${playerName}撑起这座馆的门面，是我最欢喜的事……今夜换我好好犒劳你，好不好？」`
  }
  if (/高傲|傲娇|自尊|女王|tsundere/i.test(p)) {
    return `「哼，本该如此——既然把头牌之位交给了我，我自然会让整座城的名流都拜倒在你的招牌下。」`
  }
  if (/害羞|内向|书卷|胆小|shy/i.test(p)) {
    return `「这顶金冠戴在我头上还有点烫……但只要是${playerName}亲手为我戴上的，我一定会配得上它。」`
  }
  return `「既然接下了${playerName}亲手赐下的头牌金牌，往后每一夜的灯火，我都会替你照得最亮。」`
}

export function crownHeadliner(save: GameSave, girlId: string): {
  ok: true
  save: GameSave
  message: string
  monologue: string
} | { ok: false; error: string } {
  const girl = save.girls.find((g) => g.id === girlId)
  if (!girl) return { ok: false, error: '找不到这名魔物娘' }
  if (girl.isHeadliner) return { ok: false, error: `${girl.name}已经是本馆头牌了` }
  const check = headlinerEligibility(girl)
  if (!check.eligible) return { ok: false, error: `尚未达到头牌评定门槛：${check.reasons.join('、')}` }

  const mono = coronationMonologue(girl, save.player.name)
  const girls = save.girls.map((g) => {
    if (g.id === girlId) {
      const crowned: MonstGirl = { ...g, isHeadliner: true, affection: Math.min(100, g.affection + 5) }
      return addEvent(crowned, {
        day: save.currentDay,
        kind: 'milestone',
        text: `第${save.currentDay}天被馆主亲自加冕为「本馆头牌」`,
        w: 3,
      })
    }
    return g.isHeadliner ? { ...g, isHeadliner: false } : g
  })

  const player = addTitle({ ...save.player, headlinerGirlId: girlId }, '红粉魁首之主')
  return {
    ok: true,
    save: { ...save, player, girls },
    message: `✦「${girl.name}」正式加冕为本馆头牌！今后她挂牌出场时基础满意度固定 +${HEADLINER_SAT_BONUS}`,
    monologue: mono,
  }
}
