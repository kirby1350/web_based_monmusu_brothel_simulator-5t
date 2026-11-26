import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  TRAINING_STAGES, buildTrainingStageContext, trainingTopicHit, resolveTraining, resolveLiveTraining,
} from './resolve-training'
import { initTrainingHeat, trainingHeatTurn } from './arousal'
import { fxGirl } from './prompt-fixtures'

test('P2-1：三段调教上下文与对口关键词判定', () => {
  assert.equal(TRAINING_STAGES.length, 3)
  const ctx0 = buildTrainingStageContext({ direction: 'tame', stageIndex: 0, props: ['whip'], availableProps: ['rack'] })
  assert.ok(ctx0.includes('第 1/3 段「施压试探」') && ctx0.includes('皮鞭') && ctx0.includes('拘束架'))

  const g = fxGirl({ race: '牛娘' })
  assert.equal(trainingTopicHit('命令她双膝跪好抬头', { girl: g, direction: 'tame' }), true)
  assert.equal(trainingTopicHit('拿耳羽轻扫她的耳朵', { girl: g, direction: 'sensitize', zone: '耳朵', props: ['feather'] }), true)
  assert.equal(trainingTopicHit('今天天气真不错', { girl: g, direction: 'drill', skill: '口侍' }), false)
})

test('P2-2：亲自调教走满三段 + 对口命中 + 绝顶时显著优于跳过结算，且可额外推进性癖觉醒', () => {
  const girl = fxGirl({ race: '史莱姆', obedience: 20, lewdness: 55, affection: 40, sceneState: { tentacle: { uses: [], fp: 5, sp: 0 } } })
  const skip = resolveTraining({ girl, direction: 'release', scene: 'tentacle', skip: true, day: 4 })
  const live = resolveLiveTraining(
    { girl, direction: 'release', scene: 'tentacle', day: 4 },
    6,
    80,
    { stageReached: 2, stageTurns: [2, 2, 2], topicHits: 3, climaxes: 2 },
  )
  assert.ok(skip.ok && live.ok)
  // 主项（淫乱）比基础多 +5，好感额外 +1，且触手房 fp 5 + 2（亲和） + 1（深度刻印）= 8 直接觉醒！
  assert.equal(live.delta.lewdness - skip.delta.lewdness, 5)
  assert.equal(live.delta.affection - skip.delta.affection, 1)
  assert.equal(live.awakenedScene, 'tentacle')

  // 特训与敏感开发封顶额外 +6
  const drillBase = resolveTraining({ girl, direction: 'drill', skill: '口侍', skip: false })
  const drillLive = resolveLiveTraining(
    { girl, direction: 'drill', skill: '口侍' },
    6,
    75,
    { stageReached: 2, stageTurns: [1, 3, 2], topicHits: 4, climaxes: 1 },
  )
  assert.equal(drillLive.delta.skillProgress - drillBase.delta.skillProgress, 6)
})

test('P2-3：trainingHeatTurn 按阶段、对口与现场追加道具加速推进兴奋与快感', () => {
  const g = fxGirl({ lewdness: 60, sensitivities: { 耳朵: 80 } })
  const h0 = initTrainingHeat(g)
  const normal = trainingHeatTurn(h0, g, 1, '看着她', '耳朵', { stageIndex: 0, onTopic: false })
  const boosted = trainingHeatTurn(h0, g, 1, '用力拿耳羽研磨敏感耳朵', '耳朵', { stageIndex: 1, onTopic: true, newProps: 1 })
  assert.ok(boosted.girls[g.id].pleasure > normal.girls[g.id].pleasure + 10)
})
