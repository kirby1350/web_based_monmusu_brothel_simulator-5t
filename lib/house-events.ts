// P4：馆内横向人设互动（病娇/独占吃醋抉择、高阶宿舍前辈夜话带教）与常客进阶「指名契约」
// 纯函数设计，不消耗全局随机数流，冷却与触发完全确定可测。
import type { GameSave, Guest, GuestContract, HouseEventPending, MonstGirl, OutfitId, ServingSkill } from './types'
import { OUTFITS, SERVING_SKILL_LIST } from './catalog'
import { getAvailablePlays } from './resolve-service'
import { growProficiency, proficiencyFromLegacy, PROF_MAX } from './proficiency'
import { addEvent } from './girl-memory'

export const HOUSE_EVENT_COOLDOWN = 3
export const JEALOUSY_MIN_AFFECTION = 65
export const JEALOUSY_IDLE_DAYS = 2
export const MENTOR_MIN_DORM_LEVEL = 3
export const CONTRACT_MIN_VISITS = 2
export const CONTRACT_MIN_SAT = 75
export const CONTRACT_REWARD_MULT = 1.5

export function isPossessivePersona(g: Pick<MonstGirl, 'personality' | 'personalityTags'>): boolean {
  return /病娇|独占|嫉妒|占有|scheming|monopolizing|possessive/i.test(`${g.personality} ${g.personalityTags}`)
}

/** 换天时更新冷落计数，并在满足冷却与条件时生成一条馆内横向互动（吃醋抉择优先，其次高阶宿舍前辈夜话） */
export function advanceHouseEvents(
  prevSave: GameSave,
  girlsAfterNight: MonstGirl[],
  nextDay: number,
): { girls: MonstGirl[]; houseEvents?: GameSave['houseEvents']; summaryNote?: string } {
  const appeared = new Set(prevSave.appearedToday ?? [])
  const prevState = prevSave.houseEvents
  const prevStreak = prevState?.idleStreak ?? {}
  const idleStreak: Record<string, number> = {}
  for (const g of girlsAfterNight) {
    idleStreak[g.id] = appeared.has(g.id) ? 0 : (prevStreak[g.id] ?? 0) + 1
  }

  // 若仍有未处理的互动，只更新连续未出场天数
  if (prevState?.pending) {
    return { girls: girlsAfterNight, houseEvents: { ...prevState, idleStreak } }
  }

  const lastDay = prevState?.lastEventDay ?? -99
  if (girlsAfterNight.length < 2 || nextDay - lastDay < HOUSE_EVENT_COOLDOWN) {
    if (!prevState && Object.values(idleStreak).every((v) => v <= 1)) return { girls: girlsAfterNight }
    return { girls: girlsAfterNight, houseEvents: { ...prevState, idleStreak } }
  }

  // 1) 病娇/独占吃醋：当天宠幸了别人，而高好感的独占角色已连续 ≥2 天未获安排
  if (appeared.size > 0) {
    const rival = girlsAfterNight.find((g) => appeared.has(g.id))
    const jealous = girlsAfterNight
      .filter((g) => !appeared.has(g.id) && isPossessivePersona(g) && g.affection >= JEALOUSY_MIN_AFFECTION && (idleStreak[g.id] ?? 0) >= JEALOUSY_IDLE_DAYS)
      .sort((a, b) => b.affection - a.affection)[0]
    if (jealous && rival) {
      const pending: HouseEventPending = {
        id: `jealousy-${nextDay}-${jealous.id}`,
        kind: 'jealousy',
        day: nextDay,
        girlId: jealous.id,
        otherGirlId: rival.id,
        title: `暗廊醋意 · ${jealous.name}`,
        body: `一连两日见你只翻${rival.name}的牌子，${jealous.name}清晨堵在账房门前，指尖死死攥着你的袖口，笑意底下压着发烫的妒火：「馆主眼里……是不是已经装不下我了？」`,
        choices: [
          { id: 'pamper', label: '温言哄慰', hint: `${jealous.name} 好感 +5、服从 +3；${rival.name} 好感 −2` },
          { id: 'discipline', label: '按住立规', hint: `${jealous.name} 服从 +6、淫乱 +3、好感 −3` },
        ],
      }
      return {
        girls: girlsAfterNight,
        houseEvents: { idleStreak, lastEventDay: nextDay, pending },
        summaryNote: `${jealous.name}因连日受冷落心生醋意，清晨在账房外拦住了你`,
      }
    }
  }

  // 2) 高阶宿舍（Lv3+ 浴场/单间）前辈带新人夜话：前辈某项服侍技能 ≥50 且好感 ≥45，后辈同项低至少 15 点
  if ((prevSave.player.dormLevel ?? 1) >= MENTOR_MIN_DORM_LEVEL) {
    let pair: { senior: MonstGirl; junior: MonstGirl; skill: ServingSkill } | null = null
    for (const senior of [...girlsAfterNight].sort((a, b) => b.affection - a.affection)) {
      if (senior.affection < 45) continue
      const sp = senior.proficiency ?? proficiencyFromLegacy(senior)
      for (const sk of SERVING_SKILL_LIST) {
        const sv = sp[sk] ?? 0
        if (sv < 50) continue
        const junior = girlsAfterNight.find((j) => {
          if (j.id === senior.id) return false
          const jv = (j.proficiency ?? proficiencyFromLegacy(j))[sk] ?? 0
          return sv - jv >= 15 && jv < 75
        })
        if (junior) { pair = { senior, junior, skill: sk }; break }
      }
      if (pair) break
    }
    if (pair) {
      const { senior, junior, skill } = pair
      // 当晚夜话立竿见影：后辈熟练度 +3，双方好感 +1，并写入双方记忆；晨间可再追加鼓励方向
      const girls = girlsAfterNight.map((g) => {
        if (g.id === senior.id) {
          const base = { ...g, affection: Math.min(100, g.affection + 1) }
          return g.memory ? addEvent(base, { day: nextDay - 1, kind: 'milestone', text: `夜里在香浴池畔指点了${junior.name}的${skill}手法`, w: 2 }) : base
        }
        if (g.id === junior.id) {
          const grown = growProficiency(g, { [skill]: 3 }, PROF_MAX)
          const base = { ...grown.girl, affection: Math.min(100, g.affection + 1) }
          return g.memory ? addEvent(base, { day: nextDay - 1, kind: 'training', text: `夜里听${senior.name}传授了${skill}的私房窍门`, w: 2 }) : base
        }
        return g
      })
      const pending: HouseEventPending = {
        id: `mentor-${nextDay}-${senior.id}-${junior.id}`,
        kind: 'mentor',
        day: nextDay,
        girlId: senior.id,
        otherGirlId: junior.id,
        skill,
        title: `浴场夜话 · ${senior.name}与${junior.name}`,
        body: `昨夜浴池水汽氤氲，${senior.name}一边替${junior.name}梳顺湿发，一边把手腕与呼吸的私房诀窍细细教给了她（${junior.name}的「${skill}」熟练度已小幅精进）。清晨两人一前一后向你问安。`,
        choices: [
          { id: 'praise_senior', label: `犒赏${senior.name}`, hint: `${senior.name} 好感 +4` },
          { id: 'encourage_junior', label: `勉励${junior.name}`, hint: `${junior.name}「${skill}」熟练度再 +4，好感 +2` },
        ],
      }
      return {
        girls,
        houseEvents: { idleStreak, lastEventDay: nextDay, pending },
        summaryNote: `${senior.name}夜里在浴场指点了${junior.name}的「${skill}」手法`,
      }
    }
  }

  if (!prevState) return { girls: girlsAfterNight }
  return { girls: girlsAfterNight, houseEvents: { ...prevState, idleStreak } }
}

/** 玩家在大厅对馆内互动做出抉择 */
export function resolveHouseEventChoice(save: GameSave, choiceId: string): { save: GameSave; message: string } {
  const ev = save.houseEvents?.pending
  if (!ev) return { save, message: '' }
  const clearPending = { ...(save.houseEvents ?? {}), pending: null }
  const g1 = save.girls.find((g) => g.id === ev.girlId)
  const g2 = ev.otherGirlId ? save.girls.find((g) => g.id === ev.otherGirlId) : undefined
  if (!g1) return { save: { ...save, houseEvents: clearPending }, message: '' }

  if (ev.kind === 'jealousy') {
    if (choiceId === 'pamper') {
      const girls = save.girls.map((g) => {
        if (g.id === g1.id) {
          const next = { ...g, affection: Math.min(100, g.affection + 5), obedience: Math.min(100, g.obedience + 3) }
          return addEvent(next, { day: save.currentDay, kind: 'milestone', text: '吃醋拦住馆主后被温柔哄好了', w: 2 })
        }
        if (g2 && g.id === g2.id) return { ...g, affection: Math.max(0, g.affection - 2) }
        return g
      })
      return {
        save: { ...save, girls, houseEvents: clearPending },
        message: `你温声拢住${g1.name}哄了片刻，她耳尖泛红地软下身子（好感 +5，服从 +3）`,
      }
    }
    const girls = save.girls.map((g) => {
      if (g.id !== g1.id) return g
      const next = {
        ...g,
        obedience: Math.min(100, g.obedience + 6),
        lewdness: Math.min(100, g.lewdness + 3),
        affection: Math.max(0, g.affection - 3),
      }
      return addEvent(next, { day: save.currentDay, kind: 'training', text: '闹醋意被馆主按在门边立了规矩', w: 2 })
    })
    return {
      save: { ...save, girls, houseEvents: clearPending },
      message: `你捏住${g1.name}的下巴申明馆规，她咬着唇颤声应是（服从 +6，淫乱 +3，好感 −3）`,
    }
  }

  // mentor
  if (choiceId === 'praise_senior') {
    const girls = save.girls.map((g) => (g.id === g1.id ? { ...g, affection: Math.min(100, g.affection + 4) } : g))
    return {
      save: { ...save, girls, houseEvents: clearPending },
      message: `你当面夸奖了${g1.name}带教有方，她唇角微扬（好感 +4）`,
    }
  }
  const sk = ev.skill ?? '待客'
  const girls = save.girls.map((g) => {
    if (!g2 || g.id !== g2.id) return g
    const grown = growProficiency(g, { [sk]: 4 }, PROF_MAX)
    return { ...grown.girl, affection: Math.min(100, g.affection + 2) }
  })
  return {
    save: { ...save, girls, houseEvents: clearPending },
    message: g2 ? `${g2.name}受宠若惊地记下勉励，「${sk}」熟练度再精进一截` : '已勉励新人',
  }
}

// ─── 常客进阶委托（专属指名契约） ───────────────────────────────────────────────

/** 为满足回访条件（visits ≥ 2 且历史满意 ≥ 75）的回头客附加专属指名契约 */
export function attachRegularContracts(
  guests: Guest[],
  girls: MonstGirl[],
  wardrobe: string[] | undefined,
  day: number,
): Guest[] {
  if (!girls.length) return guests
  const ownedOutfits = (wardrobe ?? [])
    .map((id) => OUTFITS.find((o) => o.id === id))
    .filter((o): o is NonNullable<typeof o> => !!o && o.id !== 'regular')

  return guests.map((gu) => {
    if ((gu.visits ?? 0) < CONTRACT_MIN_VISITS || (gu.satisfaction ?? 0) < CONTRACT_MIN_SAT) return gu
    if (gu.contract) return gu
    // 按天与回访数确定性轮替，约半数高满熟客带契约登门
    if ((day + (gu.visits ?? 0)) % 2 !== 0) return gu

    // 优先指名他印象里服务次数最多的在馆魔物娘，其次偏好种族命中的魔物娘
    const byMem = gu.memories
      ? girls
          .filter((g) => gu.memories?.[g.name])
          .sort((a, b) => (gu.memories?.[b.name]?.visitCount ?? 0) - (gu.memories?.[a.name]?.visitCount ?? 0))[0]
      : undefined
    const target = byMem ?? girls.find((g) => g.race === gu.prefRace) ?? girls[day % girls.length]
    const availPlays = getAvailablePlays(target, gu)

    let outfit: OutfitId | undefined
    let playId: string | undefined
    let playName: string | undefined
    if (ownedOutfits.length > 0 && (day % 2 === 0 || availPlays.length === 0)) {
      const picked = ownedOutfits.find((o) => o.pref === gu.prefOutfit) ?? ownedOutfits[day % ownedOutfits.length]
      outfit = picked.id
    } else if (availPlays.length > 0) {
      const picked = availPlays[day % availPlays.length]
      playId = picked.id
      playName = picked.name
    }

    const reqText = outfit
      ? `换穿「${OUTFITS.find((o) => o.id === outfit)!.name}」`
      : playName
        ? `施展「${playName}」`
        : '专程独享侍奉'
    const contract: GuestContract = {
      girlName: target.name,
      ...(outfit ? { outfit } : {}),
      ...(playId ? { playId, playName } : {}),
      bonusMult: CONTRACT_REWARD_MULT,
      label: `指名${target.name} · ${reqText}`,
    }
    return { ...gu, contract }
  })
}

/** 判定本场服务是否达成客人的专属指名契约（需对应魔物娘主位出场、满足服装/play 条件且满意度 ≥ 70） */
export function isContractFulfilled(
  guest: Guest,
  girl: MonstGirl,
  satisfaction: number,
  used: { outfit?: OutfitId; playIds?: string[] } = {},
): boolean {
  const c = guest.contract
  if (!c || satisfaction < 70) return false
  if (girl.name !== c.girlName) return false
  if (c.outfit && used.outfit !== c.outfit) return false
  if (c.playId && !(used.playIds ?? []).includes(c.playId)) return false
  return true
}
