#!/usr/bin/env bash
# Testa o APK no emulador Android TV 6.0 (API 23). Usa SERIAL fixo para não tocar em outros aparelhos.
SDK="C:/Users/djnat/AppData/Local/Android/Sdk"
ADB="$SDK/platform-tools/adb.exe"
SERIAL="${1:-emulator-5556}"
APK="04-build/out/NTMax-0.7.3.apk"
OUT="05-verification/emulator-tv23-output.txt"
SHOTS="05-verification/emulator-tv23-shots"
: > "$OUT"
A(){ "$ADB" -s "$SERIAL" "$@"; }
log(){ echo "$@" | tee -a "$OUT"; }
log "== emulador NT_TV23 (Android 6.0 / API 23, android-tv, x86) — serial $SERIAL =="
log "teste: $(date '+%Y-%m-%d %H:%M:%S')  apk: $(stat -c '%s bytes' "$APK")  sha256: $(sha256sum "$APK" | cut -c1-64)"
booted=0
for i in $(seq 1 90); do
  b=$(A shell getprop sys.boot_completed 2>/dev/null | tr -d '\r')
  if [ "$b" = "1" ]; then booted=1; break; fi
  sleep 2
done
if [ "$booted" != "1" ]; then log "BOOT_TIMEOUT"; exit 1; fi
log "boot_completed detectado em: $(date '+%H:%M:%S')"
log "android: $(A shell getprop ro.build.version.release | tr -d '\r')  sdk: $(A shell getprop ro.build.version.sdk | tr -d '\r')  abi: $(A shell getprop ro.product.cpu.abilist | tr -d '\r')"
log "== instalacao =="
A install -r "$APK" 2>&1 | tee -a "$OUT"
log "== pacote instalado =="
A shell dumpsys package com.ntmax.tv 2>/dev/null | grep -E "codePath|versionCode|versionName|primaryCpuAbi|minSdk|targetSdk" | head -8 | tee -a "$OUT"
log "== abrir =="
A logcat -c
A shell am start -W -n com.ntmax.tv/br.com.comboflix.tv.MainActivity 2>&1 | tee -a "$OUT"
sleep 8
A exec-out screencap -p > "$SHOTS/01-tv23-8s.png"; log "screenshot 01: $(stat -c '%s bytes' "$SHOTS/01-tv23-8s.png")"
sleep 8
A exec-out screencap -p > "$SHOTS/02-tv23-16s.png"; log "screenshot 02: $(stat -c '%s bytes' "$SHOTS/02-tv23-16s.png")"
log "== top activity =="
A shell dumpsys activity activities 2>/dev/null | grep -E "mResumedActivity|mFocusedActivity" | head -2 | tee -a "$OUT"
log "== logcat NTMax / crash =="
A logcat -d 2>/dev/null | grep -E "NTMax|FATAL EXCEPTION|AndroidRuntime|com.ntmax.tv" | head -40 | tee -a "$OUT"
log "fim: $(date '+%H:%M:%S')"
