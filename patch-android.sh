#!/usr/bin/env bash
# پس از «npx cap add android» اجرا می‌شود: پلاگین ML Kit، وابستگی Gradle و مجوزها را اضافه می‌کند.
set -euo pipefail

PKG_DIR="android/app/src/main/java/com/example/translator"
mkdir -p "$PKG_DIR"
cp MlKitTranslatePlugin.java "$PKG_DIR/"
cp MainActivity.java "$PKG_DIR/MainActivity.java"

# وابستگی ML Kit به build.gradle برنامه
GRADLE="android/app/build.gradle"
if ! grep -q "mlkit:translate" "$GRADLE"; then
  sed -i "0,/^dependencies {/s//dependencies {\n    implementation 'com.google.mlkit:translate:17.0.3'/" "$GRADLE"
fi

# مجوزها و queries در AndroidManifest
MANIFEST="android/app/src/main/AndroidManifest.xml"
if ! grep -q "RECORD_AUDIO" "$MANIFEST"; then
  sed -i 's#</manifest>#    <uses-permission android:name="android.permission.RECORD_AUDIO" />\n    <uses-permission android:name="android.permission.MODIFY_AUDIO_SETTINGS" />\n    <queries>\n        <intent><action android:name="android.speech.RecognitionService" /></intent>\n        <intent><action android:name="android.intent.action.TTS_SERVICE" /></intent>\n    </queries>\n</manifest>#' "$MANIFEST"
fi

echo "--- build.gradle (dependencies) ---"; grep -n "mlkit" "$GRADLE"
echo "--- manifest ---"; grep -n "RECORD_AUDIO\|queries" "$MANIFEST"
