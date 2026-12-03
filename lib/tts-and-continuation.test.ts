import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  voiceProfileFor,
  inferPersonaFromGirl,
  emotionStageForBand,
  pickSpeakerGirl,
  cleanDialogueForSpeech,
} from './tts-voice'
import { isWithdrawTurn, denseStyleBlock } from './prose-bank'
import { buildServiceSystemPrompt, dialogueTurnHint } from './prompt-builder'
import { createServiceSession } from './game-engine'
import { fxPlayer, fxGirl, fxGuest } from './prompt-fixtures'

test('TTS 声线映射：12位预设角色与市场生成角色性格推断准确', () => {
  assert.equal(voiceProfileFor('爱宕').slug, 'atago')
  assert.equal(voiceProfileFor('爱宕').persona, 'ara_onee')
  assert.equal(voiceProfileFor('柴郡').slug, 'cheshire')
  assert.equal(voiceProfileFor('柴郡').persona, 'playful_genki')
  assert.equal(voiceProfileFor('文香').persona, 'shy_whisper')
  assert.equal(voiceProfileFor('露埃拉').persona, 'cool_knight')

  assert.equal(inferPersonaFromGirl({ personality: '胆小害羞、小声说话', race: '蜘蛛娘' }), 'shy_whisper')
  assert.equal(inferPersonaFromGirl({ personality: '慵懒微醺、总是困倦', race: '魅魔' }), 'sleepy_soft')
  assert.equal(inferPersonaFromGirl({ personality: '高傲嘴硬的皇家骑士', race: '龙娘' }), 'cool_knight')
  assert.equal(inferPersonaFromGirl({ personality: '活泼撒娇小恶魔', race: '猫娘' }), 'playful_genki')
})

test('TTS 情绪档位与多角色台词说话人识别、符号清洗', () => {
  assert.equal(emotionStageForBand('从容'), 'pure')
  assert.equal(emotionStageForBand('动摇'), 'shaken')
  assert.equal(emotionStageForBand('慌乱'), 'shaken')
  assert.equal(emotionStageForBand('临界'), 'climax')
  assert.equal(emotionStageForBand('高潮'), 'climax')

  const girls = [
    { id: '1', name: '千雪' },
    { id: '2', name: '柴郡' },
  ]
  const para = '千雪温柔地替他擦汗，柴郡却凑到耳边蹭了蹭：「主人大人，看柴郡这边喵～」'
  const quoteIdx = para.indexOf('「')
  assert.equal(pickSpeakerGirl(girls, para, quoteIdx)?.name, '柴郡')

  assert.equal(
    cleanDialogueForSpeech('「呜……❤不要停——！！」'),
    '呜，不要停！！',
  )
})

test('进行时悬停铁律：接触步未下令拔出时锁死接触，下令拔出或进清洗步才允许退出描写', () => {
  assert.equal(isWithdrawTurn('继续往最深处顶弄', 3), false)
  assert.equal(isWithdrawTurn('缓缓拔出来休息一下', 3), true)
  assert.equal(isWithdrawTurn('打招呼', 0), true)
  assert.equal(isWithdrawTurn('替她擦拭身体', 4), true)

  const holdDense = denseStyleBlock({ stepIndex: 3, climaxAllowed: false, seed: 1, input: '按住她的腰继续往深处顶' })
  assert.ok(holdDense.includes('严禁在结尾写「松开手、缓缓抽出'))
  assert.ok(!holdDense.includes('退出时啵的一声轻响'))

  const withdrawDense = denseStyleBlock({ stepIndex: 3, climaxAllowed: false, seed: 1, input: '先缓缓拔出来看她的反应' })
  assert.ok(withdrawDense.includes('退出时啵的一声轻响'))

  const g = fxGirl()
  const hintHold = dialogueTurnHint([g], { stepIndex: 3, input: '加快速度抽送' })
  assert.ok(hintHold.includes('【进行时悬停锁】'))
  const hintWithdraw = dialogueTurnHint([g], { stepIndex: 3, input: '停手松开她' })
  assert.ok(!hintWithdraw.includes('【进行时悬停锁】'))

  const session = createServiceSession('service', [g], { guest: fxGuest() })
  const sys = buildServiceSystemPrompt(fxPlayer, session, 'standard')
  assert.ok(sys.includes('进行时悬停铁律'))
  assert.ok(sys.includes('未中断的当前姿势/接触'))
})
