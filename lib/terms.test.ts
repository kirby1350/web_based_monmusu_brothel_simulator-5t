import { test } from 'node:test'
import assert from 'node:assert/strict'
import { capViolations, detectTermCommands, resolveTerms } from './terms'
import { MM_TERMS, mmProfile } from './terms-canon'
import { mmTerms, mmTermsLine, mmBodyTerms, mmBodyTermsLine, termCommandsFor, applyTermCommands, corruptionOf } from './terms-mm'
import { MM_BODY_TERMS, BODY_STAGES } from './body-terms-mm'
import { GIRL_TEMPLATES } from './game-data'
import { grantBodyTrait } from './body-traits'
import { moanTierLine, dialogueStateLine, dialogueTurnHint } from './prompt-builder'
import type { MonstGirl } from './types'

test('原作角色默认称呼不越界（母猪 / 肉便器只在崩坏档，千雪封顶妈妈的骚奶）', () => {
  for (const [name, p] of Object.entries(MM_TERMS)) assert.deepEqual(capViolations(p), [], name)
  const c = Object.entries(MM_TERMS).find(([n]) => n.includes('千雪'))
  assert.ok(c && c[1].maternal)
})

test('器官随快感临时、自称随堕落永久', () => {
  const p = Object.values(MM_TERMS)[0]
  const low = resolveTerms(p, undefined, { corruption: 10, pleasure: 0, now: 0 })
  const hot = resolveTerms(p, undefined, { corruption: 10, pleasure: 99, now: 0 })
  assert.equal(low.self.value, hot.self.value)
  assert.ok(hot.arousalTier > low.arousalTier)
  const deep = resolveTerms(p, undefined, { corruption: 90, pleasure: 0, now: 0 })
  assert.equal(deep.corruptTier, 3)
})

test('改称呼命令会被记住并写进本回合称呼', () => {
  assert.ok(detectTermCommands('以后叫自己小母狗').some((c) => c.slot === 'self' && c.value === '小母狗'))
  const g = { id: 'a', name: '测试娘', obedience: 30, lewdness: 30 } as MonstGirl
  const [hit] = termCommandsFor([g], '以后叫我主人。')
  assert.ok(hit)
  const g2 = applyTermCommands(g, hit.cmds, 'command')
  assert.equal(mmTerms(g2).player.value, '主人')
  assert.ok(mmTermsLine(g2).includes('叫馆主「主人」'))
  assert.equal(corruptionOf(g), 30)
  assert.ok(mmProfile({ name: '无名' }).self.length === 4)
})

test('专属部位叫法：12 位预设角色五阶段齐全，泌乳与催乳药联动，自建同名不同族不误用', () => {
  for (const tpl of GIRL_TEMPLATES) {
    const p = MM_BODY_TERMS[tpl.name]
    assert.ok(p, tpl.name)
    assert.equal(p.race, tpl.race)
    for (const st of BODY_STAGES) {
      const s = p.stages[st]
      assert.ok(s.breast && s.nipple && s.pussy && s.line, `${tpl.name} ${st}`)
      assert.ok((s.alts?.length ?? 0) >= 2, `${tpl.name} ${st} alts`)
      if (tpl.name === '千雪') assert.doesNotMatch(`${s.breast}|${s.pussy}|${s.line}`, /母猪|肉便器/, '千雪不自贬母猪/肉便器')
    }
  }
  const taihou = { ...GIRL_TEMPLATES.find((t) => t.name === '大凤')!, id: 'taihou' } as MonstGirl
  const line0 = mmBodyTermsLine(taihou, { band: '慌乱', day: 1 })
  assert.match(line0, /【部位叫法·大凤·/)
  assert.match(line0, /她不泌乳，不要写乳汁/)
  // 喝了催乳药后不再禁止乳汁，且补上乳汁叫法
  const lactatingTaihou = grantBodyTrait(taihou, 'lactation', 'potion', 1)
  const line1 = mmBodyTermsLine(lactatingTaihou, { band: '慌乱', day: 1 })
  assert.doesNotMatch(line1, /她不泌乳/)
  assert.match(line1, /乳汁叫/)
  // 自建同名但不同种族的角色不套用原作专属部位词
  const custom = { ...taihou, race: '猫娘' }
  assert.equal(mmBodyTerms(custom), null)
})

test('实时淫叫分档与台词刻度锚点：迎客/清洗非接触收束，接触步随档位递进', () => {
  const fumika = { ...GIRL_TEMPLATES.find((t) => t.name === '文香')!, id: 'f' } as MonstGirl
  assert.match(moanTierLine([fumika], { f: '慌乱' }, 0), /迎客（非接触步）.*不用长串淫叫/)
  assert.match(moanTierLine([fumika], { f: '高潮' }, 4), /清洗（余韵温存步）.*不再新写高潮嚎叫/)
  assert.match(moanTierLine([fumika], { f: '慌乱' }, 3), /文香（慌乱档）/)
  const state = dialogueStateLine([fumika], { bands: { f: '动摇' }, stepIndex: 2, day: 1 })
  assert.match(state, /【台词与数值实时联动/)
  assert.match(state, /【部位叫法·文香·/)
  assert.match(dialogueTurnHint([fumika], { bands: { f: '慌乱' }, stepIndex: 3 }), /【台词刻度锚点】.*文香.*忽略前几轮/)
})
