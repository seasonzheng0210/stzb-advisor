#!/usr/bin/env python
"""stzb-advisor 的入口脚本：保证引擎在跑，然后把问题交给 agent-py。

为什么要这一层（而不是让 SKILL.md 直接写 `python run_agent.py`）：
1. **引擎不一定在跑**。TS 引擎是独立进程，用户不会每次手动起 → 要么自动拉起，要么这个 skill 三天两头报错。
2. **Windows 编码**。不开 PYTHONUTF8 时中文会以 cp936 字节进管道，输出整片乱码。
3. **路径**固定，SKILL.md 里就不用写一长串绝对路径。

用法：
    python advisor.py check                  # 体检（引擎/卡库/长文/白名单/key）
    python advisor.py ask "流氓队八回合总伤"   # 提问（缺省会先拉起引擎）
    python advisor.py engine                 # 只确保引擎在跑
"""
from __future__ import annotations

import argparse
import json
import os
import shutil
import subprocess
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

try:
    sys.stdout.reconfigure(encoding="utf-8", newline="\n")
    sys.stderr.reconfigure(encoding="utf-8", newline="\n")
except Exception:
    pass

HOME = Path.home()
# 仓库位置：允许用环境变量覆盖（换机器/换目录时不用改脚本）
REPO = Path(
    os.environ.get("STZB_AGENT_REPO")
    or (HOME / "WorkBuddy" / "2026-07-30-20-07-34" / "stzb-agent")
)
AGENT_PY = REPO / "agent-py"
ENGINE_TS = REPO / "engine-ts"
PORT = int(os.environ.get("STZB_ENGINE_PORT") or 8787)
HEALTH = f"http://127.0.0.1:{PORT}/engine/health"


# ───────────────────── 解释器自愈 ─────────────────────
# 为什么需要：本机 PATH 上的 `python` 是 3.14.3 **裸环境**（没有 langchain），
# 而 agent-py 的依赖装在 `envs/xhs-rag`。SKILL.md 里写 `python advisor.py` 时
# 用户拿到的就是那个裸 python → ModuleNotFoundError。
# 与其让文档教人记一长串 venv 路径（换机器就废），不如脚本自己换过去。
#
# 两个踩过的坑：
#   ① 只探 `import langchain` 太松 —— 本机 `envs/dl` 有 langchain 但**没有
#      langchain-deepseek / rank-bm25**，换过去照样炸。必须探**全套**。
#   ② 别用 `os.execve` 换解释器：Windows 上实测**段错误**（exit 139）。
#      用 subprocess 起子进程再把退出码带回来，稳。
REQUIRED = ("langchain", "langchain_deepseek", "httpx", "jieba", "rank_bm25")


def _deps_ok(python: str) -> bool:
    code = "import " + ", ".join(REQUIRED)
    try:
        return subprocess.run([python, "-c", code], capture_output=True, timeout=90).returncode == 0
    except (OSError, subprocess.SubprocessError):
        return False


def _candidates() -> list[str]:
    out: list[str] = []
    env = os.environ.get("STZB_AGENT_PYTHON")
    if env:
        out.append(env)
    base = HOME / ".workbuddy" / "binaries" / "python" / "envs"
    if base.is_dir():
        # xhs-rag 排前面：那是本项目实际用的环境
        dirs = sorted(base.iterdir(), key=lambda d: (d.name != "xhs-rag", d.name))
        for d in dirs:
            for rel in ("Scripts/python.exe", "bin/python"):
                p = d / rel
                if p.exists():
                    out.append(str(p))
    return out


def _ensure_interpreter() -> int | None:
    """None = 当前解释器可用，继续跑；int = 已换解释器跑完/失败，直接用这个退出码。"""
    if _deps_ok(sys.executable):
        return None
    if os.environ.get("STZB_REEXEC") == "1":
        print("当前解释器仍然缺依赖（STZB_REEXEC=1，不再尝试切换）", file=sys.stderr)
        return 3
    for cand in _candidates():
        try:
            if Path(cand).resolve() == Path(sys.executable).resolve():
                continue
        except OSError:
            continue
        if not _deps_ok(cand):
            continue
        print(f"[env] 换用 {cand}（当前解释器缺依赖）", file=sys.stderr)
        env = _json_env()
        env["STZB_REEXEC"] = "1"
        sys.stdout.flush()
        sys.stderr.flush()
        return subprocess.run(
            [cand, str(Path(__file__).resolve()), *sys.argv[1:]], env=env
        ).returncode
    print(
        "找不到装了全套依赖的 Python。请先安装：\n"
        "  pip install langchain langchain-deepseek httpx jieba rank-bm25\n"
        "或用 STZB_AGENT_PYTHON 指定解释器路径。",
        file=sys.stderr,
    )
    return 3


def _json_env() -> dict:
    """统一 UTF-8 环境（这三条是 Windows 上中文不乱码的全部条件）。"""
    env = dict(os.environ)
    env["PYTHONUTF8"] = "1"
    env["PYTHONIOENCODING"] = "utf-8"
    return env


def health(timeout: float = 2.0) -> dict | None:
    try:
        with urllib.request.urlopen(HEALTH, timeout=timeout) as r:
            return json.loads(r.read().decode("utf-8"))
    except (urllib.error.URLError, OSError, json.JSONDecodeError):
        return None


def engine_cmd() -> list[str] | None:
    """优先用项目内的 tsx（不依赖 PATH 与全局 npx）。"""
    for name in ("tsx.cmd", "tsx"):
        p = ENGINE_TS / "node_modules" / ".bin" / name
        if p.exists():
            return [str(p), "src/server.ts"]
    npx = shutil.which("npx") or shutil.which("npx.cmd")
    if npx:
        return [npx, "tsx", "src/server.ts"]
    return None


def ensure_engine(wait: float = 90.0, quiet: bool = False) -> bool:
    h = health()
    if h:
        if not quiet:
            print(f"[engine] 已在运行 pid={h.get('pid')} tools={h.get('toolCount')}", file=sys.stderr)
        return True
    cmd = engine_cmd()
    if cmd is None:
        print("[engine] 找不到 tsx（先在 engine-ts 里 npm install）", file=sys.stderr)
        return False
    if not quiet:
        print("[engine] 未运行，正在后台启动…", file=sys.stderr)
    # DETACHED：让引擎活过本次调用。skill 是长期用的，不能每次问完就把引擎带走。
    flags = 0x00000008 if os.name == "nt" else 0  # DETACHED_PROCESS
    log = ENGINE_TS / "engine.log"
    with open(log, "ab") as fh:
        subprocess.Popen(
            cmd,
            cwd=str(ENGINE_TS),
            env=_json_env(),
            stdout=fh,
            stderr=fh,
            stdin=subprocess.DEVNULL,
            creationflags=flags,
            start_new_session=(os.name != "nt"),
        )
    t0 = time.time()
    while time.time() - t0 < wait:
        if health():
            if not quiet:
                print(f"[engine] 起来了（{time.time() - t0:.1f}s）", file=sys.stderr)
            return True
        time.sleep(1.0)
    print(f"[engine] 启动超时，看日志：{log}", file=sys.stderr)
    return False


def run_agent(args: list[str]) -> int:
    script = AGENT_PY / "run_agent.py"
    if not script.exists():
        print(f"找不到 {script}（用 STZB_AGENT_REPO 指定仓库位置）", file=sys.stderr)
        return 2
    proc = subprocess.run(
        [sys.executable, str(script), *args],
        cwd=str(AGENT_PY),
        env=_json_env(),
    )
    return proc.returncode


def main() -> int:
    rc = _ensure_interpreter()
    if rc is not None:  # 已经在正确的解释器里跑完了（或找不到）
        return rc
    ap = argparse.ArgumentParser(description="率土配将 Agent 入口")
    sub = ap.add_subparsers(dest="cmd", required=True)
    sub.add_parser("check")
    sub.add_parser("engine")
    q = sub.add_parser("ask")
    q.add_argument("query")
    q.add_argument("--box", default="", help="你的武将池摘要")
    q.add_argument("--no-warm", action="store_true")
    a = ap.parse_args()

    if a.cmd == "engine":
        return 0 if ensure_engine() else 1
    if a.cmd == "check":
        ensure_engine(quiet=True)
        return run_agent(["--check"])
    if a.cmd == "ask":
        if not ensure_engine():
            return 1
        extra = ["--no-warm"] if getattr(a, "no_warm", False) else []
        if getattr(a, "box", ""):
            extra += ["--box", a.box]
        return run_agent([a.query, *extra])
    return 2


if __name__ == "__main__":
    raise SystemExit(main())
