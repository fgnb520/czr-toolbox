"""Build a local replay library and its display caches from read-only inputs."""

import argparse
import os
import subprocess
import sys
from pathlib import Path

from paths import ROOT, game_directory, record_directory
from replay import write_js


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--game-dir", type=Path, help="游戏安装根目录")
    parser.add_argument("--record-dir", type=Path, help="包含数字命名 .rcd 的目录")
    parser.add_argument("--refresh", action="store_true", help="重新生成已缓存的模型")
    parser.add_argument(
        "--unity", action="store_true", help="完成导入后使用 Unity 采样"
    )
    parser.add_argument(
        "--unity-only", action="store_true", help="仅为已导入的录像采样动作"
    )
    parser.add_argument(
        "--unity-editor",
        type=Path,
        help="独立 Unity 编辑器的 Unity.exe，指定后启用采样",
    )
    args = parser.parse_args()
    if args.unity_only and (args.record_dir or args.refresh):
        parser.error("--unity-only 不能与 --record-dir 或 --refresh 一起使用")
    try:
        game = game_directory(args.game_dir)
        if not args.unity_only:
            records = record_directory(args.record_dir)
    except ValueError as error:
        parser.error(str(error))
    if not (ROOT / "node_modules/three/build/three.min.js").is_file():
        parser.error("请先在项目目录运行 npm ci")
    if args.unity_only and not all(
        (ROOT / p).is_file()
        for p in ["work/clips.json", "data/motions.js", "data/index.js"]
    ):
        parser.error("请先执行一次完整导入")
    env = dict(os.environ, PRETERNATURAL_GAME_DIR=str(game), PYTHONUTF8="1")

    def run(script, *params):
        print(f"\n>>> {script}", flush=True)
        result = subprocess.run(
            [sys.executable, "-B", script, *params], cwd=ROOT, env=env
        )
        if result.returncode:
            sys.exit(f"{script} 未完成，请检查上面的错误。")

    (ROOT / "work").mkdir(exist_ok=True)
    if not args.unity_only:
        run("replay.py", records)
        run("assets.py")
        run("maps.py")
        run("wardrobe.py", *(["--refresh"] if args.refresh else []))
        run("icons.py")
        run("audit.py")
        run("clip_index.py")
        run("motion.py")
        run("avatar_pose.py")
        if not (ROOT / "data/unityPose.js").exists() or args.refresh:
            write_js("unityPose", "UNITY_POSES", None)

    if args.unity or args.unity_only or args.unity_editor:
        editor = ["--editor", args.unity_editor.resolve()] if args.unity_editor else []
        run("unity_sampler.py", *editor)
    print("\n已完成。请打开项目中的 index.html 查看回放。")


if __name__ == "__main__":
    main()
