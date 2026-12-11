#!/usr/bin/env python
"""配将回答合规自检 —— 把 SKILL.md「配将回答标配」从文字要求变成可执行的闸。

用法：
    python check_answer.py answer.md          # 检一个文件
    python check_answer.py -                  # 读 stdin
    cat answer.md | python check_answer.py -

判据（与 SKILL.md「配将回答标配」一致）：
  ① 每队报了体系名
  ② 每个武将格 5 项齐：战法 / 加点 / 兵种 / 宝物 / 陈寿
  ③ 缺项必须明写「原文未给」，不许留空、不许用裸「—」糊弄
  ④ 标了证据等级（A 原文 / B 整理卡 / 旁证 / 缺）
  ⑤ 没有把 plan.py 日志原样贴给用户
  ⑥ 若出现粗筛分数，必须带体系身份标签或「不能代表体系强度」的说明

退出码：0 = 通过；1 = 有 ERROR；2 = 参数/文件错误。
零依赖，纯 stdlib。
"""
from __future__ import annotations

import argparse
import re
import sys
from pathlib import Path

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8")

REQUIRED = ["战法", "加点", "兵种", "宝物", "陈寿"]
POSITIONS = ("大营", "中军", "前锋")
IDENTITY_LABELS = ("真体系", "语料下替", "兜底变种", "借壳")
LOG_MARKS = ("[summary]", "[标配提醒]", "[部分完成]", "═══ 配出", "体系贴合度")
MISSING_OK = ("原文未给", "未给", "—（原文未给）")


def cells(row: str) -> list[str]:
    return [c.strip() for c in row.strip().strip("|").split("|")]


def is_separator(row: str) -> bool:
    return bool(re.fullmatch(r"[\s|:-]+", row))


def parse_tables(text: str) -> list[list[str]]:
    out: list[list[str]] = []
    cur: list[str] = []
    for line in text.splitlines():
        if line.strip().startswith("|"):
            cur.append(line.strip())
        else:
            if len(cur) >= 3:
                out.append(cur)
            cur = []
    if len(cur) >= 3:
        out.append(cur)
    return out


def find_col(header: list[str], key: str) -> int:
    for i, c in enumerate(header):
        if key in c:
            return i
    return -1


def main() -> int:
    ap = argparse.ArgumentParser(description="配将回答标配自检")
    ap.add_argument("path", help="markdown 文件路径，或 - 读 stdin")
    ap.add_argument("--quiet", action="store_true", help="只打结论，不打逐项")
    args = ap.parse_args()

    if args.path == "-":
        text = sys.stdin.read()
    else:
        p = Path(args.path)
        if not p.is_file():
            print(f"[ERROR] 文件不存在：{p}")
            return 2
        text = p.read_text(encoding="utf-8")

    errors: list[str] = []
    warns: list[str] = []
    infos: list[str] = []

    # ① 体系名
    has_team = bool(re.search(r"第\s*\d+\s*队|##\s*第|【(真体系|语料下替|兜底变种|借壳)】", text))
    if not has_team:
        errors.append("没看到「第 N 队」或体系身份标签 —— 每队必须报体系名")

    # ②~④ 表格逐格检查
    tables = parse_tables(text)
    team_tables = 0
    slot_rows = 0
    for rows in tables:
        header = cells(rows[0])
        hit = [k for k in REQUIRED if find_col(header, k) >= 0]
        if not hit:
            continue
        # 只把「战法」列 + 位置列的表当配将表（引擎口径表等忽略）
        body = [r for r in rows[1:] if not is_separator(r)]
        if not any(any(pos in r for pos in POSITIONS) for r in body):
            continue
        team_tables += 1
        missing_cols = [k for k in REQUIRED if find_col(header, k) < 0]
        if missing_cols:
            errors.append(f"表格缺列：{'、'.join(missing_cols)}（只给战法＝不合格）｜表头 {' / '.join(header)}")
        ev_col = find_col(header, "证据")
        if ev_col < 0:
            warns.append("表格没有「证据」列 —— 需标 A原文 / B整理卡 / 旁证 / 缺")

        for row in body:
            cs = cells(row)
            if not any(pos in row for pos in POSITIONS):
                continue
            slot_rows += 1
            label = cs[0] if cs else "?"
            for key in REQUIRED:
                ci = find_col(header, key)
                if ci < 0 or ci >= len(cs):
                    continue
                val = cs[ci]
                if not val:
                    errors.append(f"{label} 的「{key}」为空 —— 缺项要写「—（原文未给）」")
                elif ("—" in val or "－" in val) and not any(ok in val for ok in MISSING_OK):
                    errors.append(f"{label} 的「{key}」用了裸破折号：{val} —— 必须写「—（原文未给）」")
            if 0 <= ev_col < len(cs) and not cs[ev_col]:
                warns.append(f"{label} 没标证据等级")

    if team_tables == 0:
        errors.append("没找到配将表格（含 大营/中军/前锋 + 战法 列）—— 无法核验五项标配")
    elif slot_rows and slot_rows % 3 != 0:
        warns.append(f"武将格数 {slot_rows} 不是 3 的倍数，检查是否漏格")
    else:
        infos.append(f"配将表 {team_tables} 张、武将格 {slot_rows} 个")

    # ⑤ 原样贴日志
    pasted = [m for m in LOG_MARKS if m in text]
    if pasted:
        errors.append(f"出现配将器日志痕迹：{'、'.join(pasted)} —— 别把 plan.py 日志原样贴给用户")

    # ⑥ 粗筛分数 + 身份
    has_score = bool(re.search(r"粗筛\s*\d|胜率\s*\d|\d+\.\d+%", text))
    has_identity = any(l in text for l in IDENTITY_LABELS)
    has_disclaimer = "不能代表" in text or "不是真" in text or "不是攻略里的正统" in text
    if has_score and not (has_identity or has_disclaimer):
        warns.append("出现分数但没有体系身份标签 / 「不能代表体系强度」说明 —— 变种分数不可当体系强度证据")

    if not args.quiet:
        for i in infos:
            print(f"  [info] {i}")
        for w in warns:
            print(f"  [warn] {w}")
        for e in errors:
            print(f"  [ERROR] {e}")

    if errors:
        print(f"\n✗ 不合格：{len(errors)} 个 ERROR、{len(warns)} 个 warn。按 SKILL.md「配将回答标配」补齐后再交付。")
        return 1
    print(f"\n✅ 通过：五项标配齐全{'' if not warns else f'（{len(warns)} 条 warn 需人工确认）'}。")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
