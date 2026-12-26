#!/bin/bash
# 生成云更新清单 build/update.json
# 用法: ./tools/make_update_json.sh [APK路径] [APK下载地址] [更新说明]
set -e
cd "$(dirname "$0")/.."
APK="${1:-build/app.apk}"
URL="${2:-https://raw.githubusercontent.com/YOUR_GITHUB/YOUR_REPO/main/app.apk}"
NOTES="${3:-更新内容：修复问题，优化体验。}"
VC=$(grep -o 'android:versionCode="[0-9]*"' AndroidManifest.xml | grep -o '[0-9]*' | head -1)
VN=$(grep -o 'android:versionName="[^"]*"' AndroidManifest.xml | sed 's/.*="//;s/"//')
SIZE=$(stat -c%s "$APK")
SHA=$(sha256sum "$APK" | cut -d' ' -f1)
python3 - "$VC" "$VN" "$URL" "$SIZE" "$SHA" "$NOTES" <<'PY'
import json, sys
vc, vn, url, size, sha, notes = sys.argv[1:7]
vn = vn.split("｜")[0]
out = {"versionCode": int(vc), "versionName": vn, "url": url, "size": int(size), "sha256": sha, "notes": notes}
open("build/update.json", "w", encoding="utf8").write(json.dumps(out, ensure_ascii=False, indent=2) + "\n")
print(open("build/update.json", encoding="utf8").read())
PY
