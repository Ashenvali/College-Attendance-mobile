import assert from 'node:assert/strict';

const API_URL = process.env.API_URL || 'http://localhost:3001/api';
let authToken = '';

async function req(path, init = {}) {
  const response = await fetch(`${API_URL}${path}`, {
    headers: { 'content-type': 'application/json', ...(authToken ? { authorization: `Bearer ${authToken}` } : {}), ...init.headers },
    ...init,
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(`${init.method || 'GET'} ${path} failed (${response.status}): ${payload.message || 'Unknown error'}`);
  return payload;
}

async function login(identifier, password) {
  const payload = await req('/auth/login', { method: 'POST', body: JSON.stringify({ identifier, password }) });
  authToken = payload.data.token;
  return payload.data;
}

const failures = [];
async function assertTest(name, fn) {
  try {
    await fn();
    console.log(`✅ PASS: ${name}`);
  } catch (err) {
    failures.push(name);
    console.error(`❌ FAIL: ${name} — ${err.message}`);
  }
}

async function main() {
  console.log('\n🔐 BITS Kurnool Production Smoke Test\n');

  await assertTest('Health check passes', async () => {
    const h = await fetch(`${API_URL.replace(/\/api$/, '')}/health`);
    const payload = await h.json();
    assert.equal(h.ok, true, `health returned ${h.status}`);
    assert.equal(payload.database, 'connected', 'database not connected');
  });

  await assertTest('Login succeeds with demo faculty', async () => {
    const user = await login('faculty@demo.bits', 'Faculty@123');
    assert.equal(user.role, 'FACULTY');
    assert.ok(authToken.length > 32);
  });

  await assertTest('Login rejects wrong password', async () => {
    await assert.throws(async () => {
      await login('faculty@demo.bits', 'WrongPassword!');
    }, Error);
  });

  await assertTest('Protected route returns 401 without token', async () => {
    authToken = '';
    try { await req('/dashboard/'); throw new Error('Expected 401'); } catch (e) { assert.ok(e.message.includes('401') || e.message.includes('Unauthorized')); } finally { await login('faculty@demo.bits', 'Faculty@123'); }
  });

  await assertTest('Faculty can view assigned classes', async () => {
    const classes = await req('/attendance/register/classes');
    assert.ok(Array.isArray(classes));
  });

  await assertTest('Faculty cannot access admin-only routes', async () => {
    try { await req('/admin/students'); throw new Error('Expected 403'); } catch (e) { assert.ok(e.message.includes('403')); }
  });

  await assertTest('Student login succeeds', async () => {
    const user = await login('student@demo.bits', 'Student@123');
    assert.equal(user.role, 'STUDENT');
    const me = await req('/auth/me');
    assert.ok(me.data.user.id);
  });

  await assertTest('Student cannot access faculty routes', async () => {
    try { await req('/attendance/register/classes'); throw new Error('Expected 403'); } catch (e) { assert.ok(e.message.includes('403')); }
  });

  await assertTest('Security headers present', async () => {
    const resp = await fetch(`${API_URL.replace(/\/api$/, '')}/health`);
    assert.ok(resp.headers.get('x-frame-options'), 'X-Frame-Options missing');
    assert.ok(resp.headers.get('referrer-policy'), 'Referrer-Policy missing');
    assert.ok(!resp.headers.get('x-powered-by'), 'X-Powered-By should be disabled');
  });

  await assertTest('Rate limiting headers present', async () => {
    const resp = await fetch(`${API_URL}/auth/login`, { method: 'POST', body: JSON.stringify({ identifier: 'x', password: 'y' }), headers: { 'content-type': 'application/json' } });
    assert.ok(resp.headers.get('ratelimit-limit') || resp.headers.get('x-ratelimit-limit'), 'Rate limit headers missing');
  });

  console.log(`\n📊 Results: ${failures.length === 0 ? 'ALL PASSED' : `${failures.length} FAILURES`}`);
  if (failures.length > 0) {
    console.log('Failed tests:', failures.join(', '));
    process.exit(1);
  }
}

main().catch((err) => { console.error(err); process.exit(1); });
