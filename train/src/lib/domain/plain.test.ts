import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { zoneBounds } from '../activity/analyse.ts';
import { effortLabel, loadSentence, zoneBpm, zoneLabel } from './plain.ts';

describe('plain words for the numbers', () => {
  it('a zone says what it feels like, and its beats only from a measured max', () => {
    assert.equal(zoneLabel(2), 'Zone 2 · easy, chatty pace');
    assert.equal(zoneLabel(2, 190), 'Zone 2 · easy, chatty pace · 114–132 bpm');
    assert.equal(zoneBpm(5, 190), '171+ bpm');
    assert.equal(zoneBpm(2, null), null);
  });

  it('the bpm range is the one the zone chart uses', () => {
    for (const band of zoneBounds(184)) {
      const want = band.toBpm == null ? `${band.fromBpm}+ bpm` : `${band.fromBpm}–${band.toBpm - 1} bpm`;
      assert.equal(zoneBpm(band.zone, 184), want);
    }
  });

  it('effort reads as words beside the number', () => {
    assert.equal(effortLabel(3), '3/10 · easy');
    assert.equal(effortLabel(7), '7/10 · hard');
    assert.equal(effortLabel(10), '10/10 · very hard');
  });

  it('every trend, and no trend yet, has a sentence', () => {
    for (const trend of ['easing', 'steady', 'building', 'building_fast', null] as const) {
      assert.ok(loadSentence({ trend, form: 0, ratio: null }).length > 20);
    }
    assert.match(loadSentence({ trend: 'steady', form: -5, ratio: 1 }), /tiredness/);
    assert.match(loadSentence({ trend: 'steady', form: 5, ratio: 1 }), /fresher/);
  });
});
