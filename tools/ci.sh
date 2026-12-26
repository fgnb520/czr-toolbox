#!/usr/bin/env bash
# 一键 CI：前端类型检查 + 构建 + 全部单测 + 页面冒烟 + Kotlin 原生编译检查。
# 用法：
#   bash tools/ci.sh          # 默认跑全部（a-e），不打包 APK
#   bash tools/ci.sh --apk    # 在默认步骤之后追加 ./build_apk.sh 并打印 APK 大小
#   bash tools/ci.sh --smoke  # 只跑页面冒烟
set -e

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

RUN_APK=0
ONLY_SMOKE=0
for arg in "$@"; do
  case "$arg" in
    --apk)   RUN_APK=1 ;;
    --smoke) ONLY_SMOKE=1 ;;
    *)
      echo "未知参数：$arg"
      echo "用法：bash tools/ci.sh [--apk] [--smoke]"
      exit 2
      ;;
  esac
done

LOG_DIR="/tmp/czr_ci_logs"
rm -rf "$LOG_DIR"
mkdir -p "$LOG_DIR"
STEP=0

fmt_ms() {
  local ms="$1"
  printf '%d.%03ds' $((ms / 1000)) $((ms % 1000))
}

run_step() {
  local name="$1"
  shift
  STEP=$((STEP + 1))
  local log="$LOG_DIR/step-${STEP}.log"
  local start_ns end_ns elapsed_ms rc

  echo ""
  echo "===== [$STEP] $name ====="
  start_ns=$(date +%s%N)
  if "$@" >"$log" 2>&1; then
    end_ns=$(date +%s%N)
    elapsed_ms=$(((end_ns - start_ns) / 1000000))
    tail -n 15 "$log" || true
    echo "✅ [$STEP] $name 通过（$(fmt_ms "$elapsed_ms")）"
  else
    rc=$?
    end_ns=$(date +%s%N)
    elapsed_ms=$(((end_ns - start_ns) / 1000000))
    echo "❌ [$STEP] $name 失败（退出码 $rc，耗时 $(fmt_ms "$elapsed_ms")）"
    echo "----- 日志末尾 40 行（$log）-----"
    tail -n 40 "$log" || true
    echo "-------------------------------"
    exit 1
  fi
}

# Kotlin 原生层编译检查：KCP / 路径与 admin-android/build_admin_apk.sh 保持一致。
KOTLIN_CMD=$(cat <<'EOF'
KOTLIN=/tmp/kotlin
AJ=/tmp/sdk/android-35/android.jar
KCP="$KOTLIN/annotations-13.0.jar:$KOTLIN/kotlin-compiler.jar:$KOTLIN/kotlin-stdlib.jar:$KOTLIN/kotlin-stdlib-jdk8-2.0.21.jar:$KOTLIN/kotlin-script-runtime-2.0.21.jar:$KOTLIN/kotlin-reflect-1.6.10.jar:$KOTLIN/trove4j-1.0.20200330.jar:$KOTLIN/kotlinx-coroutines-core-jvm-1.6.4.jar"
[ -f "$AJ" ] || { echo "缺少 android.jar：$AJ"; exit 1; }
[ -f "$KOTLIN/kotlin-compiler.jar" ] || { echo "缺少 kotlin-compiler.jar：$KOTLIN"; exit 1; }
[ -f "$KOTLIN/kotlin-stdlib.jar" ] || { echo "缺少 kotlin-stdlib.jar：$KOTLIN"; exit 1; }
KT_SOURCES=$(find android-native -name '*.kt' 2>/dev/null | sort)
[ -n "$KT_SOURCES" ] || { echo "未找到 android-native/**/*.kt"; exit 1; }
echo "源文件：$(printf '%s\n' "$KT_SOURCES" | wc -l) 个"
rm -rf /tmp/czr_ci_kotlin
mkdir -p /tmp/czr_ci_kotlin
java -cp "$KCP" org.jetbrains.kotlin.cli.jvm.K2JVMCompiler \
  $KT_SOURCES \
  -no-stdlib -no-reflect -jvm-target 1.8 \
  -cp "$AJ:$KOTLIN/kotlin-stdlib.jar" \
  -d /tmp/czr_ci_kotlin
echo "编译产物：$(find /tmp/czr_ci_kotlin -name '*.class' | wc -l) 个 class → /tmp/czr_ci_kotlin"
EOF
)

if [ "$ONLY_SMOKE" -eq 1 ]; then
  run_step "页面冒烟" node tools/smoke_pages.js
else
  run_step "a) 前端类型检查" bash -c 'cd web && ./node_modules/.bin/tsc --noEmit'
  run_step "b) 前端构建" bash -c 'cd web && node build.mjs'
  run_step "c) 全部单测" bash tools/run_tests.sh
  run_step "d) 页面冒烟" node tools/smoke_pages.js
  run_step "e) Kotlin 原生编译检查" bash -c "$KOTLIN_CMD"
fi

if [ "$RUN_APK" -eq 1 ]; then
  run_step "整包构建（--apk）" ./build_apk.sh
  APK_PATH="$ROOT/build/app.apk"
  if [ ! -f "$APK_PATH" ]; then
    echo "❌ 未找到 APK：$APK_PATH"
    exit 1
  fi
  APK_BYTES=$(stat -c %s "$APK_PATH")
  APK_HUMAN=$(du -h "$APK_PATH" | cut -f1)
  echo "APK 大小：${APK_HUMAN}（${APK_BYTES} bytes）→ $APK_PATH"
fi

echo ""
echo "✅ CI 全部通过"
exit 0
