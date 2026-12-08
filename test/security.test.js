'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const root = path.join(__dirname, '..');
const server = fs.readFileSync(path.join(root, 'server', 'index.js'), 'utf8');
const client = fs.readFileSync(path.join(root, 'public', 'index.html'), 'utf8');
const ignore = fs.readFileSync(path.join(root, '.gitignore'), 'utf8');
const paidScenes = JSON.parse(fs.readFileSync(path.join(root, 'server', 'paid-scenes.json'), 'utf8'));

test('paid scenes are present in the private source file, not exposed in the public HTML', () => {
  const entries = Object.values(paidScenes);
  assert.ok(entries.length > 0);
  for (const scene of entries) {
    assert.ok(Array.isArray(scene.text));
    const substantialParagraphs = scene.text.filter(paragraph => paragraph.length > 50);
    assert.ok(substantialParagraphs.length > 0);
    assert.ok(substantialParagraphs.every(paragraph => !client.includes(paragraph)),
      `Le texte de la scène « ${scene.title} » apparaît dans le HTML public.`);
  }
  assert.match(ignore, /^server\/paid-scenes\.json$/m);
  assert.match(server, /PAID_SCENES_JSON/);
  assert.doesNotMatch(server, /readFileSync\([^\n]*paid-scenes\.json/);
});

test('the server requires approval before returning paid scenes', () => {
  assert.match(server, /app\.post\('\/api\/story'/);
  assert.match(server, /status='approved'/);
  assert.match(server, /if\(!r\.rowCount\) return res\.status\(403\)/);
  assert.match(client, /api\('\/story',\{method:'POST'/);
});

test('player credentials are sent in POST bodies rather than URLs', () => {
  assert.match(server, /app\.post\('\/api\/payments\/status'/);
  assert.match(client, /api\('\/payments\/status',\{method:'POST'/);
  assert.doesNotMatch(client, /playerToken\)\}/);
});

test('payment references cannot be reused and pending requests are unique per player', () => {
  assert.match(server, /payment_reference_unique ON payment_requests \(LOWER\(reference\)\)/);
  assert.match(server, /payment_one_pending_per_player ON payment_requests \(player_id\) WHERE status='pending'/);
  assert.match(server, /amount INTEGER NOT NULL CHECK \(amount = 500\)/);
});

test('Render secrets are required by the server and excluded from Git', () => {
  assert.match(server, /'DATABASE_URL', 'ADMIN_PASSWORD', 'JWT_SECRET', 'MOMO_RECEIVER_NUMBER', 'PAID_SCENES_JSON'/);
  for (const key of ['.env', '.env.*', 'server/paid-scenes.json']) assert.ok(ignore.includes(key));
});

