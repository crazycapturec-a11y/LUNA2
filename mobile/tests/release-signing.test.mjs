import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';

const require = createRequire(import.meta.url);
const { transformAppBuildGradle } = require('../plugins/withAndroidReleaseSigning.js');

const gradleTemplate = `apply plugin: "com.android.application"

android {
    signingConfigs {
        debug {
            storeFile file('debug.keystore')
            storePassword 'android'
            keyAlias 'androiddebugkey'
            keyPassword 'android'
        }
    }
    buildTypes {
        debug {
            signingConfig signingConfigs.debug
        }
        release {
            signingConfig signingConfigs.debug
            minifyEnabled false
        }
    }
}
`;

test('release builds use the provided signing key and never fall back to debug signing', () => {
  const transformed = transformAppBuildGradle(gradleTemplate);
  const buildTypesIndex = transformed.indexOf('    buildTypes {');
  const releaseStart = transformed.indexOf('        release {', buildTypesIndex);
  const releaseEnd = transformed.indexOf('\n        }', releaseStart);
  const releaseBlock = transformed.slice(releaseStart, releaseEnd);

  assert.match(transformed, /project\.findProperty\('RELEASE_STORE_FILE'\)/);
  assert.match(transformed, /signingConfig signingConfigs\.release/);
  assert.doesNotMatch(releaseBlock, /signingConfig signingConfigs\.debug/);
  assert.match(transformed, /verifyLunaReleaseSigning/);
  assert.match(transformed, /assembleRelease/);
  assert.match(transformed, /RELEASE_KEY_PASSWORD/);
});

test('release-signing Gradle transform is idempotent', () => {
  const once = transformAppBuildGradle(gradleTemplate);
  assert.equal(transformAppBuildGradle(once), once);
});

test('fails instead of silently accepting an unsupported generated Gradle template', () => {
  assert.throws(() => transformAppBuildGradle('android { }'), /buildTypes block/);
  assert.throws(() => transformAppBuildGradle('apply plugin: "com.android.application"'), /Android block/);
});
