#!/bin/bash
set -e
SDK=/tmp/sdk
BT=$SDK/android-14
AJ=$SDK/android-35/android.jar
Q=qemu-x86_64-static
LIB=/root/workspace/czr-replay/libs
CP="$AJ:$LIB/api/classes.jar:$LIB/provider/classes.jar:$LIB/aidl/classes.jar:$LIB/shared/classes.jar:$LIB/annotation-1.3.0.jar"
KOTLIN=/tmp/kotlin
KCP="$KOTLIN/annotations-13.0.jar:$KOTLIN/kotlin-compiler.jar:$KOTLIN/kotlin-stdlib.jar:$KOTLIN/kotlin-stdlib-jdk8-2.0.21.jar:$KOTLIN/kotlin-script-runtime-2.0.21.jar:$KOTLIN/kotlin-reflect-1.6.10.jar:$KOTLIN/trove4j-1.0.20200330.jar:$KOTLIN/kotlinx-coroutines-core-jvm-1.6.4.jar"
cd /root/workspace/czr-replay
node web/build.mjs   # 前端 TS 共享层（theme/util）→ assets/3d/js/
rm -rf build/gen build/classes build/dex build/*.apk build/sources.txt
mkdir -p build/gen build/classes build/dex
$Q -L /usr/x86_64-linux-gnu $BT/aapt2 compile --dir res -o build/res.zip
mkdir -p build/empty-assets
$Q -L /usr/x86_64-linux-gnu $BT/aapt2 link -o build/base.apk -I $AJ --manifest AndroidManifest.xml --java build/gen -A build/empty-assets build/res.zip
(cd /root/workspace/czr-replay && zip -q -r build/base.apk assets -x "assets/3d/data/native/model_pack.bin" -x "assets/3d/data/native/sounds_full/*" -x "assets/3d/data/maps/map_museum.js" -x "assets/3d/data/maps/map_museum.png")
# Kotlin 原生层（android-native/**/*.kt）先编（Java 需要引用其中的类，如 CzrData）
KT_SOURCES=$(find android-native -name '*.kt' 2>/dev/null | sort)
if [ -n "$KT_SOURCES" ]; then
  java -cp "$KCP" org.jetbrains.kotlin.cli.jvm.K2JVMCompiler \
    $KT_SOURCES \
    -no-stdlib -no-reflect -jvm-target 1.8 \
    -cp "$AJ:$KOTLIN/kotlin-stdlib.jar" \
    -d build/classes
fi
find src build/gen -name '*.java' > build/sources.txt
# javac cp 加 build/classes → Java 可引用 Kotlin 编译结果
javac -source 8 -target 8 -bootclasspath $AJ -cp "$CP:build/classes" -d build/classes @build/sources.txt
$BT/d8 --lib $AJ --min-api 26 --output build/dex \
  $(find build/classes -name '*.class') \
  $LIB/api/classes.jar $LIB/provider/classes.jar $LIB/aidl/classes.jar $LIB/shared/classes.jar $LIB/annotation-1.3.0.jar \
  $KOTLIN/kotlin-stdlib.jar
cd build
zip -q -j base.apk dex/classes.dex
$Q -L /usr/x86_64-linux-gnu $BT/zipalign -f 4 base.apk aligned.apk
if [ ! -f ../czr.ks ]; then keytool -genkeypair -keystore ../czr.ks -alias czr -keyalg RSA -keysize 2048 -validity 10000 -storepass czrpass -keypass czrpass -dname "CN=czr" >/dev/null 2>&1; fi
$BT/apksigner sign --ks ../czr.ks --ks-pass pass:czrpass --key-pass pass:czrpass --out app.apk aligned.apk
$BT/apksigner verify --print-certs app.apk | head -3
ls -la app.apk
