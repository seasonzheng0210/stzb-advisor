/**
 * **分层对手池评分**（体系工具共用）
 *
 * 为什么分层（实测依据，2026-10-31）：
 *   同一支菜刀，旧 8 支池 63.7% / 86 支池 69.5% / 343 支池 75.4%；法刀 40.9% / 59.7% / 37.7%。
 *   综合胜率完全是「池子里哪批队数量多」的函数 → 必须分层单独报，不能混一个数。
 *
 * **两层**（2026-11-01 用户改口径：「满红队降权为 B 方案，改成白板，并入 B 层」）：
 *   B 平均 = 318 支攻略队 + 17 支**白板**热预（0 红 45 级，保留宝物与兵种特性）
 *   C 基线 = 8 支原有固定集（历史可比）
 *   ⚠ 原来是三层（A 锚点 17 支满红，权重 0.5）。取消 A 层的理由：满红对手在本号
 *     （我方 41 个五星里 35 个白板）既打不到也不现实，权重占一半反而把结论拖死。
 *     现在 17 支热预保留「版本强势组合」的价值，但红度降到白板、并入 B 层同口径。
 *
 * 用法：
 *   const layers = buildLayers();
 *   const s1 = await scoreLayered(plan, { redness: 0 });        // 决赛：两层全跑
 *   const s0 = await scoreAvg(plan, { redness: 0 }, 3);         // 粗筛：只跑 B 层，3 场/队
 */
import { readFileSync } from 'node:fs';
import { loadBenchmark, presetToViewCfg, type PoolEntry } from '../../web/opponentPool';
import { generalsOf } from '../../web/teamConfig';
import { matchupPoolAsync } from '../../web/poolMatchup';
import { getHeroById, HEROES } from '../../web/heroes';
import { SKILL_REGISTRY } from '../../src/data/skills';
import type { General, TroopType, TreasureLoadout } from '../../src/engine/types';
import type { TeamPreset } from '../../web/presetStore';

/** 每层场次（我方视角/对手）。层越小场次越多，否则半宽大得没法比。 */
export const LAYER_RUNS = { avg: 10, base: 40 } as const;
/** 粗筛只用 B 层这么少场次（够排序，不够定值） */
export const SCREEN_RUNS = 3;

/**
 * 加权综合的权重 —— **政策口径，不是客观真理**。
 * 0.85 / 0.15 = 八成半看打 B 层（攻略队 + 白板热预），一成半延续旧基线。
 * 2026-11-01 取消 A 层后由 0.5/0.35/0.15 改成这个：原来「打满红」占一半权重，
 * 但本号 41 个五星里 35 个白板，满红对手既打不到也不现实，等于把结论拖死。
 */
export const WEIGHTS = { avg: 0.85, base: 0.15 } as const;

export type LayerKey = keyof typeof LAYER_RUNS;

export interface Layer {
  key: LayerKey;
  label: string;
  short: string;
  desc: string;
  entries: PoolEntry[];
  runs: number;
}

export interface Layers {
  avg: Layer;
  base: Layer;
  all: Layer[];
}

export interface LayeredScore {
  /** 各层胜率 0~1 */
  avg: number;
  base: number;
  /** 加权综合 */
  composite: number;
  /** 各层场次 */
  runs: Record<LayerKey, number>;
  /** B 层最差对手（最有信息量的那一行：谁把你打成 0%） */
  worstAvg: { note: string; winRate: number };
  /** 综合分的近似半宽（各层按权重平方和合成，仅用于并列判定） */
  compositeHalfWidth: number;
}

// ── 池子构建（只做一次）──
let cache: Layers | null = null;

export function buildLayers(): Layers {
  if (cache) return cache;

  const skillIdByName = new Map<string, string>();
  for (const s of Object.values(SKILL_REGISTRY) as unknown as Array<Record<string, unknown>>) {
    const id = String((s as { id?: string }).id ?? '');
    const n = String((s as { name?: string }).name ?? '');
    if (id && n) skillIdByName.set(n, id);
  }

  // A 锚点：满红热预
  const hot = JSON.parse(readFileSync('web/data/hot_presets.json', 'utf8')) as { entries: TeamPreset[] };
  const anchorEntries: PoolEntry[] = [];
  for (const p of hot.entries) {
    const cfg = presetToViewCfg(p);
    if (cfg) anchorEntries.push({ id: p.id, note: p.name, cfg, source: 'user' });
  }

  // B 平均：攻略队
  const ext = JSON.parse(readFileSync('web/data/opponent_pool_ext.json', 'utf8')) as {
    entries: Array<{ id: string; note: string; heroes: string[]; slots: string[][] }>;
  };
  const avgEntries: PoolEntry[] = [];
  for (const e of ext.entries) {
    const cfg = presetToViewCfg({
      id: e.id, no: 0, name: e.note, side: 'red',
      slots: e.heroes.map((hid, k) => ({
        heroId: hid,
        extraSkillIds: (e.slots[k] ?? []).map((n) => skillIdByName.get(n) ?? '').filter(Boolean),
        freePoints: { attack: 0, defense: 0, strategy: 0, speed: 0 },
        redness: 0, level: 45, treasure: null,
      })),
      createdAt: 0, updatedAt: 0,
    } as unknown as TeamPreset);
    if (cfg) avgEntries.push({ id: e.id, note: e.note, cfg, source: 'user' });
  }

  const baseEntries = loadBenchmark();

  // ⚠ 2026-11-01：热预**并入 B 层**（用户口径：满红降权为 B、改白板）
  //    热预文件里的 redness 已改成 0、level 改成 45；宝物与兵种特性保留。
  //    用 id 去重，避免攻略队里已有同一支时重复计数。
  const seenIds = new Set(avgEntries.map((e) => e.id));
  const mergedAvg: PoolEntry[] = [...avgEntries];
  for (const e of anchorEntries) if (!seenIds.has(e.id)) mergedAvg.push(e);

  const avg: Layer = {
    key: 'avg',
    label: `B 平均(攻略${avgEntries.length}+热预${anchorEntries.length})`,
    short: 'B平均',
    desc: '攻略队 + 白板热预，统一 0 红 45 级（热预保留宝物与兵种特性）',
    entries: mergedAvg,
    runs: LAYER_RUNS.avg,
  };
  const base: Layer = {
    key: 'base', label: 'C 基线(旧8)', short: 'C基线', desc: '原固定集 8 支',
    entries: baseEntries, runs: LAYER_RUNS.base,
  };
  cache = { avg, base, all: [avg, base] };
  return cache;
}

// ── plan → General[] ──
export type PlanLike = {
  slots: Array<{ position?: string; heroId: string; level?: number; skillIds: string[] }>;
};

export interface MineOpts {
  /** 我方红度 0~5（全局缺省；给了 rednessOf 时以 rednessOf 为准） */
  redness?: number;
  /** **按武将给红度**（来自截图 `web/data/my_redness.json`；查不到的将回落到 redness ?? 0） */
  rednessOf?: Map<string, number>;
  /** 我方等级（缺省 45，与对手 40~45 对齐） */
  level?: number;
  /** **按武将给宝物**（`scripts/lib/treasuresOfMine.ts` 的 assignTreasures 产出） */
  treasureOf?: Map<string, TreasureLoadout>;
}

/**
 * 读截图提出来**我方逐将红度** → Map<heroId, redness>
 *
 * 数据来源 `web/data/my_redness.json`（由 `_extract_redness.py` 从总览武将卡星区提取：
 * 卡顶 5 颗星，白板全金；每进阶一次一颗变红，红度 = 红星数）。
 * ⚠ 不要再用「统一 0/3/5 红」手动分层——实测本号 41 个五星里只有 6 个有红度。
 */
export function loadMyRedness(path = 'web/data/my_redness.json'): Map<string, number> {
  const out = new Map<string, number>();
  let raw: { byName?: Record<string, number> };
  try {
    raw = JSON.parse(readFileSync(path, 'utf8')) as { byName?: Record<string, number> };
  } catch {
    return out;
  }
  for (const [name, red] of Object.entries(raw.byName ?? {})) {
    // 只把红度挂到**五星**同名卡上（HEROES 已是五星且已上线；同名多版本全部挂，截图分不出）
    for (const h of HEROES) if (h.name === name) out.set(h.id, red);
  }
  return out;
}

const POS = ['大营', '中军', '前锋'] as const;

export function planToGenerals(plan: PlanLike, opts: MineOpts = {}): General[] {
  const level = opts.level ?? 45;
  const cfg = {
    slots: plan.slots.map((s, i) => ({
      heroId: s.heroId,
      level: s.level ?? level,
      redness: opts.rednessOf?.get(s.heroId) ?? opts.redness ?? 0,
      addAttack: 0,
      addStrategy: 0,
      troopType: (getHeroById(s.heroId)?.troopType ?? 'infantry') as TroopType,
      skillIds: [...s.skillIds],
      treasure: opts.treasureOf?.get(s.heroId) ?? null,
    })),
    morale: 120,
    enemy: { defense: 150, strategy: 100, troopType: 'infantry' as TroopType },
    rounds: 8,
    manual: { boostCaused: 0, boostTaken: 0, reduce: 0 },
  };
  void POS;
  return generalsOf(cfg as never, 120);
}

async function runLayer(plan: PlanLike, opts: MineOpts, layer: Layer, runs: number) {
  const mine = planToGenerals(plan, opts);
  return matchupPoolAsync(mine, { version: layer.key, entries: layer.entries, disabled: [] }, { runsPerOpponent: runs });
}

/** 决赛：两层全跑 */
export async function scoreLayered(plan: PlanLike, opts: MineOpts = {}): Promise<LayeredScore> {
  const L = buildLayers();
  const rB = await runLayer(plan, opts, L.avg, L.avg.runs);
  const rC = await runLayer(plan, opts, L.base, L.base.runs);
  const composite = rB.winRate * WEIGHTS.avg + rC.winRate * WEIGHTS.base;
  // 半宽按权重平方和合成（独立样本近似）
  const hw = Math.sqrt((rB.halfWidth * WEIGHTS.avg) ** 2 + (rC.halfWidth * WEIGHTS.base) ** 2);
  return {
    avg: rB.winRate,
    base: rC.winRate,
    composite,
    runs: { avg: rB.runs, base: rC.runs },
    worstAvg: { note: rB.worst.note, winRate: rB.worst.winRate },
    compositeHalfWidth: hw,
  };
}

/** 粗筛：只跑 B 层（场次可压得很低），返回胜率 */
export async function scoreAvg(plan: PlanLike, opts: MineOpts = {}, runs = SCREEN_RUNS): Promise<number> {
  const L = buildLayers();
  const r = await runLayer(plan, opts, L.avg, runs);
  return r.winRate;
}

/** 一行式摘要，便于工具打印 */
export function fmtLayered(s: LayeredScore | null | undefined): string {
  if (!s) return '—';
  const p = (v: number) => (v * 100).toFixed(1).padStart(5) + '%';
  return `B ${p(s.avg)}　C ${p(s.base)}　综合 ${p(s.composite)} ±${(s.compositeHalfWidth * 100).toFixed(1)}`;
}
