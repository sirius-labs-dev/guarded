# Guarded: project-local Android toolchain.
# Usage: source ./env.sh   (affects only the current shell; the system default Java stays as is)

export JAVA_HOME=/opt/homebrew/opt/openjdk@17
export ANDROID_HOME=/opt/homebrew/share/android-commandlinetools
export ANDROID_SDK_ROOT="$ANDROID_HOME"
export PATH="$JAVA_HOME/bin:$ANDROID_HOME/platform-tools:$ANDROID_HOME/emulator:$ANDROID_HOME/cmdline-tools/latest/bin:$PATH"

# Emulator profile reserved for Guarded (clean judge-path testing).
export GUARDED_AVD=guarded_judge

# Low-memory build settings (this Mac has 8 GB RAM). These repeat what is in
# app/android/gradle.properties so they survive `expo prebuild` regenerating that folder.
# Build with the emulator closed. Release APKs for judges may need x86_64 as well.
export ORG_GRADLE_PROJECT_reactNativeArchitectures=arm64-v8a
export GRADLE_OPTS="-Dorg.gradle.workers.max=2"
