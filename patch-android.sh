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

# آیکن برنامه (Adaptive Icon برداری: میکروفن + فلش‌های ترجمه)
RES="android/app/src/main/res"
mkdir -p "$RES/drawable" "$RES/mipmap-anydpi-v26" "$RES/values"

cat > "$RES/values/tr_colors.xml" <<'XML'
<?xml version="1.0" encoding="utf-8"?>
<resources>
    <color name="tr_icon_bg">#141A3D</color>
</resources>
XML

cat > "$RES/drawable/tr_icon_fg.xml" <<'XML'
<?xml version="1.0" encoding="utf-8"?>
<vector xmlns:android="http://schemas.android.com/apk/res/android"
    android:width="108dp" android:height="108dp"
    android:viewportWidth="108" android:viewportHeight="108">
    <path android:fillColor="#FFFFFF"
        android:pathData="M54,25a9.5,9.5 0 0 1 9.5,9.5v15a9.5,9.5 0 0 1 -19,0v-15a9.5,9.5 0 0 1 9.5,-9.5z"/>
    <path android:strokeColor="#34E0B4" android:strokeWidth="4" android:strokeLineCap="round"
        android:fillColor="#00000000"
        android:pathData="M40,48a14,14 0 0 0 28,0"/>
    <path android:strokeColor="#34E0B4" android:strokeWidth="4" android:strokeLineCap="round"
        android:fillColor="#00000000"
        android:pathData="M54,62v12M46,76h16"/>
    <path android:strokeColor="#FFBD4A" android:strokeWidth="4" android:strokeLineCap="round" android:strokeLineJoin="round"
        android:fillColor="#00000000"
        android:pathData="M31,42l-7,7l7,7"/>
    <path android:strokeColor="#19A8E0" android:strokeWidth="4" android:strokeLineCap="round" android:strokeLineJoin="round"
        android:fillColor="#00000000"
        android:pathData="M77,42l7,7l-7,7"/>
</vector>
XML

for N in ic_launcher ic_launcher_round; do
cat > "$RES/mipmap-anydpi-v26/$N.xml" <<'XML'
<?xml version="1.0" encoding="utf-8"?>
<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
    <background android:drawable="@color/tr_icon_bg"/>
    <foreground android:drawable="@drawable/tr_icon_fg"/>
</adaptive-icon>
XML
done

echo "--- build.gradle (dependencies) ---"; grep -n "mlkit" "$GRADLE"
echo "--- manifest ---"; grep -n "RECORD_AUDIO\|queries" "$MANIFEST"
