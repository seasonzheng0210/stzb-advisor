/**
 * L0 机制卡 → 配将硬规则（2026-11-10 知识体系更新后落地）
 *
 * 来源：`web/data/guides/cards.json` 新增的 15 张 `type='mechanic'` 卡：
 *   mechanic:skill-conflict / jizhan-insight / command-skill / bonus-conflict /
 *   alloc-system / cleanse / skill-grade / hanshui-control / survive 等。
 *
 * ★ 口径：这些是**规则**不是分数。命中即判违规，不参与打分加权——
 *   用户 2026-11-09 定调「分数只能做参考，要尽可能贴合体系」。
 *
 * ⚠️ 老攻略是 2018–2020 语料，机制卡带 `era` 标签；本表只收「引擎真值能佐证」
 *    或与 `src/data/skills.ts` 定义一致的条目，不收纯版本性结论。
 */
import { SKILL_REGISTRY } from '../../src/data/skills';
import { damageClassKey } from '../../src/engine/action/base';

export interface ConflictGroup {
  id: string;
  /** 组内任意两本同队出现即违规（同类相同效果不可叠加，后释放失效） */
  names: string[];
  why: string;
  source: string;
  /**
   * `info` = 老攻略这么写，但引擎真值否定 → 只提示不判违规。
   * 判据见大纲「引擎 > 攻略」：数字/规则冲突时以引擎为准。
   */
  level?: 'hard' | 'soft' | 'info';
  /**
   * ★ **只在「同类战法」之间判冲突**（2026-11-13 按攻略原文加）。
   *
   * 官方原文《不攻+大赏三军=冲突?活用战法冲突规则助你出奇制胜！》：
   *   「战法分为四类：被动战法、指挥战法、主动战法、追击战法。**后文所说的'同类战法'，
   *     均指同为四大类中的一类**。」
   * 所以「恢复」这类效果要分开看：
   *   · **休整 / 持续型急救** → 只有同类战法才冲突（指挥 vs 被动不冲突）→ `sameTypeOnly: true`
   *   · **控制 / 减伤光环** → 不同类型也直接冲突（「不同类型的战法带来的同类控制状态都是会直接冲突的」）
   *     → 不设这个字段
   */
  sameTypeOnly?: boolean;
  engineNote?: string;
  /**
   * 引擎建模与实战口径**不一致**、且以用户/实战口径为准时的说明。
   * 与 `engineNote` 相反：`engineNote` 是「老攻略说冲突、引擎否定 → 降级 info」；
   * `engineGap` 是「引擎没报冲突、实战口径说冲突 → 仍判 hard」。
   * 判据：不因为引擎没建模就放行一条玩家公认的浪费格。
   */
  engineGap?: string;
}

/** 同类不叠加组（mechanic:skill-conflict + jizhan-insight + alloc-system） */
export const CONFLICT_GROUPS: ConflictGroup[] = [
  {
    id: 'reduce-aura',
    names: ['金匮要略', '酒池肉林', '六宫无怨', '王佐之才', '中宫追玺', '避其锋芒', '磐阵善守', '鱼鳞', '形兵之极', '形兵列阵'],
    why: '同为指挥类群体减伤/规避光环，同类不可叠加，同时带等于白占一格',
    source: 'mechanic:skill-conflict',
    // ★ 用户 2026-11-10 原话「磐阵跟避其锋芒冲突」：上一版把「锋矢 → 避其锋芒」当体系贴合优化写进定稿，
    //   并用探针里唯一那条 evasion 冲突错误地解释为「与避其无关」，现撤回。
    //   探针 `_chk_panzhen_biqi.mts` 实测：引擎把磐阵拆成 damageType=physical/strategy 两条带 charges
    //   的减伤（分类键「攻击|无」「谋略|无」），避其是「全域|无」→ damageClassKey 不同 → 引擎**不报**
    //   减伤冲突，两者同时生效（0.56 全域 + 0.9 次数）。这是引擎为还原「每次受击前 90% 减伤」而做的
    //   建模，不是实战可叠加的依据。不改引擎（会动摇全部评分基线），在规则层判 hard。
    engineGap: '引擎因 damageType 分类键不同未报 status_conflict；按用户/实战口径「两本指挥减伤同类不叠加」判违规',
  },
  {
    id: 'enemy-damage-down',
    names: ['白楼独舞', '母仪浮梦', '白刃', '无心恋战', '反间'],
    why: '同为「敌军造成伤害降低」，同类不叠加',
    source: 'mechanic:skill-conflict',
  },
  {
    id: 'physical-boost-active',
    names: ['全军突击', '巾帼战阵'],
    why: '同为主动战法的「造成物理伤害提高」，同类不叠加（不是数值替换）',
    source: 'mechanic:skill-conflict',
  },
  {
    id: 'command-strategy-boost',
    names: ['不攻', '大赏三军'],
    why: '同为指挥战法的「造成策略攻击伤害提升」，同类不叠加',
    source: 'mechanic:skill-conflict / mechanic:command-skill',
  },
  {
    id: 'shiji-damage-down',
    names: ['始计', '白楼独舞', '母仪浮梦', '白刃', '无心恋战', '反间', '单骑救主', '美人计'],
    why: '始计的「敌方造成伤害降低」与这些战法同类不叠加，后释放无效',
    source: 'mechanic:jizhan-insight',
  },
  {
    id: 'shiji-damage-up',
    names: ['始计', '不攻', '大赏三军', '胜兵求战'],
    why: '老攻略：始计的「我方大营造成伤害提高」与这些战法同类不叠加，后释放无效',
    source: 'mechanic:jizhan-insight',
    // 2026-11-10 引擎实测（`_plan_five_v2.mts --probe`）：第 4 队 始计+胜兵 同队，
    // status_conflict 只出现 1 条且是敌方 confusion；SP赵云 身上 15% / 46% / 30%
    // 三路 damage_boost 并存（charges 各自消耗），不互相顶掉 → 按「引擎 > 攻略」降级。
    level: 'info',
    engineNote: '引擎用 charges 独立通道，实测不冲突；2018-2020 老攻略结论不适用于当前实现',
  },
  {
    id: 'cover',
    names: ['一夫当关', '避其锋芒'],
    why: '一夫、避其冲突（援护类状态不可叠加）',
    source: 'mechanic:alloc-system / mechanic:skill-conflict',
  },
  {
    id: 'deflect',
    names: ['反间', '白刃', '单骑救主'],
    why: '反间、白刃、单骑互相冲突',
    source: 'mechanic:alloc-system',
  },
  {
    id: 'main-aura',
    names: ['大赏三军'],
    why: '曹纯主战法「虎豹督军」是常驻增伤光环，与大赏三军同类',
    source: '引擎真值 hubao_dujun（用户 2026-11-09 指出）',
  },
  {
    id: 'boost-aura',
    names: ['大赏三军', '知己知彼'],
    why: '同为指挥类「我方造成伤害提升」光环（大赏 30% / 知己知彼 双向增伤），同类不叠加，同时带等于白占一格',
    source: 'mechanic:skill-conflict / 用户 2026-11-12 口径',
    engineGap: '引擎未报；按用户/实战口径判 hard',
  },
  {
    /**
     * ★ **恢复类冲突 —— 休整**（2026-11-13 按官方攻略原文重建，用户「甄洛和擅兵不寡也是冲突」触发核查）。
     *
     * 官方原文《不攻+大赏三军=冲突?活用战法冲突规则助你出奇制胜！》（stzb.163.com 2019-03-28）：
     *   「【擅兵不寡】每回合有两段恢复效果。第一段是**休整**，每回合必定触发，
     *     与【洛水佳人】【重整旗鼓】【援军秘策】等战法冲突，冲突规则**数值替换**。」
     * 大神《从入门到入土——指挥战法篇》：
     *   「二.指挥战法同类治疗效果，冲突类型为类型1，数值替换
     *     **休整：洛水佳人、重整旗鼓、援军秘策、援军之策**
     *     举一个很多新手在搭配队伍时都会犯的错误：**甄洛搭配援军秘策**，两者冲突，
     *     大部分情况下相当于援军秘策没带。」
     *
     * ⚠️ **版本差异（必须写清楚，否则会判错）**：同一篇文章接着说
     *   「在擅兵没有改版前，擅兵既有持续型急救，也有休整，因此大部分有指挥回复的队伍都不能用擅兵，
     *    **但是现在擅兵是被动了，不是同类型战法不冲突**，可以放心大胆的放在蜀步中使用。」
     *   本库数据 `擅兵不寡 = 被动(passive)` —— 即**改版后**的版本。
     *
     * ★ 但用户 2026-11-13 明确口径「**甄洛和擅兵不寡也是冲突**」，且官方原文本身就是拿
     *   【擅兵不寡】举例说明它会和【洛水佳人】冲突（休整段重叠、数值替换）。
     *   配将上「两个休整叠一起，低的那段等于没带」是确定的浪费，
     *   ⇒ **本组从严**：把 擅兵不寡 纳入、且不设 `sameTypeOnly`（不管战法类型，休整就是休整）。
     *   这也是 `engineGap` 原则：引擎没报 ≠ 实战能用，玩家的实战口径优先。
     */
    id: 'heal-rest',
    names: ['洛水佳人', '重整旗鼓', '援军秘策', '援军之策', '擅兵不寡'],
    why: '同为「休整」类持续恢复（每回合留状态），两段休整叠加时低的那段完全无效（数值替换）',
    source: 'stzb.163.com 战法冲突规则原文（规则一·例4 直接点名擅兵不寡↔洛水佳人）+ 用户 2026-11-13 口径',
    engineGap: '引擎把两者建成各自 status/charges，未报 status_conflict；按官方冲突规则 + 用户实战口径判',
  },
  {
    /**
     * ★ **恢复类冲突 —— 持续型急救**（同上来源）。
     * 大神原文：「**持续型急救：皇裔流离、遗志、望族不息、金匮要略、天覆、弃憾破合**」，
     * 并举例「同为指挥战法的【金匮要略】和【皇裔流离】冲突，所以刘备和张机不能够放一起」。
     * 同样设 `sameTypeOnly`：本库数据里 皇裔流离/金匮要略 是**指挥**，望族不息/遗志 是**被动**，
     * 按「同类战法」定义只有同为指挥的那两本互斥。
     *
     * ⚠️ 「**立即型急救**」（四星追击【攻心】）和「**攻心类**」（逆谋/酒池肉林/千里单骑/肆掠/劫掠）
     *    **与任何恢复战法都不冲突**（发动后立即结算，不留状态）→ 故意不进任何组，别再加进来。
     */
    id: 'heal-first-aid',
    names: ['皇裔流离', '金匮要略', '望族不息', '遗志', '天覆', '弃憾破合'],
    why: '同为「持续型急救」恢复，同类战法不可叠加（数值替换）',
    source: 'stzb.163.com 战法冲突规则原文 / 大神《指挥战法篇》',
    sameTypeOnly: true,
    engineGap: '引擎未报；按官方冲突规则判',
  },
];

/**
 * ★★ **状态类冲突：按「作用面 × 目标重叠」分级**（2026-11-15 系统对齐）
 *
 * 起因：用户抓「张辽主战法其疾如风给全队连击，队里再带先驱突击」，并追问
 * 「战法冲突这么基础的东西之前没做吗」—— 一查才发现，`CONFLICT_GROUPS` 的 13 组
 * 全是「自家光环 / 恢复 / 援护」（用户历次抓出来的），而**控制四类（混乱/暴走/怯战/犹豫）、
 * 连击、分兵、反击、规避**整片空着：引擎判它们同类不可叠加，配将侧从来没建组。
 *
 * 判据（《四大属性与伤害结算》《兵种与兵种特性》两篇一致）：
 *   「这些状态，无论是来自兵种还是来自四大类战法，都是同等效力，**如果同时在一个目标上生效，
 *     会冲突，冲突规则为不可叠加**」
 *   「'被援护'、'分兵'、'先手'、'洞察'、**'连击'**、'反击'、'规避'…不分优先级」
 *
 * ★ **分级依据是「目标是否必然重叠」**（这条以前从没写下来，所以每补一组都要重想一遍）：
 *   · 自己身上的状态（连击/规避/反击/分兵，`scope='own'`）：
 *       - 同一将身上两本 → **必然 100% 重叠，后施加者无效 → hard**
 *       - 群体/全体来源在场 + 别的将带自身来源 → 部分重叠 → **info**
 *         （语料存在并用先例：马超常带先驱 25 次、张辽-马超同队 45 次，判 hard 会误杀辽马）
 *   · 打敌人的控制（混乱/暴走/怯战/犹豫，`scope='enemy'`）：
 *       - 群体目标随机选人，两本只**部分重叠** → **info**（不是完全浪费，不能判死）
 *   · 属性增益同号（攻击/防御/谋略/速度）→ 数值替换取较高，低的那本白带 → **info**
 *   · 增减伤（damage_boost / damage_reduce）→ 引擎按 `damageClassKey`（大类|小类）分键，
 *     不同键本来就不冲突；要精确复现得读引擎分类键，**本轮未做**（现有 13 组覆盖语料明确的那批）。
 *
 * 引擎侧已建模（`src/engine/action/core.ts` 把 combo 等列入「状态类：先施加者生效、后施加者被拒」
 * 并 push status_conflict），缺的只是**配将阶段**没人审 —— 本机制补的就是这一段。
 *
 * ⚠️ 状态清单的**真源是引擎**，这里只是镜像：`tests/plan_gates_combo.test.ts` 有「引擎漂移」断言，
 * 会读 core.ts 校验这些状态名仍出现在冲突分支里，改了引擎不同步就会红。
 */
type StatusScope = 'own' | 'enemy';

const ENGINE_STACK_STATUS: Record<string, { label: string; scope: StatusScope }> = {
  // core.ts:1217-1226「状态类：先施加者生效、后施加者被拒」
  combo: { label: '连击', scope: 'own' },
  evade_chance: { label: '概率规避', scope: 'own' },
  counter: { label: '反击', scope: 'own' },
  split: { label: '分兵', scope: 'own' },
  confusion: { label: '混乱', scope: 'enemy' },
  rampage: { label: '暴走', scope: 'enemy' },
  cowardice: { label: '怯战', scope: 'enemy' },
  hesitation: { label: '犹豫', scope: 'enemy' },
  // core.ts:746 规避（层数式，独立分支，先施加者生效）
  evasion: { label: '规避', scope: 'own' },
};

/**
 * ★ **收集一个战法的全部输出条目**（2026-11-16 补：原来只扫了 output / initialOutput）。
 *
 * 引擎战法定义有 6 个输出位点（按出现次数）：`output`(606) / `initialOutput`(20) /
 * `delayedOutput`(14，第 N 回合才生效) / `roundRepeat`(28) / `roundStartRepeat`(48) /
 * `onHurt`(53，受击触发) / `onAct`(14)。只扫前两个会漏 **157 处**效果 ——
 * 实例：帝临回光（灵帝主战法）「第 3 回合起自身无法恢复兵力」写在 `delayedOutput` 里，
 * 漏掉就完全看不见这条自伤。
 *
 * 做法：递归遍历这些位点，凡是形如 `{ kind: '...' }` 的对象都收进来（含嵌套的
 * `outputs` / `high` / `low` / `applyTo` 等分支），宁多收不漏收。
 */
export function collectOutputs(skill: any): any[] {
  const out: any[] = [];
  const KEYS = ['output', 'initialOutput', 'delayedOutput', 'roundRepeat', 'roundStartRepeat', 'onHurt', 'onAct', 'roundEndRepeat'];
  const walk = (node: any, depth: number) => {
    if (!node || typeof node !== 'object' || depth > 4) return;
    if (Array.isArray(node)) {
      for (const x of node) walk(x, depth + 1);
      return;
    }
    if (typeof (node as any).kind === 'string') out.push(node);
    for (const k of Object.keys(node)) {
      if (k === 'kind') continue;
      const v = (node as any)[k];
      if (v && typeof v === 'object') walk(v, depth + 1);
    }
  };
  if (!skill || typeof skill !== 'object') return out;
  for (const k of KEYS) if (skill[k]) walk(skill[k], 0);
  return out;
}

/** 战法输出的状态类型（`output` / `initialOutput` 里的 inflict_status） */
function statusTypesOf(skill: any): string[] {
  const out = new Set<string>();
  for (const o of collectOutputs(skill)) if (o?.status?.type) out.add(String(o.status.type));
  return [...out];
}

const pushTo = (m: Map<string, Set<string>>, k: string, v: string) => {
  const s = m.get(k) ?? new Set<string>();
  s.add(v);
  m.set(k, s);
};

/** 状态 → 战法名，按**作用面**分三桶（从引擎定义派生，不写死名字） */
const STATUS_OWN_SELF = new Map<string, Set<string>>(); // 只给携带者自己
const STATUS_OWN_ALLY = new Map<string, Set<string>>(); // 给友方多人
const STATUS_ENEMY = new Map<string, Set<string>>(); // 打敌人

for (const s of Object.values(SKILL_REGISTRY) as any[]) {
  const nm = String(s?.name ?? '');
  if (!nm) continue;
  const types = new Set(statusTypesOf(s));
  // ⚠️ 兜底：连击有 `tags:['combo']` 这个权威标记，而个别战法（伏波扬砂）的 combo 不在
  // `output` 的 inflict_status 结构里（走别的字段），只扫 output 会漏 ⇒ 用 tag 补齐。
  const tags: string[] = Array.isArray(s?.tags) ? s.tags : [];
  if (tags.includes('combo')) types.add('combo');
  for (const t of types) {
    const meta = ENGINE_STACK_STATUS[t];
    if (!meta) continue;
    if (s.targetMode === 'self') {
      // 自己给自己上的状态（连击/分兵/反击/规避，以及**血溅黄砂给自己的犹豫**）：
      // 只进「自身」桶。给敌人的控制类在这里没有队内冲突意义 —— 否则血溅黄砂(主战法) 会被
      // 当成一本控制技能，跟队里的反计之策/怯心夺志 误报「控制重复」（它们一个给自己一个给敌人）。
      if (meta.scope === 'own') pushTo(STATUS_OWN_SELF, t, nm);
      continue;
    }
    if (meta.scope === 'enemy') pushTo(STATUS_ENEMY, t, nm);
    else pushTo(STATUS_OWN_ALLY, t, nm);
  }
}

/** 连击两桶（保留导出：探针脚本 `scripts/_probe_combo_gate.mts` 在用） */
export const COMBO_SELF = STATUS_OWN_SELF.get('combo') ?? new Set<string>();
export const COMBO_ALLY = STATUS_OWN_ALLY.get('combo') ?? new Set<string>();
export { ENGINE_STACK_STATUS, STATUS_OWN_SELF, STATUS_OWN_ALLY, STATUS_ENEMY, statusTypesOf };

/** 属性增益（同号数值替换）：战法名 → 状态类型 → 数值（取绝对值最大的那条） */
const BUFF_AMOUNT = new Map<string, Map<string, number>>();
for (const s of Object.values(SKILL_REGISTRY) as any[]) {
  const nm = String(s?.name ?? '');
  if (!nm) continue;
  for (const o of collectOutputs(s)) {
    const st = o?.status;
    if (!st?.type || typeof st.amount !== 'number') continue;
    if (!['attack_buff', 'defense_buff', 'strategy_buff', 'speed_buff'].includes(String(st.type))) continue;
    const m = BUFF_AMOUNT.get(nm) ?? new Map<string, number>();
    const prev = m.get(String(st.type));
    if (prev == null || Math.abs(st.amount) > Math.abs(prev)) m.set(String(st.type), st.amount);
    BUFF_AMOUNT.set(nm, m);
  }
}
export { BUFF_AMOUNT };

/**
 * ★★ **增减伤分类键**（2026-11-15 补齐，用户「补齐」）
 *
 * 为什么单独做一段而不是塞进 `CONFLICT_GROUPS`：引擎判冲突要**四个维度同时相同**
 * （`core.ts:1040-1055` 的 `sameType` 查找）：
 *   ① 同类：`damage_boost` / `damage_reduce` 各自成组；
 *   ② 同战法类型：`sourceSkillType`（core.ts:1045）—— 指挥/主动/被动/追击各自成桶。
 *      ★ 2026-11-26 用户口径「主动的减伤跟指挥的减伤不冲突」：磐阵善守(command)
 *        与河内世泽(active) 的 10% 减伤在引擎里走 core.ts:1329「不同类型各自计数共存」，
 *        不是替换关系。旧版分桶键漏了这一维，误报「同键同号取较高替换」。
 *   ③ 同分类键：`damageClassKey` = `大类|小类`（大类＝全域/攻击/谋略，小类＝普通/主动/追击/指挥/战法/无）；
 *   ④ 同方向 + 同号：`direction`（caused 造成 / taken 受到，缺省 taken）且正负号一致
 *      （引擎 1262 行：正负相反不冲突，各自共存）。
 * 再加**作用侧有交集**（我方/自己 vs 敌方）：神兵天降（敌方·taken）与大赏三军（我方·caused）
 * 就是靠这条**不冲突**的——它们是法刀双核，判死就是误杀。
 *
 * ⚠️ 分类键**直接复用引擎的 `damageClassKey`**，不自己抄一份：官方措辞切法
 * （全域 vs 攻击/谋略、普通 vs 战法 vs 具体战法类型）改一次就会错一片。
 *
 * 为什么判 info 不判 hard：同类同键同号是「**数值替换取较高**」（引擎 1267 行），低的那本白带
 * 但不是完全无效；而语料明确判死的几对（大赏↔知己知彼、避其↔磐阵）已经由
 * `boost-aura` / `reduce-aura` 等组判 hard —— 本段遇到已被 hard 组覆盖的战法对会**跳过**，不重复报。
 *
 * ⚠️ 引擎不报、但语料判冲突的（避其 全域|无 vs 磐阵 攻击|无+谋略|无，分类键不同）
 * 只能靠 `CONFLICT_GROUPS` 里的 `engineGap` 组兜住 —— 两层是互补，不是二选一。
 */
type DamageModSide = 'ally' | 'enemy';
interface DamageModEffect {
  kind: 'boost' | 'reduce';
  /** 战法类型（command/active/passive/pursuit），对应引擎 `sourceSkillType` */
  skillType: string;
  dir: string;
  key: string;
  sign: number;
  side: DamageModSide;
  rate: number;
  stack: boolean;
}

const DAMAGE_MOD = new Map<string, DamageModEffect[]>();
for (const s of Object.values(SKILL_REGISTRY) as any[]) {
  const nm = String(s?.name ?? '');
  if (!nm) continue;
  // self 也算我方（自己属于我军）
  const side: DamageModSide = s.targetSide === 'enemy' ? 'enemy' : 'ally';
  const list: DamageModEffect[] = [];
  for (const o of collectOutputs(s)) {
    // 写法一：grant_damage_boost（大赏三军 / 神兵天降，百分比 rate + direction）
    if (o?.kind === 'grant_damage_boost') {
      const ratePct = Number(o.rate ?? 0);
      list.push({
        kind: 'boost',
        skillType: String(s.type ?? ''),
        dir: String(o.direction ?? 'taken'),
        key: damageClassKey(o as any),
        sign: Math.sign(ratePct),
        side,
        rate: ratePct / 100,
        stack: !!o.stack,
      });
      continue;
    }
    // 写法二：inflict_status + damage_boost / damage_reduce（避其锋芒等，rate 是小数）
    const st = o?.status;
    if (!st || (st.type !== 'damage_boost' && st.type !== 'damage_reduce')) continue;
    const rate = Number(st.rate ?? st.amount ?? 0);
    list.push({
      kind: st.type === 'damage_boost' ? 'boost' : 'reduce',
      skillType: String(s.type ?? ''),
      dir: String(st.direction ?? 'taken'),
      key: damageClassKey(st),
      sign: Math.sign(rate),
      side,
      rate,
      stack: !!st.stack,
    });
  }
  if (list.length) DAMAGE_MOD.set(nm, list);
}
export { DAMAGE_MOD };
export type { DamageModEffect };

/**
 * 会挡住「始计」洞察触发的战法（洞察需自身先受到攻击/策略伤害）。
 *
 * ★ 2026-11-13 按语料原文**分两级**，原来一刀切 hard 判过了：
 *   `mechanic:jizhan-insight` 原文：
 *     「始计需要敌方的伤害帮忙触发洞察，敌方武将比较稳定的伤害就是普攻，所以**最好不要有战必这样的战法**，
 *       导致对面很难用普攻帮我方始计将触发洞察。」
 *     「**但如果队伍急需战必，那也不是不能带，尤其是这个带始计的武将非常慢的情况下。**」
 *   ⇒ 战必断金 / 一夫当关 只是「减普攻 → 洞察难触发」，属可接受的取舍（语料里 甄洛 前锋就是
 *     【洛水佳人】+【青囊秘要】+【战必断金】的主流配法），不能判死。
 *   而 空城 / 规避 / 单骑救主 是**让始计将根本受不到伤害** → 洞察永远不触发，才是 hard。
 */
export const SHIJI_INSIGHT_BLOCKERS_HARD = ['空城', '单骑救主', '规避'];
/** 减少敌方普攻 → 洞察难触发，但语料承认「急需时能带」→ 只提示 */
export const SHIJI_INSIGHT_BLOCKERS_SOFT = ['战必断金', '一夫当关', '疾战'];
/** 兼容旧引用 */
export const SHIJI_INSIGHT_BLOCKERS = [...SHIJI_INSIGHT_BLOCKERS_HARD, ...SHIJI_INSIGHT_BLOCKERS_SOFT];

/** 准备型主战法 → 胜兵求战；不准备的主战法带胜兵是浪费 */
export const PREPARE_MAIN_SKILLS = new Set(['yinlong_gudan']);

/**
 * ★★ **配套组：成对才算数**（2026-11-29 缨宁号 ④「法刀一般要有双封，有了吕蒙少了反计」）。
 *
 * 和 `CONFLICT_GROUPS`（两本一起带 = 互相顶掉）正好相反：
 * 这里的两本是**互补**的，拆开就只剩一半效果。
 *
 * 为什么单独立一张表：冲突组判「同时带 = 错」，配套组判「只带一本 = 没做完」。
 * 两者混在一起会写出「既是冲突又是必须」的自相矛盾规则。
 * 只带一本**不是错误**（有些队就是只要半套），所以判 soft、不拦配将。
 */
export interface ComboGroup {
  id: string;
  label: string;
  names: string[];
  why: string;
  source: string;
}

export const COMBO_GROUPS: ComboGroup[] = [
  {
    id: 'double-seal',
    label: '双封',
    names: ['反计之策', '战必断金'],
    why: '反计之策封主动、战必断金封普攻/追击，只带一本只是半封（对面还剩一半输出通道）',
    source: '语料《控制（双封 + 多段控制）》体系原配 / 用户 2026-11-29 口径',
  },
];

export interface AuditItem {
  level: 'hard' | 'soft' | 'info';
  msg: string;
  source: string;
}
export interface TeamSlot {
  pos: string;
  heroId: string;
  skills: string[];
}
export interface TeamForAudit {
  tag: string;
  slots: TeamSlot[];
}

const HERO_MAIN = new Map<string, string>();
/** 主战法**名字**（id → name）：冲突判定要把主战法当成「第 7 个效果来源」一起看 */
const HERO_MAIN_NAME = new Map<string, string>();
const HERO_SPEED = new Map<string, number>();
const HERO_TROOP = new Map<string, string>();
const HERO_NAME = new Map<string, string>();
/** heroes.json 是静态 JSON，这里由调用方注入以避免顶层读盘副作用 */
export function initHeroIndex(heroArr: Array<Record<string, unknown>>): void {
  for (const h of heroArr) {
    const id = String(h.id ?? '');
    if (!id) continue;
    const msid = String(h.mainSkillId ?? '');
    HERO_MAIN.set(id, msid);
    HERO_MAIN_NAME.set(id, String((SKILL_REGISTRY as unknown as Record<string, any>)[msid]?.name ?? ''));
    HERO_TROOP.set(id, String(h.troopType ?? h.armyType ?? ''));
    HERO_NAME.set(id, String(h.name ?? id));
    // 45 级速度 ≈ baseSpeed + 44 × growthSpeed（工具口径：武将 45 级）
    HERO_SPEED.set(id, Number(h.baseSpeed ?? 0) + 44 * Number(h.growthSpeed ?? 0));
  }
}

const TROOP_CN: Record<string, string> = { cavalry: '骑', infantry: '步', archer: '弓' };

/**
 * 「只在特定兵种生效」的战法 → 允许的兵种集合（从引擎真值 `troopTypes` 反推，不手抄）。
 * 全库 14 本：白刃/北疆白马/兵贵神速/方圆/锋矢/鹤翼/衡轭/令明负榇/全军突击/人中吕布/飒沓如星/疏数/遗志/鱼鳞。
 * 配给别的兵种 = 效果整条不触发，等于白占一格（同「形兵之极 三兵系不同」一类）。
 */
const SKILL_TROOPS = new Map<string, Set<string>>();
{
  const walk = (node: any, acc: Set<string>): void => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) {
      for (const x of node) walk(x, acc);
      return;
    }
    for (const [k, v] of Object.entries(node)) {
      if (k === 'troopTypes' && Array.isArray(v)) {
        for (const t of v) acc.add(String(t));
        continue;
      }
      if (v && typeof v === 'object') walk(v, acc);
    }
  };
  for (const s of Object.values(SKILL_REGISTRY) as any[]) {
    const acc = new Set<string>();
    walk(s, acc);
    if (acc.size) SKILL_TROOPS.set(String(s.name), acc);
  }
}
export { SKILL_TROOPS };

/**
 * **要求「三武将兵系各不相同」的战法**（引擎真值 `teamTroopDistinct`，目前 形兵之极 / 形兵列阵）。
 *
 * 为什么不直接在规则表里写死名字：这个约束是引擎给的，写死名字迟早和引擎不同步。
 * 为什么要导出：配将枚举前得知道「这套体系吃三兵系」—— 起因（2026-11-11 缨宁号实测）：
 *   形兵群弓的外围兜底每人只补 1 个（`--shell=1`），补进来的中军/前锋兵系相同，
 *   组合在枚举阶段就被 `auditTeam` 的 teamTroopDistinct 闸剃光，最后报「组合数 0」，
 *   看不出是「缺将」还是「兵系撞车」。有了这个集合，`plan_system` 就能给这类体系放大兜底池。
 */
const SKILL_TROOP_DISTINCT = new Set<string>();
for (const s of Object.values(SKILL_REGISTRY) as any[]) {
  if (s?.teamTroopDistinct) SKILL_TROOP_DISTINCT.add(String(s.name));
}
export { SKILL_TROOP_DISTINCT };

/** 某战法对该武将是否真能生效（兵种限定 + 主战法依赖 + 主战法禁用某类战法） */
export function heroSkillFits(skillName: string, heroId: string): boolean {
  const troop = HERO_TROOP.get(heroId) ?? '';
  const lim = SKILL_TROOPS.get(skillName);
  if (lim && troop && !lim.has(troop)) return false;
  // ★ 主战法自带「整场无法发动主动战法」→ 该将的**主动战法**直接跳过（配了发不出去，白占一格）
  //   2026-11-16：用户抓「血溅黄砂我记得效果是没法发动主动战法吧」。同时补了引擎数据，
  //   这里补配将期拦截（否则阶梯仍会把主动战法塞给马超）。
  if (skillByName.get(skillName)?.type === 'active' && mainLocksActive(heroId)) return false;
  // ★ 主战法整场禁普攻 → 追击战法一次都触发不了（刘禅【赐剑长驱】禁主动 + 禁普攻）
  //   追击靠普攻打出来，自己不能普攻，追击本纯白占一格。2026-11-16 同批补。
  if (skillByName.get(skillName)?.type === 'pursuit' && mainLocksAttack(heroId)) return false;
  if (skillName !== '胜兵求战') return true;
  return PREPARE_MAIN_SKILLS.has(HERO_MAIN.get(heroId) ?? '');
}

/**
 * 该武将的**主战法**是否整场禁掉主动战法（hesitation 常驻施加给自己）。
 * 判据：主战法 output 里有 `status.type='hesitation'` 且 duration ≥ 99（常驻）且作用于自己。
 * 覆盖：马超【血溅黄砂】、孙策【霸王渡江】、赐剑长驱（自身犹豫 + 怯战）。
 * ⚠️ 临时犹豫（叛羌急袭「自己犹豫 2 回合」）不算——那不是整场禁，别误杀。
 */
const MAIN_LOCK_CACHE = new Map<string, boolean>();
function mainLocksActive(heroId: string): boolean {
  const cached = MAIN_LOCK_CACHE.get(heroId);
  if (cached !== undefined) return cached;
  const main = HERO_MAIN.get(heroId) ?? '';
  const skill = (SKILL_REGISTRY as unknown as Record<string, any>)[main];
  let locked = false;
  if (skill) {
    // 扫全部输出位点（含 delayedOutput：像帝临回光这类「第 N 回合起生效」的写在里面）
    locked = collectOutputs(skill).some((o: any) => {
      const st = o?.status;
      if (!st || st.type !== 'hesitation') return false;
      if (Number(st.duration ?? 0) < 99) return false; // 临时犹豫不算整场禁
      return o.target === 'self' || skill.targetMode === 'self';
    });
  }
  MAIN_LOCK_CACHE.set(heroId, locked);
  return locked;
}
export { mainLocksActive };

/**
 * 该武将的**主战法**是否整场禁掉普通攻击（`no_attack` / `cowardice` 常驻施加给自己）。
 * 覆盖：刘禅【赐剑长驱】（禁主动 + 禁普攻）。
 * ⚠️ 追击战法靠普攻打出来 —— 自己不能普攻，追击战法就一次都触发不了，配了等于白占一格。
 * 临时禁普攻（丁奉【斩将搴旗】1 回合）不算，`duration ≥ 99` 区分。
 */
const MAIN_ATTACK_LOCK_CACHE = new Map<string, boolean>();
export function mainLocksAttack(heroId: string): boolean {
  const cached = MAIN_ATTACK_LOCK_CACHE.get(heroId);
  if (cached !== undefined) return cached;
  const main = HERO_MAIN.get(heroId) ?? '';
  const skill = (SKILL_REGISTRY as unknown as Record<string, any>)[main];
  const locked = !!skill && collectOutputs(skill).some((o: any) => {
    const st = o?.status;
    if (!st || (st.type !== 'no_attack' && st.type !== 'cowardice')) return false;
    if (Number(st.duration ?? 0) < 99) return false;
    return o.target === 'self' || skill.targetMode === 'self';
  });
  MAIN_ATTACK_LOCK_CACHE.set(heroId, locked);
  return locked;
}

/**
 * 该武将的**主战法**从第几回合起让自己无法恢复兵力（围困 `siege`）。
 * 返回 `null` = 不受限；`0` = 战斗开始即受限；`N` = 第 N 回合起受限。
 * 覆盖：灵帝【帝临回光】= 3（写在 `delayedOutput.atRound` 里）。
 * ⚠️ 这类**不能判 hard**：前 N 回合的治疗仍然有效（治疗战法多持续 3 回合），只该给 info。
 */
const MAIN_RECOVER_LOCK_CACHE = new Map<string, number | null>();
export function mainSelfRecoverLock(heroId: string): number | null {
  if (MAIN_RECOVER_LOCK_CACHE.has(heroId)) return MAIN_RECOVER_LOCK_CACHE.get(heroId)!;
  const main = HERO_MAIN.get(heroId) ?? '';
  const skill = (SKILL_REGISTRY as unknown as Record<string, any>)[main];
  let from: number | null = null;
  if (skill) {
    const isSelfSiege = (o: any) => {
      const st = o?.status;
      if (!st || st.type !== 'siege') return false;
      if (Number(st.duration ?? 0) < 99) return false;
      return o.target === 'self' || skill.targetMode === 'self';
    };
    // 立即生效位点
    const immediate = collectOutputs({
      output: skill.output,
      initialOutput: skill.initialOutput,
      roundRepeat: skill.roundRepeat,
      roundStartRepeat: skill.roundStartRepeat,
      onHurt: skill.onHurt,
      onAct: skill.onAct,
    }).some(isSelfSiege);
    if (immediate) from = 0;
    // 延时位点：`atRound` 就是生效回合
    const delayed = skill.delayedOutput;
    if (delayed?.output) {
      const at = Number(delayed.atRound ?? 3);
      if (collectOutputs({ output: delayed.output }).some(isSelfSiege)) {
        from = from == null ? at : Math.min(from, at);
      }
    }
  }
  MAIN_RECOVER_LOCK_CACHE.set(heroId, from);
  return from;
}

/**
 * ★ 该武将自己的**主战法**会不会和这本配将战法撞冲突组（2026-11-13）。
 *
 * 为什么要单独暴露成函数：硬闸在枚举**末尾**剔除时，如果一个位置的每一本候选战法
 * 都和主战法冲突，那这个位置的组合会被全部剃光 → 组合数 0（明明有别的本可选）。
 * 实测：甄洛【洛水佳人】(指挥恢复) + 前锋第2格第一本【重整旗鼓】(指挥恢复) →
 * 30 个组合全被 command-heal 剔掉，甄洛在流氓直接配不出，被迫换刘禅。
 * 所以配将时要**跳过**这类本、沿阶梯往下掉，而不是配完再判死。
 */
export function skillConflictsWithMain(heroId: string, skillName: string): boolean {
  const main = HERO_MAIN_NAME.get(heroId) ?? '';
  if (!main) return false;
  /**
   * ★ 状态类：主战法自带某状态，再带一本**同状态的自身来源**必然重复 → 配将时跳过这本、沿阶梯往下掉。
   *   · 张辽【其疾如风】（全体连击，ally）+ 先驱突击（自身连击）→ 该将身上两重连击；
   *   · 已带自身连击的主战法 + 另一本自身连击同理。
   * ⚠️ 只判「该将自己的主战法 × 该将自己带的本」，不碰队友（马超带先驱是语料经典，别误杀）。
   */
  const mainStatuses = new Set(statusTypesOf(skillByName.get(main)));
  const selfStatuses = statusTypesOf(skillByName.get(skillName));
  for (const st of selfStatuses) {
    if (!ENGINE_STACK_STATUS[st] || ENGINE_STACK_STATUS[st]!.scope !== 'own') continue;
    if (!mainStatuses.has(st)) continue;
    // 候选战法必须是自己身上的来源（targetMode='self'），群体来源给全队不算「该将重复」
    if (skillByName.get(skillName)?.targetMode === 'self') return true;
  }
  return CONFLICT_GROUPS.some((g) => {
    if ((g.level ?? 'hard') !== 'hard' || g.id === 'main-aura') return false;
    if (!g.names.includes(main) || !g.names.includes(skillName)) return false;
    // 恢复类要「同类战法」才冲突：洛水佳人(指挥) 不去拦 擅兵不寡(被动)
    if (g.sameTypeOnly) {
      const tm = String(skillByName.get(main)?.type ?? '');
      const ts = String(skillByName.get(skillName)?.type ?? '');
      return !!tm && tm === ts;
    }
    return true;
  });
}

const skillByName = new Map<string, any>();
for (const s of Object.values(SKILL_REGISTRY) as any[]) skillByName.set(String(s.name), s);

export function auditTeam(t: TeamForAudit): AuditItem[] {
  const out: AuditItem[] = [];
  const all = t.slots.flatMap((s) => s.skills);
  const heroIds = t.slots.map((s) => s.heroId);
  const has = (n: string) => all.includes(n);

  /**
   * ★★ **主战法也是效果来源**（2026-11-13 补，用户连问「为什么总犯主战法和战法冲突」）。
   *
   * 之前的缺口：四道配将闸（兵种/位置距离/属性缩放/武将依赖）看的都是「战法 × 武将」，
   * `auditTeam` ① 冲突组看的只是「6 个配将格之间」—— **「主战法 × 配将战法」这一维根本不存在**。
   * 所以同类错反复出现：
   *   · 物理吕布 带谋略恢复【重整旗鼓】（属性维度，已由 skillGates 的 attrFits 挡住）
   *   · 甄洛（自带【洛水佳人】指挥恢复）再带【重整旗鼓】指挥恢复（**主战法维度，这次才补**）
   * 更糟的是我还在 systemRules 里写过「董卓主战法酒池肉林虽在 reduce-aura 组，但那是主战法不是
   * 配将战法，auditTeam 只审 6 个配将格」—— 把缺口当成了规矩。
   *
   * 现在主战法按「第 7 个格子」参与所有冲突组判定，只是报错措辞标注「主战法」，
   * 因为主战法删不掉，能改的只有配将战法那一格。
   */
  const mainNames = t.slots.map((s) => HERO_MAIN_NAME.get(s.heroId) ?? '').filter(Boolean);
  const mainHas = (n: string) => mainNames.includes(n);
  /** 主战法或配将战法里有没有这本 */
  const present = (n: string) => has(n) || mainHas(n);

  // ① 同类不叠加组
  for (const g of CONFLICT_GROUPS) {
    const hit = g.names.filter(present);
    if (g.id === 'main-aura') {
      if (heroIds.includes('h498') && has('大赏三军')) {
        out.push({ level: 'hard', msg: `曹纯(虎豹督军) 与 大赏三军 增伤光环重复`, source: g.source });
      }
      continue;
    }
    // 至少要有一本是**配将战法**才算违规（两本都来自主战法是不可能的，且改不了）
    if (hit.length >= 2 && hit.some((n) => has(n))) {
      const tail = hit.some((n) => !has(n)) ? '（主战法自带的那本删不掉，只能换掉配将战法这一格）' : '';
      /**
       * `sameTypeOnly` 的组（恢复类）要**按战法类型再分一次**：
       * 官方口径「同类战法」= 同为 被动/指挥/主动/追击 之一。
       * 例：洛水佳人(指挥·休整) 与 擅兵不寡(被动·恢复) → 不同类 → 不算冲突；
       *     洛水佳人(指挥) 与 重整旗鼓(指挥) → 同类 → 冲突。
       * 控制/减伤类不设这个字段 —— 语料明说「不同类型的战法带来的同类控制状态都是会直接冲突的」。
       */
      let groups: string[][] = [hit];
      if (g.sameTypeOnly) {
        const byType = new Map<string, string[]>();
        for (const n of hit) {
          const t = String(skillByName.get(n)?.type ?? 'unknown');
          byType.set(t, [...(byType.get(t) ?? []), n]);
        }
        groups = [...byType.values()].filter((a) => a.length >= 2);
      }
      for (const grp of groups) {
        const gLabel = grp.map((n) => (has(n) ? n : `${n}(主战法)`)).join(' + ');
        out.push({
          level: g.level ?? 'hard',
          msg: g.engineNote
            ? `疑似冲突[${g.id}]：${gLabel} —— ${g.engineNote}`
            : g.engineGap
              ? `战法冲突[${g.id}]：${gLabel} —— ${g.why}（${g.engineGap}）${tail}`
              : `战法冲突[${g.id}]：${gLabel} —— ${g.why}${tail}`,
          source: g.engineNote
            ? `${g.source}（已被引擎真值降级）`
            : g.engineGap
              ? `${g.source} + 用户口径（引擎建模差异）`
              : g.source,
        });
      }
    }
  }

  // ①c 配套组：只带一半 → soft（不是错，是「这套只做了一半」）
  for (const g of COMBO_GROUPS) {
    const hit = g.names.filter(has);
    if (hit.length === 1) {
      const missing = g.names.filter((n) => !has(n));
      out.push({
        level: 'soft',
        msg: `配套不全[${g.id}]：${g.label} 要 ${g.names.join(' + ')} 一起带，队里只有 ${hit[0]}（缺 ${missing.join('/')}）—— ${g.why}`,
        source: g.source,
      });
    }
  }

  // ①b 状态类冲突：**按目标算**，不能用 ① 的全队口径
  //   · 自己身上的状态（连击/规避/反击/分兵/概率规避）：同将两本 → hard；群体来源 + 自身来源 → info
  //   · 打敌人的控制（混乱/暴走/怯战/犹豫）：队里两本同类 → info（目标部分重叠，不是完全浪费）
  {
    const mainNameOf = (heroId: string) => HERO_MAIN_NAME.get(heroId) ?? '';
    for (const [status, meta] of Object.entries(ENGINE_STACK_STATUS)) {
      if (meta.scope !== 'own') continue;
      const selfNames = STATUS_OWN_SELF.get(status) ?? new Set<string>();
      const allyNames = STATUS_OWN_ALLY.get(status) ?? new Set<string>();
      // 每将手里 / 主战法里的自身来源
      const perSlot = t.slots.map((s) => {
        const own = s.skills.filter((n) => selfNames.has(n));
        const main = mainNameOf(s.heroId);
        const mainIsSelf = !!main && selfNames.has(main);
        const mainIsAlly = !!main && allyNames.has(main);
        return { pos: s.pos, own, main, mainIsSelf, mainIsAlly };
      });
      t.slots.forEach((s, i) => {
        const p = perSlot[i]!;
        const total = p.own.length + (p.mainIsSelf ? 1 : 0);
        if (total >= 2) {
          const label = p.own.length >= 2 ? p.own.join(' + ') : `${p.main}(主战法) + ${p.own.join(' + ')}`;
          out.push({
            level: 'hard',
            msg: `战法冲突[${status}]：${s.pos} 同时带 ${label} —— 同为「自身${meta.label}」，按目标算同类状态不可叠加，后施加的那本纯浪费`,
            source: `语料《四大属性与伤害结算》「${meta.label}…同时在一个目标上生效会冲突，规则为不可叠加」`,
          });
        }
      });
      // 群体/全体来源在场 + 该将带自身来源 → 部分重叠 → info
      const allySource = t.slots
        .map((s, i) => {
          const p = perSlot[i]!;
          const fromSkill = s.skills.find((n) => allyNames.has(n));
          if (fromSkill) return { pos: s.pos, name: fromSkill };
          if (p.mainIsAlly) return { pos: s.pos, name: p.main };
          return null;
        })
        .filter((x): x is { pos: string; name: string } => !!x);
      if (allySource.length) {
        t.slots.forEach((s, i) => {
          const p = perSlot[i]!;
          if (!p.own.length) return;
          out.push({
            level: 'info',
            msg: `${meta.label}重复[${status}]：${allySource[0]!.pos} 的【${allySource[0]!.name}】已覆盖全队${meta.label}，${s.pos} 再带 ${p.own.join(' + ')} 只是把该将概率${meta.label}顶成常驻，边际收益低（语料有并用先例，不判违规）`,
            source: `语料《四大属性与伤害结算》「${meta.label}…同类不可叠加」`,
          });
        });
      }
    }

    // 打敌人的控制：同队两本同类 → info（群体目标随机选人，只部分重叠）
    for (const [status, meta] of Object.entries(ENGINE_STACK_STATUS)) {
      if (meta.scope !== 'enemy') continue;
      const names = STATUS_ENEMY.get(status) ?? new Set<string>();
      const hits = t.slots.flatMap((s) =>
        s.skills.filter((n) => names.has(n)).map((n) => ({ pos: s.pos, name: n })),
      );
      if (hits.length >= 2) {
        out.push({
          level: 'info',
          msg: `控制重复[${status}]：${hits.map((h) => `${h.pos}【${h.name}】`).join(' + ')} 同为「${meta.label}」，按目标算先施加者生效、后施加者在该目标上无效 —— 群体目标只部分重叠，不算完全浪费（不判违规）`,
          source: '语料《四大属性与伤害结算》「同类控制状态直接冲突，规则为不可叠加」',
        });
      }
    }

    // 同一将身上两本**同号**属性增益 → 数值替换取较高，低的那本白带 → info
    t.slots.forEach((s) => {
      const byType = new Map<string, Array<{ name: string; amt: number }>>();
      for (const n of s.skills) {
        const m = BUFF_AMOUNT.get(n);
        if (!m) continue;
        for (const [type, amt] of m) {
          const arr = byType.get(type) ?? [];
          arr.push({ name: n, amt });
          byType.set(type, arr);
        }
      }
      for (const [type, arr] of byType) {
        if (arr.length < 2) continue;
        const allPos = arr.every((x) => x.amt > 0);
        const allNeg = arr.every((x) => x.amt < 0);
        if (!allPos && !allNeg) continue; // 一增一减不冲突，各自共存
        const label = { attack_buff: '攻击增益', defense_buff: '防御增益', strategy_buff: '谋略增益', speed_buff: '速度增益' }[type] ?? type;
        out.push({
          level: 'info',
          msg: `属性重复[${type}]：${s.pos} 同时带 ${arr.map((x) => `${x.name}(${x.amt > 0 ? '+' : ''}${x.amt})`).join(' + ')} —— 同号${label}按数值替换取较高，低的那本等于白带`,
          source: '语料《四大属性与伤害结算》「同类增益数值替换，不叠加」',
        });
      }
    });
  }

  // ①c 增减伤：同战法类型 + 同分类键 + 同方向 + 同号 + 作用侧有交集 → 数值替换取较高，低的白带
  //   神兵天降（敌方·taken）与大赏三军（我方·caused）靠 side/dir 天然不同桶 ⇒ 不误杀法刀双核；
  //   磐阵善守(指挥) 与 河内世泽(主动) 靠 skillType 天然不同桶 ⇒ 主动/指挥减伤不互相吞（2026-11-26）。
  {
    const items: Array<{ pos: string; name: string; eff: DamageModEffect }> = [];
    t.slots.forEach((s) => {
      for (const n of s.skills) for (const eff of DAMAGE_MOD.get(n) ?? []) items.push({ pos: s.pos, name: n, eff });
      // 主战法也是效果源（血溅黄砂 +120% / 虎豹督军 等）
      const main = HERO_MAIN_NAME.get(s.heroId) ?? '';
      for (const eff of DAMAGE_MOD.get(main) ?? []) items.push({ pos: s.pos, name: `${main}(主战法)`, eff });
    });
    const hardGroups = CONFLICT_GROUPS.filter((g) => (g.level ?? 'hard') === 'hard');
    const coveredPair = (a: string, b: string) =>
      hardGroups.some((g) => g.names.includes(a.replace('(主战法)', '')) && g.names.includes(b.replace('(主战法)', '')));
    const buckets = new Map<string, typeof items>();
    for (const it of items) {
      const k = `${it.eff.kind}|${it.eff.skillType}|${it.eff.side}|${it.eff.dir}|${it.eff.key}|${it.eff.sign}`;
      const arr = buckets.get(k) ?? [];
      arr.push(it);
      buckets.set(k, arr);
    }
    for (const [, arr] of buckets) {
      // 同一本战法带不了两次，按名字去重（主战法与配将战法同名也要去重）
      const uniq = [...new Map(arr.map((x) => [x.name, x])).values()];
      if (uniq.length < 2) continue;
      // 已被 hard 组判过的战法对，跳过（同一问题不报两条）
      const allCovered = uniq.every((a) => uniq.every((b) => a.name === b.name || coveredPair(a.name, b.name)));
      if (allCovered) continue;
      const e0 = uniq[0]!.eff;
      const dirText = e0.dir === 'caused' ? '造成' : e0.dir === 'taken' ? '受到' : e0.dir;
      const sideText = e0.side === 'enemy' ? '敌方' : '我方';
      const kindText = e0.kind === 'boost' ? '增伤' : '减伤';
      const typeText = ({ command: '指挥', active: '主动', passive: '被动', pursuit: '追击' } as Record<string, string>)[e0.skillType] ?? e0.skillType;
      // 已有高值的留下，其余是白带 —— 只提示不判死（引擎是「取较高替换」，不是完全失效）
      const sorted = [...uniq].sort((a, b) => Math.abs(b.eff.rate) - Math.abs(a.eff.rate));
      out.push({
        level: 'info',
        msg: `${kindText}重复[${e0.kind}]：${sorted.map((x) => `${x.pos}【${x.name}】${(x.eff.rate * 100).toFixed(0)}%`).join(' + ')} —— 同为「${sideText}·${dirText}·${typeText}战法·分类键 ${e0.key}」，同键同号取较高替换，低的那本白带`,
        source: '引擎 core.ts:1040-1055 sameType（同类型+同战法类型+同分类键+同方向+同号）+ 1267 行数值取较高；分类键源自 damageClassKey（官方措辞切法）',
      });
    }
  }

  // ①d 主战法让自己「无法恢复兵力」（围困）→ 该将带的治疗战法只有前几回合有效 → info
  //   覆盖：灵帝【帝临回光】第 3 回合起。⚠️不能判 hard：前 3 回合治疗仍有效（治疗本多持续 3 回合）。
  {
    const HEAL_TAGS = ['heal', 'first_aid', 'rest'];
    for (const s of t.slots) {
      const from = mainSelfRecoverLock(s.heroId);
      if (from == null) continue;
      const heals = s.skills.filter((n) => {
        const def: any = skillByName.get(n);
        if (!def) return false;
        const tags: string[] = Array.isArray(def.tags) ? def.tags : [];
        return HEAL_TAGS.some((x) => tags.includes(x));
      });
      if (!heals.length) continue;
      const main = HERO_MAIN_NAME.get(s.heroId) ?? '';
      out.push({
        level: 'info',
        msg: `治疗受限[recover-lock]：${s.pos} 的【${main}】${from <= 1 ? '战斗开始即' : `第 ${from} 回合起`}无法恢复兵力，该将带的 ${heals.join(' + ')} 只有${from <= 1 ? '零点' : `前 ${from - 1} 回合`}有效（围困不判违规）`,
        source: '引擎 delayedOutput 的 siege（围困）状态 + 语料「以无法恢复兵力为代价」',
      });
    }
  }

  // ② 始计：洞察触发条件 / 速度 / 加速度
  const shijiSlot = t.slots.find((s) => s.skills.includes('始计'));
  if (shijiSlot) {
    const hardBlock = SHIJI_INSIGHT_BLOCKERS_HARD.filter(has);
    if (hardBlock.length) {
      out.push({
        level: 'hard',
        msg: `始计将(${shijiSlot.pos}) 的洞察需自身先受伤，队里 ${hardBlock.join('、')} 会让它根本受不到伤害 → 洞察永不触发`,
        source: 'mechanic:jizhan-insight',
      });
    }
    const softBlock = SHIJI_INSIGHT_BLOCKERS_SOFT.filter(has);
    if (softBlock.length) {
      out.push({
        level: 'soft',
        msg: `始计将(${shijiSlot.pos}) 的洞察靠敌方普攻触发，${softBlock.join('、')} 会减少敌方普攻 → 洞察触发变难（语料认可「急需时可带」，不判死）`,
        source: 'mechanic:jizhan-insight',
      });
    }
    const big = t.slots.find((s) => s.pos === '大营');
    const vCarrier = HERO_SPEED.get(shijiSlot.heroId) ?? 0;
    const vBig = HERO_SPEED.get(big?.heroId ?? '') ?? 0;
    // ★ 方向 2026-11-11 纠正：始计的增伤是「携带者行动时」给大营挂 `damage_boost{duration:999}`，
    //   所以携带者要**先**动，大营本回合才吃得到。原来判成「要求始计将慢」是反的。
    // 语料佐证（鬼吕流氓原配）：「速度顺序 **张机 > 孙权 > 鬼吕**」——中军孙权本来就比大营鬼吕快。
    if (vCarrier > 0 && vBig > 0 && vCarrier < vBig) {
      out.push({
        level: 'soft',
        msg: `始计将速度 ${vCarrier.toFixed(0)} 慢于大营 ${vBig.toFixed(0)} → 大营本回合吃不到增伤，要等下一回合；语料「张机 > 孙权 > 鬼吕」要求始计将先手`,
        source: 'mechanic:jizhan-insight',
      });
    }
  }

  // ③ 准备型主战法 ↔ 胜兵求战
  for (const s of t.slots) {
    const main = HERO_MAIN.get(s.heroId) ?? '';
    if (PREPARE_MAIN_SKILLS.has(main) && !s.skills.includes('胜兵求战')) {
      out.push({ level: 'hard', msg: `${s.pos} 主战法需 1 回合准备，却没有胜兵求战（实测少 1.3 次释放 / 输出 −12%）`, source: 'mechanic:skill-grade + 引擎 A/B' });
    }
    if (main && !PREPARE_MAIN_SKILLS.has(main) && s.skills.includes('胜兵求战') && s.pos === '大营') {
      out.push({ level: 'hard', msg: `${s.pos} 主战法不进准备槽，胜兵求战的 jump_prep 完全失效（实测 −13.7%）`, source: 'mechanic:command-skill + 引擎 A/B' });
    }
  }

  // ④ 阵容门闩：战法要求「三武将兵系各不相同」却没满足 → 该战法完全不触发，等于白占一格
  //    引擎真值：`teamTroopDistinct`（形兵之极 / 形兵列阵）在 `core.ts:4042` / `hooks.ts:236` 直接 `return`，
  //    三条兵系不是全不同就整本失效。规则层不拦 → 会配出「吕布(弓)+孙权(弓)+小乔(弓)带形兵之极」这种
  //    分数看着正常、实战战法全废的队。判据同磐阵+避其：引擎没报错 ≠ 实战能用。
  const distinctReq = [...new Set(all)].filter((n) => skillByName.get(n)?.teamTroopDistinct);
  if (distinctReq.length) {
    const troops = t.slots.map((s) => HERO_TROOP.get(s.heroId) ?? '');
    const uniq = new Set(troops.filter(Boolean));
    if (uniq.size < 3) {
      out.push({
        level: 'hard',
        msg: `${distinctReq.join('、')} 要求三武将兵系各不相同，实际 ${t.slots
          .map((s, i) => `${s.pos}=${TROOP_CN[troops[i]] ?? (troops[i] || '?')}`)
          .join(' ')} → 只有 ${uniq.size} 种兵系，整本失效（白占一格）`,
        source: 'mechanic:alloc-system + 引擎真值 teamTroopDistinct',
      });
    }
  }

  // ⑤ 兵种限定：战法只对某兵种生效，配给别的兵种 → 效果整条不触发，白占一格
  //    引擎真值：技能 output 里带 `troopTypes`（鹤翼=弓 / 锋矢=骑 / 方圆=步 …），非该兵种直接不吃。
  //    实测（缨宁号）：吴弓前锋陈到（步）带【鹤翼】——分数照样算，实战这本等于没带。
  for (const s of t.slots) {
    const troop = HERO_TROOP.get(s.heroId) ?? '';
    if (!troop) continue;
    for (const n of s.skills) {
      const lim = SKILL_TROOPS.get(n);
      if (!lim || lim.has(troop)) continue;
      out.push({
        level: 'hard',
        msg: `${s.pos} ${HERO_NAME.get(s.heroId) ?? s.heroId}（${TROOP_CN[troop] ?? troop}）带【${n}】，该战法只对 ${
          [...lim].map((x) => TROOP_CN[x] ?? x).join('/')
        } 生效 → 效果整条不触发（白占一格）`,
        source: 'mechanic:skill-conflict + 引擎真值 troopTypes',
      });
    }
  }

  // ⑥ 品级铁律：战法不按星级排除（只作提示，不判违规）
  const lowGrade = all.filter((n) => {
    const s = skillByName.get(n);
    return s && /^(B|C|D)$/.test(String(s.grade ?? ''));
  });
  if (lowGrade.length) {
    out.push({ level: 'info', msg: `含 B/C 级战法 ${lowGrade.length} 本（${lowGrade.join('、')}）—— 战法不受四星铁律约束，正常保留`, source: 'mechanic:skill-grade' });
  }
  return out;
}
