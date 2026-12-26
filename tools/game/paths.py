"""Local input discovery (adapted for czr-replay).

默认路径指向本机 czr-game / Record-export，可用环境变量或参数覆盖：
  PRETERNATURAL_GAME_DIR   /  --game-dir
  PRETERNATURAL_RECORD_DIR /  --record-dir
"""

import os
from pathlib import Path

ROOT = Path(__file__).resolve().parent
DEFAULT_GAME = "/sdcard/Download/DSH-Go/czr-game"
DEFAULT_RECORDS = "/sdcard/Download/DSH-Go/Record-export"


def check_input(directory):
    directory = Path(directory).expanduser().resolve()
    if not directory.is_dir():
        raise ValueError(f"找不到目录 {directory}")
    return directory


def game_directory(given=None):
    folder = given or os.getenv("PRETERNATURAL_GAME_DIR") or DEFAULT_GAME
    if not folder:
        raise ValueError("请通过 --game-dir 或 PRETERNATURAL_GAME_DIR 指定游戏根目录")
    game = check_input(folder)
    if not (game / "persistentDataPath/bundles/assetsversion.json").is_file():
        raise ValueError(
            "该目录没有 persistentDataPath/bundles/assetsversion.json，请检查游戏路径与资源版本"
        )
    return game


def recordings(folder):
    return sorted(
        (p for p in folder.glob("*.rcd") if p.stem.isdecimal() and p.is_file()),
        reverse=True,
    )


def record_directory(given=None):
    folder = given or os.getenv("PRETERNATURAL_RECORD_DIR") or DEFAULT_RECORDS
    directory = check_input(folder)
    if recordings(directory):
        return directory
    raise ValueError("录像目录中未找到数字命名的 .rcd 文件")
