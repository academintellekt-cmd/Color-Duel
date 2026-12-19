const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');
const { StrivexSession } = require('../lib/strivex-session');

test('replays a disconnected result after restart until Gateway acknowledges it', () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'strivex-outbox-'));
  try {
    const original = new StrivexSession({ outboxDirectory: directory });
    original.sessionId = 'offline/session';
    assert.equal(original.reportResult(17, 'completed', { rounds: [1] }), true);
    const restarted = new StrivexSession({ outboxDirectory: directory });
    const sent = [];
    restarted.socket = { destroyed: false };
    restarted.send = message => { sent.push(message); return true; };
    restarted.flushResults();
    assert.equal(sent.length, 0);
    restarted.receive(JSON.stringify({ type: 'session_result_delivery', ack: true }));
    restarted.flushResults();
    assert.equal(sent.length, 2);
    assert.deepEqual(sent[0], { type: 'session_result', session_id: 'offline/session', score: 17, status: 'completed', meta: { rounds: [1] } });
    restarted.receive(JSON.stringify({ type: 'session_result_ack', session_id: 'other' }));
    restarted.flushResults();
    assert.equal(sent.length, 3);
    restarted.receive(JSON.stringify({ type: 'session_result_ack', session_id: 'offline/session' }));
    restarted.flushResults();
    assert.equal(sent.length, 3);
    assert.deepEqual(fs.readdirSync(directory), []);
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});
