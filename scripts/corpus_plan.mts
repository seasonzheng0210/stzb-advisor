/**
 * **语料队伍直配** —— 2026-12-04 用户口径，取代体系驱动配将
 *
 * 用户原话：
 *   「首先，我说过体系取消了…不要再让我看到所谓的体系。」
 *   「我只要配语料库里的队伍。我语料库做这么详细就是为了配将。」
 *   「对于那些有队伍没战法，有战法没队伍这种情况，我们再来讨论其他的方案。不需要再做兜底了。」
 *
 * 规则（零兜底）：
 *   · 候选 = `web/data/guides/verified_teams.json`（126 支语料队伍，逐格原文）
 *   · 校验只做查表：每格将（slot.heroIds ∩ box）+ 每格战法（priority/required/alternatives ∩ box）
 *   · **不选替将、不换战法、不填阶梯** —— 语料怎么写就怎么校验
 *   · A 类（将+战法全齐）→ 引擎粗筛互打排序 → 贪心选队（将唯一 / 战法唯一）
 *   · B 类（缺战法）/ C 类（缺将）→ 只列缺口，不配；「有战法没队伍」→ 反查清单
 *
 * 用法：
 *   "/c/Program Files/nodejs/node.exe" -r tsx/cli scripts/corpus_plan.mts <box.json> --want=5
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { SKILL_REGISTRY } from '../src/data/skills';
import { heroDisplayName } from '../src/data/heroSeasons';
import { scoreAvg, loadMyRedness } from './lib/layeredPool';

const require = createRequire(import.meta.url);
const TSX_CLI = require.resolve('tsx/cli');
void TSX_CLI;

const boxPath = process.argv[2];
if (!boxPath || boxPath.startsWith('--')) {
  console.error('用法：node tsx scripts/corpus_plan.mts <box.json> [--want=5] [--runs=1]');
  process.exit(1);
}
const arg = (name: string): string | undefined => {
  const kv = process.argv.find((a) => a.startsWith(`--${name}=`));
  if (kv) return kv.slice(name.length + 3);
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
};
const WANT = Number(arg('want') ?? 5) || 5;
const RUNS = Number(arg('runs') ?? 1) || 1;
const MAXC = Number(arg('maxc') ?? 10) || 10;
/** 质量闸（旧口径沿用）：粗筛低于此线 = 结构配崩，淘汰而非选分。--min-screen=0 关掉 */
const MIN_SCREEN = Number(arg('min-screen') ?? 0.3);

// ── 载入 ──
const box = JSON.parse(readFileSync(boxPath, 'utf8')) as {
  profileName: string; heroIds: string[]; skillIds: string[];
};
const BOX_HERO = new Set(box.heroIds.map(String));
const BOX_SKILL = new Set(box.skillIds.map(String));

/** 数据路径一律锚定仓库根（相对 cwd 在 agent 环境里不可靠） */
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dataFile = (rel: string): string => path.join(ROOT, rel);

const heroesRaw = JSON.parse(readFileSync(dataFile('web/data/heroes.json'), 'utf8')) as any;
const HEROES: any[] = Array.isArray(heroesRaw) ? heroesRaw : (heroesRaw.heroes ?? []);
const HERO_BY_ID = new Map<string, any>(HEROES.map((h) => [String(h.id), h]));

const SKILL_ID = new Map<string, string>();
const SKILL_NAME = new Map<string, string>();
for (const s of Object.values(SKILL_REGISTRY) as any[]) {
  if (s?.id && s?.name) { SKILL_ID.set(String(s.name), String(s.id)); SKILL_NAME.set(String(s.id), String(s.name)); }
}

const VT = JSON.parse(readFileSync(dataFile('web/data/guides/verified_teams.json'), 'utf8')) as {
  version: string; teams: Array<{
    id: string; name: string; sources: any[]; confidence: string;
    key: string;
    slots: Array<{
      pos: string; heroName: string; heroIds: string[]; faction: string; troop: string;
      required: string[]; priority: string[]; tiers: Record<string, string>;
      alternatives: string[]; points: string;
      suggest?: { treasure?: { name?: string; source?: string } };
    }>;
  }>;
};

// ★ 玩家视角队名（2026-12-05 用户定）：「语料·」是内部登记口径（区分扫描自动登记层 vs 手写层），
//   给玩家看的标题不该带内部溯源词——装载后统一剥掉；溯源仍在 id/notes/source 里，不丢。
//   slot 武将名同步加赛季前缀（S2·吕布 / XP·周瑜）——同名多版一眼分清（heroSeasons 数据表）。
for (const t of VT.teams) {
  t.name = t.name.replace(/^语料·/, '');
  for (const s of t.slots) {
    const hid = String(s.heroIds?.[0] ?? '');
    const h = HERO_BY_ID.get(hid);
    if (h) s.heroName = heroDisplayName(hid, String(h.name));
  }
}

/** box 里的四星及以下不进池（与 plan_agent 同口径：官方 mainSkillId 判定） */
const boxFive = [...BOX_HERO]
  .map((id) => HERO_BY_ID.get(id))
  .filter((h) => h && String(h.rarity ?? '') === '5星' && h.mainSkillId);
const FIVE_IDS = new Set(boxFive.map((h) => String(h.id)));

const costOf = (h: any): number => Number(h.cost ?? 0);

interface SlotCheck {
  pos: string; heroName: string; heroId: string | null; cost: number | null;
  /** 该格原文战法链（priority + required，按序） */
  chain: Array<{ name: string; tier: string }>;
  alternatives: string[];
  /** box 命中的战法（粗筛用：链前 2 本，不够用 alternatives 补） */
  skills: string[];
  /** box 命中的全部可用战法（链优先序 + alternatives 尾随）——贪心选队时格内降档用 */
  hitPool: string[];
  missing: string[];
  heroMissing: boolean;
  /** 阵营/兵种不对齐说明（box 有同名卡但版本不符时给玩家看），无问题为空串 */
  heroMissWhy: string;
}
interface TeamCheck {
  id: string; name: string; confidence: string;
  docs: number;
  slots: SlotCheck[];
  cost: number;
  heroMissing: string[];
  skillMissing: string[];
  /** 解锁成本：补齐所有格缺口还需要几本战法（宁缺毋滥口径下 B 类不配，但缺口亮给玩家） */
  missingCount: number;
  /** A=可配 / B=缺战法 / C=缺将 */
  grade: 'A' | 'B' | 'C';
}

/** verified_teams.json 单格形状（本文件只用这些字段） */
interface VTSlot {
  pos: string; heroName: string; heroIds: string[]; faction?: string; troop?: string;
  required: string[]; priority: string[]; tiers: Record<string, string>;
  alternatives: unknown[];
}
function checkSlot(s: VTSlot): SlotCheck {
  const chain: Array<{ name: string; tier: string }> = [
    ...(s.priority ?? []).map((n) => ({ name: n, tier: s.tiers?.[n] ?? '原文' })),
    ...(s.required ?? []).filter((n) => !(s.priority ?? []).includes(n)).map((n) => ({ name: n, tier: 'required' })),
  ];
  // alternatives 元素两种形态：字符串｜{from, to:[{name,...}]}（from 缺时可下替 to 里的本）——统一展开成名字
  const alts: string[] = (s.alternatives ?? []).flatMap((a: any) =>
    typeof a === 'string' ? [a] : ((a?.to ?? []).map((t: any) => String(t.name))));
  const chainHit = chain.filter((x) => { const id = SKILL_ID.get(x.name); return id && BOX_SKILL.has(id); }).map((x) => x.name);
  const altHit = alts.filter((n) => { const id = SKILL_ID.get(n); return id && BOX_SKILL.has(id); });
  // 每格给两本战法槽：先按链填，不够 2 本再用 alternatives 补（语料自带）
  const skills: string[] = [...chainHit.slice(0, 2)];
  if (skills.length < 2 && altHit.length) skills.push(...altHit.slice(0, 2 - skills.length));
  const missing = skills.length < Math.min(2, chain.length + alts.length)
    ? chain.filter((x) => !chainHit.includes(x.name)).map((x) => x.name).filter((n) => !skills.includes(n))
    : [];
  // hero：slot.heroIds 是官方多版本 id；box 有任一版本即有该将。
  // ★ 2026-12-04 用户口径「强制阵营和兵种对齐」：命中的版本 id 对应武将的
  //   faction/troopType 必须与语料格标注一致（如肉步标 蜀·步，h803 汉·步刘备不再算有）。
  const TROOP_CHAR: Record<string, string> = { cavalry: '骑', infantry: '步', archer: '弓' };
  const heroTagOf = (id: string): string => {
    const h = HERO_BY_ID.get(id);
    return h ? `${h.faction}·${TROOP_CHAR[String(h.troopType)] ?? h.troopType}` : id;
  };
  const wantTag = `${s.faction ?? '?'}·${TROOP_CHAR[s.troop ?? ''] ?? s.troop ?? '?'}`;
  const inBoxIds = (s.heroIds ?? []).map(String).filter((id) => BOX_HERO.has(id) && FIVE_IDS.has(id));
  const hitId =
    inBoxIds.find((id) => {
      const h = HERO_BY_ID.get(id);
      if (!h) return false;
      if (s.faction && String(h.faction ?? '') !== s.faction) return false;
      if (s.troop && String(h.troopType ?? '') !== s.troop) return false;
      return true;
    }) ?? null;
  // 版本不符说明：按「号里有同名五星卡」检测（哪怕该版本不在槽位候选里也提示），
  // 例如槽位只要 h16 蜀·步刘备，号里只有 h803 汉·步 → 明确告诉玩家版本不对
  const sameNameFive = !hitId ? boxFive.filter((h) => String(h.name) === s.heroName) : [];
  const heroMissWhy = sameNameFive.length
    ? `${s.heroName}（语料要 ${wantTag}，号里是 ${[...new Set(sameNameFive.map((h) => heroTagOf(String(h.id)))).values()].join('/')}，版本不符）`
    : '';
  return {
    pos: s.pos, heroName: s.heroName, heroId: hitId, cost: hitId ? costOf(HERO_BY_ID.get(hitId)) : null,
    chain, alternatives: alts, skills, hitPool: [...chainHit, ...altHit],
    missing: missing.length && !chainHit.length ? chain.map((x) => x.name) : missing,
    heroMissing: !hitId,
    heroMissWhy,
  };
}

const results: TeamCheck[] = [];
for (const t of VT.teams) {
  const slots = t.slots.map(checkSlot);
  const heroMissing = slots.filter((s) => s.heroMissing).map((s) => s.heroMissWhy || s.heroName);
  const totalCost = slots.reduce((n, s) => n + (s.cost ?? 0), 0);
  // ★ 2026-12-04 口径收紧（用户「战法都缺了为啥还配出来」）：格满配 = 语料给的档数里该有几本就几本齐
  //   （chain + alternatives 共 ≥2 档 → 必须 2 本全命中；语料只给 1 档 → 1 本即满）。
  //   缺任何一档 = 有队伍没战法 → B 类不配，只列缺口。链内降档、只带一本都算兜底，废除。
  const slotTarget = (s: SlotCheck): number => Math.min(2, s.chain.length + s.alternatives.length);
  const skillMissing: string[] = [];
  for (const s of slots) {
    if (s.heroMissing) continue;
    if (s.chain.length + s.alternatives.length === 0) {
      skillMissing.push(`${s.heroName}格: 语料该格没写战法`);
      continue;
    }
    const short = slotTarget(s) - s.skills.length;
    if (short > 0) {
      const missingNames = [...s.chain, ...s.alternatives.map((n) => ({ name: n, tier: 'alt' }))]
        .map((x) => x.name).filter((n) => !s.skills.includes(n));
      skillMissing.push(`${s.heroName}格缺【${missingNames.join('/')}】（语料 ${s.chain.map((x) => x.name).join('/')}${s.alternatives.length ? `，备选 ${s.alternatives.join('/')}` : ''}）`);
    }
  }
  const grade: 'A' | 'B' | 'C' = heroMissing.length ? 'C' : (skillMissing.length || totalCost > MAXC ? 'B' : 'A');
  const missingCount = slots.reduce((n, s) => s.heroMissing ? n : n + Math.max(0, Math.min(2, s.chain.length + s.alternatives.length) - s.skills.length), 0);
  results.push({
    id: t.id, name: t.name, confidence: t.confidence,
    docs: (t.sources ?? []).length, slots, cost: totalCost, heroMissing, skillMissing, missingCount, grade,
  });
}

const A = results.filter((r) => r.grade === 'A');
const B = results.filter((r) => r.grade === 'B');
const C = results.filter((r) => r.grade === 'C');

console.log(`═══ 语料队伍直配（${box.profileName}）═══`);
console.log(`语料队伍 ${VT.teams.length} 支（verified_teams ${VT.version}）｜box ${boxFive.length} 五星将 / ${box.skillIds.length} 战法`);
console.log(`A 完整可配 ${A.length} ｜ B 有队伍没战法 ${B.length} ｜ C 缺将 ${C.length}`);
console.log('');

// ── D 有战法没队伍 ──
const usedSkillNames = new Set<string>();
for (const r of results) for (const s of r.slots) {
  for (const x of s.chain) usedSkillNames.add(x.name);
  for (const a of s.alternatives) usedSkillNames.add(a);
}
const orphan: string[] = [];
for (const id of box.skillIds) {
  const name = SKILL_NAME.get(String(id));
  if (name && !usedSkillNames.has(name)) orphan.push(name);
}

// ── A 类粗筛 ──
const rednessOf = loadMyRedness();
const redness = rednessOf.size ? undefined : 0;
const scored: Array<{ r: TeamCheck; winRate: number | null; err?: string }> = [];
console.log(`── A 类 ${A.length} 支逐队粗筛（${RUNS} 场/对手，B 层攻略池 + C 基线）──`);
for (const r of A) {
  const plan = {
    slots: r.slots.map((s) => ({
      position: s.pos, heroId: s.heroId!, level: 45,
      skillIds: s.skills.map((n) => SKILL_ID.get(n)!).filter(Boolean),
    })),
  };
  try {
    const wr = await scoreAvg(plan, { rednessOf, redness: redness ?? 0 }, RUNS);
    scored.push({ r, winRate: wr });
    console.log(`  ${r.name}　${(wr * 100).toFixed(1)}%`);
  } catch (e: any) {
    scored.push({ r, winRate: null, err: String(e?.message ?? e) });
    console.log(`  ${r.name}　粗筛失败: ${String(e?.message ?? e)}`);
  }
}

// ── 贪心选队（将唯一 / 战法唯一；**不降档**——争抢战法直接放弃该队并上报，零兜底）──
const order = scored
  .filter((x) => x.winRate != null)
  .sort((a, b) => (b.winRate ?? 0) - (a.winRate ?? 0));
const usedHeroes = new Set<string>();
const usedSkills = new Set<string>();
interface PickedSlot { pos: string; heroName: string; heroId: string; skills: string[] }
const picked: Array<{ r: TeamCheck; winRate: number | null; slots: PickedSlot[]; finalRate?: number | null }> = [];
const rejectedByGate: Array<{ name: string; why: string }> = [];
const rejectedByClash: Array<{ name: string; why: string }> = [];
for (const x of order) {
  if ((x.winRate ?? 0) < MIN_SCREEN) {
    rejectedByGate.push({ name: x.r.name, why: `粗筛 ${(x.winRate! * 100).toFixed(1)}% < 淘汰线 ${(MIN_SCREEN * 100).toFixed(0)}%（配崩，不是选分低）` });
    continue;
  }
  const hs = x.r.slots.map((s) => s.heroId!);
  const heroClash = hs.filter((h) => usedHeroes.has(h));
  if (heroClash.length) {
    rejectedByClash.push({ name: x.r.name, why: `武将被占用：${heroClash.map((h) => HERO_BY_ID.get(h)?.name ?? h).join('、')}` });
    continue;
  }
  // 每格必须保留粗筛同款组合（语料链前 2 本 + alternatives 补齐）；被占 → 整队放弃
  const clashNames: string[] = [];
  for (const s of x.r.slots) {
    for (const n of s.skills) if (usedSkills.has(n)) clashNames.push(n);
  }
  if (clashNames.length) {
    rejectedByClash.push({ name: x.r.name, why: `战法被占用：${[...new Set(clashNames)].join('、')}` });
    continue;
  }
  if (x.r.cost > MAXC) { rejectedByClash.push({ name: x.r.name, why: `统率 ${x.r.cost}C > ${MAXC}C` }); continue; }
  picked.push({
    r: x.r, winRate: x.winRate,
    slots: x.r.slots.map((s) => ({ pos: s.pos, heroName: s.heroName, heroId: s.heroId!, skills: s.skills })),
  });
  for (const h of hs) usedHeroes.add(h);
  for (const s of x.r.slots) for (const n of s.skills) usedSkills.add(n);
  if (picked.length >= WANT) break;
}

// ── 入选队复核粗筛（3 场/对手，降档后战法组合可能变了，分以复核为准）──
for (const p of picked) {
  const plan = {
    slots: p.slots.map((s) => ({
      position: s.pos, heroId: s.heroId, level: 45,
      skillIds: s.skills.map((n) => SKILL_ID.get(n)!).filter(Boolean),
    })),
  };
  try {
    p.finalRate = await scoreAvg(plan, { rednessOf, redness: redness ?? 0 }, Math.max(3, RUNS * 3));
  } catch (e: any) {
    p.finalRate = null;
  }
}

console.log('');
console.log(`\n═══ 选队（贪心，按粗筛降序，将/战法唯一，淘汰线 ${(MIN_SCREEN * 100).toFixed(0)}%，选 ${picked.length}/${WANT}）═══`);
const vtTeamOf = (id: string) => VT.teams.find((t) => t.id === id);
for (const x of picked) {
  const r = x.r;
  const vt = vtTeamOf(r.id);
  const finalTxt = x.finalRate != null ? `复核 ${(x.finalRate * 100).toFixed(1)}%` : '复核失败';
  console.log(`\n▶ ${r.name}（粗筛 ${(x.winRate! * 100).toFixed(1)}% → ${finalTxt}｜${r.cost}C｜置信 ${r.confidence}｜语料 ${(vt?.sources ?? []).length} 篇）`);
  for (const s of x.slots) {
    const vtSlot = vt?.slots.find((z) => z.pos === s.pos && z.heroName === s.heroName);
    const treasure = vtSlot?.suggest?.treasure;
    console.log(`   ${s.pos} ${s.heroName}：${s.skills.join(' + ') || '—（语料该格全缺）'}｜加点 ${vtSlot?.points ?? '—（原文未给）'}｜宝物 ${treasure ? `${treasure.name}（${treasure.source}）` : '—（原文未给）'}`);
  }
}
if (rejectedByClash.length) {
  console.log(`\n── 被跨队争抢淘汰（战法/将被前面队伍占用，不降档、不兜底）──`);
  for (const x of rejectedByClash) console.log(`  ✗ ${x.name}：${x.why}`);
}
if (rejectedByGate.length) {
  console.log(`\n── 被质量闸淘汰（低于 ${(MIN_SCREEN * 100).toFixed(0)}%，结构配崩）──`);
  for (const x of rejectedByGate) console.log(`  ✗ ${x.name}：${x.why}`);
}

// ── 没配完的队伍：按解锁成本排序，缺口亮给玩家（宁缺毋滥：只报缺口，不推荐半配）──
const Bsorted = [...B].sort((a, b) => (a.missingCount - b.missingCount) || b.docs - a.docs);
console.log(`\n═══ 没配完的队伍 ${Bsorted.length} 支（按补齐成本排序；宁缺毋滥，全部不推荐，只列缺口）═══`);
for (const r of Bsorted) {
  const haveTxt = r.slots.filter((s) => !s.heroMissing)
    .map((s) => `${s.heroName}(${s.skills.join('+') || '无'})`).join(' / ');
  console.log(`\n▶ ${r.name}（${r.cost}C｜置信 ${r.confidence}｜补 ${r.missingCount} 个战法解锁）`);
  for (const m of r.skillMissing) console.log(`   缺 ${m}`);
  console.log(`   实有: ${haveTxt}`);
  if (r.heroMissing.length) console.log(`   缺将: ${r.heroMissing.join('、')}`);
}

// ── 输出 JSON ──
// ★ 隐私口径（2026-12-04）：网页跑的传 --out=<临时文件>，结果不落仓库；
//   命令行不传时维持旧路径（scripts/_out_agent/corpus_plan.json）供报告脚本用。
const outDir = path.join(ROOT, 'scripts/_out_agent');
mkdirSync(outDir, { recursive: true });
const outArg = arg('out');
const outPath = outArg ? path.resolve(outArg) : `${outDir}/corpus_plan.json`;
mkdirSync(path.dirname(outPath), { recursive: true });
const out = {
  box: box.profileName,
  boxPath,
  boxHeroFive: boxFive.length,
  boxSkillN: box.skillIds.length,
  version: VT.version,
  want: WANT,
  counts: { total: VT.teams.length, A: A.length, B: B.length, C: C.length },
  rejectedByGate, rejectedByClash,
  orphanSkills: orphan,
  picked: picked.map((x) => ({
    id: x.r.id, name: x.r.name, cost: x.r.cost,
    winRate: x.winRate, finalRate: x.finalRate ?? null, confidence: x.r.confidence, docs: x.r.docs,
    slots: x.slots.map((s) => {
      const vt = vtTeamOf(x.r.id);
      const vtSlot = vt?.slots.find((z) => z.pos === s.pos && z.heroName === s.heroName);
      return {
        pos: s.pos, heroName: s.heroName, heroId: s.heroId,
        skills: s.skills,
        chain: x.r.slots.find((z) => z.pos === s.pos)?.chain.map((c) => ({ name: c.name, tier: c.tier })) ?? [],
        alternatives: x.r.slots.find((z) => z.pos === s.pos)?.alternatives ?? [],
        points: vtSlot?.points ?? null,
        treasure: vtSlot?.suggest?.treasure ?? null,
      };
    }),
  })),
  scoredAll: order.map((x) => ({
    id: x.r.id, name: x.r.name, cost: x.r.cost,
    winRate: x.winRate, confidence: x.r.confidence,
    slots: x.r.slots.map((s) => ({ pos: s.pos, heroName: s.heroName, heroId: s.heroId, skills: s.skills })),
  })),
  gradeB: B.map((r) => ({ id: r.id, name: r.name, cost: r.cost, confidence: r.confidence, missingCount: r.missingCount, missing: r.skillMissing,
    slots: r.slots.map((s) => ({ pos: s.pos, heroName: s.heroName, heroId: s.heroId, skills: s.skills, chain: s.chain.map((c) => c.name), alternatives: s.alternatives })) })),
  gradeC: C.map((r) => ({ id: r.id, name: r.name, missingHeroes: r.heroMissing, missingSkills: r.skillMissing })),
};
writeFileSync(outPath, JSON.stringify(out, null, 1), 'utf8');
console.log(`\n结果落盘：${outPath}`);
console.log(`有战法没队伍（box 战法不被 126 队任何一格引用）：${orphan.length ? orphan.join('、') : '无'}`);
