import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { CARD, coverRect, fitSize, shareContent } from './card.ts';

const base = { session: 'Strength — Foundation A', headline: 'Session done', weeks: 21 };
const gym = [{ label: 'sets', value: '18' }, { label: 'kg lifted', value: '4,185' }];

describe('what goes on the share picture', () => {
  it('leads with a new best when there is one', () => {
    const c = shareContent({ ...base, stats: gym, newBests: [{ name: 'Trap-Bar Deadlift', value: '115 kg × 6' }] });
    assert.deepEqual(c.hero, { value: '115 kg × 6', label: 'Trap-Bar Deadlift' });
    assert.deepEqual(c.stats, gym);
  });
  it('else with the kilos or the distance, and does not repeat it below', () => {
    const c = shareContent({ ...base, stats: gym, newBests: [] });
    assert.deepEqual(c.hero, { value: '4,185 kg', label: 'Strength — Foundation A' });
    assert.deepEqual(c.stats.map((s) => s.label), ['sets']);
    assert.equal(shareContent({ ...base, stats: [{ label: 'time', value: '40 min' }, { label: 'km', value: '8' }], newBests: [] }).hero.value, '8 km');
  });
  it('still has something to say with no numbers', () => {
    assert.equal(shareContent({ ...base, stats: [], newBests: [] }).hero.value, 'Done');
  });
});

describe('fitting it in', () => {
  it('shrinks until it fits, and stops at the smallest size', () => {
    assert.equal(fitSize((s) => s * 5, 200, 500), 100);
    assert.equal(fitSize(() => 9999, 200, 500, 48), 48);
  });
  it('a photo of any shape covers the whole frame', () => {
    for (const [w, h] of [[4000, 3000], [3000, 4000], [500, 500]]) {
      const r = coverRect(w, h);
      assert.ok(r.w >= CARD.width - 0.01 && r.h >= CARD.height - 0.01 && r.x <= 0.01 && r.y <= 0.01, `${w}x${h}`);
    }
  });
});
