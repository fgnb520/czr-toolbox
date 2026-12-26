#!/usr/bin/env python3
"""版本号管理：大版本 x.y，小修版本 x.yNN（NN=01..99）。

规则（用户 2026-12-25 定）：
  - 本地测试版：只在小数点后面追加两位 → 1.1201、1.1202、1.1203…
  - 只有当「确定上传」的新一轮大版本才进位 → 1.13（1.1301 起再追加）

versionCode = major*10000 + minor*100 + patch  （1.12 = 11200，1.1201 = 11201，1.13 = 11300）
写入：version.json、AndroidManifest.xml、assets/3d/record.js、assets/3d/analysis.js

用法：
  python3 tools/version.py show
  python3 tools/version.py next        # 小修 +1：1.1201 → 1.1202
  python3 tools/version.py release     # 大版本进位：1.12xx → 1.13
  python3 tools/version.py set 1 13 0  # 手动设置 major minor patch
"""
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
VF = ROOT / "version.json"
MANIFEST = ROOT / "AndroidManifest.xml"
REC = ROOT / "web/src/record.ts"  # record.js 现在由 web/src/record.ts 打包生成
ANA = ROOT / "web/src/scene3d/analysis.ts"  # analysis.js 由它转译生成


def load():
    v = json.loads(VF.read_text()) if VF.exists() else {"major": 1, "minor": 12, "patch": 0}
    return int(v.get("major", 1)), int(v.get("minor", 12)), int(v.get("patch", 0))


def name_of(major, minor, patch):
    return "%d.%d" % (major, minor) + ("%02d" % patch if patch else "")


def apply(major, minor, patch):
    name = name_of(major, minor, patch)
    code = major * 10000 + minor * 100 + patch
    VF.write_text(json.dumps({"major": major, "minor": minor, "patch": patch, "name": name, "code": code},
                             ensure_ascii=False, indent=2) + "\n")
    m = MANIFEST.read_text()
    m = re.sub(r'android:versionCode="\d+"', 'android:versionCode="%d"' % code, m, count=1)
    m = re.sub(r'android:versionName="[^"]*"', 'android:versionName="%s｜抖音浮光制作"' % name, m, count=1)
    MANIFEST.write_text(m)
    r = REC.read_text()
    r = re.sub(r"浮光超自然工具箱 · [0-9.]+ ｜ 抖音浮光制作", "浮光超自然工具箱 · %s ｜ 抖音浮光制作" % name, r)
    REC.write_text(r)
    a = ANA.read_text()
    a = re.sub(r"浮光超自然工具箱 [0-9.]+ ｜ 抖音浮光制作", "浮光超自然工具箱 %s ｜ 抖音浮光制作" % name, a)
    ANA.write_text(a)
    print("version:", name, "code:", code)
    return name, code


def main():
    args = sys.argv[1:]
    cmd = args[0] if args else "show"
    major, minor, patch = load()
    if cmd == "show":
        print("version: %s  code: %d" % (name_of(major, minor, patch), major * 10000 + minor * 100 + patch))
    elif cmd == "next":
        if patch >= 99:
            print("patch 已到 99，先用 release 进位大版本")
            sys.exit(1)
        apply(major, minor, patch + 1)
    elif cmd == "release":
        apply(major, minor + 1, 0)
    elif cmd == "set" and len(args) == 4:
        apply(int(args[1]), int(args[2]), int(args[3]))
    else:
        print(__doc__)
        sys.exit(1)


if __name__ == "__main__":
    main()
