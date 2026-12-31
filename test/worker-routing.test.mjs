// تست‌های رفتاری worker: allowlist پروکسی، بررسی هم‌مبدأ، rate limit،
// پاس‌دادن هدرها، خطای توکن CF، مسیر /release و 404.
import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/worker.js';
import { createMockCloudflare, ACCOUNT_ID, SCRIPT_NAME } from './helpers.mjs';

const WIZARD_ORIGIN = 'http://wizard.test';
// توکن تست: تصادفی در هر اجرا — مقدارش چاپ/کامیت نمی‌شود
const TEST_TOKEN = 'wz_test_' + crypto.randomUUID().replaceAll('-', '');

const withMock = async (fn, opts = {}) => {
    const mock = createMockCloudflare({ token: TEST_TOKEN, ...opts });
    const origFetch = globalThis.fetch;
    globalThis.fetch = mock.fetchImpl;
    try { return await fn(mock); } finally { globalThis.fetch = origFetch; }
};

const hit = (path, { method = 'GET', headers = {}, ip = 'ip-routing', body } = {}) =>
    worker.fetch(new Request(WIZARD_ORIGIN + path, {
        method,
        body,
        headers: { 'cf-connecting-ip': ip, Authorization: `Bearer ${TEST_TOKEN}`, ...headers },
    }));

test('the 8 allowed method+path combinations pass through to the CF API', async () => withMock(async (mock) => {
    const uploadForm = new FormData();
    uploadForm.append('metadata', new Blob(['{}'], { type: 'application/json' }));
    uploadForm.append('worker.js', new Blob(['fake'], { type: 'application/javascript+module' }), 'worker.js');
    const settingsForm = new FormData();
    settingsForm.append('settings', new Blob(['{"workers_dev":false}'], { type: 'application/json' }));
    const steps = [
        () => hit('/api/user/tokens/verify'),
        () => hit('/api/accounts'),
        () => hit('/api/zones?per_page=50'),
        () => hit(`/api/accounts/${ACCOUNT_ID}/workers/scripts`),
        () => hit(`/api/accounts/${ACCOUNT_ID}/storage/kv/namespaces`, {
            method: 'POST', body: JSON.stringify({ title: 'flash-panel-kv' }),
            headers: { 'Content-Type': 'application/json' },
        }),
        () => hit(`/api/accounts/${ACCOUNT_ID}/workers/scripts/${SCRIPT_NAME}`, {
            method: 'PUT', body: uploadForm,
        }),
        () => hit(`/api/accounts/${ACCOUNT_ID}/workers/domains`, {
            method: 'PUT', body: JSON.stringify({ hostname: `panel.example.com`, service: SCRIPT_NAME }),
            headers: { 'Content-Type': 'application/json' },
        }),
        () => hit(`/api/accounts/${ACCOUNT_ID}/workers/scripts/${SCRIPT_NAME}/settings`, {
            method: 'PATCH', body: settingsForm,
        }),
    ];
    // note: PUT/PATCH با multipart خام اینجا فقط مسیر allowlist را تست می‌کنند؛
    // محتوای کامل در wizard-flow.test.mjs اعتبارسنجی می‌شود.
    let i = 0;
    for (const step of steps) {
        const res = await step();
        const data = await res.json();
        assert.ok(data.success === true, `step ${++i} must succeed (HTTP ${res.status})`);
    }
    assert.equal(mock.calls.length, 8);
}));

test('unused CF API paths/methods are rejected with 403', async () => withMock(async () => {
    const rejects = [
        ['GET', '/api/user'],
        ['POST', '/api/user/tokens/verify'],
        ['DELETE', '/api/zones'],
        ['GET', `/api/accounts/${ACCOUNT_ID}/workers/domains`],
        ['PUT', '/api/user/tokens/verify'],
        ['GET', '/api/accounts/other/storage/kv/namespaces'],
    ];
    for (const [m, p] of rejects) {
        const res = await hit(p, { method: m, ip: 'ip-reject' });
        assert.equal(res.status, 403, `${m} ${p} must be 403`);
        assert.match((await res.json()).errors[0].message, /not used by the wizard/);
    }
}));

test('cross-origin requests are rejected; same-origin passes', async () => withMock(async () => {
    const evil = await hit('/api/accounts', { headers: { Origin: 'https://evil.example' }, ip: 'ip-origin' });
    assert.equal(evil.status, 403);
    assert.match((await evil.json()).errors[0].message, /cross-origin/);

    const same = await hit('/api/accounts', { headers: { Origin: WIZARD_ORIGIN }, ip: 'ip-origin' });
    assert.equal(same.status, 200);
    assert.ok((await same.json()).success === true);
}));

test('rate limit: 60 req/min per IP, then 429 before leaving the wizard', async () => withMock(async (mock) => {
    const ip = 'ip-flood';
    for (let i = 0; i < 60; i++) {
        const res = await hit('/api/user/tokens/verify', { ip });
        assert.equal(res.status, 200, `request ${i + 1} should pass`);
    }
    const blocked = await hit('/api/user/tokens/verify', { ip });
    assert.equal(blocked.status, 429);
    assert.match((await blocked.json()).errors[0].message, /too many requests/);
    // درخواست ۶۱ام هرگز به Cloudflare نرسید
    assert.equal(mock.calls.length, 60);
    // IP دیگه‌ای همچنان آزاده
    const other = await hit('/api/user/tokens/verify', { ip: 'ip-other' });
    assert.equal(other.status, 200);
}));

test('invalid token: the Cloudflare auth error passes through unchanged', async () => withMock(async () => {
    const res = await worker.fetch(new Request(WIZARD_ORIGIN + '/api/user/tokens/verify', {
        headers: { 'cf-connecting-ip': 'ip-badtoken', Authorization: 'Bearer definitely-not-the-test-token' },
    }));
    assert.equal(res.status, 400);
    const data = await res.json();
    assert.ok(data.success === false);
    assert.match(data.errors[0].message, /10000/); // کد خطای Invalid Token کلادفلر
}));

test('only authorization & content-type headers are forwarded, nothing else', async () => withMock(async (mock) => {
    await hit('/api/user/tokens/verify', {
        headers: { 'X-Tracking': 'leak-me', 'Cookie': 'session=leak', Referer: 'https://evil.example' },
        ip: 'ip-headers',
    });
    const forwarded = [...mock.calls.at(-1).headers.keys()].sort();
    assert.deepEqual(forwarded, ['authorization']);
}));

test('non-API routes: /release proxies the panel release; everything else 404', async () => withMock(async () => {
    const rel = await worker.fetch(new Request(WIZARD_ORIGIN + '/release'));
    assert.equal(rel.status, 200);
    assert.match(rel.headers.get('content-type'), /text\/plain/);
    assert.ok((await rel.text()).includes('fake flash-panel'));

    const nf = await worker.fetch(new Request(WIZARD_ORIGIN + '/whatever'));
    assert.equal(nf.status, 404);
    // (در production فایل‌های استاتیک public/ را خود ران‌تایم Cloudflare سرو می‌کند، نه این module)
}));

test('/release passes upstream status codes through', async () => withMock(async () => {
    const rel = await worker.fetch(new Request(WIZARD_ORIGIN + '/release'));
    assert.equal(rel.status, 404);
}, { releaseStatus: 404 }));

test('if the CF API is unreachable, wizard returns a clean 502', async () => {
    const origFetch = globalThis.fetch;
    globalThis.fetch = async () => { throw new TypeError('network down'); };
    try {
        const res = await worker.fetch(new Request(WIZARD_ORIGIN + '/api/user/tokens/verify', {
            headers: { 'cf-connecting-ip': 'ip-502', Authorization: `Bearer ${TEST_TOKEN}` },
        }));
        assert.equal(res.status, 502);
        assert.match((await res.json()).errors[0].message, /could not reach Cloudflare/);
    } finally {
        globalThis.fetch = origFetch;
    }
});
