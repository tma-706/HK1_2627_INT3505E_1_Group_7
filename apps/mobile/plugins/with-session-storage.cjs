const { withGradleProperties, withProjectBuildGradle } = require('expo/config-plugins');

const workaroundMarker = '// lost-found: Windows inline module JSON arguments';
const windowsInlineArguments = `
${workaroundMarker}
// Windows Java ProcessBuilder otherwise lets the C runtime strip JSON quotes.
if (System.getProperty('os.name').toLowerCase().contains('windows')) {
  subprojects { subproject ->
    def configureInlineArguments = {
      subproject.tasks.matching { it.name == 'generateInlineModules' }.configureEach { inlineTask ->
        def serialized = inlineTask.watchedDirectoriesSerialized.get()
        inlineTask.watchedDirectoriesSerialized.set(serialized.replace('"', '\\\\"'))
        def watchedDirectories = new groovy.json.JsonSlurper().parseText(serialized)
        inlineTask.doLast {
          def mirror = inlineTask.mirrorDirectory.get().asFile
          watchedDirectories.each { watchedDirectory ->
            def sourceDirectory = new File(subproject.rootProject.projectDir.parentFile, watchedDirectory.toString())
            if (sourceDirectory.exists()) {
              sourceDirectory.eachFileRecurse(groovy.io.FileType.FILES) { source ->
                if (source.name.endsWith('.kt')) {
                  def relative = sourceDirectory.toPath().relativize(source.toPath()).toString()
                  def target = new File(mirror, relative)
                  // A valid upstream symlink needs no change. Copy only when symlinking was denied.
                  if (!target.exists()) {
                    target.parentFile.mkdirs()
                    java.nio.file.Files.copy(source.toPath(), target.toPath())
                  }
                }
              }
            }
          }
        }
      }
    }
    if (subproject.state.executed) {
      configureInlineArguments()
    } else {
      subproject.afterEvaluate { configureInlineArguments() }
    }
  }
}
`;

module.exports = function withSessionStorage(config) {
  config = withGradleProperties(config, config => {
    const key = 'expo.inlineModules.watchedDirectories';
    const existing = config.modResults.find(entry => entry.type === 'property' && entry.key === key);
    if (existing) {
      const paths = JSON.parse(existing.value);
      existing.value = JSON.stringify([...new Set([...paths, './native'])]);
    } else {
      config.modResults.push({ type: 'property', key, value: JSON.stringify(['./native']) });
    }
    return config;
  });
  return withProjectBuildGradle(config, config => {
    if (!config.modResults.contents.includes(workaroundMarker)) {
      config.modResults.contents += windowsInlineArguments;
    }
    return config;
  });
};
