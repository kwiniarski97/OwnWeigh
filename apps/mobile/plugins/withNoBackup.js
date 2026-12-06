// The local database holds health data and must never leave the phone except to the user's own
// server. `android.allowBackup: false` (app.config.ts) already disables Auto Backup on every API
// level, but on Android 12+ device-to-device transfer is governed by dataExtractionRules, so we
// also ship rules that exclude every domain from both cloud backup and device transfer.
const { withAndroidManifest, withDangerousMod } = require('expo/config-plugins');
const fs = require('node:fs');
const path = require('node:path');

const DOMAINS = ['root', 'file', 'database', 'sharedpref', 'external'];

function dataExtractionRulesXml() {
  const excludes = DOMAINS.map((d) => `    <exclude domain="${d}" path="." />`).join('\n');
  return `<?xml version="1.0" encoding="utf-8"?>
<data-extraction-rules>
  <cloud-backup>
${excludes}
  </cloud-backup>
  <device-transfer>
${excludes}
  </device-transfer>
</data-extraction-rules>
`;
}

function withNoBackup(config) {
  config = withDangerousMod(config, [
    'android',
    async (cfg) => {
      const dir = path.join(cfg.modRequest.platformProjectRoot, 'app/src/main/res/xml');
      await fs.promises.mkdir(dir, { recursive: true });
      await fs.promises.writeFile(
        path.join(dir, 'data_extraction_rules.xml'),
        dataExtractionRulesXml(),
      );
      return cfg;
    },
  ]);
  return withAndroidManifest(config, (cfg) => {
    const app = cfg.modResults.manifest.application?.[0];
    if (app) {
      app.$['android:allowBackup'] = 'false';
      app.$['android:dataExtractionRules'] = '@xml/data_extraction_rules';
    }
    return cfg;
  });
}

module.exports = withNoBackup;
module.exports.dataExtractionRulesXml = dataExtractionRulesXml;
