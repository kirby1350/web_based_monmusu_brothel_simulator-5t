import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  RECOVERY_ITEMS, SCULPT_POTIONS, TRAINING_PROPS, BROTHEL_LEVELS, SERVICE_ROOM_LEVELS, TRAINING_ROOM_LEVELS, DORM_LEVELS, DESIRE_PROFILES, getDesireProfile,
} from './catalog'
import { ANTIDOTE } from './shop'
import { GIFT_OPTIONS } from './hub-logic'
import { GUEST_DESIRES } from './game-engine'
import { resolveService, localRegularImpressions } from './resolve-service'
import { resolveTraining } from './resolve-training'
import { localSummary, addEvent, emptyMemory } from './girl-memory'
import { buildWriteMorePrompt, buildInteractionSystemPrompt, PROSE_BAN } from './prompt-builder'
import { ARCHETYPES } from './archetypes'
import { fxGirl, fxGuest, fxPlayer } from './prompt-fixtures'

test('P0-W1：商店恢复药、塑形药、调教道具、解药、礼物与四项设施全部具备感官风味文案', () => {
  for (const x of [...RECOVERY_ITEMS, ...SCULPT_POTIONS, ...TRAINING_PROPS, ANTIDOTE, ...GIFT_OPTIONS]) {
    assert.ok(x.desc && x.desc.length >= 15, `${x.name} missing desc`)
  }
  for (const table of [BROTHEL_LEVELS, DORM_LEVELS, SERVICE_ROOM_LEVELS, TRAINING_ROOM_LEVELS]) {
    assert.equal(table.length, 4)
    for (const lv of table) assert.ok(lv.name && lv.desc && lv.desc.length >= 10)
  }
})

test('P0-W2：跳过接客摘要融合主服务/装束/play，调教摘要贴合真实场景，补一段带去油禁令与专属部位词', () => {
  const girl = fxGirl({ race: '牛娘', skillRanks: { 胸侍: '精通', 口侍: '熟练', 待客: '熟练' }, bust: 105 })
  const guest = fxGuest({ desires: '想要温柔的乳交与深喉服务', prefOutfit: '制服' })
  const svc = resolveService({ girl, guest, outfit: 'maid', stockings: 'black', plays: ['deepthroat'], roomLevel: 2, skip: true })
  assert.ok(svc.summary.includes('露肩迷你女仆装') && svc.summary.includes('深喉'), svc.summary)

  const onsen = resolveTraining({ girl, direction: 'release', scene: 'onsen', skip: true, day: 3 })
  assert.ok(onsen.ok && onsen.summary.includes('温泉恩宠间') && !onsen.summary.includes('在调教室里'), onsen.ok ? onsen.summary : '')

  const imp = localRegularImpressions(fxGirl({ personality: '病娇独占', personalityTags: 'scheming' }), guest, 90)
  assert.ok(!imp.girlAboutGuest.includes('普通的客人') && imp.girlAboutGuest.includes('馆主'))

  const wm = buildWriteMorePrompt({
    girl, guest, stepsText: '迎客 → 正戏', playNames: ['乳交'], outfitLabel: '女仆装', tierLabel: '极乐', satisfaction: 92,
  })
  assert.ok(wm.includes('【文风禁令') && wm.includes('部位叫法'))
})

test('P0-W3：24 条本地需求均匀覆盖 8 类 DESIRE_PROFILES（每类恰好 3 条），不破坏数值分布', () => {
  assert.equal(GUEST_DESIRES.length, 24)
  assert.equal(new Set(GUEST_DESIRES).size, 24)
  for (const dp of DESIRE_PROFILES) {
    const matched = GUEST_DESIRES.filter((d) => dp.keyword.test(d))
    assert.ok(matched.length >= 3, `${dp.keyword} matched ${matched.length}`)
  }
  for (const d of GUEST_DESIRES) {
    assert.ok(DESIRE_PROFILES.some((dp) => dp.keyword.test(d)), `unmapped desire: ${d}`)
    assert.ok(getDesireProfile(d).service)
  }
})

test('P0-W5/W6：本地心里话区分母性/病娇/傲娇/害羞人格；次要提示词接入 PROSE_BAN；巨乳名店文案修正', () => {
  const mk = (personality: string, personalityTags: string) =>
    addEvent(fxGirl({ affection: 80, lewdness: 65, personality, personalityTags, memory: emptyMemory() }), { day: 2, kind: 'gift', text: '收了首饰', w: 2 })
  const m1 = localSummary(mk('温柔包容的母性大姐姐', 'motherly'))
  const m2 = localSummary(mk('病娇独占', 'monopolizing'))
  const m3 = localSummary(mk('高傲傲娇', 'tsundere'))
  const m4 = localSummary(mk('害羞内向的书虫', 'shy'))
  assert.equal(new Set([m1, m2, m3, m4]).size, 4)

  const ip = buildInteractionSystemPrompt(fxPlayer, fxGirl(), 'chat')
  assert.ok(ip.includes(PROSE_BAN.slice(0, 12)))

  const busty = ARCHETYPES.find((a) => a.id === 'busty')!
  assert.ok(busty.desc.includes('牛娘与犬娘') && !busty.desc.includes('两头牛娘'))
})
