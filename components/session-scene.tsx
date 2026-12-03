'use client'

// 亲自上场的对话场景（阶段 2：整段搬自旧 service-screen，阶段 3 再改成步骤条）
import { useState, useCallback, useRef, useEffect } from 'react'
import { Loader2, Send, ChevronRight, Shirt, Plus, Check, Camera, X } from 'lucide-react'
import { MonstGirl, Guest, ChatMessage, ServiceSession, AppSettings, Player, OutfitId, StockingId, SceneId, SensitivityZone, SkillKey, TrainingDirection } from '@/lib/types'
import { getScene, detectShadowTrigger } from '@/lib/scenes'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { ImageDisplay } from '@/components/image-display'
import { StatePortrait } from '@/components/state-portrait'
import { ChatEngine, ChatEngineHandle, type SendOpts } from '@/components/chat-engine'
import { SuggestionBar } from '@/components/suggestion-bar'
import { getStepActions } from '@/lib/custom-props'
import { stepActionsWithPlays } from '@/lib/service-flows'
import { buildServiceSystemPrompt, buildOpeningDialoguePrompt, buildSuggestionPrompt, type SuggestionCtx, buildBehaviourLines, stepBehaviour, buildTrainingOpeningPrompt, dialogueTurnHint } from '@/lib/prompt-builder'
import {
  createServiceSession, applyStatDelta, estimateStatDelta, parseStatsFromReply, getGirlDelta,
  parseActionsFromReply, computeInitialSatisfaction,
} from '@/lib/game-engine'
import { parseLooseJson, cn } from '@/lib/utils'
import { OUTFITS, STOCKINGS, TRAINING_PROPS, STEP_MAX, sensitivityLevelOf, playIconPath, itemIconPath, ALL_PLAYS } from '@/lib/catalog'
import { buildStepRecap, provokeSection, lengthReminder, transitionTurn, transitionFallback, climaxSlipNote, shortReplyNote, overLengthNote, fitProseLength, markClimaxSlip, extractMetaphors, pushRecent, recentUseLine, trainingContext, contextImageTags, REPLY_LENGTH } from '@/lib/prompt-context'
import {
  TRAINING_STAGES, TRAINING_STAGE_ACTIONS, buildTrainingStageContext, trainingTopicHit, getPropSlots, type LiveTrainingOpts,
} from '@/lib/resolve-training'
import { bankWordsUsed, DENSE_LENGTH, repeatNote } from '@/lib/prose-bank'
import { HeatCheat } from '@/components/heat-cheat'
import { bodyTraitCraft } from '@/lib/body-traits'
import { ItemIcon } from '@/components/item-icon'
import { SERVICE_STEPS } from '@/lib/resolve-service'
import {
  initLiveState, recordTurn, nextStep, canChangeOutfit, changeOutfit, insertablePlays, insertPlay,
  resolveLiveSteps, buildStepContext, recordModelStats, topicHit, type LiveState,
} from '@/lib/live-steps'
import { heatPromptBlock, speechBand, initTrainingHeat, trainingHeatTurn, TRAINING_PHASE, type HeatState } from '@/lib/arousal'
import { HeatPanel } from '@/components/heat-panel'
import { GuestPrefs } from '@/components/guest-prefs'
import { applyPartners } from '@/lib/multi-service'
import { getMainService } from '@/lib/resolve-service'
import type { ServicePlan } from '@/components/session-setup'
import { speechLine } from '@/lib/speech-style'
import { toast } from 'sonner'
import { mmTerms, mmBodyTerms, mmTermsLine, corruptionOf, termCommandsFor, applyTermCommands } from '@/lib/terms-mm'
import { CORRUPT_TIERS, corruptTierOf, type TermsState } from '@/lib/terms'
import { buildCraftBlock, presetFlowRace, playStepOf, skillCraftLine } from '@/lib/play-prompts'
import { divisionBlock, partnerRole } from '@/lib/multi-prompts'
import { playChainLatch, playClimaxBurst, playHeartPulse } from '@/lib/sound-fx'

export interface SceneOutcome {
  state: LiveState
  messages: ChatMessage[]
}

interface SessionSceneProps {
  /** 玩家消息上的「让她记住」 */
  onRemember?: (text: string) => void
  /** 玩家在对话里改了她的叫法（以后叫自己XX / 叫我XX / 把你的…叫做XX）：写回存档 */
  onTerms?: (girlId: string, terms: TermsState) => void
  /** 场内定格画面一键设为当前立绘 */
  onGirlImageUpdate?: (girlId: string, url: string) => void
  player: Player
  plan: ServicePlan
  wardrobe: string[]
  settings: AppSettings
  onFinish: (outcome: SceneOutcome) => void
  /** 作弊模式：步骤条上多一个设兴奋/快感的入口 */
  cheat?: boolean
}

function useIsLgViewport(): boolean {
  const [isLg, setIsLg] = useState(false)
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return
    const mq = window.matchMedia('(min-width: 1024px)')
    const sync = () => setIsLg(mq.matches)
    sync()
    mq.addEventListener('change', sync)
    return () => mq.removeEventListener('change', sync)
  }, [])
  return isLg
}

function attachBadgesToLastAssistant(setMessages: React.Dispatch<React.SetStateAction<ChatMessage[]>>, badges: string[]) {
  if (!badges.length) return
  setMessages((prev) => {
    let idx = -1
    for (let i = prev.length - 1; i >= 0; i--) {
      if (prev[i].role === 'assistant') { idx = i; break }
    }
    if (idx < 0) return prev
    const next = [...prev]
    next[idx] = { ...next[idx], badges }
    return next
  })
}

function LiveStageSidebar({
  girls,
  bands,
  stepIndex,
  day,
  heat,
  guest,
  outfit,
  stockings,
  showPrefs,
}: {
  girls: MonstGirl[]
  bands: Record<string, ReturnType<typeof speechBand>>
  stepIndex?: number
  day?: number
  heat?: HeatState
  guest: Guest
  outfit?: OutfitId
  stockings?: StockingId
  showPrefs?: boolean
}) {
  const [focusId, setFocusId] = useState<string>(girls[0]?.id ?? '')
  const activeGirl = girls.find((g) => g.id === focusId) ?? girls[0]
  if (!activeGirl) return null
  const activeBand = bands[activeGirl.id] ?? '从容'
  const cTier = CORRUPT_TIERS[corruptTierOf(corruptionOf(activeGirl))]
  const resolvedTerms = mmTerms(activeGirl, { band: activeBand, day })
  const bodyTerms = mmBodyTerms(activeGirl, { band: activeBand, day }, resolvedTerms)
  const breastLabel = bodyTerms?.terms.breast ?? resolvedTerms.breast.value
  const pussyLabel = bodyTerms?.terms.pussy ?? resolvedTerms.pussy.value

  return (
    <aside
      className="hidden lg:flex lg:w-[268px] shrink-0 border-r border-border bg-card/35 p-3 flex-col gap-2.5 overflow-y-auto"
      data-testid="live-stage-sidebar"
    >
      {girls.length > 1 && (
        <div className="flex flex-wrap gap-1">
          {girls.map((g, idx) => (
            <button
              key={g.id}
              type="button"
              onClick={() => setFocusId(g.id)}
              className={cn(
                'px-2 py-0.5 rounded-md border text-[10px] transition-colors',
                g.id === activeGirl.id
                  ? 'border-amber-400/80 bg-amber-400/15 text-amber-200 font-semibold'
                  : 'border-border bg-secondary/20 text-muted-foreground hover:text-foreground',
              )}
            >
              {idx === 0 ? '主位' : '协同'}·{g.name}
            </button>
          ))}
        </div>
      )}

      <div className="relative w-full aspect-[2/3] rounded-xl overflow-hidden border border-border bg-secondary/25 shadow-inner">
        <StatePortrait
          girl={activeGirl}
          stateOpts={{ band: activeBand, stepIndex, day }}
          className={cn(
            'w-full h-full',
            activeBand === '高潮' || activeBand === '临界' || activeBand === '慌乱'
              ? 'portrait-breathe-heavy'
              : 'portrait-breathe-calm',
          )}
        />
        {(activeBand === '慌乱' || activeBand === '临界' || activeBand === '高潮') && (
          <div className="pointer-events-none absolute inset-0 estrus-vignette" />
        )}
        {heat?.justClimaxed.includes(activeGirl.id) && (
          <div key={`flash-${activeGirl.id}-${heat.girls[activeGirl.id]?.climaxes ?? 0}`} className="pointer-events-none absolute inset-0 climax-flash-pulse" />
        )}
        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-black/90 via-black/45 to-transparent" />
        <span className="absolute top-2 left-2 rounded-md bg-black/70 border border-white/10 px-1.5 py-0.5 text-[10px] text-foreground/90">
          {activeGirl.race}
        </span>
        <span
          className={cn(
            'absolute top-2 right-2 rounded-md px-1.5 py-0.5 text-[10px] font-medium border transition-colors',
            activeBand === '高潮'
              ? 'bg-rose-500/85 border-rose-300 text-white shadow-[0_0_10px_oklch(0.65_0.25_15/0.6)]'
              : activeBand === '临界'
                ? 'bg-rose-950/85 border-rose-400/70 text-rose-200'
                : activeBand === '慌乱'
                  ? 'bg-fuchsia-950/85 border-fuchsia-400/60 text-fuchsia-200'
                  : 'bg-black/70 border-white/15 text-amber-200',
          )}
        >
          {activeBand}
        </span>
        <div className="absolute inset-x-2.5 bottom-2 flex items-end justify-between gap-2">
          <div>
            <p className="text-sm font-bold gold-text leading-tight">{activeGirl.name}</p>
            <p className="text-[10px] text-rose-200/85">堕落档：{cTier}</p>
          </div>
          {heat?.girls[activeGirl.id] && heat.girls[activeGirl.id].climaxes > 0 && (
            <span className="text-[10px] text-amber-300 font-semibold">✦ 绝顶 ×{heat.girls[activeGirl.id].climaxes}</span>
          )}
        </div>
      </div>

      <div className="rounded-lg border border-border/80 bg-secondary/20 px-2.5 py-2 space-y-1 text-[10px]" data-testid="live-terms-strip">
        <div className="flex items-center justify-between text-muted-foreground">
          <span>此刻口吻与自称</span>
          <span className="text-amber-200/90">「{resolvedTerms.self.value}」· 唤「{resolvedTerms.player.value}」</span>
        </div>
        <div className="flex flex-wrap gap-1 pt-0.5">
          <span className="rounded bg-rose-500/10 border border-rose-400/25 px-1.5 py-0.5 text-rose-200/90 truncate max-w-full">
            胸：{breastLabel}
          </span>
          <span className="rounded bg-pink-500/10 border border-pink-400/25 px-1.5 py-0.5 text-pink-200/90 truncate max-w-full">
            私：{pussyLabel}
          </span>
        </div>
      </div>

      {heat && (
        <div className="rounded-lg border border-border/80 bg-secondary/15 p-2">
          <HeatPanel heat={heat} guest={guest} girls={girls} stacked />
        </div>
      )}

      {showPrefs && (
        <div className="rounded-lg border border-border/80 bg-secondary/15 p-2">
          <GuestPrefs guest={guest} girls={girls} outfit={outfit} stockings={stockings} compact />
        </div>
      )}
    </aside>
  )
}

function LiveSnapshotDrawer({
  tags, alt, settings, onApplyPortrait, onClose,
}: {
  tags: string
  alt: string
  settings: AppSettings
  onApplyPortrait?: (url: string) => void
  onClose: () => void
}) {
  const [snapUrl, setSnapUrl] = useState('')
  const [shotKey, setShotKey] = useState(0)
  return (
    <div className="rounded-lg border border-amber-400/30 bg-secondary/30 p-2.5 flex gap-3 items-start" data-testid="live-snapshot-drawer">
      <ImageDisplay
        key={`${shotKey}:${tags}`}
        tags={tags}
        settings={settings}
        alt={alt}
        autoGenerate
        onUrlCached={(u) => setSnapUrl(u)}
        className="w-24 shrink-0"
      />
      <div className="flex-1 min-w-0 space-y-1.5 text-[11px]">
        <div className="flex items-center justify-between gap-2">
          <span className="font-semibold gold-text">此刻画面定格 · {alt}</span>
          <button type="button" onClick={onClose} className="text-muted-foreground hover:text-foreground" aria-label="收起定格画面">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
        <p className="text-[10px] text-muted-foreground line-clamp-2 font-mono">{tags}</p>
        <div className="flex flex-wrap gap-1.5 pt-0.5">
          <Button size="sm" variant="outline" className="h-6 px-2 text-[10px]" onClick={() => { setSnapUrl(''); setShotKey((k) => k + 1) }}>
            重拍此幕
          </Button>
          {snapUrl && onApplyPortrait && (
            <Button size="sm" variant="secondary" className="h-6 px-2 text-[10px]" data-testid="btn-apply-snapshot"
              onClick={() => { onApplyPortrait(snapUrl); toast.success(`已将此幕设为${alt}的当前立绘`) }}>
              设为当前立绘
            </Button>
          )}
        </div>
      </div>
    </div>
  )
}

export function SessionScene({ player, plan, wardrobe, settings, onFinish, onRemember, onTerms, onGirlImageUpdate, cheat }: SessionSceneProps) {
  const { girl, guest } = plan
  // 多人服务：主位 + 协同，提示词/面板/STATS 都按全员
  const [termsById, setTermsById] = useState<Record<string, TermsState | undefined>>({})
  const cast = [girl, ...(plan.partners ?? [])].map((g) => (g.id in termsById ? { ...g, terms: termsById[g.id] } : g))
  const [live, setLive] = useState<LiveState>(() => initLiveState(plan))
  const [panel, setPanel] = useState<'none' | 'outfit' | 'play' | 'snapshot'>('none')
  // 下一回合附在玩家消息后的本地校正（高潮越界 / 篇幅过短）
  const [nextNote, setNextNote] = useState('')
  const [recentMetaphors, setRecentMetaphors] = useState<string[]>([])
  const [recentBank, setRecentBank] = useState<string[]>([])
  const liveRef = useRef(live)
  useEffect(() => { liveRef.current = live }, [live])
  const lengthGuard = useRef({ trimmed: false, kept: 0 })
  const replyMax = settings.proseStyle === 'dense' ? DENSE_LENGTH.max : REPLY_LENGTH.max
  const prepareReply = useCallback((raw: string) => {
    const fitted = fitProseLength(raw, replyMax)
    lengthGuard.current = { trimmed: fitted.trimmed, kept: fitted.kept }
    return markClimaxSlip(fitted.text, liveRef.current.heat?.justClimaxed ?? [])
  }, [replyMax])
  // 现场插入的 play 记在插入时的那一步（写作素材只在那一步给）
  const [insertedAt, setInsertedAt] = useState<Record<string, number>>({})
  const [phase, setPhase] = useState<'opening' | 'active'>('opening')
  const [session, setSession] = useState<ServiceSession>(() =>
    createServiceSession('service', cast, { guest: { ...guest, satisfaction: computeInitialSatisfaction(guest, cast) } }))
  const [suggestions, setSuggestions] = useState<[string, string, string] | null>(null)
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [openingText, setOpeningText] = useState('')
  const [openingLoading, setOpeningLoading] = useState(true)
  const [inputValue, setInputValue] = useState('')
  const chatRef = useRef<ChatEngineHandle>(null)
  const transitionRef = useRef(false)
  const isLg = useIsLgViewport()
  const preTurnRef = useRef<{
    sat: number
    topic: boolean
    bands: Record<string, string>
    girlClimaxes: Record<string, number>
    guestClimaxes: number
  } | null>(null)

  // ─── 开场（场景描述 + 初始推荐行动） ───────────────────────────────────────
  useEffect(() => {
    let ignore = false
    const apiKey = settings.chatModel.startsWith('grok') ? settings.grokApiKey : settings.chatApiKey
    const fallback = '客人踏入了包间……'
    const scene = (async () => {
      try {
        const prompt = buildOpeningDialoguePrompt('service', player, cast, { guest, outfit: plan.outfit, stockings: plan.stockings })
        const res = await fetch('/api/chat', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ messages: [{ role: 'user', content: prompt }], model: settings.chatModel, apiKey, stream: false }),
        })
        return res.ok ? ((await res.json()).content ?? '').trim() || fallback : fallback
      } catch { return fallback }
    })()
    const sugs = (async () => {
      const sugPrompt = `为以下服务场景生成3个玩家可选的开场行动指令。\n魔物娘：${girl.name}（${girl.race}），性格：${girl.personality}${speechLine(girl, '，')}，服从度：${girl.obedience}/100，淫乱度：${girl.lewdness}/100，客人需求：${guest.desires}\n\n要求：\n- 行动1：玩家/客人主动发起，5-12字\n- 行动2：双方互动，5-12字\n- 行动3：魔物娘主动发起，5-12字\n- 贴合角色性格与服从度\n- 只输出JSON数组：["行动1","行动2","行动3"]`
      try {
        const res = await fetch('/api/chat', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ messages: [{ role: 'user', content: sugPrompt }], model: settings.chatModel, apiKey, stream: false }),
        })
        if (!res.ok) return null
        const text = ((await res.json()).content ?? '').trim()
        const match = text.match(/[[［][\s\S]*?[\]］]/)
        const arr = match ? parseLooseJson<string[]>(match[0]) : null
        return Array.isArray(arr) && arr.length >= 3 ? [arr[0], arr[1], arr[2]] as [string, string, string] : null
      } catch { return null }
    })()
    Promise.all([scene, sugs]).then(([t, s]) => {
      if (ignore) return
      setOpeningText(t)
      setOpeningLoading(false)
      if (s) setSuggestions(s)
    })
    return () => { ignore = true }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // ─── 回复解析：STATS 只驱动会话内快感/推荐行动，最终满意度以结算函数为准 ───
  const handleRawReply = useCallback((raw: string) => {
    const wasTransition = transitionRef.current
    // 本地回看：越过高潮闸门 / 篇幅超长或偏短 / 重复句或否定转折超标，下一回合附一句校正
    const guard = lengthGuard.current
    setNextNote(climaxSlipNote(raw, liveRef.current.heat?.justClimaxed ?? []) + (guard.trimmed ? overLengthNote(guard.kept, settings.proseStyle) : shortReplyNote(raw, settings.proseStyle)) + repeatNote(raw))
    setRecentMetaphors((m) => pushRecent(m, extractMetaphors(raw)))
    setRecentBank((m) => [...m.filter((w) => !bankWordsUsed(raw).includes(w)), ...bankWordsUsed(raw)].slice(-30))
    transitionRef.current = false
    const actions = parseActionsFromReply(raw)
    if (actions) setSuggestions(actions)
    else {
      setSuggestions((prev) => prev ?? ['继续当前行动', '加深刺激力度', '改变姿势角度'])
      // 模型漏了 ACTIONS 块：再用建议提示词补一次（失败就保留兜底）
      const ctx = sugCtxRef.current
      const apiKey = settings.chatModel.startsWith('grok') ? settings.grokApiKey : settings.chatApiKey
      fetch('/api/chat', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ messages: [{ role: 'user', content: buildSuggestionPrompt('service', raw, player.traits, ctx) }], model: settings.chatModel, apiKey, stream: false }) })
        .then(async (res) => {
          if (!res.ok) return
          const text = String((await res.json()).content ?? '')
          const m = text.match(/[[［][\s\S]*?[\]］]/)
          const arr = m ? parseLooseJson<string[]>(m[0]) : null
          if (Array.isArray(arr) && arr.length >= 3) setSuggestions([arr[0], arr[1], arr[2]])
        })
        .catch(() => { /* 离线：保留兜底建议 */ })
    }
    const multi = parseStatsFromReply(raw)
    const fallback = multi ? null : estimateStatDelta(raw)
    // 满意度：模型的 satisfaction 增量按回合/按步夹紧后计入结算（与步骤条显示同一个数）；她的快感微调兴奋/快感面板
    let updatedLive = liveRef.current
    if (!wasTransition) {
      updatedLive = cast.reduce((s, g, i) => {
        const gd = multi ? getGirlDelta(multi, g.name) : null
        return recordModelStats(s, i === 0 ? multi?.satisfactionDelta : undefined, gd ? { girlId: g.id, delta: gd.pleasureDelta } : undefined)
      }, liveRef.current)
      setLive(updatedLive)
    }
    const primaryDelta = multi ? (getGirlDelta(multi, girl.name) ?? { pleasureDelta: 0, staminaDelta: -8 }) : fallback!
    // 只记体力（提示词里的「体力」）；快感与满意度已由本地兴奋/快感与步骤结算给出，不再另算
    setSession((prev) => {
      const girlsStats = { ...prev.girlsStats }
      for (const g of cast) girlsStats[g.id] = applyStatDelta(girlsStats[g.id], { pleasureDelta: 0, staminaDelta: (multi ? (getGirlDelta(multi, g.name) ?? primaryDelta) : primaryDelta).staminaDelta })
      return { ...prev, girlsStats, guestStats: prev.guestStats ? applyStatDelta(prev.guestStats, { pleasureDelta: 0, staminaDelta: primaryDelta.staminaDelta }) : undefined }
    })
    if (!wasTransition) {
      const pre = preTurnRef.current
      const afterPreview = applyPartners(resolveLiveSteps(plan, updatedLive), plan)
      const badges: string[] = []
      if (pre) {
        const satDiff = afterPreview.satisfaction - pre.sat
        if (satDiff !== 0) badges.push(`满意度 ${satDiff > 0 ? `+${satDiff}` : satDiff}`)
        if (pre.topic) badges.push('切中喜好')
        let anyClimax = false
        let anyCritical = false
        for (const g of cast) {
          const h = updatedLive.heat?.girls[g.id]
          if (!h) continue
          if (h.climaxes > (pre.girlClimaxes[g.id] ?? 0)) {
            badges.push(`✦ ${g.name}绝顶！`)
            anyClimax = true
          } else {
            const nb = speechBand(h, updatedLive.heat?.justClimaxed.includes(g.id))
            if (nb !== pre.bands[g.id]) {
              badges.push(`${cast.length > 1 ? g.name : '状态'}「${nb}」`)
              if (nb === '临界') anyCritical = true
            }
          }
        }
        if ((updatedLive.heat?.guest.climaxes ?? 0) > pre.guestClimaxes) {
          badges.push(`✦ ${guest.name}释放`)
          anyClimax = true
        }
        if (anyClimax) playClimaxBurst(settings)
        else if (anyCritical) playHeartPulse(settings)
      }
      if (primaryDelta.staminaDelta < 0) badges.push(`体力 ${primaryDelta.staminaDelta}`)
      attachBadgesToLastAssistant(setMessages, badges)
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [girl.id, girl.name])

  const finish = (state: LiveState) => onFinish({ state, messages })
  const sugCtxRef = useRef<SuggestionCtx>({})
  const stepDef = SERVICE_STEPS[live.stepIndex]
  // 准备页定下的这一场流程（没有就按她的专属 → 全馆默认）；挂到某步的 play 只写进那一步的做法提示
  const stepActions = plan.flow?.actions ?? getStepActions(player, girl)
  const promptActions = stepActionsWithPlays(stepActions, plan.flow?.playSteps, (id) => ALL_PLAYS.find((p) => p.id === id)?.name)
  const preview = applyPartners(resolveLiveSteps(plan, live), plan)
  const currentStep = preview.steps[live.stepIndex]
  const zoneVal = currentStep.zone ? girl.sensitivities?.[currentStep.zone] : undefined
  const outfitName = `${OUTFITS.find((o) => o.id === live.outfit)?.name ?? '常服'}${live.stockings !== 'none' ? ' + ' + STOCKINGS.find((x) => x.id === live.stockings)?.name : ''}`
  const stepContext = buildStepContext({
    stepLabel: stepDef.label,
    stepIndex: live.stepIndex,
    standardAction: promptActions[live.stepIndex],
    outfitName,
    zoneLabel: currentStep.zone,
    zoneLevel: zoneVal !== undefined ? sensitivityLevelOf(girl, zoneVal) : undefined,
    plays: preview.plays.map((p) => p.name),
    availablePlays: insertablePlays(plan, live).map((p) => p.name),
  })
  const stepPlayIds = preview.plays.map((p) => p.id).filter((id) => playStepOf(id, plan.flow?.playSteps, insertedAt) === live.stepIndex)
  const craft = buildCraftBlock({ stepIndex: live.stepIndex, girl, mainSkill: getMainService(guest), playIds: stepPlayIds, flowRace: presetFlowRace(plan.flow, live.stepIndex) })
  // 多人：分工 + 正戏时协同那一份的写作素材
  const partnersList = plan.partners ?? []
  const division = divisionBlock(girl, partnersList, guest, live.stepIndex)
  const partnerCraft = live.stepIndex === 3 ? partnersList.map((p) => { const r = partnerRole(p, getMainService(guest)); return r === '无' ? '' : skillCraftLine(p, r) }).filter(Boolean).join('\n') : ''
  // 协同在正戏里按自己的分工技能来写（不再全员都写主类型）；play 只算主位的
  const behaviour = cast.map((g, i) => {
    const role = i === 0 ? currentStep.note : partnerRole(g, getMainService(guest))
    return buildBehaviourLines(g.name, stepBehaviour(g, live.stepIndex, currentStep.zone, role === '无' ? undefined : role, i === 0 ? preview.plays.map((p) => p.id) : []))
  }).filter(Boolean).join('\n')
  const heatBlock = live.heat ? heatPromptBlock(live.heat, guest.name, cast) : ''
  const usedPlays = preview.plays.filter((p) => playStepOf(p.id, plan.flow?.playSteps, insertedAt) < live.stepIndex).map((p) => p.name)
  const recentLine = recentUseLine(recentMetaphors.slice(-8), usedPlays)
  // 体质（泌乳 / 淫纹…）这一步落在哪个身体细节上
  const traitCraft = cast.map((g) => bodyTraitCraft(g, live.stepIndex)).filter(Boolean).join('\n')
  const ctxAll = [stepContext, craft, traitCraft, partnerCraft, division, behaviour, heatBlock, recentLine].filter(Boolean).join('\n')
  const [pending, setPending] = useState<{ text: string; opts?: SendOpts } | null>(null)
  const castBands = Object.fromEntries(cast.map((g) => [
    g.id,
    live.heat?.girls[g.id] ? speechBand(live.heat.girls[g.id], live.heat.justClimaxed.includes(g.id)) : '从容',
  ]))
  // 提示词里的「满意度」用结算同一个数（不再有另算的射精满足度）
  const promptSession = { ...session, messages, guest: session.guest ? { ...session.guest, satisfaction: preview.satisfaction } : session.guest }
  const systemPrompt = buildServiceSystemPrompt(player, promptSession, settings.proseStyle, ctxAll, {
    outfit: live.outfit, stockings: live.stockings, heatLocal: !!live.heat, stepIndex: live.stepIndex, bands: castBands,
    dense: { stepIndex: live.stepIndex, climaxAllowed: (live.heat?.justClimaxed.length ?? 0) > 0 || (live.stepIndex === 4 && (live.heat?.guest.climaxes ?? 0) > 0), seed: messages.length, avoid: recentBank, input: pending?.text ?? inputValue },
  })
  const recap = buildStepRecap(preview.steps.map((st, i) => ({
    label: SERVICE_STEPS[i].label, score: st.score, max: STEP_MAX, turns: live.turns[i],
    key: i === 3 && preview.plays.length ? `${st.note ?? ''}+${preview.plays.map((p) => p.name).join('、')}` : (st.zone ?? stepActions[i]?.slice(0, 8)),
  })), live.stepIndex)
  const shownSuggestions: [string, string, string] = [stepActions[live.stepIndex], suggestions?.[1] ?? '与她贴身调情', suggestions?.[2] ?? '她主动靠近']
  const owned = new Set(wardrobe)
  const outfitOpts = OUTFITS.filter((o) => o.id === 'regular' || owned.has(o.id))
  const stockingOpts = STOCKINGS.filter((x) => x.id === 'none' || owned.has(x.id))
  const playOpts = insertablePlays(plan, live)
  sugCtxRef.current = {
    step: stepDef.label, standardAction: promptActions[live.stepIndex], desires: guest.desires,
    plays: preview.plays.map((p) => p.name), available: playOpts.map((p) => p.name),
    needs: [guest.desireDetail, `主需求 ${getMainService(guest)}`, guest.prefOutfit ? `服装偏好 ${guest.prefOutfit}` : ''].filter(Boolean).join('；'),
  }
  const mainSkill = getMainService(guest)
  const playsUsedRef = useRef(live.plays.length)
  // 先按玩家这句话推进回合质量与兴奋/快感（或先切到下一步），等提示词更新后再发（这一回合的叙述要对得上新数值）
  useEffect(() => {
    if (pending === null) return
    chatRef.current?.sendMessage(pending.text, pending.opts)
    setPending(null)
  }, [pending, systemPrompt])
  const send = (text: string) => {
    const t = text.trim()
    if (!t || live.finished) return
    const topic = topicHit(t, {
      desires: guest.desires, desireDetail: guest.desireDetail, stepIndex: live.stepIndex, stepAction: stepActions[live.stepIndex],
      playNames: preview.plays.map((p) => p.name), zone: currentStep.zone, mainSkill, prefOutfit: guest.prefOutfit ?? undefined,
    })
    const newPlays = Math.max(0, live.plays.length - playsUsedRef.current)
    playsUsedRef.current = live.plays.length
    for (const { girlId, cmds } of termCommandsFor(cast, t)) {
      const g = cast.find((x) => x.id === girlId)!
      const next = applyTermCommands(g, cmds, 'command').terms
      setTermsById((m) => ({ ...m, [girlId]: next }))
      if (next) onTerms?.(girlId, next)
      toast(`${g.name}记住了新的叫法`, { description: cmds.map((c) => c.value).join('、') })
    }
    preTurnRef.current = {
      sat: preview.satisfaction,
      topic,
      bands: { ...castBands },
      girlClimaxes: Object.fromEntries(cast.map((g) => [g.id, live.heat?.girls[g.id]?.climaxes ?? 0])),
      guestClimaxes: live.heat?.guest.climaxes ?? 0,
    }
    setLive((s) => recordTurn(s, { text: t, topic, heat: { guest, girls: cast, mainSkill, zone: currentStep.zone, newPlays, outfit: s.outfit, stockings: s.stockings } }))
    setPending({ text: t })
    setInputValue('')
  }
  const goNext = () => {
    const n = nextStep(live)
    setPanel('none')
    if (n.finished) { finish(n); return }
    setLive(n)
    if (chatRef.current?.isBusy()) return  // 上一条还在写：只切步，不再叠一段转场
    // 自动转场：按新一步的做法与当前兴奋/快感让模型写一段过渡；失败用本地一句。转场回复不计满意度
    const h = n.heat
    const t = {
      from: SERVICE_STEPS[live.stepIndex].label, to: SERVICE_STEPS[n.stepIndex].label,
      action: promptActions[n.stepIndex] ?? '', girls: cast.map((g) => g.name), guest: guest.name,
      heatLine: h ? [`${guest.name}${speechBand(h.guest)}`, ...cast.map((g) => h.girls[g.id] ? `${g.name}${speechBand(h.girls[g.id])}` : '')].filter(Boolean).join('、') : undefined,
    }
    transitionRef.current = true
    setPending({ text: transitionTurn(t), opts: { hidden: true, label: `进入「${t.to}」`, fallback: transitionFallback(t) } })
  }

  if (phase === 'opening') {
    return (
      <div className="flex-1 overflow-y-auto p-6 flex flex-col items-center justify-center gap-4 max-w-lg mx-auto w-full">
        <h2 className="text-base font-bold gold-text">迎接客人</h2>
        <div className="bg-card border border-border rounded-xl p-5 w-full min-h-[80px] flex items-center justify-center">
          {openingLoading ? (
            <div className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="w-4 h-4 animate-spin" /><span>描述场景中…</span></div>
          ) : (
            <p className="text-sm leading-relaxed text-foreground/90 text-center">{openingText}</p>
          )}
        </div>
        <Button className="h-10 px-8 glow-btn gap-2" disabled={openingLoading} onClick={() => {
          const seedMeta = `\n<!--STATS:${JSON.stringify({ girls: Object.fromEntries(cast.map((g) => [g.name, { pleasure: 0, stamina: 0 }])), satisfaction: 0 })}-->` +
            `\n<!--ACTIONS:["主动上前回应","与她贴身调情","她搂住你索吻"]-->`
          setMessages(openingText ? [{ role: 'assistant', content: openingText + seedMeta }] : [])
          setPhase('active')
        }}>
          继续 <ChevronRight className="w-4 h-4" />
        </Button>
      </div>
    )
  }

  return (
    <div className="flex flex-col flex-1 min-h-0">
      {/* 顶部步骤条 */}
      <div className="border-b border-border px-3 pt-2 pb-1.5 shrink-0 space-y-1.5" data-testid="step-bar">
        <div className="flex gap-1 items-center">
          {cheat && live.heat && (
            <HeatCheat heat={live.heat} people={[{ id: 'guest', name: guest.name }, ...cast.map((g) => ({ id: g.id, name: g.name }))]} onChange={(h) => setLive((s) => ({ ...s, heat: h }))} align="left" />
          )}
          {SERVICE_STEPS.map((st, i) => (
            <div key={st.key} data-testid={`step-${st.key}`} data-state={i < live.stepIndex ? 'done' : i === live.stepIndex ? 'current' : 'todo'}
              className={cn('flex-1 rounded-md border px-1 py-1 text-center text-xs transition-colors',
                i === live.stepIndex ? 'border-amber-400/70 text-amber-300 bg-amber-400/10 font-semibold'
                  : i < live.stepIndex ? 'border-border text-foreground/85 bg-secondary/40' : 'border-border text-foreground/60 bg-secondary/10')}>
              {i < live.stepIndex && <Check className="w-3 h-3 inline mr-0.5" />}{st.label}
              <span className="block text-[11px] tabular-nums opacity-90">{i <= live.stepIndex ? preview.steps[i].score : '–'}/14</span>
            </div>
          ))}
        </div>
        <div className="flex items-center gap-3 text-[11px] text-foreground/75 flex-wrap">
          <span data-testid="live-stamina">体力 {Math.max(0, (girl.stamina ?? 100) - preview.staminaCost)}（−{preview.staminaCost}）</span>
          <span data-testid="live-satisfaction" title={`步骤 ${preview.standardScore} + play ${preview.playScore} + 加成 ${preview.satisfactionBonus} + 匹配 ${preview.live.liveMatch} + 投入 ${preview.live.model} + 高潮 ${preview.live.heat}${preview.synergy !== undefined ? ` + 默契 ${preview.synergy}` : ''}`}>满意度 {preview.satisfaction}（{preview.tier.label}）</span>
          <span data-testid="live-outfit">服装 {outfitName}</span>
          <span className="flex-1" />
          <button className="underline hover:text-rose-400" onClick={() => finish(live)}>提前结束</button>
        </div>
        {!isLg && live.heat && <HeatPanel heat={live.heat} guest={guest} girls={cast} />}
        {!isLg && <GuestPrefs guest={guest} girls={cast} outfit={live.outfit} stockings={live.stockings} compact />}
        <div className="flex gap-1.5">
          <Button size="sm" className="h-7 text-xs glow-btn" data-testid="btn-next-step"
            onClick={(e) => {
              // 只认鼠标/触摸点击：焦点留在按钮上时，键盘的 Enter/空格不会误推进步骤
              if (e.detail === 0) return
              e.currentTarget.blur()
              goNext()
            }}>
            {live.stepIndex === SERVICE_STEPS.length - 1 ? '结束服务' : '下一步'}<ChevronRight className="w-3.5 h-3.5 ml-0.5" />
          </Button>
          {playOpts.length > 0 && (
            <Button size="sm" variant="secondary" className="h-7 text-xs" onClick={() => setPanel(panel === 'play' ? 'none' : 'play')} data-testid="btn-insert-play">
              <Plus className="w-3.5 h-3.5 mr-0.5" />插入 play
            </Button>
          )}
          {canChangeOutfit(live) && (
            <Button size="sm" variant="secondary" className="h-7 text-xs" onClick={() => setPanel(panel === 'outfit' ? 'none' : 'outfit')} data-testid="btn-change-outfit">
              <Shirt className="w-3.5 h-3.5 mr-0.5" />换装（体力 −5）
            </Button>
          )}
          <Button size="sm" variant="outline" className="h-7 text-xs" onClick={() => setPanel(panel === 'snapshot' ? 'none' : 'snapshot')} data-testid="btn-live-snapshot">
            <Camera className="w-3.5 h-3.5 mr-0.5" />定格画面
          </Button>
        </div>
        {panel === 'snapshot' && (
          <LiveSnapshotDrawer
            tags={contextImageTags(girl, {
              outfit: live.outfit, stockings: live.stockings, scene: 'service',
              stepIndex: live.stepIndex, band: castBands[girl.id],
              exhausted: (girl.stamina ?? 100) - preview.staminaCost <= 15,
            })}
            alt={girl.name}
            settings={settings}
            onApplyPortrait={onGirlImageUpdate ? (url) => onGirlImageUpdate(girl.id, url) : undefined}
            onClose={() => setPanel('none')}
          />
        )}
        {panel === 'play' && (
          <div className="flex flex-wrap gap-1.5">
            {playOpts.map((p) => (
              <button key={p.id} className="rounded-md border border-border pl-1 pr-2 py-0.5 text-[11px] hover:border-amber-400/60 inline-flex items-center gap-1"
                onClick={() => { playChainLatch(settings); setLive((s) => insertPlay(plan, s, p.id)); setInsertedAt((m) => ({ ...m, [p.id]: live.stepIndex })); setPanel('none') }}><ItemIcon src={playIconPath(p.id)} name={p.name} size={18} />{p.name}</button>
            ))}
          </div>
        )}
        {panel === 'outfit' && (
          <div className="flex flex-wrap gap-1.5 items-center">
            {outfitOpts.flatMap((o) => stockingOpts.map((x) => ({ o, x }))).filter(({ o, x }) => o.id !== live.outfit || x.id !== live.stockings).map(({ o, x }) => (
              <button key={o.id + x.id} className="rounded-md border border-border px-2 py-0.5 text-[11px] hover:border-amber-400/60"
                onClick={() => { playChainLatch(settings); setLive((s) => changeOutfit(s, o.id as OutfitId, x.id as StockingId)); setPanel('none') }}>
                {o.name}{x.id !== 'none' ? ' + ' + x.name : ''}{guest.prefOutfit && (o.pref === guest.prefOutfit || x.pref === guest.prefOutfit) ? ' · 对口' : ''}
              </button>
            ))}
            {outfitOpts.length === 1 && stockingOpts.length === 1 && <span className="text-[10px] text-muted-foreground">衣橱里只有常服，没有可换的衣服</span>}
          </div>
        )}
      </div>

      {/* 主体：桌面端左侧动态阶段立绘+兴奋度栏，右侧宽敞小说阅读与输入区 */}
      <div className="flex-1 min-h-0 flex flex-col lg:flex-row">
        {isLg && (
          <LiveStageSidebar
            girls={cast}
            bands={castBands}
            stepIndex={live.stepIndex}
            heat={live.heat}
            guest={guest}
            outfit={live.outfit}
            stockings={live.stockings}
            showPrefs
          />
        )}
        <div className="flex-1 flex flex-col min-h-0 min-w-0">
          <ChatEngine ref={chatRef} systemPrompt={systemPrompt} recap={recap} messages={messages} onMessagesChange={setMessages} onRememberUser={onRemember}
            settings={settings} girls={cast} bands={castBands} guestName={guest.name} replyMax={replyMax} prepareReply={prepareReply} guardStepIndex={live.stepIndex} turnSuffix={lengthReminder('service', settings.proseStyle) + nextNote + '\n' + cast.map((g) => mmTermsLine(g, { band: castBands[g.id] })).join('\n') + dialogueTurnHint(cast, { bands: castBands, stepIndex: live.stepIndex, input: pending?.text ?? inputValue })} onRawStreamComplete={handleRawReply} trailerNames={cast.map((g) => g.name)} showInput={false} className="flex-1 min-h-0" />
          <SuggestionBar suggestions={shownSuggestions} onSelect={(t) => setInputValue(t)} />
          <div className="border-t border-border px-3 pb-3 pt-2 flex gap-2 items-end">
            <textarea value={inputValue} onChange={(e) => setInputValue(e.target.value)} data-testid="scene-input"
              className="flex-1 min-h-[56px] max-h-[100px] resize-none bg-input border border-border rounded-md px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-ring"
              placeholder={`「${stepDef.label}」：描述你的行动…（Enter 发送）`}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(inputValue) }
              }} />
            <Button size="icon" className="h-9 w-9 shrink-0 glow-btn" disabled={!inputValue.trim()} onClick={() => send(inputValue)} data-testid="scene-send">
              <Send className="w-3.5 h-3.5" />
            </Button>
          </div>
        </div>
      </div>
    </div>
  )
}

// ─── 调教的亲自上场（P2：三阶段进度条 + 兴奋度面板 + 现场追加道具 + 对口/绝顶加成） ──────

export interface TrainingSceneFinishPayload extends LiveTrainingOpts {
  turns: number
  pleasure: number
  provoke?: SceneId
  props: string[]
}

export function TrainingScene({
  player, girl: girl0, onTerms, onGirlImageUpdate, direction = 'tame', directionLabel, roomLevel, initialProps = [], outfit, potionId,
  trainingInfo, extraPrompt, settings, onFinish, scene, day, onRemember, zone, drillSkill, cheat,
}: {
  cheat?: boolean
  onRemember?: (text: string) => void
  /** 敏感开发的部位（她的快感按这条带的敏感档推进） */
  zone?: SensitivityZone
  /** 特训的技能（提示词附上这项技能的写作素材） */
  drillSkill?: SkillKey
  direction?: TrainingDirection
  roomLevel?: number
  initialProps?: string[]
  outfit?: OutfitId
  potionId?: string
  player: Player
  girl: MonstGirl
  onTerms?: (girlId: string, terms: TermsState) => void
  onGirlImageUpdate?: (girlId: string, url: string) => void
  directionLabel: string
  scene?: SceneId
  day?: number
  /** 调教上下文（方向效果 / 道具 / 调教室 / 目标），缺省动态按 liveProps 拼装 */
  trainingInfo?: string
  /** 附在提示词末尾（惩罚缘由等） */
  extraPrompt?: string
  settings: AppSettings
  onFinish: (turns: number, pleasure: number, provoke?: SceneId, liveMeta?: TrainingSceneFinishPayload) => void
}) {
  const [girlTerms, setGirlTerms] = useState(girl0.terms)
  const girl = girlTerms === girl0.terms ? girl0 : { ...girl0, terms: girlTerms }
  const [session] = useState<ServiceSession>(() => createServiceSession('training', [girl], {}))
  // 对话里触到阴影：本场激发一次，之后每回合的提示词都带【激发阴影】，结算时生效
  const [provoked, setProvoked] = useState<SceneId | undefined>()
  const [pending, setPending] = useState<{ text: string; opts?: SendOpts } | null>(null)
  const [stageIndex, setStageIndex] = useState(0)
  const [stageTurns, setStageTurns] = useState<[number, number, number]>([0, 0, 0])
  const [topicHits, setTopicHits] = useState(0)
  const [liveProps, setLiveProps] = useState<string[]>(() => [...initialProps])
  const [propPanelOpen, setPropPanelOpen] = useState(false)
  const [snapshotOpen, setSnapshotOpen] = useState(false)
  const propsUsedCountRef = useRef(initialProps.length)
  const transitionRef = useRef(false)
  const isLg = useIsLgViewport()
  const preTrainRef = useRef<{
    band: string
    climaxes: number
    onTopic: boolean
    hitShadow: boolean
  } | null>(null)

  const seedActions = TRAINING_STAGE_ACTIONS[direction]
  const seedMeta = `\n<!--STATS:${JSON.stringify({ girls: { [girl.name]: { pleasure: 0, stamina: 0 } }, satisfaction: 0 })}-->` +
    `\n<!--ACTIONS:${JSON.stringify([seedActions[0], '抬起她的下巴仔细端详', '她屏住呼吸轻颤等待'])}-->`
  const staticOpening = `${getScene(scene) ? `${getScene(scene)!.name}的门缓缓关上。${getScene(scene)!.desc}` : '调教室的门缓缓关上。'}${girl.name}被带到你面前，今天的项目是「${directionLabel}」。`
  const [messages, setMessages] = useState<ChatMessage[]>([])

  const effectiveRoomLv = roomLevel ?? player.trainingRoomLevel ?? 1
  const maxPropSlots = getPropSlots(effectiveRoomLv)
  const allOwnedPropIds = [...(player.ownedTrainingProps ?? []), ...(player.customProps ?? []).map((c) => c.id)]
  const addablePropIds = stageIndex <= 1 && liveProps.length < maxPropSlots
    ? allOwnedPropIds.filter((id) => !liveProps.includes(id))
    : []

  const dynamicTrainingInfo = liveProps.join(',') !== initialProps.join(',') || !trainingInfo
    ? trainingContext({
        girl, direction, roomLevel: effectiveRoomLv, skip: true, props: liveProps,
        customProps: player.customProps, outfit, potionId, skill: drillSkill, zone, scene, day,
      })
    : trainingInfo

  // 开场白：按场景 / 方向 / 她的状态 / 性癖 / 阴影请求一段；失败用静态句
  const [opening, setOpening] = useState<{ loading: boolean; text: string }>({ loading: true, text: '' })
  useEffect(() => {
    let ignore = false
    const apiKey = settings.chatModel.startsWith('grok') ? settings.grokApiKey : settings.chatApiKey
    const prompt = buildTrainingOpeningPrompt(player, girl, { directionLabel, scene, day, trainingInfo: dynamicTrainingInfo, extra: extraPrompt })
    fetch('/api/chat', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ messages: [{ role: 'user', content: prompt }], model: settings.chatModel, apiKey, stream: false }) })
      .then(async (res) => (res.ok ? String((await res.json()).content ?? '').replace(/<!--[\s\S]*?-->/g, '').trim() : ''))
      .catch(() => '')
      .then((t) => { if (!ignore) setOpening({ loading: false, text: t || staticOpening }) })
    return () => { ignore = true }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const [turns, setTurns] = useState(0)
  const [pleasure, setPleasure] = useState(0)
  const [suggestions, setSuggestions] = useState<[string, string, string] | null>([seedActions[0], '抬起她的下巴仔细端详', '她屏住呼吸轻颤等待'])
  const [inputValue, setInputValue] = useState('')
  const chatRef = useRef<ChatEngineHandle>(null)
  const [heat, setHeat] = useState<HeatState>(() => initTrainingHeat(girl))
  const heatRef = useRef(heat)
  useEffect(() => { heatRef.current = heat }, [heat])
  const lengthGuard = useRef({ trimmed: false, kept: 0 })
  const replyMax = settings.proseStyle === 'dense' ? DENSE_LENGTH.max : REPLY_LENGTH.max
  const prepareReply = useCallback((raw: string) => {
    const fitted = fitProseLength(raw, replyMax)
    lengthGuard.current = { trimmed: fitted.trimmed, kept: fitted.kept }
    return markClimaxSlip(fitted.text, heatRef.current.justClimaxed)
  }, [replyMax])
  const [nextNote, setNextNote] = useState('')
  const [recentMetaphors, setRecentMetaphors] = useState<string[]>([])
  const [recentBank, setRecentBank] = useState<string[]>([])

  // 阶段 0..2 对应词库与淫叫分档的 1..3
  const trainPhase = Math.max(1, Math.min(3, stageIndex + 1))
  const trainBand = speechBand(heat.girls[girl.id] ?? { arousal: 0, pleasure: 0, climaxes: 0 }, heat.justClimaxed.includes(girl.id))
  const trainBands = { [girl.id]: trainBand }
  const stageCtx = buildTrainingStageContext({ direction, stageIndex, props: liveProps, availableProps: addablePropIds })
  const drillCraft = drillSkill ? `【特训技能的写法】\n${skillCraftLine(girl, drillSkill)}` : ''
  const trainCtx = [stageCtx, heatPromptBlock(heat, player.name, [girl]), drillCraft, bodyTraitCraft(girl, trainPhase, day), recentUseLine(recentMetaphors.slice(-8), [])].filter(Boolean).join('\n')
    + `\n\n${dynamicTrainingInfo}` + (extraPrompt ? `\n${extraPrompt}` : '') + (provoked ? provokeSection(girl, provoked) : '')
  // 重油段在最末尾：调教按当前阶段（1 施压试探 / 2 破防深入 / 3 刻印余韵）筛词
  const systemPrompt = buildServiceSystemPrompt(player, { ...session, messages }, settings.proseStyle, trainCtx, {
    scene, day, heatLocal: true, stepIndex: trainPhase, bands: trainBands,
    dense: { stepIndex: trainPhase, climaxAllowed: heat.justClimaxed.length > 0, seed: messages.length, avoid: recentBank, input: pending?.text ?? inputValue },
  })
  const recap = buildStepRecap(TRAINING_STAGES.map((st, i) => ({
    label: st.label, score: stageTurns[i] > 0 ? Math.min(14, stageTurns[i] * 5 + 4) : 0, max: 14, turns: stageTurns[i],
    key: TRAINING_STAGE_ACTIONS[direction][i].slice(0, 6),
  })), stageIndex)
  const shownSuggestions: [string, string, string] = [
    TRAINING_STAGE_ACTIONS[direction][stageIndex],
    suggestions?.[1] ?? '端详她微颤的反应',
    suggestions?.[2] ?? '她咬着唇顺从配合',
  ]
  const trainerAsGuest: Guest = {
    id: 'trainer', name: player.name, race: '馆主', personality: '', traits: player.traits, desires: directionLabel, imageTags: '', satisfaction: 0,
  }

  // 激发或切阶段后要等提示词更新再发这句话
  useEffect(() => {
    if (pending === null) return
    chatRef.current?.sendMessage(pending.text, pending.opts)
    setPending(null)
  }, [pending, systemPrompt])

  const finishTraining = () => {
    const climaxes = heat.girls[girl.id]?.climaxes ?? 0
    const meta: TrainingSceneFinishPayload = {
      turns, pleasure, provoke: provoked, props: liveProps,
      stageReached: stageIndex, stageTurns: [...stageTurns], topicHits, climaxes,
    }
    onFinish(turns, pleasure, provoked, meta)
  }

  const onRaw = useCallback((raw: string) => {
    const wasTransition = transitionRef.current
    transitionRef.current = false
    const guard = lengthGuard.current
    setNextNote(climaxSlipNote(raw, heatRef.current.justClimaxed) + (guard.trimmed ? overLengthNote(guard.kept, settings.proseStyle) : shortReplyNote(raw, settings.proseStyle)) + repeatNote(raw))
    setRecentMetaphors((m) => pushRecent(m, extractMetaphors(raw)))
    setRecentBank((m) => [...m.filter((w) => !bankWordsUsed(raw).includes(w)), ...bankWordsUsed(raw)].slice(-30))
    const a = parseActionsFromReply(raw)
    if (a) setSuggestions(a)
    if (wasTransition) return
    const multi = parseStatsFromReply(raw)
    const d = multi ? (getGirlDelta(multi, girl.name) ?? { pleasureDelta: 5, staminaDelta: -8 }) : estimateStatDelta(raw)
    setPleasure((p) => Math.max(0, Math.min(100, p + d.pleasureDelta)))
    const pre = preTrainRef.current
    const curHeat = heatRef.current.girls[girl.id]
    const badges: string[] = []
    if (pre?.onTopic) badges.push('对口调教')
    if (d.pleasureDelta > 0) badges.push(`快感 +${d.pleasureDelta}`)
    if (curHeat) {
      if (curHeat.climaxes > (pre?.climaxes ?? 0)) {
        badges.push(`✦ ${girl.name}绝顶！`)
        playClimaxBurst(settings)
      } else {
        const curBand = speechBand(curHeat, heatRef.current.justClimaxed.includes(girl.id))
        if (pre && curBand !== pre.band) {
          badges.push(`状态「${curBand}」`)
          if (curBand === '临界') playHeartPulse(settings)
        }
      }
    }
    if (pre?.hitShadow) badges.push('触及阴影')
    attachBadgesToLastAssistant(setMessages, badges)
  }, [girl.id, girl.name, settings.proseStyle])

  const send = (t: string) => {
    if (!t.trim()) return
    const trimmed = t.trim()
    const tc = termCommandsFor([girl], trimmed)[0]
    if (tc) {
      const next = applyTermCommands(girl, tc.cmds, 'training').terms
      setGirlTerms(next)
      if (next) onTerms?.(girl.id, next)
      toast(`${girl.name}记住了新的叫法`, { description: tc.cmds.map((c) => c.value).join('、') })
    }
    const onTopic = trainingTopicHit(trimmed, { girl, direction, zone, skill: drillSkill, props: liveProps, customProps: player.customProps, scene })
    if (onTopic) setTopicHits((x) => x + 1)
    const newProps = Math.max(0, liveProps.length - propsUsedCountRef.current)
    propsUsedCountRef.current = liveProps.length
    setTurns((n) => n + 1)
    setStageTurns((st) => st.map((v, i) => (i === stageIndex ? v + 1 : v)) as [number, number, number])
    setInputValue('')
    const hit = !provoked && day ? detectShadowTrigger(girl, scene, trimmed, day) : null
    if (hit) setProvoked(hit)
    preTrainRef.current = {
      band: trainBand,
      climaxes: heat.girls[girl.id]?.climaxes ?? 0,
      onTopic,
      hitShadow: !!hit,
    }
    setHeat((h) => trainingHeatTurn(h, girl, turns + 1, trimmed, zone, { stageIndex, onTopic, newProps }))
    setPending({ text: trimmed })
  }

  const goNextStage = () => {
    setPropPanelOpen(false)
    if (stageIndex >= TRAINING_STAGES.length - 1) {
      finishTraining()
      return
    }
    const nextIdx = stageIndex + 1
    setStageIndex(nextIdx)
    setHeat((h) => ({ ...h, justClimaxed: [] }))
    if (chatRef.current?.isBusy()) return
    const t = {
      from: TRAINING_STAGES[stageIndex].label,
      to: TRAINING_STAGES[nextIdx].label,
      action: TRAINING_STAGE_ACTIONS[direction][nextIdx],
      girls: [girl.name],
      guest: player.name,
      heatLine: `${girl.name}${trainBand}`,
    }
    transitionRef.current = true
    setPending({ text: transitionTurn(t), opts: { hidden: true, label: `进入「${t.to}」`, fallback: transitionFallback(t) } })
  }

  const propDisplay = (id: string) => {
    const p = TRAINING_PROPS.find((x) => x.id === id)
    if (p) return { name: p.name, icon: itemIconPath('prop', p.id) }
    const c = (player.customProps ?? []).find((x) => x.id === id)
    return { name: c?.name ?? id, icon: undefined }
  }

  if (!messages.length) {
    return (
      <div className="flex-1 overflow-y-auto p-6 flex flex-col items-center justify-center gap-4 max-w-lg mx-auto w-full" data-testid="tr-opening">
        <h2 className="text-base font-bold gold-text">{getScene(scene)?.name ?? '调教室'} · {directionLabel}</h2>
        <div className="bg-card border border-border rounded-xl p-5 w-full min-h-[80px] flex items-center justify-center">
          {opening.loading ? (
            <div className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="w-4 h-4 animate-spin" /><span>布置场景中…</span></div>
          ) : (
            <p className="text-sm leading-relaxed text-foreground/90 whitespace-pre-wrap" data-testid="tr-opening-text">{opening.text}</p>
          )}
        </div>
        <Button className="h-10 px-8 glow-btn gap-2" disabled={opening.loading} data-testid="tr-opening-continue"
          onClick={() => setMessages([{ role: 'assistant', content: opening.text + seedMeta }])}>
          开始调教 <ChevronRight className="w-4 h-4" />
        </Button>
      </div>
    )
  }

  return (
    <div className="flex flex-col flex-1 min-h-0">
      <div className="border-b border-border px-3 pt-2 pb-1.5 shrink-0 space-y-1.5" data-testid="tr-stage-bar">
        <div className="flex gap-1 items-center">
          {cheat && <HeatCheat heat={heat} people={[{ id: 'guest', name: player.name }, { id: girl.id, name: girl.name }]} onChange={setHeat} align="left" />}
          {TRAINING_STAGES.map((st, i) => (
            <div key={st.key} data-testid={`tr-stage-${st.key}`} data-state={i < stageIndex ? 'done' : i === stageIndex ? 'current' : 'todo'}
              className={cn('flex-1 rounded-md border px-1.5 py-1 text-center text-xs transition-colors',
                i === stageIndex ? 'border-amber-400/70 text-amber-300 bg-amber-400/10 font-semibold'
                  : i < stageIndex ? 'border-border text-foreground/85 bg-secondary/40' : 'border-border text-foreground/60 bg-secondary/10')}>
              {i < stageIndex && <Check className="w-3 h-3 inline mr-0.5" />}{st.label}
              <span className="block text-[10px] tabular-nums opacity-80">{stageTurns[i] ? `已写 ${stageTurns[i]} 轮` : i < stageIndex ? '已过' : '待进'}</span>
            </div>
          ))}
        </div>
        <div className="flex items-center gap-3 text-[11px] text-foreground/75 flex-wrap">
          <span className="gold-text font-semibold">{girl.name}</span>
          <span>{directionLabel}</span>
          <span data-testid="tr-turns">回合 {turns}</span>
          {topicHits > 0 && <span className="text-emerald-300" data-testid="tr-topic-hits">对口 ×{topicHits}</span>}
          <span data-testid="tr-band">{girl.name}：{trainBand}</span>
          {liveProps.length > 0 && <span className="text-amber-300/85">道具 {liveProps.map((id) => propDisplay(id).name).join('、')}</span>}
          <span className="flex-1" />
          <button className="underline hover:text-rose-400" onClick={finishTraining} data-testid="btn-end-training">提前结算</button>
        </div>
        {!isLg && <HeatPanel heat={heat} guest={trainerAsGuest} girls={[girl]} />}
        <div className="flex gap-1.5 items-center">
          <Button size="sm" className="h-7 text-xs glow-btn" data-testid="btn-next-tr-stage"
            onClick={(e) => {
              if (e.detail === 0) return
              e.currentTarget.blur()
              goNextStage()
            }}>
            {stageIndex === TRAINING_STAGES.length - 1 ? '结束调教' : '下一阶段'}<ChevronRight className="w-3.5 h-3.5 ml-0.5" />
          </Button>
          {addablePropIds.length > 0 && (
            <Button size="sm" variant="secondary" className="h-7 text-xs" onClick={() => { setPropPanelOpen(!propPanelOpen); setSnapshotOpen(false) }} data-testid="btn-add-tr-prop">
              <Plus className="w-3.5 h-3.5 mr-0.5" />追加道具（{liveProps.length}/{maxPropSlots}）
            </Button>
          )}
          <Button size="sm" variant="outline" className="h-7 text-xs" onClick={() => { setSnapshotOpen(!snapshotOpen); setPropPanelOpen(false) }} data-testid="btn-tr-snapshot">
            <Camera className="w-3.5 h-3.5 mr-0.5" />定格画面
          </Button>
        </div>
        {snapshotOpen && (
          <LiveSnapshotDrawer
            tags={contextImageTags(girl, {
              outfit, scene: 'training', trainingScene: scene,
              stepIndex: trainPhase, band: trainBand, day,
            })}
            alt={girl.name}
            settings={settings}
            onApplyPortrait={onGirlImageUpdate ? (url) => onGirlImageUpdate(girl.id, url) : undefined}
            onClose={() => setSnapshotOpen(false)}
          />
        )}
        {propPanelOpen && addablePropIds.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {addablePropIds.map((id) => {
              const disp = propDisplay(id)
              return (
                <button key={id} className="rounded-md border border-border pl-1 pr-2 py-0.5 text-[11px] hover:border-amber-400/60 inline-flex items-center gap-1"
                  onClick={() => { playChainLatch(settings); setLiveProps((prev) => [...prev, id]); setPropPanelOpen(false) }}>
                  <ItemIcon src={disp.icon} name={disp.name} size={18} />{disp.name}
                </button>
              )
            })}
          </div>
        )}
      </div>
      {provoked && (
        <p className="px-3 py-1 text-[10px] text-slate-300 bg-slate-500/10 border-b border-slate-400/20 shrink-0" data-testid="tr-provoked-notice">
          你的话触到了她在{getScene(provoked)!.name}的阴影……她在发抖（本场服从大涨、多耗体力，阴影加深）
        </p>
      )}
      <div className="flex-1 min-h-0 flex flex-col lg:flex-row">
        {isLg && (
          <LiveStageSidebar
            girls={[girl]}
            bands={trainBands}
            stepIndex={trainPhase}
            day={day}
            heat={heat}
            guest={trainerAsGuest}
          />
        )}
        <div className="flex-1 flex flex-col min-h-0 min-w-0">
          <ChatEngine ref={chatRef} systemPrompt={systemPrompt} recap={recap} messages={messages} onMessagesChange={setMessages} onRememberUser={onRemember}
            settings={settings} girls={[girl]} bands={trainBands} guestName={player.name} replyMax={replyMax} prepareReply={prepareReply} guardStepIndex={trainPhase} turnSuffix={lengthReminder('training', settings.proseStyle) + nextNote + '\n' + mmTermsLine(girl, { band: trainBand, day }) + dialogueTurnHint([girl], { bands: trainBands, stepIndex: trainPhase, input: pending?.text ?? inputValue })} onRawStreamComplete={onRaw} trailerNames={[girl.name]} showInput={false} className="flex-1 min-h-0" />
          <SuggestionBar suggestions={shownSuggestions} onSelect={(t) => setInputValue(t)} />
          <div className="border-t border-border px-3 pb-3 pt-2 flex gap-2 items-end">
            <textarea value={inputValue} onChange={(e) => setInputValue(e.target.value)}
              className="flex-1 min-h-[56px] max-h-[100px] resize-none bg-input border border-border rounded-md px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-ring"
              placeholder={`「${TRAINING_STAGES[stageIndex].label}」：描述你的调教…（Enter 发送）`}
              onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(inputValue) } }} />
            <Button size="icon" className="h-9 w-9 shrink-0 glow-btn" disabled={!inputValue.trim()} onClick={() => send(inputValue)}>
              <Send className="w-3.5 h-3.5" />
            </Button>
          </div>
        </div>
      </div>
    </div>
  )
}

