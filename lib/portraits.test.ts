import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { GIRL_TEMPLATES, GIRL_TEMPLATE_IMAGES } from './game-data'
import { IMAGE_MODELS, type MonstGirl } from './types'
import { getSettings } from './storage'
import {
  PRESET_PORTRAIT_SLUGS,
  portraitSlug,
  portraitState,
  portraitCandidates,
  resolvePortrait,
  availablePortraitStages,
  type PortraitManifest,
} from './portraits'

function makeGirl(overrides: Partial<MonstGirl> = {}): MonstGirl {
  return {
    ...GIRL_TEMPLATES[0],
    id: 'g-1',
    imageUrl: GIRL_TEMPLATE_IMAGES[0] ?? undefined,
    ...overrides,
  }
}

describe('portraits — PixAI Tsubaki.3 & 5-stage dynamic portrait resolution', () => {
  it('registers Tsubaki.3 (DiT v2) as the default image model', () => {
    assert.equal(IMAGE_MODELS.tsubaki_v3.modelId, '2024383379556065549')
    const def = getSettings()
    assert.equal(def.imageModel, 'tsubaki_v3')
    assert.equal(def.imageProvider, 'pixai')
  })

  it('maps all 12 preset monster girls to canonical slugs via both imageUrl and name+race', () => {
    assert.equal(GIRL_TEMPLATES.length, 12)
    const seen = new Set<string>()
    GIRL_TEMPLATES.forEach((tmpl, idx) => {
      const img = GIRL_TEMPLATE_IMAGES[idx] ?? undefined
      const slugFromImg = portraitSlug({ name: tmpl.name, race: tmpl.race, imageUrl: img })
      const slugFromName = portraitSlug({ name: tmpl.name, race: tmpl.race, imageUrl: undefined })
      assert.ok(slugFromImg, `${tmpl.name} should resolve slug from imageUrl`)
      assert.equal(slugFromImg, slugFromName, `${tmpl.name} imageUrl slug and name+race slug should match`)
      assert.equal(slugFromImg, PRESET_PORTRAIT_SLUGS[tmpl.name]?.slug)
      seen.add(slugFromImg!)
    })
    assert.equal(seen.size, 12)
  })

  it('respects custom snapshot overrides and prevents cross-race name collisions', () => {
    assert.equal(
      portraitSlug({ name: '千雪', race: '牛娘', imageUrl: 'https://cdn.pixai.art/snap-123.webp' }),
      null,
    )
    assert.equal(
      portraitSlug({ name: '千雪', race: '史莱姆娘', imageUrl: undefined }),
      null,
    )
  })

  it('progresses portraitState across corruption tiers, crest boost, live bands, and greeting step cap', () => {
    const pureGirl = makeGirl({ obedience: 15, lewdness: 10 })
    assert.deepEqual(portraitState(pureGirl), { tier: 'pure', climax: false })

    // 淫纹（crest）提升一档
    const crestedGirl = makeGirl({
      obedience: 15,
      lewdness: 10,
      bodyTraits: [{ id: 'crest', source: 'awaken' }],
    })
    assert.deepEqual(portraitState(crestedGirl), { tier: 'shaken', climax: false })

    // 高堕落（均值 80 -> broken），但在 stepIndex === 0 迎客步收敛至 shaken
    const brokenGirl = makeGirl({ obedience: 80, lewdness: 80 })
    assert.deepEqual(portraitState(brokenGirl), { tier: 'broken', climax: false })
    assert.deepEqual(portraitState(brokenGirl, { stepIndex: 0 }), { tier: 'shaken', climax: false })

    // 场内快感档推进：纯洁角色在场内进入「临界」或「高潮」也会切换到对应高热阶段
    assert.deepEqual(portraitState(pureGirl, { band: '慌乱', stepIndex: 2 }), { tier: 'shaken', climax: false })
    assert.deepEqual(portraitState(pureGirl, { band: '临界', stepIndex: 3 }), { tier: 'fallen', climax: false })
    assert.deepEqual(portraitState(pureGirl, { band: '高潮', stepIndex: 3 }), { tier: 'fallen', climax: true })
  })

  it('resolves .webp stages with graceful downward fallback when higher stages are missing', () => {
    const partialManifest: PortraitManifest = {
      qianxue: ['pure.webp', 'shaken.webp'],
    }
    const fallenGirl = makeGirl({ obedience: 60, lewdness: 60 })
    // fallen 尚未生成时回退到 shaken.webp
    const res = resolvePortrait(fallenGirl, partialManifest)
    assert.equal(res.src, '/portraits/qianxue/shaken.webp')
    assert.equal(res.state, 'shaken')

    // 全 5 阶齐全时精确命中对应阶段与 climax
    const fullManifest: PortraitManifest = {
      qianxue: ['pure.webp', 'shaken.webp', 'fallen.webp', 'broken.webp', 'climax.webp'],
    }
    assert.equal(resolvePortrait(fallenGirl, fullManifest).src, '/portraits/qianxue/fallen.webp')
    assert.equal(
      resolvePortrait(fallenGirl, fullManifest, { band: '高潮' }).src,
      '/portraits/qianxue/climax.webp',
    )

    // 画廊返回顺序固定为 矜持 → 动摇 → 沉溺 → 淫堕 → 绝顶
    const stages = availablePortraitStages(fallenGirl, fullManifest)
    assert.deepEqual(
      stages.map((s) => s.label),
      ['矜持', '动摇', '沉溺', '淫堕', '绝顶'],
    )
    assert.ok(portraitCandidates('broken', true).includes('climax'))
  })
})
