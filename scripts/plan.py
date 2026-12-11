#!/usr/bin/env python
"""
⚠️ 本脚本对应 v1「体系驱动」入口（2026-11 口径），当前主流程已改为
   `corpus_plan.mts`（v2 语料直配，2026-12-04 口径）。
   保留此文件仅作演进记录与选号/流式转发逻辑参考；新场景请直接用 corpus_plan.mts。

体系配将（五队全局分配）—— 确定性 Agent，不是 LLM 出方案。

和同目录 `advisor.py` 的分工：
  · advisor.py   = 引擎 HTTP 服务 + 25 个工具，适合「这队打多少 / 换一本战法差多少」这类单点问题
  · **plan.py**  = 直接跑 `stzb-battle-sim/scripts/plan_agent.mts`，
                   一次把「这号该配哪几队、用什么体系、怎么分将分战法」全配完

为什么必须有这一层（别让 SKILL.md 直接写 npm run）：
  1. **node 必须用系统的**。用户机上 ComfyUI 常驻吃 21GB，WorkBuddy 内嵌 node 跑 tsx 会
     Segfault(exit 139)。这里固定挑 `C:\\Program Files\\nodejs\\node.exe`，挑不到才回退。
  2. **box 路径是人手给的**（「缨宁号」「赢麻了号」），要能按号名/目录名模糊找。
  3. **一次 1~12 分钟**，要流式转发进度，否则调用方以为卡死。

⚠️ 输出边界：本脚本只给「阵容 / 6 本战法 / 贴合度 / 粗筛」，**不给加点、兵种特性、宝物、陈寿**。
   这四项是 SKILL.md「配将回答标配」的硬要求，必须从攻略原文或 lineup 卡补齐后再交付，
   别把这里的日志原样贴给用户（2026-11-14 用户点名批评过）。
⚠️ 体系身份：摘要每行带【真体系 / 语料下替 / 兜底变种 / 借壳】+ 一行身份明细。
   【兜底变种】【借壳】不是攻略正统，其粗筛分**不能代表该体系强度**
   （2026-11-14 用户「这队只是魏智变种 都不算真的魏智」）；未登记语料下替链的体系不判定。
   照标签说话，别把变种当成该体系的强度证据。
⚠️ 退出码：配将器「没配满目标队数」返回 2（结果有效，非崩溃），本脚本按「部分完成」处理，
   照常打摘要与标配提醒；按号名选 box 时自动跳过「（假设补一本…）」这类推演副档。

用法：
    python plan.py --list                      # 看有哪些 box 可选
    python plan.py --box 缨宁 --teams 3         # 配三队
    python plan.py --box 赢麻了 --teams 5 --min-fit 5
    python plan.py --box 缨宁 --teams 3 --force "中军:曹植"   # 强制某位置用某将（A/B）
    python plan.py --box 缨宁 --teams 3 --pin "流氓变种:吕布"  # 锁将，别队不许用
"""
from __future__ import annotations

import argparse
import json
import os
import shutil
import subprocess
import sys
from pathlib import Path

try:
    sys.stdout.reconfigure(encoding="utf-8", newline="\n")
    sys.stderr.reconfigure(encoding="utf-8", newline="\n")
except Exception:
    pass

HOME = Path.home()
# 仓库位置：可用 STZB_SIM_REPO 覆盖（换机器/换目录时不用改脚本）
REPO = Path(os.environ.get("STZB_SIM_REPO") or (HOME / "WorkBuddy" / "2026-07-30-20-07-34" / "stzb-battle-sim"))
DESKTOP = HOME / "Desktop"
SUMMARY = REPO / "scripts" / "_out_agent" / "summary.json"


def node_bin() -> str:
    """优先系统 Node —— WorkBuddy 内嵌 node 在本机跑 tsx 会段错误。"""
    for cand in (
        os.environ.get("STZB_NODE"),
        r"C:\Program Files\nodejs\node.exe",
        shutil.which("node"),
    ):
        if cand and Path(cand).exists():
            return cand
    raise SystemExit("找不到 node.exe：设置 STZB_NODE 指向系统 Node")


def scan_boxes() -> list[dict]:
    """桌面上的 `_box*.json`（跳过 .bak）：桌面一层、号目录一层、归档目录再一层。

    ⚠️ 号档常被整理进 `Desktop/_旧号档_YYYYMMDD/浮生丨赢麻了/_box3.json` 这种**两级**目录，
       旧版只扫到桌面的一层子目录会一个都找不到，导致 `--list` 明明有号却报「没找到」。
    """
    out: list[dict] = []
    if not DESKTOP.exists():
        return out
    roots = [DESKTOP]
    for p in DESKTOP.iterdir():
        if not p.is_dir():
            continue
        roots.append(p)
        try:
            roots.extend(q for q in p.iterdir() if q.is_dir())
        except OSError:
            continue
    for d in roots:
        try:
            names = list(d.iterdir())
        except OSError:
            continue
        for f in names:
            if not f.is_file() or not f.name.lower().startswith("_box") or f.suffix.lower() != ".json":
                continue
            if ".bak" in f.name.lower():
                continue
            try:
                j = json.loads(f.read_text(encoding="utf-8"))
            except Exception:
                continue
            if not isinstance(j.get("heroIds"), list) or not j.get("heroIds"):
                continue
            out.append(
                {
                    "name": str(j.get("profileName") or f.stem),
                    "dir": d.name,
                    "path": str(f),
                    "heroes": len(j.get("heroIds") or []),
                    "skills": len(j.get("skillIds") or []),
                    "mtime": f.stat().st_mtime,
                }
            )
    # 同一个号只留最新的那个（按体系拆的小 box 会淹掉主 box）
    best: dict[str, dict] = {}
    for b in out:
        cur = best.get(b["name"])
        if cur is None or b["mtime"] > cur["mtime"]:
            best[b["name"]] = b
    return sorted(best.values(), key=lambda x: -x["mtime"])


def pick_box(want: str, boxes: list[dict]) -> Path:
    if not want:
        # 没指定就用最新的主 box，并把候选打出来（别静默选一个用户不知道的）
        if not boxes:
            raise SystemExit("桌面上没找到 _box*.json")
        print("[box] 未指定，用最新的：" + boxes[0]["name"] + "　（--list 看全部）\n")
        return Path(boxes[0]["path"])

    p = Path(want)
    if p.exists() and p.suffix.lower() == ".json":
        return p
    w = want.strip()
    hits = [b for b in boxes if w in b["name"] or w in b["dir"] or b["name"] in w]
    if len(hits) == 1:
        return Path(hits[0]["path"])
    if not hits:
        raise SystemExit(f"没找到 box「{want}」。可选：\n" + "\n".join(f"  · {b['name']}（{b['heroes']} 将）" for b in boxes))
    # ⚠️ 号目录里常有「浮生丨赢麻了（假设补一本知己知彼）」这类推演副档，
    #    按号名选主档时它们会一起命中 → 旧版直接报歧义退出 1，配将根本没启动。
    #    名字带括号/假设/变体的一律视为副档；主档里取 mtime 最新的（hits 已降序）。
    variant_kw = ("（", "(", "假设", "变体", "补一本", "推演")
    primary = [b for b in hits if not any(k in b["name"] for k in variant_kw)]
    if primary:
        b = primary[0]
        print(f"[box] 「{want}」命中 {len(hits)} 个，跳过副档，用主档：{b['name']}　{b['path']}\n", flush=True)
        return Path(b["path"])
    raise SystemExit("命中多个 box 且都是副档，请给绝对路径：\n" + "\n".join(f"  · {b['name']}  {b['path']}" for b in hits))


def main() -> int:
    ap = argparse.ArgumentParser(add_help=True)
    ap.add_argument("--box", default="", help="号名（如 缨宁 / 赢麻了）或 box.json 的绝对路径")
    ap.add_argument("--teams", type=int, default=0, help="配几队（1~5，默认 5）")
    ap.add_argument("--maxc", type=float, default=0, help="统率上限，默认 10")
    ap.add_argument("--min-fit", dest="min_fit", type=float, default=None, help="贴合度下限（默认关；5 = 只要真体系）")
    ap.add_argument("--min-screen", dest="min_screen", type=float, default=None, help="质量闸，默认 0.3")
    ap.add_argument("--only", default="", help="只考虑这些体系，逗号分隔")
    ap.add_argument("--pin", default="", help='锁定某将给某体系：\"流氓变种:吕布\"')
    ap.add_argument("--force", default="", help='plan_system 用：强制某位置用某将 \"中军:曹植\"（本脚本转调 plan_system）')
    ap.add_argument("--list", action="store_true", help="列出可选 box")
    args = ap.parse_args()

    if not REPO.exists():
        raise SystemExit(f"仓库不存在：{REPO}（用 STZB_SIM_REPO 指过去）")
    boxes = scan_boxes()

    if args.list:
        if not boxes:
            print("桌面上没找到 _box*.json")
            return 0
        for b in boxes:
            print(f"  {b['name']}　{b['heroes']} 将 / {b['skills']} 战法　· {b['dir']}")
        return 0

    box = pick_box(args.box, boxes)

    if args.force:
        # --force 是 plan_system 的开关，不是 plan_agent 的：直接转调单体系工具
        if not args.only:
            raise SystemExit("--force 必须配合 --only 指定一个体系，例如 --only 魏智 --force \"中军:曹植\"")
        cmd = [node_bin(), "node_modules/tsx/dist/cli.mjs", "scripts/plan_system.mts", str(box),
               f"--system={args.only.split(',')[0].strip()}", "--top=1", f"--force={args.force}"]
    else:
        cmd = [node_bin(), "node_modules/tsx/dist/cli.mjs", "scripts/plan_agent.mts", str(box)]
        if args.teams:
            cmd.append(f"--teams={args.teams}")
        if args.maxc:
            cmd.append(f"--maxc={args.maxc}")
        if args.min_fit is not None:
            cmd.append(f"--min-fit={args.min_fit}")
        if args.min_screen is not None:
            cmd.append(f"--min-screen={args.min_screen}")
        if args.only:
            cmd.append(f"--only={args.only}")
        if args.pin:
            cmd.append(f"--pin={args.pin}")

    env = dict(os.environ, PYTHONUTF8="1")
    print(f"[run] {box}")
    print(f"[cmd] {' '.join(cmd[1:])}\n", flush=True)

    # 流式转发：一次 1~12 分钟，不转发调用方会以为卡死
    proc = subprocess.Popen(
        cmd, cwd=str(REPO), env=env,
        stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
        text=True, encoding="utf-8", errors="replace", bufsize=1,
    )
    assert proc.stdout is not None
    for line in proc.stdout:
        sys.stdout.write(line)
    code = proc.wait()

    # plan_agent.mts:1164 `if (teams.length < WANT) process.exitCode = 2`
    # → 退出码 2 = 没配满目标队数，队伍/资源核对全部有效，不是崩溃。
    #   旧版把 2 当失败提前 return，导致 [标配提醒] 被吞掉（1 队冒烟没暴露）。
    PARTIAL = 2
    if code != 0 and code != PARTIAL:
        print(f"\n[失败] 退出码 {code}")
        return code

    # 摘要：把 summary.json 压成几行，避免调用方再去读文件
    if SUMMARY.exists() and not args.force:
        try:
            s = json.loads(SUMMARY.read_text(encoding="utf-8"))
        except Exception:
            s = {}  # 摘要读不出来也要继续打标配提醒，别提前 return
        teams = s.get("teams") or []
        print(f"\n[summary] 配出 {len(teams)}/{s.get('want')} 队　武将重复 {len(s.get('duplicateHeroes') or [])}　战法重复 {len(s.get('duplicateSkills') or [])}")
        for i, t in enumerate(teams, 1):
            sc = f"{t['screen']*100:.1f}%" if t.get("screen") is not None else "—"
            ident = t.get("identity") or {}
            badge = f"【{ident['label']}】" if ident.get("label") else ""
            print(f"  {i}. {t['key']}{badge}　{t['cost']:.1f}C　贴合度 {t['fit']:.2f}　粗筛 {sc}　" + " / ".join(t["heroNames"]))
            if ident.get("detail"):
                print(f"     体系身份：{ident['detail']}")
            if ident.get("label") in ("兜底变种", "借壳"):
                print(f"     ⚠ 不是正统 {t['key']}，粗筛分不能代表该体系强度")
            if t["fit"] < 5:
                print("     ⚠ 贴合度偏低：这号凑不出该体系原配，是硬拼的壳子")
        for a in s.get("attempts") or []:
            if not a.get("ok"):
                print(f"  ✗ 放弃 {a['key']}：{a.get('reason', '')}")
    if code == PARTIAL:
        print("\n[部分完成] 配将器退出码 2 = 未配满目标队数（不是崩溃）；上面的队伍、资源核对、摘要均有效。")
    print("\n[标配提醒] 每将第二行（└ 加点·兵种·宝物·陈寿）由 web/data/hero_advice.json 自动带出。")
    print("            仍显示「—（原文未给）」的项，才是要你去原文补齐的；补齐并按 SKILL.md 标 A/B/旁证/缺 后才能交付。")
    print("            重抽命令：npm run kb:advice（语料或宝物/特性表更新后必跑）")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
