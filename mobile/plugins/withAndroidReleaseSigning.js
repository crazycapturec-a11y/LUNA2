'use strict';

const { withAppBuildGradle, createRunOncePlugin } = require('@expo/config-plugins');

const START_MARKER = '// @generated begin luna-release-signing - expo prebuild (DO NOT MODIFY)';
const END_MARKER = '// @generated end luna-release-signing';

function transformAppBuildGradle(contents) {
  const hasStartMarker = contents.includes(START_MARKER);
  const hasEndMarker = contents.includes(END_MARKER);
  if (hasStartMarker && hasEndMarker) return contents;
  if (hasStartMarker || hasEndMarker) {
    throw new Error('LUNA release-signing Gradle block is incomplete; regenerate the Android project.');
  }

  const androidBlock = /^[ \t]*android\s*\{/m.exec(contents);
  if (!androidBlock) {
    throw new Error('Could not find the Android block in app/build.gradle.');
  }

  const declarations = `${START_MARKER}
def releaseStoreFile = project.findProperty('RELEASE_STORE_FILE')
def releaseStorePassword = project.findProperty('RELEASE_STORE_PASSWORD')
def releaseKeyAlias = project.findProperty('RELEASE_KEY_ALIAS')
def releaseKeyPassword = project.findProperty('RELEASE_KEY_PASSWORD')
def lunaReleaseSigningConfigured = [
    releaseStoreFile,
    releaseStorePassword,
    releaseKeyAlias,
    releaseKeyPassword
].every { value -> value != null && !value.toString().trim().isEmpty() }

`;
  contents = contents.slice(0, androidBlock.index) + declarations + contents.slice(androidBlock.index);

  const buildTypes = /^    buildTypes\s*\{/m.exec(contents);
  if (!buildTypes) {
    throw new Error('Could not find the Android buildTypes block in app/build.gradle.');
  }

  const signingConfigBlock = `    if (lunaReleaseSigningConfigured) {
        signingConfigs {
            release {
                storeFile file(releaseStoreFile.toString())
                storePassword releaseStorePassword.toString()
                keyAlias releaseKeyAlias.toString()
                keyPassword releaseKeyPassword.toString()
            }
        }
    }

`;
  contents = contents.slice(0, buildTypes.index) + signingConfigBlock + contents.slice(buildTypes.index);

  const updatedBuildTypes = /^    buildTypes\s*\{/m.exec(contents);
  const releaseBlockStart = contents.indexOf('        release {', updatedBuildTypes.index);
  if (releaseBlockStart < 0) {
    throw new Error('Could not find the release build type in app/build.gradle.');
  }

  const releaseBlockEnd = contents.indexOf('\n        }', releaseBlockStart);
  if (releaseBlockEnd < 0) {
    throw new Error('Could not find the end of the release build type in app/build.gradle.');
  }

  const releaseBlock = contents.slice(releaseBlockStart, releaseBlockEnd);
  const debugSigning = /^([ \t]*)signingConfig\s+signingConfigs\.debug[ \t]*$/m;
  const debugSigningMatch = debugSigning.exec(releaseBlock);
  if (!debugSigningMatch) {
    throw new Error('Could not find the generated debug signing assignment in the release build type.');
  }

  const indent = debugSigningMatch[1];
  const releaseSigningAssignment = `${indent}if (lunaReleaseSigningConfigured) {\n${indent}    signingConfig signingConfigs.release\n${indent}}`;
  const updatedReleaseBlock = releaseBlock.replace(debugSigning, releaseSigningAssignment);
  contents = contents.slice(0, releaseBlockStart) + updatedReleaseBlock + contents.slice(releaseBlockEnd);

  const verificationTasks = `
${END_MARKER}
tasks.register("verifyLunaReleaseSigning") {
    doLast {
        if (!lunaReleaseSigningConfigured) {
            throw new GradleException("Release APK signing requires RELEASE_STORE_FILE, RELEASE_STORE_PASSWORD, RELEASE_KEY_ALIAS, and RELEASE_KEY_PASSWORD Gradle properties.")
        }
        if (!file(releaseStoreFile.toString()).isFile()) {
            throw new GradleException("The configured RELEASE_STORE_FILE does not exist.")
        }
    }
}

tasks.configureEach { task ->
    if (["assembleRelease", "packageRelease", "bundleRelease", "packageReleaseBundle"].contains(task.name)) {
        task.dependsOn("verifyLunaReleaseSigning")
    }
}
`;

  return `${contents.trimEnd()}\n${verificationTasks}`;
}

function withAndroidReleaseSigning(config) {
  return withAppBuildGradle(config, (modConfig) => {
    if (modConfig.modResults.language !== 'groovy') {
      throw new Error('LUNA release signing currently requires the generated Groovy app/build.gradle file.');
    }
    modConfig.modResults.contents = transformAppBuildGradle(modConfig.modResults.contents);
    return modConfig;
  });
}

module.exports = createRunOncePlugin(withAndroidReleaseSigning, 'with-android-release-signing', '1.0.0');
module.exports.transformAppBuildGradle = transformAppBuildGradle;
