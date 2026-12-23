import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { featureCell, featureCoverage, loadFeatures, parseFeatures } from './features';

const minimal = {
  schema_version: 1,
  areas: [
    {
      id: 'stealth',
      label: 'Stealth',
      features: [{ id: 'captcha_solving', label: 'CAPTCHA solving', description: 'Solves CAPTCHAs.' }],
    },
  ],
  providers: {},
};

describe('features.json', () => {
  it('parses, and every confirmed entry cites a source and a check date', () => {
    const data = loadFeatures();
    assert.ok(data.areas.length > 0);
    for (const [provider, entry] of Object.entries(data.providers)) {
      for (const [id, value] of Object.entries(entry.features)) {
        if (value.status === 'unknown') continue;
        assert.ok(value.source, `${provider}.${id} has no source`);
        assert.ok(value.checked, `${provider}.${id} has no check date`);
      }
    }
  });

  it('treats a missing entry as Unknown, never No', () => {
    const data = parseFeatures(minimal);
    assert.equal(featureCell(data, 'anyone', 'captcha_solving').status, 'unknown');
    assert.deepEqual(featureCoverage(data, 'anyone'), { known: 0, total: 1 });
  });

  describe('featureCoverage counts the rows the table shows', () => {
    const withChildren = {
      schema_version: 1,
      areas: [
        {
          id: 'agents',
          label: 'Agents',
          features: [
            {
              id: 'hosted_agent',
              label: 'Hosted agent',
              description: 'Runs a task.',
              children: [
                { id: 'agent_natural_language', label: 'Natural language' },
                { id: 'agent_extraction', label: 'Extraction' },
              ],
            },
            { id: 'mcp', label: 'MCP', description: 'MCP server.' },
          ],
        },
      ],
    };
    const confirmed = { source: 'https://example.com', checked: '2026-12-20' };

    it('does not count a parent marked Yes when all its sub-features are Unknown', () => {
      const data = parseFeatures({
        ...withChildren,
        providers: { p: { products: [], features: { hosted_agent: { status: 'yes', ...confirmed } } } },
      });
      assert.deepEqual(featureCoverage(data, 'p'), { known: 0, total: 3 });
    });

    it('counts a known sub-feature under an Unknown parent', () => {
      const data = parseFeatures({
        ...withChildren,
        providers: {
          p: {
            products: [],
            features: {
              hosted_agent: { status: 'unknown' },
              agent_natural_language: { status: 'limited', ...confirmed },
            },
          },
        },
      });
      assert.deepEqual(featureCoverage(data, 'p'), { known: 1, total: 3 });
    });
  });

  it('rejects a confirmed entry without a source', () => {
    assert.throws(() =>
      parseFeatures({
        ...minimal,
        providers: { steel: { products: [], features: { captcha_solving: { status: 'yes' } } } },
      }),
    );
  });

  it('rejects a feature that is not in the catalog', () => {
    assert.throws(() =>
      parseFeatures({
        ...minimal,
        providers: { steel: { products: [], features: { teleportation: { status: 'unknown' } } } },
      }),
    );
  });
});
