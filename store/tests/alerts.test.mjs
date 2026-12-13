import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createAlerts} from '../lib/alerts.mjs';

test('"מה חדש" keeps the latest news, newest first, and shows each person only their areas and what was given to them', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dr-alerts-'));
  try {
    const alerts = createAlerts(dir, {keep: 3});
    alerts.add({title: 'הזמנה חדשה #1', kind: 'orders', url: '/admin#a'});
    alerts.add({title: 'ספק ענה', kind: 'suppliers'});
    alerts.add({title: 'שגיאות באתר', kind: 'system'});
    alerts.add({title: 'הזמנה #1 אצלך', kind: 'orders', to: 'noa'});
    const owner = {username: 'owner', owner: true, caps: []}, noa = {username: 'noa', owner: false, caps: ['orders']};
    assert.deepEqual(createAlerts(dir).for(owner).map(a => a.title), ['שגיאות באתר', 'ספק ענה'], 'kept after a restart; the oldest dropped; another person\'s own news hidden');
    assert.deepEqual(alerts.for(noa).map(a => a.title), ['הזמנה #1 אצלך'], 'no supplier or system news without those areas');
    assert.deepEqual(alerts.for(null), []);
  } finally { fs.rmSync(dir, {recursive: true, force: true}); }
});
