const assert = require('node:assert/strict');
const { test } = require('node:test');
const create = require('./resonance.js');
const all = ['C02', 'C01', 'C03'];
const enemies = [{lane:0,hp:100,x:.3},{lane:0,hp:100,x:.4},{lane:1,hp:100,x:.5},{lane:2,hp:100,x:.6}];
const cast = (run, ids) => ids.forEach(id => run.chargeCard(id));
const beat = (run, count=1, overrides={}) => run.advance(count*.5, {lane:0,enemies,playing:true,...overrides});

test('only the opt-in version prioritizes full triad; max one target per lane', () => {
  for (const mode of ['pairs','triad']) {
    const run = create({mode});
    cast(run,[...all,...all]);
    const proc = beat(run);
    if (mode === 'pairs') {
      assert.equal(proc.name,'脈衝鎖定');
      assert.equal(run.snapshot().charge.treble,2);
    } else {
      assert.equal(proc.name,'全頻爆發');
      assert.deepEqual(proc.hits.map(h => h.enemy.lane),[0,1,2]);
      assert.deepEqual(proc.hits.map(h => h.damage),[11,11,11]);
      assert.deepEqual(run.snapshot().charge,{bass:0,mid:0,treble:0});
    }
  }
});

test('triad briefly reserves a charged pair only if all bands are underway', () => {
  const run = create({mode:'triad'});
  cast(run,['C02','C02','C01','C01','C03']);
  assert.equal(beat(run),null);
  beat(run,10,{playing:false});
  assert.equal(run.snapshot().beat,1);
  cast(run,['C03']);
  assert.equal(beat(run).name,'全頻爆發');
});

test('an unfinished triad releases the pair after four active beats', () => {
  const run = create({mode:'triad'});
  cast(run,['C02','C02','C01','C01','C03']);
  assert.equal(beat(run),null);
  assert.equal(beat(run,3),null);
  assert.equal(beat(run).name,'脈衝鎖定');
  assert.equal(run.snapshot().charge.treble,1);
});

test('specialist pairs remain immediate and a triad on cooldown does not hold them', () => {
  const run = create({mode:'triad'});
  cast(run,['C02','C02','C01','C01']);
  assert.equal(beat(run).name,'脈衝鎖定');
  cast(run,[...all,...all]);
  const full=beat(run,2);
  assert.equal(full.name,'全頻爆發');
  cast(run,[...all,...all]);
  const fallback=beat(run,2);
  assert.notEqual(fallback.name,'全頻爆發');
});

test('a fresh triad can activate after eight beats and restart clears its timers', () => {
  const run = create({mode:'triad'});
  cast(run,[...all,...all]);
  assert.equal(beat(run).name,'全頻爆發');
  assert.equal(beat(run,7),null);
  cast(run,[...all,...all]);
  const again = beat(run);
  assert.equal(again.name,'全頻爆發');
  assert.equal(again.beat,9);
  run.reset();
  assert.deepEqual(run.snapshot().charge,{bass:0,mid:0,treble:0});
  cast(run,[...all,...all]);
  assert.equal(beat(run).beat,1);
});
