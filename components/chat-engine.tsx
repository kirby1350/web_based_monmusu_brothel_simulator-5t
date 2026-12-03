'use client'

import { needsTrailerRescue, rescueTrailer } from '@/lib/trailer-rescue'
import { fitProseLength, trimHistory, withTurnSuffix } from '@/lib/prompt-context'
import { STREAM_TIMEOUT_MS } from '@/lib/prose-bank'
import { checkReply, pickBetter, retryNote, withRetryNote } from '@/lib/prose-guard'

import {
  useState,
  useRef,
  useEffect,
  useCallback,
  forwardRef,
  useImperativeHandle,
} from 'react'
import { Send, Square, Volume2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { ChatMessage, AppSettings, MonstGirl } from '@/lib/types'
import type { SpeechBand } from '@/lib/arousal'
import { stripStatsBlock } from '@/lib/game-engine'
import { streamChatDeltas } from '@/lib/sse'
import { cleanDialogueForSpeech, pickSpeakerGirl, speakDialogueLine, stopActiveSpeech } from '@/lib/tts-voice'
import { cn } from '@/lib/utils'

export interface SendOpts {
  /** 隐藏的指令消息（自动转场）：界面显示 label 分隔线 */
  hidden?: boolean
  label?: string
  /** 请求失败时代替错误提示的本地回复 */
  fallback?: string
}
export interface ChatEngineHandle {
  sendMessage: (content: string, opts?: SendOpts) => Promise<void>
  /** 正在等模型回复 */
  isBusy: () => boolean
}

interface ChatEngineProps {
  systemPrompt: string
  /** 历史被裁剪时用来替代旧轮次的一行前情（缺省按玩家原话拼） */
  recap?: string
  messages: ChatMessage[]
  onMessagesChange: (msgs: ChatMessage[]) => void
  settings: AppSettings
  onAssistantReply?: (content: string) => void
  onStreamComplete?: (fullContent: string) => void
  onRawStreamComplete?: (rawContent: string) => void  // raw text including <!--STATS:...-->
  disabled?: boolean
  placeholder?: string
  className?: string
  showInput?: boolean
  /** 在玩家消息上显示「让她记住」；点了把这句原话交给调用方 */
  onRememberUser?: (text: string) => void
  /** 只附在本次请求最后一条玩家消息末尾的提醒（字数等），不进界面与存档 */
  turnSuffix?: string
  /** 正文上限（不含数据块）。流式显示和最终存档都会按段落/句末截到这里，并保留 STATS/ACTIONS */
  replyMax?: number
  /** 存档前再处理一次原文（截断、高潮越界标记）。给了它就不再按 replyMax 截第二次 */
  prepareReply?: (raw: string) => string
  /** 给了就在回复漏写 STATS/ACTIONS 时补救一次（同一 /api/chat 格式），名字用来拼补救请求与默认块 */
  trailerNames?: string[]
  /** 当前步骤索引（供重油质检护栏判定目标篇幅档） */
  guardStepIndex?: number | null
  /** 在场魔物娘列表（用于在台词旁渲染 🔊 角色专属声线朗读按钮与智能识别说话人） */
  girls?: MonstGirl[]
  /** 各魔物娘当前兴奋说话档位（决定参考音使用 pure / shaken / climax 三档中的哪一档） */
  bands?: Record<string, SpeechBand>
  /** 在场男性客人或调教者名字（用于过滤明显由男方说出的引号台词，避免误挂女声按钮） */
  guestName?: string
}

const QUOTE_SPLIT_RE = /([「『“][^」』”\n]*[」』”])/g

function isLikelyMaleGuestQuote(paragraph: string, quoteOffset: number, guestName?: string, girls?: MonstGirl[]): boolean {
  const before = paragraph.slice(Math.max(0, quoteOffset - 22), quoteOffset)
  if (!before) return false
  const hasGirlNear = (girls ?? []).some((g) => g.name && before.includes(g.name)) || before.includes('她')
  if (hasGirlNear) return false
  if (guestName && before.includes(guestName)) return true
  return /他[^她]{0,10}[说道笑喘吼问骂哼][:：]?$/.test(before)
}

function DialogueQuoteSpan({
  quote,
  speaker,
  band,
  settings,
  showSpeakerBtn,
}: {
  quote: string
  speaker?: MonstGirl
  band?: SpeechBand
  settings: AppSettings
  showSpeakerBtn: boolean
}) {
  const [playing, setPlaying] = useState(false)
  return (
    <span className="dialogue-quote">
      {quote}
      {showSpeakerBtn && (
        <button
          type="button"
          data-testid="tts-quote-btn"
          title={speaker ? `朗读 ${speaker.name} 的台词` : '朗读台词'}
          aria-label={speaker ? `朗读 ${speaker.name} 的台词` : '朗读台词'}
          onClick={(e) => {
            e.stopPropagation()
            void speakDialogueLine(quote, {
              girl: speaker,
              band,
              pleasure: speaker?.lewdness ?? 0,
              settings,
              onStateChange: setPlaying,
            })
          }}
          className={cn(
            'inline-flex items-center justify-center align-middle ml-1 rounded px-1 py-0.5 text-[11px] transition-colors select-none',
            playing
              ? 'bg-pink-500/25 text-pink-200 border border-pink-400/50 animate-pulse'
              : 'text-pink-300/65 hover:text-pink-200 hover:bg-pink-500/15',
          )}
        >
          <Volume2 className="w-3 h-3" />
        </button>
      )}
    </span>
  )
}

/** 将助手长文按自然段拆分，并对「……」/“……”角色台词做暖粉高亮与一键声优配音朗读 */
function FormattedAssistantProse({
  text,
  streamingCursor,
  girls,
  bands,
  guestName,
  settings,
}: {
  text: string
  streamingCursor?: boolean
  girls?: MonstGirl[]
  bands?: Record<string, SpeechBand>
  guestName?: string
  settings: AppSettings
}) {
  const paras = text.split(/\n{2,}|\n/).map((p) => p.trim()).filter(Boolean)
  if (paras.length === 0) {
    return streamingCursor ? <span className="inline-block w-1 h-4 bg-primary/70 animate-pulse align-middle" /> : null
  }
  return (
    <div className="space-y-2.5 prose-novel text-[14.5px] text-foreground/92">
      {paras.map((p, idx) => {
        const parts = p.split(QUOTE_SPLIT_RE)
        const isLast = idx === paras.length - 1
        let cursorOffset = 0
        return (
          <p key={idx} className="leading-[1.85] break-words">
            {parts.map((seg, j) => {
              const segOffset = cursorOffset
              cursorOffset += seg.length
              if (j % 2 === 1) {
                const speakable = !streamingCursor && cleanDialogueForSpeech(seg).length >= 2 && !isLikelyMaleGuestQuote(p, segOffset, guestName, girls)
                const speaker = pickSpeakerGirl(girls, p, segOffset)
                return (
                  <DialogueQuoteSpan
                    key={j}
                    quote={seg}
                    speaker={speaker}
                    band={speaker ? bands?.[speaker.id] : undefined}
                    settings={settings}
                    showSpeakerBtn={speakable}
                  />
                )
              }
              return <span key={j}>{seg}</span>
            })}
            {isLast && streamingCursor && (
              <span className="inline-block w-1 h-4 bg-primary/70 animate-pulse ml-0.5 align-middle" />
            )}
          </p>
        )
      })}
    </div>
  )
}

export const ChatEngine = forwardRef<ChatEngineHandle, ChatEngineProps>(
  function ChatEngine(
    {
      systemPrompt,
      recap,
      messages,
      onMessagesChange,
      settings,
      onAssistantReply,
      onStreamComplete,
      onRawStreamComplete,
      disabled = false,
      placeholder = '输入你的行动…',
      className,
      showInput = true,
      onRememberUser,
      turnSuffix,
      replyMax,
      prepareReply,
      trailerNames,
      guardStepIndex = null,
      girls,
      bands,
      guestName,
    },
    ref
  ) {
    const [input, setInput] = useState('')
    const [streaming, setStreaming] = useState(false)
    const [streamingText, setStreamingText] = useState('')
    const bottomRef = useRef<HTMLDivElement>(null)
    const abortRef = useRef<AbortController | null>(null)

    useEffect(() => () => stopActiveSpeech(), [])

    useEffect(() => {
      bottomRef.current?.scrollIntoView({ behavior: 'smooth' })
    }, [messages, streamingText])

    const finalizeReply = (raw: string) => (prepareReply ? prepareReply(raw) : replyMax ? fitProseLength(raw, replyMax).text : raw)
    const visibleReply = (raw: string) => stripStatsBlock(replyMax ? fitProseLength(raw, replyMax).text : raw)

    const sendMessage = useCallback(
      async (content: string, opts?: SendOpts) => {
        if (!content.trim() || streaming) return

        const userMsg: ChatMessage = { role: 'user', content: content.trim(), ...(opts?.hidden ? { hidden: true, label: opts.label } : {}) }
        const next = [...messages, userMsg]
        onMessagesChange(next)
        setInput('')
        setStreaming(true)
        setStreamingText('')

        const controller = new AbortController()
        abortRef.current = controller

        // 自动中止，防止界面卡死；重油 800–1200 字（模型常写到 2000+ 字）加 STATS 块，90 秒会在中途截断
        const timeoutId = setTimeout(() => {
          controller.abort()
        }, STREAM_TIMEOUT_MS)

        // 声明在 try 之外，catch（中止/超时）也需要读取已接收的内容
        let full = ''

        try {
          const provider = settings.chatModel.startsWith('grok') ? 'grok' : 'default'
          const apiKey =
            provider === 'grok' ? settings.grokApiKey : settings.chatApiKey

          const baseReqMessages = [
            { role: 'system', content: systemPrompt },
            // 只改发送内容：旧回复去掉隐藏数据块、保留最近 6 轮（界面与存档里的历史不变）
            ...withTurnSuffix(trimHistory(next, 6, recap), turnSuffix).map(({ role, content }) => ({ role, content })),
          ]

          const runOnce = async (reqMessages: { role: string; content: string }[]): Promise<string> => {
            const res = await fetch('/api/chat', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              signal: controller.signal,
              body: JSON.stringify({
                messages: reqMessages,
                model: settings.chatModel,
                apiKey,
                stream: true,
              }),
            })
            if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`)
            let acc = ''
            await streamChatDeltas(res, (delta) => {
              acc += delta
              full = acc
              const cleanFull = visibleReply(acc)
              setStreamingText(cleanFull)
              onAssistantReply?.(cleanFull)
            })
            if (acc && trailerNames?.length && needsTrailerRescue(acc)) {
              // 漏了数据块：用同一接口、同一请求格式再问一次，只要两行；失败就填默认块
              acc = (await rescueTrailer(acc, trailerNames, async (msgs) => {
                const r = await fetch('/api/chat', {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  signal: controller.signal,
                  body: JSON.stringify({ messages: msgs, model: settings.chatModel, apiKey, stream: false }),
                })
                if (!r.ok) return ''
                return String((await r.json()).content ?? '')
              })).text
              full = acc
            }
            return acc
          }

          full = await runOnce(baseReqMessages)

          // 重油质检护栏：开启 proseGuard 且首版出现明显越界（clear 非空）时，自动附校正提示重试 1 次并择优保留
          const useGuard = settings.proseStyle === 'dense' && settings.proseGuard !== false && !!trailerNames?.length && !opts?.hidden
          if (full && useGuard) {
            const spec = { dense: true, stepIndex: guardStepIndex, expectTrailer: true }
            const firstCheck = checkReply(full, spec)
            if (firstCheck.clear.length > 0) {
              const firstCandidate = { text: full, check: firstCheck, usable: stripStatsBlock(full).trim().length > 0 }
              try {
                const retryMsgs = withRetryNote(baseReqMessages, retryNote(firstCheck, spec))
                const retryText = await runOnce(retryMsgs)
                if (retryText) {
                  const secondCheck = checkReply(retryText, spec)
                  const best = pickBetter(firstCandidate, {
                    text: retryText,
                    check: secondCheck,
                    usable: stripStatsBlock(retryText).trim().length > 0,
                  })
                  full = best.text
                  setStreamingText(visibleReply(full))
                }
              } catch {
                // 重试超时或网络抖动时静默回退首版，绝不丢掉已有正文
                full = firstCandidate.text
              }
            }
          }

          if (full) {
            clearTimeout(timeoutId)
            const stored = finalizeReply(full)
            const clean = stripStatsBlock(stored)
            // 存处理后的回复（含 STATS/ACTIONS 块）进历史——这样回传给模型的对话里
            // 每条助手消息都带数据块，格式一致，模型才会持续输出；显示时由渲染层 stripStatsBlock 隐藏。
            const assistantMsg: ChatMessage = { role: 'assistant', content: stored }
            onMessagesChange([...next, assistantMsg])
            onStreamComplete?.(clean)
            onRawStreamComplete?.(stored)  // raw contains <!--STATS:...-->
            if (settings.ttsAutoRead && !settings.soundMuted && !opts?.hidden) {
              const paras = clean.split(/\n{2,}|\n/).map((p) => p.trim()).filter(Boolean)
              outer: for (const p of paras) {
                const parts = p.split(QUOTE_SPLIT_RE)
                let off = 0
                for (let j = 0; j < parts.length; j++) {
                  const seg = parts[j]
                  const segOff = off
                  off += seg.length
                  if (j % 2 === 1 && cleanDialogueForSpeech(seg).length >= 2 && !isLikelyMaleGuestQuote(p, segOff, guestName, girls)) {
                    const speaker = pickSpeakerGirl(girls, p, segOff)
                    void speakDialogueLine(seg, {
                      girl: speaker,
                      band: speaker ? bands?.[speaker.id] : undefined,
                      pleasure: speaker?.lewdness ?? 0,
                      settings,
                    })
                    break outer
                  }
                }
              }
            }
          } else if (opts?.fallback) {
            onMessagesChange([...next, { role: 'assistant', content: opts.fallback }])
            onRawStreamComplete?.('')
          }
        } catch (err: unknown) {
          clearTimeout(timeoutId)
          if ((err as Error)?.name === 'AbortError') {
            // Timeout or manual abort — show what we got so far, or an error message
            if (full) {
              const stored = finalizeReply(full)
              const clean = stripStatsBlock(stored)
              const assistantMsg: ChatMessage = { role: 'assistant', content: clean + '\n\n[回复已中断]' }
              onMessagesChange([...next, assistantMsg])
              onStreamComplete?.(clean)
              onRawStreamComplete?.(stored)
            } else if (opts?.fallback) {
              onMessagesChange([...next, { role: 'assistant', content: opts.fallback }])
              onRawStreamComplete?.('')
            } else {
              const errMsg: ChatMessage = { role: 'assistant', content: '[请求超时或已中断，请重试]' }
              onMessagesChange([...next, errMsg])
              // Ensure raw callback fires even on empty abort so callers can reset their state
              onRawStreamComplete?.('')
            }
          } else {
            const errMsg: ChatMessage = {
              role: 'assistant',
              content: opts?.fallback ?? '[连接失败，请检查 API 设置]',
            }
            onMessagesChange([...next, errMsg])
            onRawStreamComplete?.('')
          }
        } finally {
          clearTimeout(timeoutId)
          setStreaming(false)
          setStreamingText('')
          abortRef.current = null
        }
      },
      [messages, streaming, systemPrompt, recap, turnSuffix, replyMax, prepareReply, trailerNames, guardStepIndex, settings, onMessagesChange, onAssistantReply, onStreamComplete, onRawStreamComplete]
    )

    useImperativeHandle(ref, () => ({ sendMessage, isBusy: () => streaming }))

    const handleKeyDown = (e: React.KeyboardEvent) => {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault()
        sendMessage(input)
      }
    }

    const stopStream = () => {
      abortRef.current?.abort()
    }

    const allMessages = streaming
      ? [...messages, { role: 'assistant' as const, content: streamingText }]
      : messages

    return (
      <div className={cn('flex flex-col h-full', className)}>
        {/* Messages */}
        <div className="flex-1 overflow-y-auto p-4 space-y-4 min-h-0">
          {allMessages
            .filter((m) => m.role !== 'system')
            .map((msg, i) => msg.hidden ? (
              <div key={i} className="flex items-center gap-2 text-[10px] text-amber-300/70" data-testid="transition-divider">
                <span className="flex-1 h-px bg-amber-400/20" />{msg.label ?? '转场'}<span className="flex-1 h-px bg-amber-400/20" />
              </div>
            ) : (
              <div
                key={i}
                className={cn(
                  'rounded-lg px-4 py-3 text-sm leading-relaxed',
                  msg.role === 'user' ? 'message-user ml-8' : 'message-ai mr-4'
                )}
              >
                {msg.role === 'user' && (
                  <p className="text-[10px] text-muted-foreground mb-1 flex items-center justify-between gap-2">
                    <span>你</span>
                    {onRememberUser && (
                      <button type="button" data-testid="remember-btn" className="text-[10px] text-emerald-300/80 hover:text-emerald-300"
                        onClick={() => onRememberUser(msg.content)}>让她记住</button>
                    )}
                  </p>
                )}
                {msg.role === 'assistant' ? (
                  <>
                    <FormattedAssistantProse
                      text={stripStatsBlock(msg.content)}
                      streamingCursor={streaming && i === allMessages.filter((m) => m.role !== 'system').length - 1}
                      girls={girls}
                      bands={bands}
                      guestName={guestName}
                      settings={settings}
                    />
                    {msg.badges && msg.badges.length > 0 && (
                      <div className="mt-2.5 pt-2 border-t border-border/40 flex flex-wrap gap-1.5" data-testid="turn-feedback-badges">
                        {msg.badges.map((b, bi) => (
                          <span
                            key={bi}
                            className={cn(
                              'rounded-full px-2 py-0.5 text-[10px] tabular-nums border',
                              b.includes('高潮') || b.includes('绝顶')
                                ? 'border-rose-400/50 bg-rose-500/15 text-rose-200 font-semibold'
                                : b.includes('+')
                                  ? 'border-amber-400/35 bg-amber-500/10 text-amber-200'
                                  : 'border-border bg-secondary/50 text-muted-foreground',
                            )}
                          >
                            {b}
                          </span>
                        ))}
                      </div>
                    )}
                  </>
                ) : (
                  <p className="whitespace-pre-wrap text-foreground/90">{msg.content}</p>
                )}
              </div>
            ))}
          {allMessages.filter((m) => m.role !== 'system').length === 0 && (
            <div className="flex items-center justify-center h-full">
              <p className="text-sm text-muted-foreground/40 italic">故事即将展开…</p>
            </div>
          )}
          <div ref={bottomRef} />
        </div>

        {/* Input */}
        {showInput && (
          <div className="border-t border-border p-3 flex gap-2 items-end">
            <Textarea
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder={placeholder}
              disabled={disabled || streaming}
              className="flex-1 min-h-[60px] max-h-[120px] resize-none bg-input text-sm"
              rows={2}
            />
            {streaming ? (
              <Button
                size="icon"
                variant="destructive"
                className="h-9 w-9 shrink-0"
                onClick={stopStream}
              >
                <Square className="w-3.5 h-3.5" />
              </Button>
            ) : (
              <Button
                size="icon"
                className="h-9 w-9 shrink-0 glow-btn"
                disabled={!input.trim() || disabled}
                onClick={() => sendMessage(input)}
              >
                <Send className="w-3.5 h-3.5" />
              </Button>
            )}
          </div>
        )}
      </div>
    )
  }
)
