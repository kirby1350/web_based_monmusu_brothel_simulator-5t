import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { GameSave } from './types'
import {
  weeklyGuildTarget, advanceWeeklyMilestone, canInviteVipBanquet, inviteVipBanquet,
  headlinerEligibility, crownHeadliner, HEADLINER_SAT_BONUS, VIP_BANQUET_BONUS_GOLD,
} from './milestones'
import { logService } from './day-summary'
import { resolveService } from './resolve-service'
import { applyServiceToSave } from './settle-session'
import { endDay, BOARD_PER_GIRL } from './hub-logic'
import { emptyMemory, memOf } from './girl-memory'
import { fxGirl, fxGuest, fxPlayer } from './prompt-fixtures'

test('P5-1：周度商会考评——达标奖励声望与精力药；标准难度未达标仅扣声望不罚金；严苛难度连续两周违约触发危机', () => {
  assert.ok(weeklyGuildTarget(1, 1, 'easy') < weeklyGuildTarget(1, 1, 'normal'))
  assert.ok(weeklyGuildTarget(1, 1, 'hard') > weeklyGuildTarget(1, 1, 'normal'))

  // 达标路径（第 7 天累计超过目标）
  let passSave: GameSave = {
    player: { ...fxPlayer, gold: 500, reputation: 20, difficulty: 'normal' },
    girls: [fxGirl()],
    currentDay: 7,
    phase: 'morning',
    milestones: { weekIncome: 200, missedWeeks: 1 },
  }
  passSave = logService(passSave, { girl: '千雪', guest: '王老板', tier: '满意', sat: 80, pay: 100, regular: false })
  const passed = advanceWeeklyMilestone(passSave, passSave.player)
  assert.equal(passed.player.reputation, 25)
  assert.equal(passed.player.inventory?.vigor_potion, 1)
  assert.equal(passed.milestones?.missedWeeks, 0)
  assert.ok(passed.player.titles?.includes('黄金商会优等牌'))

  // 标准难度未达标：软挑战（不扣金币、不进 crisis）
  const softMiss = advanceWeeklyMilestone(
    { player: { ...fxPlayer, gold: 500, reputation: 20, difficulty: 'normal' }, girls: [fxGirl()], currentDay: 7, phase: 'morning', milestones: { weekIncome: 50, missedWeeks: 1 } },
    { ...fxPlayer, gold: 500, reputation: 20, difficulty: 'normal' },
  )
  assert.equal(softMiss.player.gold, 500)
  assert.equal(softMiss.player.reputation, 17)
  assert.equal(softMiss.milestones?.crisis, undefined)

  // 严苛难度连续第 2 周未达标：触发 crisis 并罚没金币
  let hardSave: GameSave = {
    player: { ...fxPlayer, gold: 400, reputation: 30, difficulty: 'hard' },
    girls: [fxGirl()],
    currentDay: 14,
    phase: 'morning',
    milestones: { weekIncome: 20, missedWeeks: 1 },
  }
  hardSave = endDay(hardSave, () => 0.99)
  assert.equal(hardSave.milestones?.crisis, true)
  assert.equal(hardSave.player.gold, 250 - BOARD_PER_GIRL)
})

test('P5-2：双周大贵族包场夜请帖与极乐封赏', () => {
  const girl = fxGirl({
    id: 'qx', name: '千雪', race: '牛娘', bust: 108, waist: 58, hip: 100,
    obedience: 90, lewdness: 90, affection: 85,
    proficiency: { 待客: 90, 手技: 90, 胸侍: 95, 口侍: 90, 身侍: 90 },
    sensitivities: { 耳朵: 80, 阴蒂: 80, 乳房: 85, 唇舌: 80, 小穴: 85 },
  })
  const d13: GameSave = { player: { ...fxPlayer, gold: 500, wardrobe: ['maid', 'bunny', 'qipao', 'nun', 'queen', 'restraint', 'crotchless', 'kimono'] }, girls: [girl], currentDay: 13, phase: 'morning', dailyGuests: [] }
  assert.equal(canInviteVipBanquet(d13), false)

  const d14: GameSave = { ...d13, currentDay: 14 }
  assert.equal(canInviteVipBanquet(d14), true)
  const invited = inviteVipBanquet(d14)
  assert.ok(invited.ok)
  if (!invited.ok) return
  assert.equal(canInviteVipBanquet(invited.save), false)
  const vip = invited.save.dailyGuests![0]
  assert.equal(vip.isVipBanquet, true)
  assert.equal(vip.demand, 10)

  // 达成极乐时额外 +120G 与「夜宴宠臣」称号
  const ecstaticMock = { ...resolveService({ girl, guest: vip, roomLevel: 4, skip: true }), satisfaction: 92, tier: { key: 'ecstatic' as const, label: '极乐', payMult: 1.6, regularChance: 0.75, reputationDelta: 5 } }
  const { save: afterVip, info } = applyServiceToSave(invited.save, 'qx', vip, ecstaticMock, () => 0.99)
  assert.equal(info.vipBanquetBonus, true)
  assert.equal(info.reward, ecstaticMock.reward + VIP_BANQUET_BONUS_GOLD)
  assert.ok(afterVip.player.titles?.includes('夜宴宠臣'))
})

test('P5-3：本馆头牌评定门槛、唯一加冕、永久记忆与出场满意度 +4', () => {
  const rookie = fxGirl({ id: 'r', name: '新人', affection: 40, obedience: 40, proficiency: { 口侍: 60 } })
  assert.equal(headlinerEligibility(rookie).eligible, false)

  const star = fxGirl({
    id: 'qx', name: '千雪', race: '牛娘', personality: '温柔母性大姐姐', personalityTags: 'motherly',
    affection: 80, obedience: 75, lewdness: 70,
    proficiency: { 胸侍: 82, 待客: 78, 手技: 50 },
    memory: emptyMemory(),
  })
  assert.equal(headlinerEligibility(star).eligible, true)

  const guest = fxGuest({ desires: '想要温柔的乳交与深喉服务', prefRace: undefined, prefTrait: undefined, prefOutfit: null })
  const beforeScore = resolveService({ girl: star, guest, skip: false }).satisfaction

  const save: GameSave = { player: { ...fxPlayer }, girls: [star, rookie], currentDay: 18, phase: 'morning' }
  const crowned = crownHeadliner(save, 'qx')
  assert.ok(crowned.ok)
  if (!crowned.ok) return
  const crownedStar = crowned.save.girls[0]
  assert.equal(crownedStar.isHeadliner, true)
  assert.equal(crowned.save.player.headlinerGirlId, 'qx')
  assert.ok(crowned.save.player.titles?.includes('红粉魁首之主'))
  assert.ok(memOf(crownedStar).events.some((e) => e.w === 3 && e.text.includes('本馆头牌')))

  const afterScore = resolveService({ girl: crownedStar, guest, skip: false }).satisfaction
  assert.equal(afterScore - beforeScore, HEADLINER_SAT_BONUS)
})
