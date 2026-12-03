'use client'

import { useState, useEffect, useCallback, useRef } from 'react'
import { Key, Bot, Palette, Volume2, ChevronDown, ChevronUp, Check, RefreshCw, Loader2 } from 'lucide-react'
import {
  AppSettings,
  CHAT_MODELS,
  IMAGE_MODELS,
  IMAGE_STYLES,
  TENSORART_MODELS,
  PROSE_STYLE_LABELS,
  ImageStyle,
  ImageModel,
  TensorArtModel,
  ImageProvider,
  ProseStyle,
  TtsMode,
  DzmmModel,
} from '@/lib/types'
import { saveSettings, getGameSave, saveGameSave } from '@/lib/storage'
import { exportSaveJson, importSaveJson, SAVE_VERSION } from '@/lib/migrate-save'
import { playCoinChime } from '@/lib/sound-fx'
import { speakDialogueLine, stopActiveSpeech } from '@/lib/tts-voice'
import { cn } from '@/lib/utils'

type ChatModelInfo = (typeof CHAT_MODELS)[number]

const DZMM_GROUP = '在线模型（实时获取）'
const GROK_MODELS = CHAT_MODELS.filter((m) => m.provider === 'grok')
const STATIC_DEFAULT_MODELS = CHAT_MODELS.filter((m) => m.provider === 'default')

interface SettingsPanelProps {
  settings: AppSettings
  onSettingsChange: (settings: AppSettings) => void
}

function SectionTitle({ children }: { children: React.ReactNode }) {
  return (
    <h2 className="text-xs font-semibold text-muted-foreground uppercase tracking-widest mb-3">
      {children}
    </h2>
  )
}

function FieldLabel({ icon: Icon, children }: { icon?: React.ElementType; children: React.ReactNode }) {
  return (
    <label className="text-xs text-muted-foreground mb-1.5 flex items-center gap-1.5">
      {Icon && <Icon className="w-3.5 h-3.5" />}
      {children}
    </label>
  )
}

function ApiKeyInput({
  label,
  icon: Icon,
  value,
  onChange,
  placeholder,
  hint,
  badge,
}: {
  label: string
  icon: React.ElementType
  value: string
  onChange: (v: string) => void
  placeholder: string
  hint?: string
  badge?: React.ReactNode
}) {
  const [show, setShow] = useState(false)
  return (
    <div>
      <label className="text-xs text-muted-foreground mb-1.5 flex items-center gap-1.5">
        {Icon && <Icon className="w-3.5 h-3.5" />}
        {label}
        {badge}
      </label>
      <div className="relative">
        <input
          type={show ? 'text' : 'password'}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          className="w-full bg-secondary border border-border rounded-lg px-3 py-2 text-xs pr-10 focus:outline-none focus:border-primary transition-colors font-mono"
        />
        <button
          type="button"
          onClick={() => setShow((s) => !s)}
          className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground transition-colors"
          aria-label={show ? '隐藏' : '显示'}
        >
          {show ? (
            <ChevronUp className="w-3.5 h-3.5" />
          ) : (
            <ChevronDown className="w-3.5 h-3.5" />
          )}
        </button>
      </div>
      {hint && <p className="text-[11px] text-muted-foreground/50 mt-1">{hint}</p>}
    </div>
  )
}

export function SettingsPanel({ settings, onSettingsChange }: SettingsPanelProps) {
  const [local, setLocal] = useState<AppSettings>({ ...settings })
  const [saved, setSaved] = useState(false)
  const [activeTab, setActiveTab] = useState<'chat' | 'audio' | 'image'>('chat')
  const [dzmmModels, setDzmmModels] = useState<DzmmModel[]>([])
  const [modelsLoading, setModelsLoading] = useState(false)
  const [modelsError, setModelsError] = useState('')
  const [sovitsStatus, setSovitsStatus] = useState<{ online: boolean; packs: string[]; hasEnvGrokKey?: boolean } | null>(null)

  useEffect(() => {
    setLocal({ ...settings })
  }, [settings])

  const checkSovits = useCallback(async (endpoint?: string, voicesDir?: string) => {
    try {
      const qs = new URLSearchParams()
      if (endpoint?.trim()) qs.set('endpoint', endpoint.trim())
      if (voicesDir?.trim()) qs.set('voicesDir', voicesDir.trim())
      const res = await fetch(`/api/tts?${qs.toString()}`)
      if (!res.ok) return
      const data = await res.json()
      setSovitsStatus({
        online: Boolean(data?.online),
        packs: Array.isArray(data?.packs) ? data.packs : [],
        hasEnvGrokKey: Boolean(data?.hasEnvGrokKey),
      })
    } catch {
      setSovitsStatus({ online: false, packs: [] })
    }
  }, [])

  useEffect(() => {
    if (activeTab === 'audio' && (local.ttsMode ?? 'sovits') === 'sovits') {
      void checkSovits(local.ttsEndpoint, local.sovitsVoicesDir)
    }
  }, [activeTab, local.ttsMode, local.ttsEndpoint, local.sovitsVoicesDir, checkSovits])

  const update = (patch: Partial<AppSettings>) => {
    setLocal((prev) => ({ ...prev, ...patch }))
    setSaved(false)
  }

  const fetchModels = useCallback(async (apiKey: string) => {
    setModelsLoading(true)
    setModelsError('')
    try {
      const res = await fetch('/api/models', {
        headers: apiKey ? { 'x-api-key': apiKey } : {},
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || '获取失败')
      const list: DzmmModel[] = Array.isArray(data?.data) ? data.data : []
      setDzmmModels(list)
      if (data?.fallback && data.warning) setModelsError(data.warning)
    } catch (e) {
      setModelsError(String(e instanceof Error ? e.message : e))
    } finally {
      setModelsLoading(false)
    }
  }, [])

  // 面板打开时拉取一次实时模型列表
  useEffect(() => {
    fetchModels(local.chatApiKey || '')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // 实时模型列表（拉取失败时回退到内置列表），始终追加 Grok
  const chatModels: ChatModelInfo[] = [
    ...(dzmmModels.length > 0
      ? dzmmModels.map((m) => ({
          value: m.id,
          label: m.context_window ? `${m.name} · ${Math.round(m.context_window / 1000)}K` : m.name,
          group: DZMM_GROUP,
          provider: 'default' as const,
        }))
      : STATIC_DEFAULT_MODELS),
    ...GROK_MODELS,
  ]

  const handleSave = () => {
    saveSettings(local)
    onSettingsChange(local)
    setSaved(true)
    setTimeout(() => setSaved(false), 2000)
  }

  return (
    <div className="flex flex-col h-full">
      {/* Tabs */}
      <div className="flex border-b border-border mb-6">
        {[
          { key: 'chat', label: '文字模型', icon: Bot },
          { key: 'audio', label: '语音与音效', icon: Volume2 },
          { key: 'image', label: '图片模型', icon: Palette },
        ].map(({ key, label, icon: Icon }) => (
          <button
            key={key}
            onClick={() => setActiveTab(key as 'chat' | 'audio' | 'image')}
            className={cn(
              'flex items-center gap-1.5 px-3 py-3 text-xs sm:text-sm border-b-2 transition-colors -mb-px',
              activeTab === key
                ? 'border-primary text-foreground font-medium'
                : 'border-transparent text-muted-foreground hover:text-foreground'
            )}
          >
            <Icon className="w-4 h-4 shrink-0" />
            {label}
          </button>
        ))}
      </div>

      <div className="flex-1 overflow-y-auto space-y-6">
        {activeTab === 'chat' ? (
          <>
            <section>
              <SectionTitle>API 密钥</SectionTitle>
              <div className="space-y-4">
                {/* Chat API Key */}
                <div>
                  <FieldLabel icon={Key}>Chat API Key</FieldLabel>
                  <div className="relative">
                    <input
                      type="password"
                      value={local.chatApiKey}
                      onChange={(e) => update({ chatApiKey: e.target.value })}
                      placeholder="留空则使用服务器环境变量"
                      className="w-full bg-secondary border border-border rounded-lg px-3 py-2 text-xs focus:outline-none focus:border-primary transition-colors font-mono"
                    />
                  </div>
                  <p className="text-[11px] text-muted-foreground/50 mt-1">
                    用于 DZMM API，可在此覆盖服务器端 Key
                  </p>
                </div>

                {/* Grok API Key */}
                <div>
                  <FieldLabel icon={Key}>
                    Grok API Key
                    <span className="ml-1 px-1.5 py-0.5 rounded text-[10px] bg-primary/10 text-primary border border-primary/20">
                      xAI
                    </span>
                  </FieldLabel>
                  <input
                    type="password"
                    value={local.grokApiKey ?? ''}
                    onChange={(e) => update({ grokApiKey: e.target.value })}
                    placeholder="选择 Grok 系列模型时使用"
                    className="w-full bg-secondary border border-border rounded-lg px-3 py-2 text-xs focus:outline-none focus:border-primary transition-colors font-mono"
                  />
                  <p className="text-[11px] text-muted-foreground/50 mt-1">
                    仅在选择下方 Grok 系列模型时生效
                  </p>
                </div>
              </div>
            </section>

            <section>
              <div className="flex items-center justify-between mb-3">
                <SectionTitle>对话模型</SectionTitle>
                <button
                  onClick={() => fetchModels(local.chatApiKey || '')}
                  disabled={modelsLoading}
                  title="刷新模型列表"
                  className="flex items-center gap-1 text-[10px] text-muted-foreground hover:text-primary disabled:opacity-40 transition-colors -mt-2"
                >
                  {modelsLoading ? <Loader2 className="w-3 h-3 animate-spin" /> : <RefreshCw className="w-3 h-3" />}
                  刷新
                </button>
              </div>
              {modelsError && (
                <p className="text-[10px] text-rose-400/80 mb-2">
                  模型列表获取失败（已回退到内置列表）：{modelsError}
                </p>
              )}
              <div className="space-y-4">
                {(() => {
                  const groups: Record<string, ChatModelInfo[]> = {}
                  chatModels.forEach((m) => {
                    if (!groups[m.group]) groups[m.group] = []
                    groups[m.group].push(m)
                  })
                  return Object.entries(groups).map(([groupName, models]) => (
                    <div key={groupName}>
                      <div className="text-[10px] text-muted-foreground/40 uppercase tracking-widest mb-2">
                        {groupName}
                      </div>
                      <div className="space-y-1.5">
                        {models.map((m) => {
                          const active = local.chatModel === m.value
                          return (
                            <button
                              key={m.value}
                              onClick={() => update({ chatModel: m.value })}
                              className={cn(
                                'w-full text-left px-3 py-2 rounded-lg border text-xs transition-all flex items-center justify-between',
                                active
                                  ? 'border-primary bg-primary/10 text-primary'
                                  : 'border-border bg-secondary text-muted-foreground hover:border-primary/40 hover:text-foreground'
                              )}
                            >
                              <span>{m.label}</span>
                              {active && <Check className="w-3.5 h-3.5 shrink-0" />}
                            </button>
                          )
                        })}
                      </div>
                    </div>
                  ))
                })()}
              </div>
            </section>

            <section>
              <SectionTitle>叙事文风</SectionTitle>
              <div className="grid grid-cols-2 gap-2">
                {(Object.keys(PROSE_STYLE_LABELS) as ProseStyle[]).map((key) => {
                  const active = (local.proseStyle ?? 'standard') === key
                  return (
                    <button
                      key={key}
                      onClick={() => update({ proseStyle: key })}
                      title={PROSE_STYLE_LABELS[key].hint}
                      className={cn(
                        'px-3 py-2.5 rounded-lg border text-xs font-semibold transition-all',
                        active
                          ? 'border-primary bg-primary/10 text-primary'
                          : 'border-border bg-secondary text-muted-foreground hover:border-primary/40'
                      )}
                    >
                      {PROSE_STYLE_LABELS[key].label}
                    </button>
                  )
                })}
              </div>
              <p className="text-[11px] text-muted-foreground/50 mt-1.5">
                {PROSE_STYLE_LABELS[local.proseStyle ?? 'standard'].hint}；去油约束始终生效
              </p>
              <label className="mt-3 flex items-start gap-2 rounded-lg border border-border bg-secondary/50 px-3 py-2 text-xs text-foreground/85 cursor-pointer">
                <input
                  type="checkbox"
                  checked={local.proseGuard !== false}
                  onChange={(e) => update({ proseGuard: e.target.checked })}
                  className="mt-0.5 accent-amber-400"
                  data-testid="prose-guard-toggle"
                />
                <span>
                  <span className="font-medium">重油质检护栏（Prose Guard）</span>
                  <span className="block text-[10px] text-muted-foreground mt-0.5">
                    重油文风下若回复字数严重失控、混入英文计划词或否定转折泛滥，自动重写润色 1 次并择优保留
                  </span>
                </span>
              </label>
            </section>
          </>
        ) : activeTab === 'audio' ? (
          <>
            <label className="flex items-center justify-between gap-3 rounded-lg border border-border bg-secondary px-3 py-2.5 text-xs cursor-pointer">
              <span>
                <span className="font-semibold">全局静音</span>
                <span className="block text-muted-foreground/70 mt-0.5">一键关闭全部交互触发音效与自动台词朗读</span>
              </span>
              <input
                type="checkbox"
                aria-label="全局静音"
                checked={local.soundMuted === true}
                onChange={(e) => {
                  if (e.target.checked) stopActiveSpeech()
                  update({ soundMuted: e.target.checked })
                }}
                className="h-4 w-4 accent-primary"
              />
            </label>

            <div>
              <div className="flex items-center justify-between text-xs mb-1.5">
                <label className="text-muted-foreground">交互与触发音效音量（{Math.round((local.sfxVolume ?? 0.45) * 100)}%）</label>
                <button
                  type="button"
                  onClick={() => playCoinChime({ soundMuted: false, sfxVolume: local.sfxVolume ?? 0.45 })}
                  className="text-[11px] text-primary hover:underline"
                >
                  试听音效
                </button>
              </div>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={local.sfxVolume ?? 0.45}
                onChange={(e) => update({ sfxVolume: Number(e.target.value) })}
                className="w-full accent-primary"
              />
              <p className="text-[11px] text-muted-foreground/65 mt-1">采用浏览器原生 Web Audio 实时合成（道具扣合、魅惑心跳、绝顶共鸣、金币入账），零外部音频体积。</p>
            </div>

            <label className="flex items-center justify-between gap-3 rounded-lg border border-border bg-secondary px-3 py-2.5 text-xs cursor-pointer">
              <span>
                <span className="font-semibold">新回合自动朗读首句台词</span>
                <span className="block text-muted-foreground/70 mt-0.5">魔物娘回复完成后自动播报第一句台词（每句台词旁亦可随时手动点击 🔊）</span>
              </span>
              <input
                type="checkbox"
                aria-label="自动朗读首句台词"
                checked={local.ttsAutoRead === true}
                onChange={(e) => update({ ttsAutoRead: e.target.checked })}
                className="h-4 w-4 accent-pink-400"
              />
            </label>

            <div>
              <div className="flex items-center justify-between mb-2">
                <label className="text-xs text-muted-foreground">台词语音合成模式（TTS）</label>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void speakDialogueLine('「欢迎光临……今晚就让姐姐好好招待您吧。」', { characterName: '爱宕', band: '从容', settings: local })}
                    className="text-[10px] text-amber-200 hover:underline"
                  >
                    试听·矜持
                  </button>
                  <button
                    type="button"
                    onClick={() => void speakDialogueLine('「呜……呼吸好奇怪……请不要再盯着那里看了……」', { characterName: '爱宕', band: '慌乱', settings: local })}
                    className="text-[10px] text-pink-300 hover:underline"
                  >
                    试听·喘息
                  </button>
                  <button
                    type="button"
                    onClick={() => void speakDialogueLine('「咿啊啊……不行了……里面要被顶坏掉了……！」', { characterName: '爱宕', band: '高潮', settings: local })}
                    className="text-[10px] text-fuchsia-300 hover:underline"
                  >
                    试听·绝顶
                  </button>
                </div>
              </div>
              <div className="space-y-1.5">
                {([
                  { key: 'sovits', label: '本地 GPT-SoVITS · 2000h 同人音声 ASMR（中文字幕 → 日语配音）', hint: '调用本机显卡运行 2000h DLsite 音声模型 + 日服声优三档参考音；自动由 Grok 4.3 转角色口癖日语后朗读（无 Key 自动极速日译兜底）' },
                  { key: 'edge', label: '免配置在线女声', hint: '无需本地服务或 Key，离线自动降级浏览器本地女声' },
                  { key: 'browser', label: '纯浏览器本地女声', hint: '完全离线，调用系统内置中文女声' },
                  { key: 'custom', label: '自定义外部云端 TTS（Fish Audio / 硅基流动 CosyVoice2 / OpenAI）', hint: '支持 Fish Audio S2、硅基流动 CosyVoice2（自动注入喘息标签与人设声线）或任意 OpenAI 兼容接口' },
                ] as { key: TtsMode; label: string; hint: string }[]).map((item) => (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => update({ ttsMode: item.key })}
                    className={cn(
                      'w-full text-left px-3 py-2 rounded-lg border text-xs transition-all',
                      (local.ttsMode ?? 'sovits') === item.key
                        ? 'border-primary bg-primary/10 text-primary'
                        : 'border-border bg-secondary text-muted-foreground hover:border-primary/40',
                    )}
                  >
                    <div className="flex items-center justify-between font-semibold">
                      <span>{item.label}</span>
                      {(local.ttsMode ?? 'sovits') === item.key && <Check className="w-3.5 h-3.5 shrink-0" />}
                    </div>
                    <p className="text-[10px] text-muted-foreground/75 mt-0.5 font-normal">{item.hint}</p>
                  </button>
                ))}
              </div>
            </div>

            {(local.ttsMode ?? 'sovits') === 'sovits' && (
              <div className="space-y-2 rounded-lg border border-border bg-secondary/40 p-3 text-xs">
                <div className="flex items-center justify-between text-[11px]">
                  <span className={sovitsStatus?.online ? 'text-emerald-300 font-medium' : 'text-amber-200/85'}>
                    {sovitsStatus?.online
                      ? `🟢 GPT-SoVITS 服务在线 · 已识别 ${sovitsStatus.packs.length} 组声线包（${sovitsStatus.packs.slice(0, 5).join('、') || 'default'}）`
                      : `⚪ 未检测到本地 9880 端口（双击 F:\\GPT-SoVITS\\start-dungeon-tts.bat 启动；当前自动回退在线女声）`}
                  </span>
                  <button
                    type="button"
                    onClick={() => void checkSovits(local.ttsEndpoint, local.sovitsVoicesDir)}
                    className="text-primary hover:underline shrink-0 ml-2"
                  >
                    刷新检测
                  </button>
                </div>
                <p className="text-[11px] text-muted-foreground/85">
                  {(local.grokApiKey?.trim() || sovitsStatus?.hasEnvGrokKey)
                    ? '✨ 日译通道：已就绪（Grok 4.3 角色口癖级 R18 台本日译 + 内存缓存）'
                    : '💡 日译通道：当前使用免 Key 极速日译兜底（在「文字模型」填入 Grok API Key 可解锁角色口癖级黄油日译）'}
                </p>
                <input
                  value={local.ttsEndpoint ?? 'http://127.0.0.1:9880/tts'}
                  onChange={(e) => update({ ttsEndpoint: e.target.value })}
                  placeholder="本地 API 地址（默认 http://127.0.0.1:9880/tts）"
                  className="w-full bg-background border border-border rounded px-2.5 py-1.5 text-xs focus:outline-none focus:border-primary font-mono"
                />
                <input
                  value={local.sovitsVoicesDir ?? 'F:\\GPT-SoVITS\\voices'}
                  onChange={(e) => update({ sovitsVoicesDir: e.target.value })}
                  placeholder="参考音频根目录（默认 F:\GPT-SoVITS\voices）"
                  className="w-full bg-background border border-border rounded px-2.5 py-1.5 text-xs focus:outline-none focus:border-primary font-mono"
                />
              </div>
            )}

            {(local.ttsMode ?? 'sovits') === 'custom' && (
              <div className="space-y-2 rounded-lg border border-border bg-secondary/40 p-3 text-xs">
                <input
                  value={local.ttsEndpoint ?? ''}
                  onChange={(e) => update({ ttsEndpoint: e.target.value })}
                  placeholder="TTS API 地址（如 https://api.fish.audio/v1/tts）"
                  className="w-full bg-background border border-border rounded px-2.5 py-1.5 text-xs focus:outline-none focus:border-primary font-mono"
                />
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="password"
                    value={local.ttsApiKey ?? ''}
                    onChange={(e) => update({ ttsApiKey: e.target.value })}
                    placeholder="API Key（可选）"
                    className="w-full bg-background border border-border rounded px-2.5 py-1.5 text-xs focus:outline-none focus:border-primary font-mono"
                  />
                  <input
                    value={local.ttsVoice ?? ''}
                    onChange={(e) => update({ ttsVoice: e.target.value })}
                    placeholder="音色 / Reference ID（可选）"
                    className="w-full bg-background border border-border rounded px-2.5 py-1.5 text-xs focus:outline-none focus:border-primary font-mono"
                  />
                </div>
              </div>
            )}
          </>
        ) : (
          <>
            <section>
              <SectionTitle>图片生成服务</SectionTitle>
              <div className="grid grid-cols-2 gap-2">
                {(
                  [
                    { key: 'pixai', label: 'PixAI' },
                    { key: 'tensorart', label: 'TensorArt' },
                  ] as { key: ImageProvider; label: string }[]
                ).map(({ key, label }) => {
                  const active = (local.imageProvider ?? 'pixai') === key
                  return (
                    <button
                      key={key}
                      onClick={() => update({ imageProvider: key })}
                      className={cn(
                        'px-3 py-2.5 rounded-lg border text-sm font-medium transition-all',
                        active
                          ? 'border-primary bg-primary/10 text-primary'
                          : 'border-border bg-secondary text-muted-foreground hover:border-primary/40'
                      )}
                    >
                      {label}
                    </button>
                  )
                })}
              </div>
            </section>

            {(local.imageProvider ?? 'pixai') === 'pixai' ? (
              <>
                <section>
                  <SectionTitle>PixAI 配置</SectionTitle>
                  <div className="space-y-4">
                    <div>
                      <FieldLabel icon={Key}>PixAI API Key</FieldLabel>
                      <input
                        type="password"
                        value={local.pixaiApiKey}
                        onChange={(e) => update({ pixaiApiKey: e.target.value })}
                        placeholder="留空则使用服务器环境变量"
                        className="w-full bg-secondary border border-border rounded-lg px-3 py-2 text-xs focus:outline-none focus:border-primary transition-colors font-mono"
                      />
                    </div>
                    <div>
                      <FieldLabel>PixAI 模型</FieldLabel>
                      <div className="space-y-1.5">
                        {(Object.keys(IMAGE_MODELS) as ImageModel[]).map((key) => {
                          const active = local.imageModel === key
                          return (
                            <button
                              key={key}
                              onClick={() => update({ imageModel: key })}
                              className={cn(
                                'w-full text-left px-3 py-2.5 rounded-lg border text-xs transition-all flex items-center justify-between',
                                active
                                  ? 'border-primary bg-primary/10 text-primary'
                                  : 'border-border bg-secondary text-muted-foreground hover:border-primary/40 hover:text-foreground'
                              )}
                            >
                              <div>
                                <div>{IMAGE_MODELS[key].label}</div>
                                <div className="text-[10px] text-muted-foreground/50 mt-0.5 font-mono">
                                  {IMAGE_MODELS[key].modelId}
                                </div>
                              </div>
                              {active && <Check className="w-3.5 h-3.5 shrink-0" />}
                            </button>
                          )
                        })}
                      </div>
                    </div>
                  </div>
                </section>
              </>
            ) : (
              <>
                <section>
                  <SectionTitle>TensorArt 配置</SectionTitle>
                  <div className="space-y-4">
                    <div>
                      <FieldLabel icon={Key}>TensorArt API Key</FieldLabel>
                      <input
                        type="password"
                        value={local.tensorartApiKey ?? ''}
                        onChange={(e) => update({ tensorartApiKey: e.target.value })}
                        placeholder="留空则使用服务器环境变量"
                        className="w-full bg-secondary border border-border rounded-lg px-3 py-2 text-xs focus:outline-none focus:border-primary transition-colors font-mono"
                      />
                    </div>
                    <div>
                      <FieldLabel>TensorArt 模型</FieldLabel>
                      <div className="space-y-1.5">
                        {(Object.keys(TENSORART_MODELS) as TensorArtModel[]).map((key) => {
                          const active = (local.tensorartModel ?? 'wai_nsfw_v16') === key
                          return (
                            <button
                              key={key}
                              onClick={() => update({ tensorartModel: key })}
                              className={cn(
                                'w-full text-left px-3 py-2.5 rounded-lg border text-xs transition-all flex items-center justify-between',
                                active
                                  ? 'border-primary bg-primary/10 text-primary'
                                  : 'border-border bg-secondary text-muted-foreground hover:border-primary/40 hover:text-foreground'
                              )}
                            >
                              <div>
                                <div>{TENSORART_MODELS[key].label}</div>
                                <div className="text-[10px] text-muted-foreground/50 mt-0.5 font-mono">
                                  {TENSORART_MODELS[key].modelId}
                                </div>
                              </div>
                              {active && <Check className="w-3.5 h-3.5 shrink-0" />}
                            </button>
                          )
                        })}
                      </div>
                    </div>
                  </div>
                </section>
              </>
            )}

            <section>
              <SectionTitle>画风风格</SectionTitle>
              <div className="space-y-1.5">
                {(Object.keys(IMAGE_STYLES) as ImageStyle[]).map((key) => {
                  const active = local.imageStyle === key
                  return (
                    <button
                      key={key}
                      onClick={() => update({ imageStyle: key })}
                      className={cn(
                        'w-full text-left px-3 py-2.5 rounded-lg border text-xs transition-all flex items-center justify-between',
                        active
                          ? 'border-primary bg-primary/10 text-primary'
                          : 'border-border bg-secondary text-muted-foreground hover:border-primary/40 hover:text-foreground'
                      )}
                    >
                      <div>
                        <div>{IMAGE_STYLES[key].label}</div>
                        {IMAGE_STYLES[key].tags && (
                          <div className="text-[10px] text-muted-foreground/50 mt-0.5 font-mono truncate max-w-xs">
                            {IMAGE_STYLES[key].tags}
                          </div>
                        )}
                      </div>
                      {active && <Check className="w-3.5 h-3.5 shrink-0" />}
                    </button>
                  )
                })}
              </div>

              <div className="mt-4">
                <FieldLabel icon={Palette}>自定义风格 Tags</FieldLabel>
                <textarea
                  value={local.imageStyleCustom ?? ''}
                  onChange={(e) => update({ imageStyleCustom: e.target.value })}
                  placeholder="输入额外的 danbooru 风格 tags，逗号分隔（追加到所选画风之后）"
                  rows={3}
                  className="w-full bg-secondary border border-border rounded-lg px-3 py-2 text-xs focus:outline-none focus:border-primary transition-colors resize-none font-mono"
                />
                <p className="text-[11px] text-muted-foreground/50 mt-1">
                  示例：flat color, ink, 1990s anime style
                </p>
              </div>
            </section>
          </>
        )}
      </div>

      {/* Save button */}
      <div className="pt-4 border-t border-border mt-6">
        <button
          onClick={handleSave}
          className={cn(
            'w-full py-2.5 rounded-lg text-sm font-semibold tracking-wide transition-all flex items-center justify-center gap-2',
            saved
              ? 'bg-green-600/20 text-green-400 border border-green-600/40'
              : 'bg-primary text-primary-foreground hover:opacity-90'
          )}
        >
          {saved ? (
            <>
              <Check className="w-4 h-4" />
              已保存
            </>
          ) : (
            '保存设置'
          )}
        </button>
      </div>

      <SaveDataSection />
    </div>
  )
}

/** 存档导出 / 导入（JSON 文件，导入时自动迁移旧版本） */
function SaveDataSection() {
  const fileRef = useRef<HTMLInputElement>(null)
  const [msg, setMsg] = useState('')

  const handleExport = () => {
    const save = getGameSave()
    if (!save) { setMsg('当前没有存档'); return }
    const blob = new Blob([exportSaveJson(save)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `monmusu-save-day${save.currentDay}.json`
    a.click()
    URL.revokeObjectURL(url)
    setMsg('已导出')
  }

  const handleImport = async (file: File) => {
    const r = importSaveJson(await file.text())
    if ('error' in r) { setMsg(`导入失败：${r.error}`); return }
    if (!window.confirm(`导入将覆盖当前存档（第 ${r.save.currentDay} 天，${r.save.girls.length} 名魔物娘），确定？`)) return
    saveGameSave(r.save)
    window.location.reload()
  }

  return (
    <div className="pt-4 border-t border-border mt-6">
      <SectionTitle>存档数据（v{SAVE_VERSION}）</SectionTitle>
      <div className="flex gap-2">
        <button onClick={handleExport} className="flex-1 py-2 rounded-lg border border-border bg-secondary text-xs hover:border-primary/40">导出 JSON</button>
        <button onClick={() => fileRef.current?.click()} className="flex-1 py-2 rounded-lg border border-border bg-secondary text-xs hover:border-primary/40">导入 JSON</button>
        <input ref={fileRef} type="file" accept="application/json,.json" className="hidden"
          onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void handleImport(f) }} />
      </div>
      {msg && <p className="text-[11px] text-muted-foreground mt-2">{msg}</p>}
    </div>
  )
}
