#!/usr/bin/env bash
# Cadeia completa: apktool b -> dex nativo + libs (x86_64, arm64-v8a, armeabi-v7a) -> zipalign -> assinatura
set -e
cd "$(dirname "$0")"
: "${NTMAX_KS_PASS:?defina NTMAX_KS_PASS com a senha do keystore local signing/ntmax.keystore}"
export JAVA_HOME="C:/Program Files/Eclipse Adoptium/jdk-21.0.13.10002-hotspot"
export PATH="$JAVA_HOME/bin:$PATH"
BT="C:/Users/djnat/AppData/Local/Android/Sdk/build-tools/36.0.0"
mkdir -p out
java -jar E:/AI-Tools/Android/apktool/apktool.jar b apktool -o out/ntmax-unsigned.apk | tail -2
python pack_apk.py out/ntmax-unsigned.apk out/ntmax-raw.apk
"$BT/zipalign.exe" -f -p 4 out/ntmax-raw.apk out/ntmax-aligned.apk
"$BT/apksigner.bat" sign --ks signing/ntmax.keystore --ks-pass env:NTMAX_KS_PASS --key-pass env:NTMAX_KS_PASS --ks-key-alias ntmax \
  --v1-signing-enabled true --v2-signing-enabled true --v3-signing-enabled true \
  --out out/NTMax-0.7.3.apk out/ntmax-aligned.apk
"$BT/apksigner.bat" verify out/NTMax-0.7.3.apk && echo "SIGN_OK"
ls -la out/NTMax-0.7.3.apk
