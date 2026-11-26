import { test } from 'node:test'
import assert from 'node:assert/strict'
import { checkReply, dialogueLines, leakedLatinWords, pickBetter, proseBody, proseLength, retryNote, withRetryNote } from './prose-guard'
import { safeSetItem } from './storage'

const TRAILER = '\n<!--STATS:{"girls":{"千雪":{"pleasure":8,"stamina":-5}},"satisfaction":12}-->\n<!--ACTIONS:["揉捏乳肉","深吻","她缠紧腰肢"]-->'

test('prose-guard：剥离隐藏数据块计算字数与台词行数，放行合法游戏词 play / ahegao', () => {
  const sample = [
    '暖黄烛光映着熏香软榻，她软糯滚烫的雪腻乳肉贴上胸膛，湿濡香汗顺着锁骨滑落。',
    '「馆主……今天也要好好疼我哦～」',
    '指腹陷进饱满弹嫩的肥臀，她绵软温润的大腿根轻轻磨蹭，「唔嗯……那里有点热……」',
    '「再靠近一点嘛……」「别、别停在这里呀……」',
  ].join('\n') + TRAILER
  assert.ok(!proseBody(sample).includes('STATS'))
  assert.ok(proseLength(sample) > 80)
  assert.equal(dialogueLines(sample), 4)
  assert.equal(leakedLatinWords('来一场激烈的 play，露出 ahegao 神情' + TRAILER), 0)
  assert.ok(leakedLatinWords('First paragraph outline draft count target words' + TRAILER) >= 4)
})

test('prose-guard：重油合格文本 clear 为空；严重偏短 / 英文计划词 / 屌肉 / 过多否定转折触发 clear', () => {
  const body = '温热滑腻的香汗顺着雪腻乳肉滑落，软糯弹嫩的肥臀贴紧床单，滚烫蜜液沾湿丝腿。'.repeat(24) +
    '\n「馆主……好烫……」「唔咕……别盯着看呀……」「腿、腿要软掉了……」「再抱紧一点嘛……」' + TRAILER
  const ok = checkReply(body, { dense: true, stepIndex: 3, expectTrailer: true })
  assert.equal(ok.clear.length, 0, ok.clear.join('; '))
  assert.equal(ok.trailerOk, true)

  const bad = '太短了。不是抗拒，是迎合。不是羞耻，是沉沦。不是害怕，是渴望。屌肉发烫。Word count target paragraph plan.' + TRAILER
  const res = checkReply(bad, { dense: true, stepIndex: 3, expectTrailer: true })
  assert.ok(res.clear.some((x) => x.includes('少于下限')))
  assert.ok(res.clear.some((x) => x.includes('不是X，是Y')))
  assert.ok(res.clear.some((x) => x.includes('英文计划词')))
  assert.ok(res.clear.some((x) => x.includes('屌肉')))

  const note = retryNote(res, { dense: true, stepIndex: 3, expectTrailer: true })
  assert.ok(note.includes('【重写校正') && note.includes('STATS'))
  const msgs = withRetryNote([{ role: 'system', content: 's' }, { role: 'user', content: '行动' }], note)
  assert.ok(msgs[1].content.startsWith('行动') && msgs[1].content.includes('【重写校正'))

  const picked = pickBetter(
    { text: bad, check: res, usable: true },
    { text: body, check: ok, usable: true },
  )
  assert.equal(picked.text, body)
  // 不可用（空白）的一版永远输给可用版
  assert.equal(pickBetter({ text: bad, check: res, usable: true }, { text: '', check: ok, usable: false }).text, bad)
})

test('storage.safeSetItem：遇到 QuotaExceededError 先驱逐开场白缓存重试，仍满时返回友好错误不崩溃', () => {
  const map = new Map<string, string>([['hub_opening_cache', 'big_cache']])
  let limit = 2
  const mockStore = {
    setItem(k: string, v: string) {
      if (!map.has(k) && map.size >= limit) {
        const err = new Error('QuotaExceededError')
        err.name = 'QuotaExceededError'
        throw err
      }
      map.set(k, v)
    },
    removeItem(k: string) { map.delete(k) },
  }
  // 先塞满到 2 个 key
  assert.equal(safeSetItem('app_settings', '{}', mockStore).ok, true)
  // 写第 3 个 key 时触发驱逐 hub_opening_cache 后成功写入
  const evicted = safeSetItem('game_save', '{"ok":1}', mockStore)
  assert.equal(evicted.ok, true)
  if (evicted.ok) assert.equal(evicted.evicted, true)
  assert.equal(map.has('hub_opening_cache'), false)
  assert.equal(map.get('game_save'), '{"ok":1}')

  // 即使无可驱逐项且空间彻底耗尽，也不抛异常而是返回结构化 quota 错误
  limit = 0
  map.clear()
  const full = safeSetItem('game_save', '{"ok":2}', mockStore)
  assert.equal(full.ok, false)
  if (!full.ok) {
    assert.equal(full.quota, true)
    assert.ok(full.error.includes('导出 JSON'))
  }
})
