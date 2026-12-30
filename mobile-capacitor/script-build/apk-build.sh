#!/bin/sh
# Builds the app into an Android apk to install on a phone or an emulator
# (../doc/mobile-capacitor.md#building-the-apk): where the backend is (script-build/env-gen.mjs), the web
# build (vite), its copy into the Android project (cap sync), the apk (gradle), copied out to
# build-apk/file-remote-<version>-debug.apk.
#
#   sh script-build/apk-build.sh                                   (npm run apk) the deployed backend
#   VITE_FILE_REMOTE_BACKEND=memory sh script-build/apk-build.sh   a made-up backend kept in the app: nobody signs in
#   VITE_FILE_REMOTE_SHARED_URL=https://… sh script-build/apk-build.sh
#
# The backend is read when the app is built: the backend service subsystem and the user pool of the
# deployment whose repository lies beside this one (AWS_OA_DIR, else ../../aws_oa), written into
# .env.local; a variable given here stands before it.
#
# Capacitor 8 needs JDK 21 (its gradle, 8.14, runs on 17 to 24 but the code is compiled for 21) and
# the Android SDK (platform 36): JAVA_HOME when it is a JDK 21, else where macOS, Homebrew's openjdk@21
# and Android Studio keep one; ANDROID_HOME, else where Android Studio puts the SDK.
set -e
here=$(cd "$(dirname "$0")/.." && pwd)
cd "$here"

# the JDK 21 and the Android SDK: found as for every Capacitor app of this desk (@capacitor-common/script/android-env.sh)
common=${CAPACITOR_COMMON_DIR:-$here/../../capacitor-common}
if [ ! -f "$common/script/android-env.sh" ]; then echo "$common is no checkout of capacitor-common: set CAPACITOR_COMMON_DIR" >&2; exit 1; fi
export CAPACITOR_COMMON_DIR=$(cd "$common" && pwd)
. "$CAPACITOR_COMMON_DIR/script/android-env.sh"
# gradle builds outside the repository (android/build.gradle says why): here, unless said
export FILE_REMOTE_ANDROID_BUILD_DIR=${FILE_REMOTE_ANDROID_BUILD_DIR:-${TMPDIR:-/tmp}/file-remote-mobile-capacitor-android}
echo "the build of gradle: $FILE_REMOTE_ANDROID_BUILD_DIR"

[ -d node_modules ] || npm install
node script-build/env-gen.mjs
echo "the backend: ${VITE_FILE_REMOTE_BACKEND:-the deployment of .env.local}"
npx vite build
npx cap sync android
# Capacitor writes every call between the page and a plugin, with what it carries, into the log of the phone
# while its logging is on, and what the page says on its console too: a password typed in the app would be
# read there by whoever holds a cable. So the app is built with that logging off (capacitor.config.json:
# loggingBehavior none). The check build is read BY its log lines ([direct-check]) and types only a
# throwaway share: it alone is built with the logging on, in the copy the Android project takes.
if [ "$VITE_FILE_REMOTE_START" = "check" ]; then
  sed -i '' 's/"loggingBehavior": "none"/"loggingBehavior": "debug"/' android/app/src/main/assets/capacitor.config.json
  echo "the check build: the log of the bridge is on"
fi
(cd android && ./gradlew --console=plain assembleDebug)

version=$(node -p "require('./package.json').version")
mkdir -p build-apk
cp "$FILE_REMOTE_ANDROID_BUILD_DIR/app/outputs/apk/debug/app-debug.apk" "build-apk/file-remote-$version-debug.apk"
echo "the apk: $here/build-apk/file-remote-$version-debug.apk"
