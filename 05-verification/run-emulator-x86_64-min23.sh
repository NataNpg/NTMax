#!/usr/bin/env bash
# Testa o APK (minSdk 23, v1+v2+v3) no emulador x86_64 API 37 na porta 5560 (sem tocar no MuMu 5554).
SDK="C:/Users/djnat/AppData/Local/Android/Sdk"
ADB="$SDK/platform-tools/adb.exe"
EMU="$SDK/emulator/emulator.exe"
SERIAL="emulator-5560"
APK="04-build/out/NTMax-0.7.3.apk"
OUT="05-verification/emulator-x86_64-min23-output.txt"
SHOTS="05-verification/emulator-x86_64-min23-shots"
: > "$OUT"
A(){ "$ADB" -s "$SERIAL" "$@"; }
log(){ echo "$@" | tee -a "$OUT"; }
"$EMU" -avd NTG_Test -port 5560 -no-window -no-audio -no-boot-anim -no-snapshot -gpu swiftshader_indirect > /tmp/emu-x86_64-min23.log 2>&1 &
log "== emulador NTG_Test (x86_64, API 37) na porta 5560 =="
log "inicio: $(date '+%Y-%m-%d %H:%M:%S')  apk: $(stat -c '%s bytes' "$APK")  sha256: $(sha256sum "$APK" | cut -c1-64)"
booted=0
for i in $(seq 1 120); do
  b=$(A shell getprop sys.boot_completed 2>/dev/null | tr -d '\r')
  if [ "$b" = "1" ]; then booted=1; break; fi
  sleep 2
done
if [ "$booted" != "1" ]; then log "BOOT_TIMEOUT"; "$ADB" -s "$SERIAL" emu kill >/dev/null 2>&1; exit 1; fi
log "boot_completed em: $(date '+%H:%M:%S')"
log "android: $(A shell getprop ro.build.version.release | tr -d '\r')  sdk: $(A shell getprop ro.build.version.sdk | tr -d '\r')  abilist: $(A shell getprop ro.product.cpu.abilist | tr -d '\r')"
log "== instalacao =="
A install -r "$APK" 2>&1 | tee -a "$OUT"
log "== pacote instalado =="
A shell dumpsys package com.ntmax.tv 2>/dev/null | grep -E "codePath|versionCode|versionName|primaryCpuAbi|minSdk|targetSdk" | head -8 | tee -a "$OUT"
A shell pm grant com.ntmax.tv android.permission.CAMERA 2>&1 | tee -a "$OUT"
A logcat -c
log "== 1a abertura =="
A shell am start -W -n com.ntmax.tv/br.com.comboflix.tv.MainActivity 2>&1 | grep -E "Status|Activity|TotalTime|Error" | tee -a "$OUT"
sleep 5;  A exec-out screencap -p > "$SHOTS/01-5s.png";  log "shot 01-5s: $(stat -c '%s bytes' "$SHOTS/01-5s.png")"
sleep 10; A exec-out screencap -p > "$SHOTS/02-15s.png"; log "shot 02-15s: $(stat -c '%s bytes' "$SHOTS/02-15s.png")"
log "== console [NTMax] =="
A logcat -d 2>/dev/null | grep -E "NTMax" | head -30 | tee -a "$OUT"
log "== crash? =="
A logcat -d 2>/dev/null | grep -E "FATAL EXCEPTION|AndroidRuntime: " | grep -v "commands.am.Am" | head -10 | tee -a "$OUT"
log "== top activity =="
A shell dumpsys activity activities 2>/dev/null | grep -E "mResumedActivity" | head -2 | tee -a "$OUT"
log "fim: $(date '+%H:%M:%S')"
"$ADB" -s "$SERIAL" emu kill >/dev/null 2>&1
