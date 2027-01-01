// Written in CommonJS form (require/module.exports, no ESM `import`/`export`):
// Node then treats this file as a CommonJS module instead of an ES module.
// The VS Code Expo tools extension loads config plugins with native `require()`
// racing an `import()`; requiring an ES module in that state throws
// "Cannot require() ES Module ... because it is not yet fully loaded". Keeping
// this file CJS sidesteps the ESM machinery entirely.
const { withGradleProperties } =
  require("@expo/config-plugins") as typeof import("@expo/config-plugins");

// Packaging one APK per CPU type plus the universal fallback needs more than
// the template's default 2 GB heap, which runs out on release builds.
const JVM_ARGS = "-Xmx6144m -XX:MaxMetaspaceSize=1024m";

const withGradleMemory: import("@expo/config-plugins").ConfigPlugin = (
  config,
) => {
  return withGradleProperties(config, (config) => {
    const properties = config.modResults;
    const existing = properties.find(
      (item) => item.type === "property" && item.key === "org.gradle.jvmargs",
    );
    if (existing && existing.type === "property") {
      existing.value = JVM_ARGS;
    } else {
      properties.push({
        type: "property",
        key: "org.gradle.jvmargs",
        value: JVM_ARGS,
      });
    }
    return config;
  });
};

module.exports = withGradleMemory;
module.exports.default = withGradleMemory;
