// Written in CommonJS form (require/module.exports, no ESM `import`/`export`):
// Node then treats this file as a CommonJS module instead of an ES module.
// The VS Code Expo tools extension loads config plugins with native `require()`
// racing an `import()`; requiring an ES module in that state throws
// "Cannot require() ES Module ... because it is not yet fully loaded". Keeping
// this file CJS sidesteps the ESM machinery entirely.
const { withAppBuildGradle } =
  require("@expo/config-plugins") as typeof import("@expo/config-plugins");

// One APK per CPU type, plus a universal file that runs on every phone.
//
// Why: the app carries native code (React Native, Hermes, media libraries) for
// each CPU type. A file for one type is smaller; the universal file is the
// fallback for a phone whose type no single file covers. All of them keep the
// same versionCode, so an update from any file installs over any other.
const SPLITS = `
    // Per-CPU APKs and one universal fallback. Added by plugins/withAbiSplits.ts.
    splits {
        abi {
            enable true
            reset()
            include "armeabi-v7a", "arm64-v8a", "x86_64"
            universalApk true
        }
    }
`;

const withAbiSplits: import("@expo/config-plugins").ConfigPlugin = (config) => {
  return withAppBuildGradle(config, (mod) => {
    const gradle = mod.modResults.contents;
    if (gradle.includes("universalApk true")) return mod;
    // The splits block sits with the other android {} settings, before the
    // signing config that the template always writes.
    const marker = "    signingConfigs {";
    if (!gradle.includes(marker)) return mod;
    mod.modResults.contents = gradle.replace(marker, `${SPLITS}\n${marker}`);
    return mod;
  });
};

module.exports = withAbiSplits;
module.exports.default = withAbiSplits;
