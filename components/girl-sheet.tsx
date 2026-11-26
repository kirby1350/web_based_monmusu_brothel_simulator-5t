'use client'

import { useState } from 'react'
import { X, Gift, MessageCircle, Sparkles, Crown, Maximize2 } from 'lucide-react'
import { GameSave, MonstGirl, AppSettings, SensitivityZone } from '@/lib/types'
import { headlinerEligibility, crownHeadliner, coronationMonologue, HEADLINER_SAT_BONUS } from '@/lib/milestones'
import { ImageDisplay } from '@/components/image-display'
import { StatePortrait, usePortraitManifest } from '@/components/state-portrait'
import { availablePortraitStages, portraitState, type PortraitStageId } from '@/lib/portraits'
import { InteractionPanel } from '@/components/interaction-panel'
import { StatBar } from '@/components/stat-bar'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { GIFT_OPTIONS, canGiveGiftToday, giveGift } from '@/lib/hub-logic'
import { COMMON_ZONES, RACE_ZONE_NAMES, RACE_TRAITS, RACE_PLAYS, getSensitivityLevel } from '@/lib/catalog'
import { SkillBars } from '@/components/skill-bars'
import { useRecovery, recoveryUsedToday, useBodyPotion, useAntidote, potionInvId, ANTIDOTE } from '@/lib/shop'
import { BODY_TRAITS, bodyTraitsOf, bodyTraitLabel, getBodyTrait } from '@/lib/body-traits'
import { RECOVERY_ITEMS, itemIconPath } from '@/lib/catalog'
import { ItemIcon } from '@/components/item-icon'
import { StepActionsEditor } from '@/components/step-actions-editor'
import { getStepActions } from '@/lib/custom-props'
import { cn } from '@/lib/utils'
import { SpeechStyleBlock } from '@/components/speech-style-block'
import { TermsCard } from '@/components/terms-card'
import { awakenedFetishes, shadowScenes, shadowLevel, SHADOW_LEVEL_LABEL, getScene } from '@/lib/scenes'
import { MemoryTab } from '@/components/memory-tab'

interface GirlSheetProps {
  girl: MonstGirl
  save: GameSave
  settings: AppSettings
  onSaveChange: (save: GameSave) => void
  onClose: () => void
  /** 新人入馆对话（只在刚买下时传入） */
  intro?: { speaker: string; text: string; loading: boolean } | null
}

const LEVEL_COLOR: Record<string, string> = {
  迟钝: 'text-muted-foreground', 普通: 'text-foreground/80', 敏感: 'text-pink-300', 弱点: 'text-rose-400',
}

export function GirlSheet({ girl, save, settings, onSaveChange, onClose, intro }: GirlSheetProps) {
  const [chatOpen, setChatOpen] = useState(false)
  const [feedback, setFeedback] = useState('')
  const [outfit, setOutfit] = useState(girl.outfit)
  const [outfitTags, setOutfitTags] = useState(girl.outfitTags)
  const [previewStage, setPreviewStage] = useState<PortraitStageId | null>(null)
  const [lightboxOpen, setLightboxOpen] = useState(false)
  const manifest = usePortraitManifest()
  const stages = availablePortraitStages(girl, manifest)
  const livePortraitState = portraitState(girl, { day: save.currentDay })
  const currentStageId: PortraitStageId = livePortraitState.climax ? 'climax' : livePortraitState.tier
  const activeStageId = previewStage ?? currentStageId
  const activeStage = stages.find((s) => s.id === activeStageId) ?? stages[0] ?? null
  const zoomSrc = activeStage?.src ?? girl.imageUrl ?? null
  const { player } = save
  const stamina = girl.stamina ?? 100
  const giftToday = canGiveGiftToday(save)
  const giftBlockedReason = giftToday ? undefined : '今天已经送过礼了（全馆每天一次）'
  const usedToday = recoveryUsedToday(save, girl)

  const updateGirl = (g: MonstGirl) => onSaveChange({ ...save, girls: save.girls.map((x) => (x.id === g.id ? g : x)) })

  const doGift = (i: number): string | null => {
    const r = giveGift(save, girl.id, i)
    if (!r.ok) { setFeedback(r.error); return r.error }
    onSaveChange(r.save)
    setFeedback(r.message)
    return r.message
  }

  const saveOutfit = () => {
    updateGirl({
      ...girl, outfit, outfitTags,
      imageTags: girl.imageTags.replace(girl.outfitTags, outfitTags),
      imageUrl: outfitTags !== girl.outfitTags ? undefined : girl.imageUrl,
    })
    setFeedback('常服描述已保存')
  }

  const bodyTraits = [
    (girl.bust ?? 0) >= 95 && '巨乳',
    (girl.bust ?? 0) > 0 && (girl.bust ?? 0) <= 82 && '贫乳',
    (girl.hip ?? 0) >= 95 && '丰臀',
    (girl.waist ?? 99) <= 60 && '细腰',
  ].filter(Boolean) as string[]

  const zones: { key: SensitivityZone; label: string }[] = [
    ...COMMON_ZONES.map((z) => ({ key: z, label: z })),
    ...(RACE_ZONE_NAMES[girl.race] ? [{ key: '种族' as SensitivityZone, label: `${RACE_ZONE_NAMES[girl.race]}（种族）` }] : []),
  ]

  return (
    <div className="absolute inset-0 z-40 bg-background flex flex-col" data-testid="girl-sheet">
      <div className="flex items-center justify-between px-4 py-2.5 border-b border-border shrink-0">
        <div className="flex items-center gap-2">
          <h2 className="text-sm font-bold gold-text">{girl.name}</h2>
          <Badge variant="secondary" className="text-[9px] h-4 px-1.5">{girl.race}</Badge>
          {girl.isHeadliner && (
            <Badge variant="secondary" className="text-[9px] h-4 px-1.5 bg-amber-400/20 text-amber-200 border border-amber-400/50" data-testid="girl-headliner-badge">
              <Crown className="w-2.5 h-2.5 mr-0.5 inline" />本馆头牌
            </Badge>
          )}
        </div>
        <Button variant="ghost" size="icon" className="w-7 h-7" onClick={onClose} aria-label="关闭">
          <X className="w-4 h-4" />
        </Button>
      </div>

      <Tabs defaultValue="overview" className="flex-1 min-h-0 flex flex-col">
        <TabsList className="mx-4 mt-2 shrink-0">
          <TabsTrigger value="overview" className="text-xs">概览</TabsTrigger>
          <TabsTrigger value="body" className="text-xs">身体</TabsTrigger>
          <TabsTrigger value="skills" className="text-xs">
            技能
          </TabsTrigger>
          <TabsTrigger value="sens" className="text-xs">敏感带</TabsTrigger>
          <TabsTrigger value="memory" className="text-xs" data-testid="tab-memory">回忆</TabsTrigger>
        </TabsList>

        <div className="flex-1 overflow-y-auto px-4 py-3">
          {feedback && (
            <div className="mb-3 bg-primary/10 border border-primary/30 rounded-lg px-3 py-2 text-xs text-primary">{feedback}</div>
          )}

          <TabsContent value="overview" className="space-y-4 mt-0">
            {girl.incident && (
              <div className="rounded-xl border border-rose-500/40 bg-rose-500/5 p-3 space-y-0.5" data-testid="girl-incident">
                <p className="text-[11px] text-rose-300">{girl.incident.kind} · 第 {girl.incident.day} 天</p>
                <p className="text-xs">{girl.name}{girl.incident.text}。去调教里选「惩罚」处理；过夜不处理每晚服从 −3。</p>
              </div>
            )}
            {(girl.awakened?.length || shadowScenes(girl).length) ? (
              <div className="flex flex-wrap gap-1" data-testid="girl-fetishes">
                {awakenedFetishes(girl).map((d) => (
                  <span key={d.id} title={d.fetishDesc} className="rounded-full border border-fuchsia-400/40 bg-fuchsia-500/10 px-2 py-0.5 text-[10px] text-fuchsia-200">✦ {d.fetish}</span>
                ))}
                {shadowScenes(girl).map((id) => (
                  <span key={id} title="只在调教里起作用：可以激发换服从；温泉恩宠间可以慢慢抚平" className="rounded-full border border-slate-400/30 bg-slate-500/10 px-2 py-0.5 text-[10px] text-slate-300">阴影·{SHADOW_LEVEL_LABEL[shadowLevel(girl, id)]} · {getScene(id)!.name}</span>
                ))}
              </div>
            ) : null}
            {intro && (
              <div className="rounded-xl border border-amber-500/30 bg-amber-500/5 p-3 space-y-1" data-testid="arrival-intro">
                <p className="text-[11px] text-amber-300">入馆 · {intro.speaker}带路</p>
                <p className="text-xs leading-relaxed whitespace-pre-wrap">{intro.loading ? '……' : intro.text}</p>
              </div>
            )}
            <div className="grid grid-cols-[128px_minmax(0,1fr)] sm:grid-cols-[184px_minmax(0,1fr)] md:grid-cols-[216px_minmax(0,1fr)] gap-3.5 items-start">
              <div className="space-y-2">
                <div className="relative w-full aspect-[2/3] rounded-xl overflow-hidden border border-border bg-secondary/20 group">
                  {activeStage ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={activeStage.src}
                      alt={`${girl.name}·${activeStage.label}`}
                      data-testid="girl-stage-portrait"
                      data-portrait-stage={activeStage.id}
                      onClick={() => setLightboxOpen(true)}
                      className="w-full h-full object-cover object-[50%_14%] cursor-zoom-in transition-transform duration-300 group-hover:scale-[1.02]"
                    />
                  ) : girl.imageUrl ? (
                    <div className="w-full h-full cursor-zoom-in" onClick={() => setLightboxOpen(true)}>
                      <StatePortrait girl={girl} stateOpts={{ day: save.currentDay }} className="w-full h-full" />
                    </div>
                  ) : (
                    <ImageDisplay tags={girl.imageTags} settings={settings} cachedUrl={girl.imageUrl}
                      onUrlCached={(url) => updateGirl({ ...girl, imageUrl: url })} alt={girl.name} className="w-full h-full object-cover" />
                  )}
                  {zoomSrc && (
                    <button
                      type="button"
                      data-testid="btn-portrait-zoom"
                      onClick={() => setLightboxOpen(true)}
                      title="全屏赏析立绘"
                      className="absolute top-1.5 right-1.5 rounded-md bg-black/65 hover:bg-black/85 border border-white/15 p-1 text-amber-200 transition-opacity opacity-80 group-hover:opacity-100"
                    >
                      <Maximize2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                  {activeStage && (
                    <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 via-black/35 to-transparent px-2 pt-4 pb-1.5 flex items-center justify-between text-[10px]">
                      <span className="text-amber-200 font-medium">{activeStage.label}</span>
                      {activeStage.id === currentStageId && <span className="text-[9px] text-emerald-300/90">当前常态</span>}
                    </div>
                  )}
                </div>
                {stages.length > 0 && (
                  <div className="flex flex-wrap gap-1 justify-center" data-testid="portrait-stage-switcher">
                    {stages.map((st) => {
                      const selected = activeStage?.id === st.id
                      const isCurrent = st.id === currentStageId
                      return (
                        <button
                          key={st.id}
                          type="button"
                          data-testid={`stage-pill-${st.id}`}
                          onClick={() => setPreviewStage(st.id === currentStageId ? null : st.id)}
                          className={cn(
                            'px-1.5 py-0.5 rounded-md border text-[10px] transition-colors',
                            selected
                              ? 'border-amber-400/80 bg-amber-400/15 text-amber-200 font-semibold'
                              : 'border-border bg-secondary/30 text-muted-foreground hover:text-foreground hover:border-amber-400/40',
                          )}
                        >
                          {st.label}{isCurrent ? '·' : ''}
                        </button>
                      )
                    })}
                  </div>
                )}
              </div>
              <div className="flex-1 min-w-0 space-y-2.5">
                <StatBar label="好感" value={girl.affection} color="pink" size="sm" />
                <StatBar label="服从" value={girl.obedience} color="blue" size="sm" />
                <StatBar label="淫乱" value={girl.lewdness} color="rose" size="sm" />
                <StatBar label="体力" value={stamina} color="green" size="sm" />
                {girl.exhausted && <Badge variant="secondary" className="text-[9px] bg-rose-500/15 text-rose-300">疲惫</Badge>}
                {(RACE_TRAITS[girl.race] || RACE_ZONE_NAMES[girl.race]) && (<p className="text-[10px] text-muted-foreground" data-testid="race-trait-line">
                  {RACE_TRAITS[girl.race] && <>种族天赋：<span className="text-amber-300">{RACE_TRAITS[girl.race]}</span></>}
                  {RACE_TRAITS[girl.race] && RACE_ZONE_NAMES[girl.race] && ' · '}
                  {RACE_ZONE_NAMES[girl.race] && <>签名敏感带：<span className="text-pink-300">{RACE_ZONE_NAMES[girl.race]}</span></>}</p>)}
                  {(RACE_PLAYS[girl.race] ?? []).length > 0 && <p className="text-[10px] text-muted-foreground" data-testid="race-plays">专属 play：<span className="text-amber-300">{RACE_PLAYS[girl.race].map((p) => `${p.name}（${p.rank}）`).join('、')}</span></p>}
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between mb-2">
                <p className="text-[10px] text-muted-foreground uppercase tracking-widest flex items-center gap-1"><Gift className="w-3 h-3" />送礼</p>
                <span className="text-[10px] text-muted-foreground">金币 <span className="gold-text">{player.gold} G</span></span>
              </div>
              {giftBlockedReason && <p className="text-[11px] text-rose-400/80 mb-1.5">{giftBlockedReason}</p>}
              <div className="grid grid-cols-3 gap-2">
                {GIFT_OPTIONS.map((g, i) => (
                  <button key={g.name} data-testid={`gift-${i}`} title={g.desc}
                    disabled={!giftToday || player.gold < g.cost}
                    onClick={() => doGift(i)}
                    className={cn('rounded-lg border border-border bg-secondary/30 px-2 py-2 text-left transition-colors hover:border-primary/50',
                      (!giftToday || player.gold < g.cost) && 'opacity-40 pointer-events-none')}>
                    <p className="text-xs font-medium">{g.name}</p>
                    <p className="text-[10px] text-muted-foreground">{g.cost}G · 好感 +{g.affectionBonus}</p>
                    {g.desc && <p className="text-[9px] text-rose-200/60 line-clamp-1 mt-0.5">{g.desc}</p>}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between mb-2">
                <p className="text-[10px] text-muted-foreground uppercase tracking-widest">背包 · 恢复药（每人每天一瓶）</p>
                {usedToday && <Badge variant="secondary" className="text-[9px] bg-emerald-500/15 text-emerald-300" data-testid="recovery-used-badge">今日已用</Badge>}
              </div>
              {RECOVERY_ITEMS.filter((i) => (player.inventory?.[i.id] ?? 0) > 0).length === 0 ? (
                <p className="text-[11px] text-muted-foreground">背包里没有恢复药，可以在「市场 › 道具」购买。</p>
              ) : (
                <div className="flex flex-wrap gap-1.5">
                  {RECOVERY_ITEMS.filter((i) => (player.inventory?.[i.id] ?? 0) > 0).map((i) => (
                    <button key={i.id} data-testid={`use-${i.id}`} disabled={usedToday} title={usedToday ? '今天已经用过恢复药了' : undefined}
                      onClick={() => { const r = useRecovery(save, girl.id, i.id); if (r.ok) onSaveChange(r.save); setFeedback(r.ok ? r.message : r.error) }}
                      className={cn('rounded-md border border-border pl-1 pr-2 py-1 text-[11px] hover:border-emerald-400/60 inline-flex items-center gap-1.5', usedToday && 'opacity-40 pointer-events-none')}>
                      <ItemIcon src={itemIconPath('recovery', i.id)} name={i.name} size={20} />{i.name} ×{player.inventory?.[i.id]}
                    </button>
                  ))}
                </div>
              )}
              {usedToday && <p className="text-[11px] text-amber-300/80 mt-1.5" data-testid="recovery-used-hint">{girl.name} 今天已经用过恢复药了，明天才能再用。</p>}
            </div>

            <div data-testid="girl-body-traits">
              <p className="text-[10px] text-muted-foreground uppercase tracking-widest mb-2">体质</p>
              {bodyTraitsOf(girl, save.currentDay).length === 0 ? (
                <p className="text-[11px] text-muted-foreground">没有特殊体质。</p>
              ) : (
                <div className="flex flex-wrap gap-1">
                  {bodyTraitsOf(girl, save.currentDay).map((t) => (
                    <span key={t.id} data-testid={`body-trait-${t.id}`} title={getBodyTrait(t.id)?.desc}
                      className={cn('rounded border px-1.5 py-0.5 text-[10px]', t.source === 'potion' ? 'border-fuchsia-400/40 text-fuchsia-300' : 'border-amber-400/40 text-amber-300')}>{bodyTraitLabel(t)}</span>
                  ))}
                </div>
              )}
              {(BODY_TRAITS.some((t) => (player.inventory?.[potionInvId(t.id)] ?? 0) > 0) || (player.inventory?.[ANTIDOTE.id] ?? 0) > 0) && (
                <div className="flex flex-wrap gap-1.5 mt-2">
                  {BODY_TRAITS.filter((t) => (player.inventory?.[potionInvId(t.id)] ?? 0) > 0).map((t) => (
                    <button key={t.id} data-testid={`use-potion-${t.id}`}
                      onClick={() => { const r = useBodyPotion(save, girl.id, t.id); if (r.ok) onSaveChange(r.save); setFeedback(r.ok ? r.message : r.error) }}
                      className="rounded-md border border-border px-2 py-1 text-[11px] hover:border-fuchsia-400/60">{t.potion.name} ×{player.inventory?.[potionInvId(t.id)]}</button>
                  ))}
                  {(player.inventory?.[ANTIDOTE.id] ?? 0) > 0 && (
                    <button data-testid="use-antidote"
                      onClick={() => { const r = useAntidote(save, girl.id); if (r.ok) onSaveChange(r.save); setFeedback(r.ok ? r.message : r.error) }}
                      className="rounded-md border border-border px-2 py-1 text-[11px] hover:border-emerald-400/60">{ANTIDOTE.name} ×{player.inventory?.[ANTIDOTE.id]}</button>
                  )}
                </div>
              )}
            </div>

            <Button variant="secondary" className="w-full h-9 text-xs" onClick={() => setChatOpen(true)}>
              <MessageCircle className="w-3.5 h-3.5 mr-1.5" />闲聊
            </Button>

            {/* 本馆头牌评定与加冕仪式（P5） */}
            {(() => {
              const hc = headlinerEligibility(girl)
              if (girl.isHeadliner) {
                return (
                  <div className="rounded-xl border border-amber-400/45 bg-amber-500/10 p-3 space-y-1" data-testid="headliner-crowned-box">
                    <p className="text-xs font-semibold gold-text flex items-center gap-1.5">
                      <Crown className="w-3.5 h-3.5 text-amber-400" />本馆头牌 · 出场声势 +{HEADLINER_SAT_BONUS}
                    </p>
                    <p className="text-[11px] text-amber-100/85 italic leading-relaxed">{coronationMonologue(girl, player.name)}</p>
                  </div>
                )
              }
              return (
                <div className="rounded-xl border border-border bg-secondary/20 p-3 space-y-1.5" data-testid="headliner-progress-box">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-medium gold-text flex items-center gap-1"><Crown className="w-3 h-3 text-amber-400" />本馆头牌评定</span>
                    <span className="text-[10px] text-muted-foreground">出场满意度 +{HEADLINER_SAT_BONUS}</span>
                  </div>
                  {hc.eligible ? (
                    <Button size="sm" className="w-full h-8 text-xs glow-btn" data-testid="btn-crown-headliner"
                      onClick={() => {
                        const r = crownHeadliner(save, girl.id)
                        if (r.ok) { onSaveChange(r.save); setFeedback(`${r.message}\n${r.monologue}`) } else setFeedback(r.error)
                      }}>
                      <Crown className="w-3.5 h-3.5 mr-1" />举行头牌加冕仪式
                    </Button>
                  ) : (
                    <p className="text-[10px] text-muted-foreground">条件：{hc.reasons.join(' · ')}</p>
                  )}
                </div>
              )
            })()}

            {girl.personality && <p className="text-xs text-foreground/70 leading-relaxed">{girl.personality}</p>}
            <SpeechStyleBlock value={girl.speechStyle} />
            <TermsCard girl={girl} day={save.currentDay} cheat={!!save.cheat?.enabled} onChange={(g) => onSaveChange({ ...save, girls: save.girls.map((x) => (x.id === g.id ? g : x)) })} />
          </TabsContent>

          <TabsContent value="body" className="space-y-4 mt-0">
            <div className="grid grid-cols-3 gap-2 text-center">
              {([['胸围', girl.bust], ['腰围', girl.waist], ['臀围', girl.hip]] as const).map(([l, v]) => (
                <div key={l} className="rounded-lg border border-border bg-secondary/30 py-2">
                  <p className="text-[10px] text-muted-foreground">{l}</p>
                  <p className="text-sm font-mono gold-text">{v}</p>
                </div>
              ))}
            </div>
            <div className="flex flex-wrap gap-1">
              {bodyTraits.length === 0 ? <span className="text-[11px] text-muted-foreground">无明显体型特征</span> :
                bodyTraits.map((t) => <Badge key={t} variant="secondary" className="text-[10px]">{t}</Badge>)}
            </div>
            {girl.bodyDesc && <p className="text-xs text-foreground/70 leading-relaxed">{girl.bodyDesc}</p>}
            <div className="space-y-2 border-t border-border pt-3">
              <p className="text-[10px] text-muted-foreground uppercase tracking-widest">常服</p>
              <Label className="text-xs text-muted-foreground">服装描述</Label>
              <Input value={outfit} onChange={(e) => setOutfit(e.target.value)} className="bg-input text-sm h-9" />
              <Label className="text-xs text-muted-foreground">服装 TAG（英文，用于生图）</Label>
              <Input value={outfitTags} onChange={(e) => setOutfitTags(e.target.value)} className="bg-input text-xs font-mono h-9" />
              <Button size="sm" className="w-full h-8 text-xs" onClick={saveOutfit} disabled={!outfit.trim()}>保存常服</Button>
            </div>
          </TabsContent>

          <TabsContent value="skills" className="space-y-4 mt-0">
            <SkillBars girl={girl} />
            <StepActionsEditor title="标准做法（只对她）" testId="girl-step-actions" value={girl.stepActions}
              placeholders={getStepActions(player)}
              onSave={(v) => updateGirl({ ...girl, stepActions: v })} />
          </TabsContent>

          <TabsContent value="sens" className="space-y-1.5 mt-0">
            {zones.map(({ key, label }) => {
              const v = girl.sensitivities?.[key] ?? 30
              const lv = getSensitivityLevel(v)
              return (
                <div key={key} className="flex items-center gap-3 rounded-lg border border-border bg-secondary/30 px-3 py-1.5">
                  <span className="text-xs w-24 shrink-0">{label}</span>
                  <div className="flex-1 h-1.5 rounded-full bg-secondary overflow-hidden">
                    <div className="h-full bg-pink-400/70" style={{ width: `${v}%` }} />
                  </div>
                  <span className={cn('text-[10px] w-14 text-right', LEVEL_COLOR[lv])}>{lv} {v}</span>
                </div>
              )
            })}
            <p className="text-[10px] text-muted-foreground pt-1"><Sparkles className="w-3 h-3 inline mr-1" />敏感开发在调教里进行。</p>
          </TabsContent>

          <TabsContent value="memory" className="mt-0">
            <MemoryTab girl={girl} onChange={updateGirl} />
          </TabsContent>
        </div>
      </Tabs>

      {lightboxOpen && zoomSrc && (
        <div
          className="fixed inset-0 z-[60] bg-black/92 backdrop-blur-sm flex flex-col items-center justify-center p-4 gap-3"
          data-testid="portrait-lightbox"
          onClick={() => setLightboxOpen(false)}
        >
          <button
            type="button"
            aria-label="关闭大图"
            onClick={() => setLightboxOpen(false)}
            className="absolute top-4 right-4 rounded-full bg-white/10 hover:bg-white/20 p-2 text-white"
          >
            <X className="w-5 h-5" />
          </button>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={zoomSrc}
            alt={girl.name}
            onClick={(e) => e.stopPropagation()}
            className="max-h-[78vh] max-w-[92vw] object-contain rounded-xl border border-amber-400/35 shadow-2xl"
          />
          <div className="flex flex-col items-center gap-2" onClick={(e) => e.stopPropagation()}>
            <p className="text-xs font-semibold gold-text">
              {girl.name} · {girl.race}{activeStage ? ` · 「${activeStage.label}」` : ''}
            </p>
            {stages.length > 0 && (
              <div className="flex flex-wrap gap-1.5 justify-center">
                {stages.map((st) => (
                  <button
                    key={st.id}
                    type="button"
                    onClick={() => setPreviewStage(st.id === currentStageId ? null : st.id)}
                    className={cn(
                      'px-2.5 py-1 rounded-full border text-xs transition-colors',
                      activeStage?.id === st.id
                        ? 'border-amber-400 bg-amber-400/20 text-amber-200 font-semibold'
                        : 'border-white/20 bg-white/5 text-white/75 hover:text-white hover:border-amber-400/50',
                    )}
                  >
                    {st.label}{st.id === currentStageId ? '（当前）' : ''}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {chatOpen && (
        <InteractionPanel
          girl={girl}
          player={player}
          settings={settings}
          onClose={() => setChatOpen(false)}
          onGirlUpdated={updateGirl}
          onGift={doGift}
          giftBlockedReason={giftBlockedReason}
          day={save.currentDay}
        />
      )}
    </div>
  )
}
