import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { GameSave } from './types'
import { advanceHouseEvents, resolveHouseEventChoice, attachRegularContracts, isContractFulfilled } from './house-events'
import { resolveService } from './resolve-service'
import { applyServiceToSave } from './settle-session'
import { emptyMemory, memOf } from './girl-memory'
import { fxGirl, fxGuest, fxPlayer } from './prompt-fixtures'

test('P4-1：高好感病娇角色连续两日未出场且馆主偏宠他人时触发吃醋抉择，支持哄慰与立规两分支', () => {
  const akagi = fxGirl({ id: 'akagi', name: '赤城', race: '狐娘', personality: '病娇独占', personalityTags: 'scheming', affection: 75, obedience: 40, memory: emptyMemory() })
  const qx = fxGirl({ id: 'qx', name: '千雪', race: '牛娘', affection: 60, memory: emptyMemory() })
  let save: GameSave = {
    player: { ...fxPlayer, gold: 500 },
    girls: [akagi, qx],
    currentDay: 4,
    phase: 'morning',
    appearedToday: ['qx'],
    houseEvents: { idleStreak: { akagi: 1, qx: 0 } },
  }
  const step = advanceHouseEvents(save, save.girls, 5)
  assert.equal(step.houseEvents?.pending?.kind, 'jealousy')
  assert.equal(step.houseEvents?.pending?.girlId, 'akagi')

  save = { ...save, currentDay: 5, houseEvents: step.houseEvents }
  const pampered = resolveHouseEventChoice(save, 'pamper')
  assert.equal(pampered.save.houseEvents?.pending, null)
  assert.equal(pampered.save.girls[0].affection, 80)
  assert.equal(pampered.save.girls[1].affection, 58)
  assert.ok(memOf(pampered.save.girls[0]).events.some((e) => e.text.includes('哄好了')))

  const disciplined = resolveHouseEventChoice(save, 'discipline')
  assert.equal(disciplined.save.girls[0].obedience, 46)
  assert.equal(disciplined.save.girls[0].affection, 72)
})

test('P4-2：高阶宿舍（Lv3+）触发前辈夜话带教，提升新人熟练度并写入双方记忆', () => {
  const senior = fxGirl({ id: 's', name: '千雪', affection: 65, proficiency: { 胸侍: 68 }, memory: emptyMemory() })
  const junior = fxGirl({ id: 'j', name: '筑摩', affection: 30, proficiency: { 胸侍: 20 }, memory: emptyMemory() })
  const save: GameSave = {
    player: { ...fxPlayer, dormLevel: 3 },
    girls: [senior, junior],
    currentDay: 6,
    phase: 'morning',
    appearedToday: ['s'],
  }
  const step = advanceHouseEvents(save, save.girls, 7)
  assert.equal(step.houseEvents?.pending?.kind, 'mentor')
  assert.equal(step.houseEvents?.pending?.skill, '胸侍')
  assert.ok((step.girls[1].proficiency?.['胸侍'] ?? 0) > 20)
  assert.ok(memOf(step.girls[0]).events.some((e) => e.text.includes('指点了筑摩')))
  assert.ok(memOf(step.girls[1]).events.some((e) => e.text.includes('千雪传授')))

  const encouraged = resolveHouseEventChoice({ ...save, currentDay: 7, girls: step.girls, houseEvents: step.houseEvents }, 'encourage_junior')
  assert.ok((encouraged.save.girls[1].proficiency?.['胸侍'] ?? 0) > (step.girls[1].proficiency?.['胸侍'] ?? 0))
})

test('P4-3：熟客回访生成专属指名契约，按约换装且满意达标后赏金 ×1.5 并写入记忆', () => {
  const girl = fxGirl({ id: 'qx', name: '千雪', race: '牛娘', obedience: 80, lewdness: 70, skillRanks: { 胸侍: '精通', 待客: '精通', 手技: '熟练' }, memory: emptyMemory() })
  const reg = fxGuest({
    id: 'reg1', name: '瓦伦子爵', visits: 2, satisfaction: 85, prefOutfit: '制服',
    desires: '想要温柔的乳交与深喉服务',
    memories: { 千雪: { guestAboutGirl: '极佳', girlAboutGuest: '阔绰', visitCount: 2 } },
  })
  const [withContract] = attachRegularContracts([reg], [girl], ['maid'], 4)
  assert.ok(withContract.contract)
  assert.equal(withContract.contract?.girlName, '千雪')
  assert.equal(withContract.contract?.outfit, 'maid')
  assert.equal(isContractFulfilled(withContract, girl, 82, { outfit: 'maid' }), true)
  assert.equal(isContractFulfilled(withContract, girl, 82, { outfit: 'regular' }), false)

  const svc = resolveService({ girl, guest: withContract, outfit: 'maid', skip: true })
  assert.ok(svc.satisfaction >= 70)
  const baseSave: GameSave = { player: { ...fxPlayer, gold: 100, wardrobe: ['maid'] }, girls: [girl], currentDay: 4, phase: 'morning', dailyGuests: [withContract], regulars: [reg] }
  const { save: settled, info } = applyServiceToSave(baseSave, 'qx', withContract, svc, () => 0.99, { outfit: 'maid' })
  assert.equal(info.contractFulfilled, true)
  assert.equal(info.reward, Math.round(svc.reward * 1.5))
  assert.ok(memOf(settled.girls[0]).events.some((e) => e.text.includes('专属指名契约')))
})
