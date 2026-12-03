// 重油文风的词库与密度控制（参考 web-based-erotic-dungeon-keeper v3.3）：
// 拟声 / 体液 / 触感 / 温度 / 气味 / 部位别称 / 淫语样本 / 动作 / 修饰前缀。
// 每回合按当前步骤筛（前面的步骤不给性器与体液，高潮类只在高潮档给），再抽一部分，避开最近用过的，让措辞每回合都换。

/** step：这一步起才可用（0 迎客 … 3 正戏）；climax：只在有人到「高潮」档时给 */
export interface BankWord { w: string; step?: number; climax?: boolean }
const W = (list: string, step = 0, climax = false): BankWord[] => list.split(/\s+/).filter(Boolean).map((w) => ({ w, step, climax }))

export const PROSE_BANK: Record<string, { label: string; pick: number; words: BankWord[] }> = {
  sound: { label: '拟声', pick: 5, words: [
    ...W('啾 啵 咕嘟 嘶哈 哈啊 呼哧 嘤咛 窸窣 沙沙 叮铃 吱呀 咂 吧唧 咕噜 唔嗯'),
    ...W('咕啾 噗滋 滋溜 咕叽 啾噜 黏答答 嗞啾 啧啧 噗叽 咕姆', 2),
    ...W('啪啪 啪嗒 噗啾 咕唧咕唧 噗嗤 噗噜噜 咕噗', 3),
  ] },
  fluid: { label: '体液与湿度', pick: 4, words: [
    ...W('香汗 涎丝 银丝 汗珠 湿痕 水光 黏丝 油亮雌汗 潮热汗雾'),
    ...W('蜜液 爱液 淫水 前液 淫痕 湿漉漉的腿根 拉丝的蜜 黏糊糊的雌汁 晶莹淫丝', 2),
    ...W('白浊 精浆 潮水 浓稠的精 溢出的白 喷涌的蜜 决堤的热汁 咕嘟往外喷 细密白沫', 3, true),
  ] },
  touch: { label: '触感', pick: 6, words: W('软糯 糯软 绵密 弹嫩 滑腻 黏稠 湿濡 紧致 肥厚 厚脂 脂附油肥 焖熟 厚熟 饱熟 丰腴 酥软 酥糯 柔绵 细腻 温润 厚实 宣软 鼓胀 饱满 紧绷 紧绷勒肉 颤巍巍 沉甸甸 肉乎乎 油亮 雪腻 脂滑 绵软 肥嫩 Q弹 紧致肥焖 肥嫩多汁 弹嫩雪滑') },
  temp: { label: '温度', pick: 3, words: W('滚烫 灼热 温热 热乎乎 烫人 暖融融 蒸腾 凉滑 冰凉 微烫 热辣') },
  smell: { label: '气味', pick: 3, words: [
    ...W('奶香 甜腻体香 汗香 脂粉香 熟果般的甜香 皂角香 发丝的香 酒气 冷香'),
    ...W('雌香 发情的腥甜 麝香 荷尔蒙气息 潮湿的雌味 腥膻 闷热雌气', 2),
  ] },
  part: { label: '部位别称', pick: 7, words: [
    ...W('雪腻乳肉 肥软奶球 乳峰 乳沟 乳浪 蜜桃臀 肥臀 臀肉 臀浪 丝腿 肥腴大腿 大腿根 腿弯 足弓 玉足 圆润足趾 柳腰 腰窝 饱熟小腹 樱唇 软舌 香舌 檀口 锁骨窝 耳垂 后颈'),
    ...W('奶尖 肥肿奶头 厚肉奶头 圆饼乳晕 乳晕 臀缝 花唇 花核 充血肉珠 粉嫩屄肉 馒头肉屄 蝴蝶肉屄 肥硕阴蒂 穴口 肉缝 多褶屁穴 肥腻菊蕾 肉棒 龟头 柱身 马眼 囊袋 青筋', 2),
    ...W('蜜穴 蜜壶 骚屄 屄芯 宫口 紧致甬道 内壁 褶皱 嫩肉褶 最深处 屁眼', 3),
  ] },
  verb: { label: '动作', pick: 5, words: [
    ...W('揉 捏 搓 蹭 贴 裹 舔 吮 嘬 咂 含 抚 摩挲 托起 轻挤'),
    ...W('挤 夹 磨 撸 套弄 吸吮 拨开 掰开 卷住 碾磨 轻捻', 2),
    ...W('顶 碾 绞 吞 夯 撞 研磨 抽送 撑开 贯入 箍紧', 3),
  ] },
  voice: { label: '反应台词样本（只借节奏，不照抄）', pick: 3, words: [
    ...W('「再靠近一点嘛」 「都被你看光了……」 「好热……」 「别、别盯着看呀」 「心跳好快……」'),
    ...W('「那里……不可以……」 「唔咕……怎么这么烫……」 「湿、湿掉了……」 「再、再用力一点」', 2),
    ...W('「里面……全是你的形状」 「连小腹都顶起来了……唔咕……」 「不要停……」 「好深……」 「要、要去了——」', 3),
  ] },
  mod: { label: '修饰前缀（叠在部位前）', pick: 6, words: W('肥 厚 脂 油 腻 糯 雪 嫩 软 熟 湿 烫 沉 鼓 颤 香 粉 红') },
}

/** 简单可复现的随机（同一回合同一组） */
function rng(seed: number) {
  let s = (seed * 2654435761) >>> 0 || 1
  return () => { s ^= s << 13; s >>>= 0; s ^= s >> 17; s ^= s << 5; s >>>= 0; return s / 4294967296 }
}

export interface BankOpts { stepIndex: number; climaxAllowed: boolean; seed: number; avoid?: string[]; input?: string }

/** 判断本回合是否为非接触步（迎客/清洗）或玩家主动下令停手/拔出/退开 */
export function isWithdrawTurn(input = '', stepIndex?: number): boolean {
  if (stepIndex === 0 || stepIndex === 4) return true
  return /拔出|抽出|退出|松开|放开|停手|停下|退开|推开|分开|起身|擦拭|清理|清洗|结束/.test(input)
}

/** 这一回合可用的词：按步骤与高潮档筛 */
export function availableWords(cat: string, o: Pick<BankOpts, 'stepIndex' | 'climaxAllowed'>): string[] {
  return PROSE_BANK[cat].words.filter((x) => (x.step ?? 0) <= o.stepIndex && (!x.climax || o.climaxAllowed)).map((x) => x.w)
}

/** 每类抽 pick 个，先避开最近用过的；不够再补 */
export function sampleBank(o: BankOpts): Record<string, string[]> {
  const r = rng(o.seed + o.stepIndex * 101)
  const avoid = new Set(o.avoid ?? [])
  const out: Record<string, string[]> = {}
  for (const [cat, def] of Object.entries(PROSE_BANK)) {
    const pool = availableWords(cat, o)
    const fresh = pool.filter((w) => !avoid.has(w)), used = pool.filter((w) => avoid.has(w))
    const shuffle = (a: string[]) => a.map((w) => [r(), w] as const).sort((x, y) => x[0] - y[0]).map(([, w]) => w)
    out[cat] = [...shuffle(fresh), ...shuffle(used)].slice(0, def.pick)
  }
  return out
}

/** 从一段回复里找出用到的词库词（去掉数据块；单字的修饰前缀与动作不计） */
export function bankWordsUsed(text: string): string[] {
  const clean = text.replace(/<!--[\s\S]*?-->/g, '')
  const all = new Set<string>()
  for (const [cat, def] of Object.entries(PROSE_BANK)) {
    if (cat === 'mod') continue
    for (const { w } of def.words) {
      const core = w.replace(/[「」]/g, '').replace(/……|——/g, '')
      if (core.length >= 2 && clean.includes(core)) all.add(w)
    }
  }
  return [...all]
}

/** 正文里用到的词库质地词（触感、温度、体液）个数，同一个词只算一次。 */
export function textureWordsUsed(text: string): number {
  const clean = text.replace(/<!--[\s\S]*?-->/g, '')
  const words = ['touch', 'temp', 'fluid'].flatMap((k) => PROSE_BANK[k]?.words ?? []).map((b) => b.w).filter((w) => w.length >= 2)
  return new Set(words.filter((w) => clean.includes(w))).size
}

export const DENSE_MIN_WORDS = 12
export const DENSE_LENGTH = { min: 800, max: 1200 }
/** 聊天流式回复的前端超时：要容得下重油长回复（实测 ~25 字/秒，2700+ 字约 110 秒）+ STATS 块 */
export const STREAM_TIMEOUT_MS = 180_000

/** 提示里写的字数。模型实际会多写两三成，写这个数时实际落在 DENSE_LENGTH 附近。 */
export const DENSE_PROMPT_LENGTH = { min: 450, max: 650 }

/** 统一的重油部位与体液边界规则（参考 dungeon-keeper，防固定公式喻体与无依据泌乳）。 */
export const DENSE_ORGAN_RULES = `【重油部位与体液边界】
1. 被触碰的主部位每次出场连上两到四个质地词（从本回合词库取，同一质地词本回合最多一次；同一部位再次出场时换代称或新质地词，不原样复读），次要部位一笔带过。
2. 喻体每回合新写，不复用上回合喻体：乳房与乳尖允许用蜜瓜、山峦、圆饼、椰枣；私处允许用馒头、蜜桃（「馒头」只许写私处，不许写别的部位）；前核允许用红果子（「红果子」只许写前核）；后庭允许用肉菊（「肉菊」只许写后庭）。禁止把「吊钟、奶山、肉山、磨盘、螺纹、章鱼嘴」当固定公式。
3. 没有泌乳体质依据时，胸部只写肥、沉、软、油和晃，不要写喷奶；喷出老远、决堤、咕嘟往外喷只在本回合有人到高潮档时使用。
4. 细节闭环：挤出或渗出的汗液、体液要落到衣襟、丝袜、床单或皮肤上留下痕迹。「肉褶」「翕张」「一缩一缩」「油亮水光」每回合最多一次。`

const EXEMPLAR_ENTRIES: { play: RegExp; text: string }[] = [
  { play: /乳|奶|胸/, text: `她把客人的手按在自己胸口，让掌心陷进温软里。「……这样，摸得到心跳吗？」话没说完，耳根先红了，手却没松开。` },
  { play: /腿|臀|屁股|打|拍|腰/, text: `她跪在榻前替他解开衣带，指尖蹭过小腹时故意停了一下。「客人这里，已经等不及了呢～」她抬眼一笑，呼吸也乱了。` },
  { play: /舔|嘴|吻|口|舌/, text: `他捏住她的下巴吻下去，咂的一声才放开。「唔嗯……喘不过气了……」她攥着他衣襟的手松开，嘴唇又自己凑了回去。` },
  { play: /腿间|阴|穴|屄|蒂|下面|手指/, text: `他的手指隔着薄纱按住那一点，慢慢打转。「那、那里不行……嗯啊……」她一边推他的手腕，一边把腰往他手上送。` },
]

/** 原创结构示例，每回合轮换一段，只示范「动作 → 台词 → 反应」的节拍。 */
export const DENSE_EXEMPLARS: string[] = EXEMPLAR_ENTRIES.map((e) => e.text)

/** 跳过和本回合玩家行动同一种部位/玩法的示例，避免模型顺手照抄动作。 */
export function pickExemplar(seed: number, input = ''): string {
  const pool = input ? EXEMPLAR_ENTRIES.filter((e) => !e.play.test(input)) : EXEMPLAR_ENTRIES
  const list = pool.length ? pool : EXEMPLAR_ENTRIES
  return list[Math.abs(seed) % list.length].text
}

function densParas(max: number): string {
  return max <= 500 ? '3 到 5' : '6 到 9'
}

/** 台词形态轮换（参考 dungeon-keeper：保留人设反差 + 生理反应截断句子，拒绝千人一面的粗口模板）。 */
export const DIALOGUE_VARIETY = '台词形态要轮换，相邻两句不能是同一个句式：有的完全不带淫叫，用她平常的口吻逗弄、呛声、撒娇或强装镇定；有的是话说到一半被吞咽声或短喘（唔咕、咕啾、齁唔）截断，顺带点出身体此刻的具体变化（如「等、等等……里面还在麻——」「怎么连腰都软了……」）；有的整句只是失控叫声；有的是问句、求饶或撒娇。清冷、端庄、害羞、母性或高傲角色越是身体失守（丝袜湿透、渗乳、腿根发颤），台词越要留住她原本的腔调（冷淡陈述羞耻事实、敬语发颤、温柔道歉着抱紧），不要把所有人拉平成同一种粗俗叫骂。长串淫叫（六字以上）每人全段最多两句，位置轮换，长短不一。口吃（别、别……）全段最多两处。器官叫法全段最多出现两三次，其余用「那里」「里面」、代词或省掉；自称不必每句都带，不要每句都用「要、要被……了」收尾。'

/** 叙述推进：微距物理递进 + 末端失控细节，不能靠重复同一拍加码。 */
export const NARRATION_PROGRESS = '叙述要往前走：每段都带来新东西（逐寸深入或游走的刻度、换位置或受力角度、衣物与妆容的松散湿透、末端肢体失控、她主动做了什么或态度的松动）。触碰与深入按微距镜头拆拍：先写贴上或抵住时软肉的凹陷与湿意 → 再写揉压、摩擦或撑开的形变（乳肉从指缝满溢、丝袜或衣带勒进丰肉的凹痕、深入时紧箍或小腹微绷的轮廓） → 再写末端失控反应（十根圆润足趾蜷缩又张开、手指抓紧床单又滑落、兽耳或尾巴炸开后软塌）。不要用「又加了一档 / 一收一放 / 一抽一抽地跳 / 绷得笔直 / 湿得不成样子」这类同一拍换个说法重来；同一个短语或比喻在这段回复里只用一次。同一种身体反应在一段回复里只写一次，高潮要写一种前面没出现过的反应。加码靠变化，不靠重复。能写高潮时，写出「逼近 → 高潮爆发 → 紧咬不放的痉挛急喘与失控一句台词」的连贯弧线（未下令拔出或停手时，高潮后双方肢体与含纳接触仍保持嵌合锁死，绝不自动抽离收工），不要停在高潮上原地打转凑字数。'

export function denseStyleBlock(o: BankOpts): string {
  const sampled = sampleBank(o)
  const rows = Object.entries(sampled).map(([cat, words]) => `- ${PROSE_BANK[cat].label}：${words.join('、')}`)
  const recent = (o.avoid ?? []).slice(-10)
  if (recent.length) rows.push(`- 前几段已经用过（这段换别的说法）：${recent.join('、')}`)
  const step = ['迎客', '挑逗', '前戏', '正戏', '清洗'][Math.max(0, Math.min(4, o.stepIndex))]
  const length = DENSE_PROMPT_LENGTH
  const withdraw = isWithdrawTurn(o.input ?? '', o.stepIndex)
  const gate = o.climaxAllowed
    ? '本回合有人到了高潮档：高潮类的词（白浊 / 潮水 / 喷涌的蜜…）可以用，写在已经高潮的那个人身上'
    : `本回合没有人到高潮：不写射精、白浊、喷发、潮吹、绝顶——浓度加在「${step}」这一步此刻的动作上`
  const exemplar = pickExemplar(o.seed, o.input ?? '')
  const stackMin = o.stepIndex === 0 || o.stepIndex === 4 ? '至少一两串，落在仪态、衣料贴肤或余温细节上' : '全段至少三串，落在不同主部位或不同一拍上'
  const holdTail = !withdraw
    ? '严禁在结尾写「松开手、缓缓抽出、退开半步、暂告一段落」等擅自中断动作的收尾句，必须定格在接触仍紧贴或含纳的进行时瞬间！'
    : ''
  return `${DENSE_ORGAN_RULES}

【★重油文风（最后的文风指令，压过前面「分三到五段」之类的篇幅和分段说法；不压过这一步的强度上限、高潮闸门）★】
重油 = 镜头贴着身体走，一拍一拍写满，她的声音穿插其中，但台词行数有上限。别写成填词题。
- ${gate}
- 「${step}」这一步没给的部位与动作不要提前写（前戏不插入，迎客/挑逗不碰性器），但这一步之内要写透：围着这一回合的动作打转，一个动作拆成几拍慢慢写。
【写法】
1. 分段：叙述段 ${densParas(length.max)} 个，一段一拍：动作、部位近景、她的反应。台词单独一行，只插在其中几段之间，不是每段后都跟台词；不要把一句台词拆成「台词 + 一小段动作 + 台词」的好几行。不写总结段，不写「她感到无比……」。
2. 台词约占正文五分之一，全段 4 到 7 行（单独成行的淫叫、半句叫声也各算一行），分散在全段。每个在场的姑娘都要开口，原作口癖、自称、性格都保留。${DIALOGUE_VARIETY}
3. 一拍的写法：动作落到具体部位 → 微距部位近景（用「油脂分量 + 汗液水光 + 晃荡或勒肉动态」连成八到十四字的肉感长定语把主部位托出来，例如「脂附油肥沁出细密香汗的沉甸甸软糯肥乳」「被丝袜紧绷勒出凹痕的丰腴软颤大腿」，${stackMin}，次要部位一笔带过）→ 声音或她的一句话。
4. 拟声要具体，写清是什么发出的：咕啾的水声、肉体拍打的啪嗒声、吸吮的滋溜声${withdraw ? '、退出时啵的一声轻响' : '、深深抵紧时闷在贴合处的噗滋声'}。纯拟声词直接嵌在叙述段句子里，不要单独加引号占一行台词。激烈处可以写一句几种声音混在一起的合奏。
5. ${NARRATION_PROGRESS}结尾停在一句台词或一个正在进行的动作上，不收束、不总结。${holdTail}
6. 衣物、妆容与体液要落地：衣扣松散、布料或丝袜被汗液浸得半透明贴肉，挤出或淌下的液体顺着锁骨、乳沟、大腿根流到床单上留下湿痕${withdraw ? '，松开或退出时牵出晶莹银丝。' : '，贴合摩擦处拉出黏腻水光与细密银丝（保持贴紧或含纳，绝不为了写拉丝而故意松手或拔出）。'}
7. 正文 ${length.min}–${length.max} 字；字数不够就多写一个新动作，绝不靠重复同一拍凑字。「不是……是……」「不是……而是……」这类否定转折句全段最多 1 次，能直接写正面就直接写。下面词库是调色板，挑贴切的用，不要整串原样照抄。仍然遵守【文风禁令】黑名单。
【本回合词库（调色板，每回合换一批）】
${rows.join('\n')}
【结构示例（原创，只示范「动作 → 台词 → 反应」的节拍，不是范文）】
${exemplar}
不要复用示例里的任何句子、台词或比喻，人名、部位、动作和台词都按本回合重新写。`
}

/** 重油的每回合硬性要求（接在玩家消息后） */
export const DENSE_TURN_NOTE = `

【本回合硬性要求（重油）】
1. 正文 ${DENSE_PROMPT_LENGTH.min}–${DENSE_PROMPT_LENGTH.max} 字，超过 ${DENSE_PROMPT_LENGTH.max} 字不合格。直接从正文第一句开始写，不要先写计划、思考、字数盘算或英文词；正文写够就停在一句台词上。
2. 叙述段 6 到 8 个，每段 50–90 字，不要写成大段，也不要切成二三十字的碎段。
3. 台词 4 到 7 行（所有引号行都算；纯拟声词嵌进叙述句，不单独成行），约占正文五分之一，不必每个叙述段后都跟一行，保留各人的说话习惯与性格底色；相邻两行台词的句式不能一样，长串淫叫每人最多两行，器官叫法最多两三行带出，口吃最多两处。
4. 叠词与推进：主部位出场时连上四到十二字的质地/温度/湿度叠加修饰（全段至少三串，同一质地词不重复，同一部位再次出场换代称或动作）；每段都有新动作、新角度或态度松动，同一个短语、比喻只用一次；「不是……是……」「不是……而是……」全段最多一次（直接写正面那一半）；能写高潮时写「逼近 → 高潮爆发 → 紧扣痉挛」的弧线（未奉命拔出/停手严禁擅自退出或松开收尾，结尾停在仍紧贴或含纳的进行时台词上），不在高潮上原地打转。
5. 围着这一步写，不提前推进，不越过高潮闸门，不复用示例句子。交稿前自查否定转折句、叠词串与篇幅，正文之后必须照常紧接 STATS 与 ACTIONS 两行隐藏数据块（不计入字数，绝不能省略）。`

const NEGATION_TURN = /不是[^，。！？；\n「」]{1,14}?[，,、—…\s]*(?:不是[^，。！？；\n「」]{1,14}?[，,、—…\s]*)*(?:而|就|只|才)?是/g

/** 「不是X，是Y」否定转折句（正文和台词都算，反问句「不是吗」除外）。 */
export function negationTurns(text: string | undefined): string[] {
  if (!text) return []
  const body = text.replace(/<!--[\s\S]*?-->/g, '').replace(/\[(OPTIONS|SCENE|STATS|DESC|PARTNER)[\s\S]*$/i, '')
  return [...body.matchAll(NEGATION_TURN)].map((m) => m[0]).filter((m) => !/^不是(?:吗|嘛|么|啊|呢)/.test(m))
}

/** 上一段回复里自我重复的句子（叙述部分，按逗号句号切分，出现两次以上的），最多 8 条。 */
export function repeatedClauses(text: string | undefined, limit = 8): string[] {
  if (!text) return []
  const body = text
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/\[(OPTIONS|SCENE|STATS|DESC)[\s\S]*$/i, '')
    .replace(/[「“"][^」”"]*[」”"]/g, '\n')
    .replace(/[*＊]/g, '')
  const count = new Map<string, number>()
  for (const raw of body.split(/[，。；！？、\n,.;!?]/)) {
    const clause = raw.trim()
    if (clause.length < 5 || clause.length > 18) continue
    count.set(clause, (count.get(clause) ?? 0) + 1)
  }
  return [...count.entries()].filter(([, n]) => n >= 2).sort((a, b) => b[1] - a[1]).slice(0, limit).map(([c]) => c)
}

/** 接在本回合要求后面：点名上一段自我重复的句子与超标的「不是…是…」句式，这回合不要再用。 */
export function repeatNote(previousReply: string | undefined): string {
  const list = repeatedClauses(previousReply)
  const neg = negationTurns(previousReply)
  const clauses = list.length ? `\n【上一段的重复】这些句子上一段写了不止一次，本回合一次都不要再用，换新的动作和反应：${list.map((c) => `「${c}」`).join('、')}。` : ''
  const turns = neg.length > 1 ? `\n【句式校正】上一段用了 ${neg.length} 次「不是……是……」句式（${neg.slice(0, 4).map((c) => `「${c}…」`).join('、')}），超标了。本回合最多一次，直接写正面的那一半。` : ''
  return clauses + turns
}
