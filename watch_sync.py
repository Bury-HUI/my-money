# -*- coding: utf-8 -*-
"""常驻监视《余额.xlsx》：一保存就双向对账 + 导出 data.json。

与服务器的分工：
- 本地负责：检测 xlsx 变化 → 与服务器账本双向合并 → 导出 data.json（不推 GitHub）
- 服务器负责：手机录入、独占推送 GitHub Pages
- 每 30 秒主动对账一次，兜住手机录入回流和 mtime 漏检

由「余额自动同步」开机启动项在后台静默运行，日志写在 sync.log。
"""
import os
import subprocess
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent
LOG = ROOT / "sync.log"
PID = ROOT / "watch.pid"
sys.path.insert(0, str(ROOT))
import sync_push  # noqa: E402


def already_running() -> bool:
    try:
        import ctypes
        ERROR_ALREADY_EXISTS = 183
        ctypes.windll.kernel32.CreateMutexW(None, False, "balance_watch_singleton")
        return ctypes.windll.kernel32.GetLastError() == ERROR_ALREADY_EXISTS
    except Exception:
        return False


def log(text: str) -> None:
    line = "%s %s" % (time.strftime("%Y-%m-%d %H:%M:%S"), text.rstrip())
    try:
        if LOG.exists() and LOG.stat().st_size > 200_000:
            LOG.write_text(line + "\n", encoding="utf-8")
        else:
            with LOG.open("a", encoding="utf-8") as f:
                f.write(line + "\n")
    except OSError:
        pass


def run_script(name: str, no_push: bool = False) -> tuple[bool, str]:
    env = dict(os.environ, PYTHONIOENCODING="utf-8")
    args = [sys.executable, str(ROOT / name)]
    if no_push:
        args.append("--no-push")
    r = subprocess.run(args, cwd=str(ROOT), capture_output=True, text=True,
                       encoding="utf-8", errors="replace", env=env)
    return r.returncode == 0, ((r.stdout or "") + (r.stderr or "")).strip()


def once() -> bool:
    # 双向对账
    if (ROOT / "bothway.py").exists():
        ok_bw, out_bw = run_script("bothway.py")
        log(("[双向] " if ok_bw else "[双向失败] ") + out_bw.replace("\n", " | ")[:300])
    # 本地导出（不推 GitHub，服务器独占推送）
    ok, out = run_script("sync_push.py", no_push=True)
    log(("[导出] " if ok else "[导出失败] ") + out.replace("\n", " | ")[:300])
    return ok


def main() -> None:
    if already_running():
        log("已有监视进程在运行，本实例退出。")
        return
    PID.write_text(str(os.getpid()), encoding="utf-8")
    book = sync_push.find_book()
    log("开始监视：%s" % book)
    last = book.stat().st_mtime
    pending_since = None
    last_poll = 0.0

    while True:
        time.sleep(2)
        try:
            m = book.stat().st_mtime
        except FileNotFoundError:
            continue

        # 每 30 秒主动对账（手机录入回流 + 本地改动补报）
        if time.time() - last_poll >= 30:
            last_poll = time.time()
            once()
            last = book.stat().st_mtime

        if m != last:
            last = m
            pending_since = time.time()
            log("检测到表格已保存，等待写入完成…")
            continue

        if pending_since and time.time() - pending_since >= 3:
            pending_since = None
            once()
            last = book.stat().st_mtime


if __name__ == "__main__":
    try:
        main()
    except SystemExit as e:
        log("[退出] %s" % e)
    except Exception as e:
        log("[异常] %r" % e)
