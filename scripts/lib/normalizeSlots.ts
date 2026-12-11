/**
 * 语料槽位归一化（单一实现）
 * ---------------------------------------------------------------------------
 * 为什么放在构建管线里而不是事后修：2026-12-06 教训——把非法二级兵种清在产物层
 * （verified_teams.json），另一个进程重跑 build_verified_teams_step2 就全恢复了。
 * 该约束必须在**写盘前**生效。
 *
 * 两条规则：
 *   ① suggest.secondaryTroop.value 必须是该 heroId 的合法二级兵种（HERO_SECONDARY_TROOPS），
 *      否则清空并写 `clearedRaw`（原文仍可展示，但不能当配置用）
 *   ② 槽位 faction/troop 是 heroId 的回显，与卡库不一致时按卡库同步，原值留 `factionRaw/troopRaw`
 */
import { readFileSync } from 'node:fs';

import { HERO_SECONDARY_TROOPS } from '../../src/data/secondaryTroops';

/** 直接读 web/data/heroes.json（不依赖 MySQL；HERO_RECORDS 需 initHeroDB 才填，脚本里通常为空） */
interface LibCard {
  id: string;
  faction: string;
  troopType: string;
}
const LIB: Record<string, LibCard> = Object.fromEntries(
  (JSON.parse(readFileSync(new URL('../../web/data/heroes.json', import.meta.url), 'utf8')) as LibCard[]).map((c) => [
    String(c.id),
    c,
  ]),
);

const TROOP_CN: Record<string, string> = { cavalry: '骑', infantry: '步', archer: '弓', spearman: '枪' };

export interface SlotNormalizeStat {
  clearedSecondaryTroop: number;
  syncedFaction: number;
  syncedTroop: number;
  log: string[];
}

interface AnySlot {
  heroIds?: string[];
  heroName?: string;
  faction?: string;
  troop?: string;
  factionRaw?: string;
  troopRaw?: string;
  suggest?: {
    secondaryTroop?: { value?: string; source?: string; clearedRaw?: string };
  };
}

interface AnyTeam {
  id: string;
  slots?: AnySlot[];
}

export function normalizeSlots(doc: { teams: AnyTeam[] }): SlotNormalizeStat {
  const stat: SlotNormalizeStat = { clearedSecondaryTroop: 0, syncedFaction: 0, syncedTroop: 0, log: [] };
  for (const t of doc.teams ?? []) {
    for (const s of t.slots ?? []) {
      const hid = String((s.heroIds ?? [])[0] ?? '');
      const card = LIB[hid];
      if (!card) continue;
      // ① 二级兵种合法表
      const st = s.suggest?.secondaryTroop;
      if (st?.value) {
        const legal = HERO_SECONDARY_TROOPS[hid];
        if (!legal || !legal.includes(st.value as never)) {
          st.clearedRaw = st.value;
          stat.log.push(`${t.id} ${s.heroName ?? ''}(${hid}) 二级兵种「${st.value}」不在合法表 ${legal ? legal.join('/') : '无条目'} → 清空`);
          st.value = '';
          st.source = `已清除（原值「${st.clearedRaw}」不在该版本合法二级兵种表内）`;
          stat.clearedSecondaryTroop++;
        }
      }
      // ② 阵营/兵种回显
      if (s.faction && s.faction !== card.faction) {
        s.factionRaw = s.faction;
        s.faction = card.faction;
        stat.syncedFaction++;
      }
      const cn = TROOP_CN[card.troopType];
      if (s.troop && cn && s.troop !== cn) {
        s.troopRaw = s.troop;
        s.troop = cn;
        stat.syncedTroop++;
      }
    }
  }
  return stat;
}
