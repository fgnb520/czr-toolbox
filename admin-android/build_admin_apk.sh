#!/bin/bash
set -e
SDK=/tmp/sdk
BT=$SDK/android-14
AJ=$SDK/android-35/android.jar
Q=qemu-x86_64-static
KOTLIN=/tmp/kotlin
KCP="$KOTLIN/annotations-13.0.jar:$KOTLIN/kotlin-compiler.jar:$KOTLIN/kotlin-stdlib.jar:$KOTLIN/kotlin-stdlib-jdk8-2.0.21.jar:$KOTLIN/kotlin-script-runtime-2.0.21.jar:$KOTLIN/kotlin-reflect-1.6.10.jar:$KOTLIN/trove4j-1.0.20200330.jar:$KOTLIN/kotlinx-coroutines-core-jvm-1.6.4.jar"
cd /root/workspace/czr-replay/admin-android
rm -rf build
mkdir -p build/gen build/classes build/dex
$Q -L /usr/x86_64-linux-gnu $BT/aapt2 compile --dir res -o build/res.zip
$Q -L /usr/x86_64-linux-gnu $BT/aapt2 link -o build/base.apk -I $AJ --manifest AndroidManifest.xml --java build/gen build/res.zip
# 构建时注入本地 token（admin-android/token.local 或 /tmp/gh_token.txt；不入库）
TOKEN=""
[ -f token.local ] && TOKEN=$(cat token.local)
[ -z "$TOKEN" ] && [ -f /tmp/gh_token.txt ] && TOKEN=$(cat /tmp/gh_token.txt)
sed "s#const val DEFAULT_TOKEN = \"\"#const val DEFAULT_TOKEN = \"$TOKEN\"#" src/com/czr/sponsoradmin/MainActivity.kt > build/MainActivity.kt
java -cp "$KCP" org.jetbrains.kotlin.cli.jvm.K2JVMCompiler build/MainActivity.kt \
  -no-stdlib -no-reflect -cp "$AJ:$KOTLIN/kotlin-stdlib.jar" -jvm-target 1.8 -d build/admin.jar
$BT/d8 --lib $AJ --min-api 26 --output build/dex build/admin.jar $KOTLIN/kotlin-stdlib.jar
cd build
zip -q -j base.apk dex/classes.dex
$Q -L /usr/x86_64-linux-gnu $BT/zipalign -f 4 base.apk aligned.apk
$BT/apksigner sign --ks ../../czr.ks --ks-pass pass:czrpass --key-pass pass:czrpass --out app.apk aligned.apk
$BT/apksigner verify --print-certs app.apk | head -2
ls -la app.apk
