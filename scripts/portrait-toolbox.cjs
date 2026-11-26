#!/usr/bin/env node
/**
 * 魔物娘娼馆 · 12 位预设角色 5 阶动态立绘自动生成工具箱 (Brothel Portrait Toolbox)
 *
 * 移植并针对幻想娼馆世界观定制自 web-based-erotic-dungeon-keeper：
 * - 优先使用 PixAI Tsubaki.3 (DiT v2 API + contextImages 跨阶段角色五官/异种特征一致性锁定)
 * - 支持 PixAI Tsubaki v2 与 TensorArt WAI-NSFW-V16 同 Seed 自动回退
 * - 全程保留牛角/牛耳/蛛腿/蛇尾/凤翼/龙角/精灵耳/兔耳/狼耳等魔物娘特征，并严守泌乳门控
 *
 * 用法示例：
 *   node scripts/portrait-toolbox.cjs list
 *   node scripts/portrait-toolbox.cjs check-keys
 *   node scripts/portrait-toolbox.cjs generate 千雪
 *   node scripts/portrait-toolbox.cjs generate 筑摩 --states pure,shaken,fallen,broken,climax
 *   node scripts/portrait-toolbox.cjs generate-missing --concurrency 4
 */

const fs = require('node:fs')
const path = require('node:path')
const { execFileSync } = require('node:child_process')
const { createLoader } = require('./load-ts.cjs')

const ROOT = path.join(__dirname, '..')
const PUBLIC_DIR = path.join(ROOT, 'public')
const PORTRAITS_DIR = path.join(PUBLIC_DIR, 'portraits')

const TSUBAKI_V3_ID = '2024383379556065549'
const TSUBAKI_V2_ID = '1983308862240288769'
const TENSORART_WAI_ID = '943946051788787917'

const ALL_STATES = ['pure', 'shaken', 'fallen', 'broken', 'climax']

function loadEnv() {
  const out = { ...process.env }
  for (const name of ['.env', '.env.local']) {
    const file = path.join(ROOT, name)
    if (!fs.existsSync(file)) continue
    for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
      const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/)
      if (!m) continue
      const val = m[2].replace(/^['"]|['"]$/g, '').trim()
      if (val) out[m[1]] = val
    }
  }
  return out
}

function loadCharacters() {
  const load = createLoader()
  const { GIRL_TEMPLATES, GIRL_TEMPLATE_IMAGES } = load('@/lib/game-data')
  const { PRESET_PORTRAIT_SLUGS } = load('@/lib/portraits')
  const { IMAGE_NEGATIVE_PROMPT } = load('@/lib/image-prompts')
  const { isGentle } = load('@/lib/voice-prompts')

  const all = GIRL_TEMPLATES.map((tpl, i) => {
    const meta = PRESET_PORTRAIT_SLUGS[tpl.name]
    const slug = meta?.slug || (GIRL_TEMPLATE_IMAGES[i] || '').replace(/^\/presets\/|\.[^.]+$/g, '') || tpl.name
    const lactates = tpl.race === '牛娘' || /\blactation\b/i.test(tpl.bodyTags || '')
    const gentle = isGentle(tpl)
    return {
      preset: tpl,
      name: tpl.name,
      race: tpl.race,
      slug,
      lactates,
      gentle,
    }
  })
  return { all, negativePrompt: IMAGE_NEGATIVE_PROMPT }
}

// 场景环境背景旧标签过滤（统一替换为暗金丝绒娼馆暖烛氛围，保证 12 人画风统一）
const SCENE_BG_RE = /^(?:barn|laboratory|forest|bamboo forest|night|full moon|parfait|ice cream|holding spoon|notebook|ootachi|holding ootachi)$/i
// 高阶褪衣时需要剥离的完整上衣标签（保留异种角/耳/尾/翼与发饰/项圈/丝袜等锚点）
const UPPER_GARMENT_RE = /^(?:white frilled dress|long dress|white dress|red and black dress|white and green dress|elegant dress|black kimono|red kimono|black and red kimono|short kimono|white shirt|long sleeves|red corset|red corset vest|white military uniform|open jacket|oversized lab coat|open coat|maid|blue and white maid dress|white top|covered body|frilled apron|naked apron|light blue apron|pleated red skirt|black skirt|white pencil skirt)$/i
const CALM_EXPR_RE = /^(?:gentle smile|calm smile|closed-eye smile|seductive smile|mischievous smile|smug grin|smile|calm|shy|sleepy eyes)$/i

function buildStatePrompt(entry, state) {
  const { preset, lactates, gentle } = entry
  const rawTags = (preset.imageTags || '')
    .split(',')
    .map((t) => t.trim())
    .filter((t) => t && !SCENE_BG_RE.test(t) && !/^lactation$|^milk$/i.test(t))

  const framing = [
    'masterpiece, best quality, amazing quality',
    'upper body, cowboy shot, front view, centered composition, looking at viewer',
    'luxury velvet brothel boudoir, warm amber candlelight, dark crimson silk drapes, soft rim lighting, glossy skin, detailed anime illustration',
  ]

  if (state === 'pure') {
    return [
      ...framing,
      ...rawTags,
      'adult, composed expression, subtle alluring smile, poised posture, intact outfit',
    ].join(', ')
  }

  const exprCleaned = rawTags.filter((t) => !CALM_EXPR_RE.test(t))

  if (state === 'shaken') {
    return [
      ...framing,
      ...exprCleaned,
      'adult, blush, light sweat, flustered expression, furrowed brows, biting lower lip, slightly loose collar, trembling',
    ].join(', ')
  }

  if (state === 'fallen') {
    return [
      ...framing,
      ...exprCleaned,
      'adult, disheveled clothes, open clothes, off shoulder, clothes pulled down, exposed breasts, nipples, deep blush, glistening sweat, half-closed eyes, parted lips, heavy breathing, seductive gaze',
      ...(lactates ? ['lactation, slight milk drip'] : []),
    ].join(', ')
  }

  const strippedTags = exprCleaned.filter((t) => !UPPER_GARMENT_RE.test(t))
  if (state === 'broken') {
    const brokenExpr = gentle
      ? 'lovestruck eyes, heart-shaped pupils, soft pleading expression, tears of bliss, parted lips, saliva trail, devoted surrender'
      : 'ahegao, heart-shaped pupils, half-closed eyes, open mouth, tongue out, saliva trail, tears of pleasure'
    return [
      ...framing,
      ...strippedTags,
      `adult, clothes around waist, topless, bare breasts, puffy nipples, ${brokenExpr}, heavy blush, drenched in sweat, steaming body, glowing pink lewd crest on lower abdomen`,
      ...(lactates ? ['lactation, milk dripping from nipples'] : []),
    ].join(', ')
  }

  // climax
  return [
    ...framing,
    ...strippedTags,
    'adult, undressed, topless, bare breasts, nipples, climax, intense ecstasy, head tilted back, arched back, eyes half-closed, heart-shaped pupils, tears of pleasure, open mouth, heavy blush, sweat droplets, trembling',
    ...(lactates ? ['lactation, spraying milk'] : []),
  ].join(', ')
}

async function generateViaPixaiV2({ apiKey, prompt, negativePrompt, contextImages = [] }) {
  const body = {
    modelVersionId: TSUBAKI_V3_ID,
    prompt,
    negativePrompt,
    aspectRatio: '2:3',
    ...(contextImages.length ? { contextImages } : {}),
  }
  const res = await fetch('https://api.pixai.art/v2/image/create', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
    body: JSON.stringify(body),
  })
  if (!res.ok) {
    const text = await res.text()
    const err = new Error(`PixAI v2 提交失败 (${res.status}): ${text}`)
    err.status = res.status
    throw err
  }
  const task = await res.json()
  const taskId = task.id
  if (!taskId) throw new Error(`PixAI v2 未返回 taskId: ${JSON.stringify(task)}`)
  for (let i = 0; i < 150; i++) {
    await new Promise((r) => setTimeout(r, 2000))
    const poll = await fetch(`https://api.pixai.art/v2/task/${taskId}`, {
      headers: { Authorization: `Bearer ${apiKey}` },
    })
    if (!poll.ok) throw new Error(`PixAI v2 轮询失败 (${poll.status}): ${await poll.text()}`)
    const data = await poll.json()
    if (data.status === 'completed') {
      const url = data.outputs?.mediaUrls?.[0]
      const mediaId = data.outputs?.mediaIds?.[0] || null
      if (!url) throw new Error(`PixAI v2 完成但无 mediaUrls: ${JSON.stringify(data)}`)
      return { url, mediaId, provider: 'pixai-v3' }
    }
    if (data.status === 'failed' || data.status === 'cancelled') {
      throw new Error(`PixAI v2 任务失败: ${JSON.stringify(data)}`)
    }
  }
  throw new Error('PixAI v2 生成超时 (300s)')
}

async function generateViaPixaiV1({ apiKey, prompt, negativePrompt }) {
  const res = await fetch('https://api.pixai.art/v1/task', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
    body: JSON.stringify({
      parameters: {
        prompts: prompt,
        negativePrompts: negativePrompt,
        modelId: TSUBAKI_V2_ID,
        width: 832,
        height: 1248,
        batchSize: 1,
      },
    }),
  })
  if (!res.ok) {
    const text = await res.text()
    const err = new Error(`PixAI v1 提交失败 (${res.status}): ${text}`)
    err.status = res.status
    throw err
  }
  const task = await res.json()
  const taskId = task.id
  for (let i = 0; i < 150; i++) {
    await new Promise((r) => setTimeout(r, 2000))
    const poll = await fetch(`https://api.pixai.art/v1/task/${taskId}`, {
      headers: { Authorization: `Bearer ${apiKey}` },
    })
    if (!poll.ok) throw new Error(`PixAI v1 轮询失败 (${poll.status})`)
    const data = await poll.json()
    if (data.status === 'completed') {
      const url = data.outputs?.mediaUrls?.[0]
      if (!url) throw new Error('PixAI v1 完成但无图片 URL')
      return { url, mediaId: null, provider: 'pixai-v2' }
    }
    if (data.status === 'failed') throw new Error('PixAI v1 任务失败')
  }
  throw new Error('PixAI v1 生成超时')
}

async function generateViaTensorArt({ apiKey, prompt, negativePrompt, seed = -1 }) {
  const requestId = Array.from({ length: 18 }, () => Math.floor(Math.random() * 10)).join('')
  const res = await fetch('https://ap-east-1.tensorart.cloud/v1/jobs', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
    body: JSON.stringify({
      request_id: requestId,
      stages: [
        { type: 'INPUT_INITIALIZE', inputInitialize: { seed, count: 1 } },
        {
          type: 'DIFFUSION',
          diffusion: {
            width: 832,
            height: 1248,
            prompts: [{ text: prompt }],
            negativePrompts: [{ text: negativePrompt }],
            sdModel: TENSORART_WAI_ID,
            sdVae: 'ae.sft',
            sampler: 'Euler a',
            steps: 28,
            cfgScale: 6.5,
            clipSkip: 2,
          },
        },
      ],
    }),
  })
  if (!res.ok) throw new Error(`TensorArt 提交失败 (${res.status}): ${await res.text()}`)
  const created = await res.json()
  const jobId = created?.job?.id
  if (!jobId) throw new Error(`TensorArt 未返回 jobId: ${JSON.stringify(created)}`)
  for (let i = 0; i < 150; i++) {
    await new Promise((r) => setTimeout(r, 2000))
    const poll = await fetch(`https://ap-east-1.tensorart.cloud/v1/jobs/${jobId}`, {
      headers: { Authorization: `Bearer ${apiKey}` },
    })
    if (!poll.ok) throw new Error(`TensorArt 轮询失败 (${poll.status})`)
    const data = await poll.json()
    const status = data?.job?.status
    if (status === 'SUCCESS') {
      const img = data?.job?.successInfo?.images?.[0]
      if (!img?.url) throw new Error('TensorArt 完成但无图片 URL')
      const usedSeed = Number(img?.seed ?? seed)
      return { url: img.url, mediaId: null, seed: Number.isFinite(usedSeed) ? usedSeed : seed, provider: 'tensorart-wai-v16' }
    }
    if (status === 'FAILED') throw new Error(`TensorArt 生成失败: ${JSON.stringify(data?.job)}`)
  }
  throw new Error('TensorArt 生成超时')
}

async function downloadFile(url, destPath) {
  const res = await fetch(url)
  if (!res.ok) throw new Error(`下载图片失败 (${res.status}): ${url}`)
  const buf = Buffer.from(await res.arrayBuffer())
  fs.mkdirSync(path.dirname(destPath), { recursive: true })
  fs.writeFileSync(destPath, buf)
}

function convertToWebp(inputPath, outputWebpPath) {
  fs.mkdirSync(path.dirname(outputWebpPath), { recursive: true })
  execFileSync('convert', [inputPath, '-quality', '86', outputWebpPath], { stdio: 'pipe' })
}

function parseArgs(argv) {
  const positional = []
  const flags = {}
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a.startsWith('--')) {
      const key = a.slice(2)
      const next = argv[i + 1]
      if (next && !next.startsWith('--')) {
        flags[key] = next
        i++
      } else {
        flags[key] = 'true'
      }
    } else {
      positional.push(a)
    }
  }
  return { cmd: positional[0] || 'list', target: positional[1], flags }
}

async function cmdCheckKeys(env) {
  console.log('=== 图片生成 API 密钥状态检测 ===')
  if (env.PIXAI_API_KEY) {
    const r = await fetch('https://api.pixai.art/v2/task/0000000000000000000', {
      headers: { Authorization: `Bearer ${env.PIXAI_API_KEY}` },
    })
    if (r.status === 401) console.log('PixAI (PIXAI_API_KEY): ❌ Token 无效 (401)')
    else console.log(`PixAI (PIXAI_API_KEY): ✅ 已就绪 (HTTP ${r.status}，支持 Tsubaki.3 [${TSUBAKI_V3_ID}])`)
  } else {
    console.log('PixAI (PIXAI_API_KEY): ⚪ 未设置')
  }
  if (env.TENSORART_API_KEY) {
    const r = await fetch('https://ap-east-1.tensorart.cloud/v1/jobs/0', {
      headers: { Authorization: `Bearer ${env.TENSORART_API_KEY}` },
    })
    if (r.status === 401 || r.status === 403) console.log(`TensorArt (TENSORART_API_KEY): ❌ 鉴权失败 (${r.status})`)
    else console.log(`TensorArt (TENSORART_API_KEY): ✅ 已就绪 (HTTP ${r.status}，支持 WAI-NSFW-V16 [${TENSORART_WAI_ID}])`)
  } else {
    console.log('TensorArt (TENSORART_API_KEY): ⚪ 未设置')
  }
}

function cmdList() {
  const { all } = loadCharacters()
  console.log(`共 ${all.length} 名预设魔物娘动态立绘覆盖概览：`)
  for (const c of all) {
    const sub = path.join(PORTRAITS_DIR, c.slug)
    const states = fs.existsSync(sub)
      ? ALL_STATES.filter((s) => fs.existsSync(path.join(sub, `${s}.webp`)) || fs.existsSync(path.join(sub, `${s}.png`)))
      : []
    console.log(
      `  ${c.name.padEnd(6, '　')} [${c.race.padEnd(4, '　')}] (${c.slug.padEnd(13)}) | 动态立绘(${states.length}/5): ${states.length ? states.join(', ') : '待生成'}`,
    )
  }
}

async function cmdGenerate(target, flags, env) {
  if (!target) throw new Error('请指定角色名或 slug，例如：node scripts/portrait-toolbox.cjs generate 千雪')
  const { all, negativePrompt } = loadCharacters()
  const entry = all.find((c) => c.name === target || c.slug === target)
  if (!entry) throw new Error(`找不到角色「${target}」。可运行 list 查看全部角色。`)

  const providerPref = flags.provider || 'auto'
  const pixaiModel = flags.model || 'v3'
  const states = (flags.states ? flags.states.split(',') : ALL_STATES).map((s) => s.trim()).filter(Boolean)
  for (const s of states) {
    if (!ALL_STATES.includes(s)) throw new Error(`未知状态「${s}」，仅支持：${ALL_STATES.join(', ')}`)
  }

  const subDir = path.join(PORTRAITS_DIR, entry.slug)
  const metaPath = path.join(subDir, '.toolbox-meta.json')
  const meta = fs.existsSync(metaPath) ? JSON.parse(fs.readFileSync(metaPath, 'utf8')) : {}
  let refMediaId = flags['ref-media'] || meta.pureMediaId || null
  let lockedSeed = flags.seed ? Number(flags.seed) : (meta.seed || Math.floor(10000000 + Math.random() * 89999999))
  let activeProvider = providerPref

  if (activeProvider === 'auto') {
    if (env.PIXAI_API_KEY) {
      const probe = await fetch('https://api.pixai.art/v2/task/0000000000000000000', {
        headers: { Authorization: `Bearer ${env.PIXAI_API_KEY}` },
      })
      if (probe.status !== 401) activeProvider = 'pixai'
      else if (env.TENSORART_API_KEY) {
        console.warn('⚠️ PIXAI_API_KEY 401，自动回退 TensorArt WAI-NSFW-V16 同 Seed 生成')
        activeProvider = 'tensorart'
      } else throw new Error('PIXAI_API_KEY 无效且无备用源')
    } else if (env.TENSORART_API_KEY) activeProvider = 'tensorart'
    else throw new Error('未检测到 PIXAI_API_KEY 或 TENSORART_API_KEY')
  }

  for (const state of states) {
    const prompt = buildStatePrompt(entry, state)
    let result
    if (activeProvider === 'pixai') {
      if (pixaiModel === 'v3') {
        const ctxImgs = state !== 'pure' && refMediaId ? [refMediaId] : []
        try {
          result = await generateViaPixaiV2({ apiKey: env.PIXAI_API_KEY, prompt, negativePrompt, contextImages: ctxImgs })
        } catch (err) {
          // 若 PixAI 额度不足且配置了 TensorArt，平滑回退至 TensorArt 继续完成
          if (/credits not enough|insufficient|balance|402/i.test(String(err.message || err)) && env.TENSORART_API_KEY) {
            console.warn(`  ⚠️ PixAI 额度不足，自动切换 TensorArt 继续生成 ${entry.slug}:${state}`)
            activeProvider = 'tensorart'
            result = await generateViaTensorArt({ apiKey: env.TENSORART_API_KEY, prompt, negativePrompt, seed: lockedSeed })
          } else throw err
        }
        if (state === 'pure' && result.mediaId) {
          refMediaId = result.mediaId
          meta.pureMediaId = refMediaId
        }
      } else {
        result = await generateViaPixaiV1({ apiKey: env.PIXAI_API_KEY, prompt, negativePrompt })
      }
    } else {
      result = await generateViaTensorArt({ apiKey: env.TENSORART_API_KEY, prompt, negativePrompt, seed: lockedSeed })
      if (result.seed && result.seed > 0) {
        lockedSeed = result.seed
        meta.seed = lockedSeed
      }
    }

    const rawTmp = path.join(subDir, `.tmp-${state}.png`)
    const finalWebp = path.join(subDir, `${state}.webp`)
    await downloadFile(result.url, rawTmp)
    convertToWebp(rawTmp, finalWebp)
    fs.unlinkSync(rawTmp)
    meta.updatedAt = new Date().toISOString()
    meta.lastProvider = result.provider
    fs.writeFileSync(metaPath, JSON.stringify(meta, null, 2) + '\n')
    console.log(`  [${entry.slug}:${state}] ✅ 已保存 -> public/portraits/${entry.slug}/${state}.webp (${result.provider})`)
  }

  if (flags['skip-manifest'] !== 'true') {
    execFileSync(process.execPath, [path.join(__dirname, 'build-portraits-manifest.cjs')], { stdio: 'inherit' })
  }
}

async function withRetry(fn, label, retries = 2) {
  let lastErr
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      return await fn()
    } catch (err) {
      lastErr = err
      console.warn(`  ⚠️ ${label} 第 ${attempt + 1} 次尝试失败: ${err.message || err}`)
      if (attempt < retries) await new Promise((r) => setTimeout(r, 4000 * (attempt + 1)))
    }
  }
  throw lastErr
}

async function cmdGenerateMissing(flags, env) {
  const { all } = loadCharacters()
  const concurrency = Math.max(1, Math.min(6, Number(flags.concurrency || 4)))
  const jobs = []
  for (const c of all) {
    const sub = path.join(PORTRAITS_DIR, c.slug)
    const missing = ALL_STATES.filter(
      (s) => !fs.existsSync(path.join(sub, `${s}.webp`)) && !fs.existsSync(path.join(sub, `${s}.png`)),
    )
    if (missing.length > 0) jobs.push({ entry: c, missing })
  }
  if (jobs.length === 0) {
    console.log('🎉 全部 12 名预设魔物娘的 5 阶动态立绘均已齐全！')
    execFileSync(process.execPath, [path.join(__dirname, 'build-portraits-manifest.cjs')], { stdio: 'inherit' })
    return
  }
  console.log(`=== 批量生成缺失魔物娘 5 阶立绘：共 ${jobs.length} 名角色，并发数 ${concurrency} ===`)
  let cursor = 0
  const failed = []
  async function worker(workerId) {
    while (cursor < jobs.length) {
      const idx = cursor++
      const job = jobs[idx]
      console.log(`[Worker ${workerId}] (${idx + 1}/${jobs.length}) 生成「${job.entry.name}」(${job.entry.slug}): ${job.missing.join(', ')}`)
      try {
        // 保证 pure 先跑以拿到 pureMediaId 锁定五官一致性
        const ordered = [...job.missing].sort((a, b) => (a === 'pure' ? -1 : b === 'pure' ? 1 : 0))
        for (const st of ordered) {
          await withRetry(
            () => cmdGenerate(job.entry.slug, { ...flags, states: st, 'skip-manifest': 'true' }, env),
            `${job.entry.slug}:${st}`,
            2,
          )
        }
      } catch (err) {
        console.error(`❌ [Worker ${workerId}] 「${job.entry.name}」失败:`, err.message || err)
        failed.push(job.entry.name)
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, jobs.length) }, (_, i) => worker(i + 1)))
  execFileSync(process.execPath, [path.join(__dirname, 'build-portraits-manifest.cjs')], { stdio: 'inherit' })
  if (failed.length > 0) throw new Error(`以下角色部分阶段未完成: ${failed.join('、')}`)
  console.log('🎉 全部 12 名预设魔物娘 5 阶动态立绘生成完毕！')
}

async function main() {
  const env = loadEnv()
  const { cmd, target, flags } = parseArgs(process.argv.slice(2))
  if (cmd === 'list') return cmdList()
  if (cmd === 'check-keys') return await cmdCheckKeys(env)
  if (cmd === 'generate') return await cmdGenerate(target, flags, env)
  if (cmd === 'generate-missing') return await cmdGenerateMissing(flags, env)
  throw new Error(`未知子命令「${cmd}」。支持：list | check-keys | generate <角色名或slug> | generate-missing`)
}

main().catch((err) => {
  console.error('❌', err.message || err)
  process.exit(1)
})
