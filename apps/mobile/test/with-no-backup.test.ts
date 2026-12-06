import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
const { dataExtractionRulesXml } = require('../plugins/withNoBackup.js') as {
  dataExtractionRulesXml: () => string;
};

describe('data extraction rules', () => {
  it('exclude every domain from cloud backup and device transfer', () => {
    const xml = dataExtractionRulesXml();
    for (const section of ['cloud-backup', 'device-transfer']) {
      const body = xml.split(`<${section}>`)[1]?.split(`</${section}>`)[0] ?? '';
      for (const domain of ['root', 'file', 'database', 'sharedpref', 'external']) {
        expect(body).toContain(`<exclude domain="${domain}" path="." />`);
      }
    }
  });
});
