// E2E — اجرای کامل مسیر ساخت پنل با «توکن تست» (تصادفی در زمان اجرا تولید می‌شود،
// هیچ‌جا چاپ/کامیت نمی‌شود). رفتار خروجی Cloudflare با mock شبکه‌ای شبیه‌سازی شده،
// پس کل زنجیره‌ی ۸-قدمی ویزارد واقعاً از کد worker و منطق script.js عبور می‌کند.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import worker from '../src/worker.js';
import {
    createMockCloudflare, ACCOUNT_ID, ACCOUNT_NAME, ZONE_NAME, KV_ID, SCRIPT_NAME,
} from './helpers.mjs';

const WIZARD_ORIGIN = 'http://wizard.test';
// توکن تست: تصادفی و صرفاً برای این اجرا — مقدارش هرگز چاپ یا کامیت نمی‌شود
const TEST_TOKEN = 'wz_test_' + crypto.randomUUID().replaceAll('-', '');
const IP = 'e2e-ip-1';

// تولیدکننده‌های «هویت پنل» مستقیماً از کد واقعی فرانت‌اند استخراج می‌شوند تا
// تست با همان منطق production اجرا شود.
const frontendSrc = readFileSync(new URL('../public/script.js', import.meta.url), 'utf8');
const extractGen = (name) => {
    const m = frontendSrc.match(new RegExp(`const ${name} = ((?:.|\\n)*?);\\n`));
    assert.ok(m, `generator ${name} not found in public/script.js`);
    return eval('(' + m[1] + ')');
};
const genUUID = extractGen('genUUID');
const genPass = extractGen('genPass');
const genPath = extractGen('genPath');

test('full run: token → account → zones → KV → release → upload → domain → workers.dev off', async () => {
    const mock = createMockCloudflare({ token: TEST_TOKEN });
    const origFetch = globalThis.fetch;
    globalThis.fetch = mock.fetchImpl;
    try {
        // مثل cf() در script.js — پاس دادن توکن از طریق پروکسی ویزارد
        const cf = async (path, options = {}) => {
            const headers = {
                Authorization: `Bearer ${TEST_TOKEN}`,
                ...(options.body && typeof options.body === 'string'
                    ? { 'Content-Type': 'application/json' } : {}),
            };
            const res = await worker.fetch(new Request(WIZARD_ORIGIN + '/api' + path, {
                ...options,
                headers: { ...headers, 'cf-connecting-ip': IP },
            }));
            const data = await res.json();
            assert.ok(data.success === true, `wizard step failed: ${path} → HTTP ${res.status}`);
            return data.result;
        };

        // [1/8] بررسی توکن
        const verify = await cf('/user/tokens/verify');
        assert.equal(verify.status, 'active');

        // [2/8] اکانت + استخراج ایمیل (مثل script.js)
        const accounts = await cf('/accounts');
        assert.equal(accounts[0].id, ACCOUNT_ID);
        const accountId = accounts[0].id;
        const email = (accounts[0].name || '').match(/[\w.+-]+@[\w.-]+/)[0].toLowerCase();

        // دامنه‌ها
        const zones = await cf('/zones?per_page=50');
        const zoneName = zones[0].name;
        assert.equal(zoneName, ZONE_NAME);

        // هویت پنل — از تولیدکننده‌های واقعی ویزارد
        const uuid = genUUID();
        const trPass = genPass();
        const secpath = genPath();

        // [3/8] بررسی worker موجود (نباید تداخلی باشد)
        const scripts = await cf(`/accounts/${accountId}/workers/scripts`);
        assert.equal(scripts.some(s => s.id === SCRIPT_NAME), false);

        // [4/8] ساخت KV namespace
        const kv = await cf(`/accounts/${accountId}/storage/kv/namespaces`, {
            method: 'POST',
            body: JSON.stringify({ title: 'flash-panel-kv' }),
        });
        assert.equal(kv.id, KV_ID);

        // [5/8] دانلود سورس پنل از /release (پروکسی ویزارد)
        const rel = await worker.fetch(new Request(WIZARD_ORIGIN + '/release'));
        assert.equal(rel.status, 200);
        const workerJs = await rel.text();
        assert.ok(workerJs.length > 0);

        // [6/8] ساخت اسکریپت نهایی — EMBEDED_SETTINGS مثل script.js
        const settings = {
            accID: accountId,
            accEmail: email,
            apiToken: TEST_TOKEN,
            vlUUID: uuid,
            trPass,
            securePath: secpath,
            proxyIpMode: 'proxyip',
            proxyIPs: [],
            prefixes: [],
            mainDomain: `${SCRIPT_NAME}.${zoneName}`,
            fallback: 'www.speedtest.net',
            dohUrl: '',
        };
        const script = `Object.assign(globalThis, ${JSON.stringify({ EMBEDED_SETTINGS: settings })});\n` + workerJs;

        // [7/8] آپلود multipart با متادیتا و KV binding
        const metadata = {
            main_module: 'worker.js',
            compatibility_date: '2025-06-01',
            compatibility_flags: ['nodejs_compat'],
            bindings: [{ type: 'kv_namespace', name: 'kv', namespace_id: kv.id }],
        };
        const form = new FormData();
        form.append('metadata', new Blob([JSON.stringify(metadata)], { type: 'application/json' }));
        form.append('worker.js', new Blob([script], { type: 'application/javascript+module' }), 'worker.js');
        await cf(`/accounts/${accountId}/workers/scripts/${SCRIPT_NAME}`, { method: 'PUT', body: form });

        // [7b] اتصال دامنه‌ی سفارشی
        await cf(`/accounts/${accountId}/workers/domains`, {
            method: 'PUT',
            body: JSON.stringify({ hostname: `${SCRIPT_NAME}.${zoneName}`, service: SCRIPT_NAME }),
        });

        // [8/8] خاموش کردن workers.dev
        const disableForm = new FormData();
        disableForm.append('settings', new Blob([JSON.stringify({ workers_dev: false })], { type: 'application/json' }));
        await cf(`/accounts/${accountId}/workers/scripts/${SCRIPT_NAME}/settings`, { method: 'PATCH', body: disableForm });

        // ---- اعتبارسنجی state نهایی mock ----
        const up = mock.uploads[SCRIPT_NAME];
        assert.equal(up.metadata.main_module, 'worker.js');
        assert.deepEqual(up.metadata.bindings, [{ type: 'kv_namespace', name: 'kv', namespace_id: KV_ID }]);
        assert.ok(up.metadata.compatibility_flags.includes('nodejs_compat'));
        assert.equal(up.metadata.compatibility_date, '2025-06-01');

        // اسکریپت آپلودشده باید EMBEDED_SETTINGS درست را داشته باشد
        const prefix = 'Object.assign(globalThis, ';
        assert.ok(up.script.startsWith(prefix), 'upload must start with EMBEDED_SETTINGS assign');
        const firstLine = up.script.split('\n')[0];
        const embedded = JSON.parse(firstLine.slice(prefix.length, -2)); // «);» آخر خط
        const s = embedded.EMBEDED_SETTINGS;
        assert.ok(s && typeof s === 'object', 'EMBEDED_SETTINGS object present');
        // توکن پاس‌داده‌شده دقیقاً توکن تست است — بدون چاپ مقدار
        assert.ok(s.apiToken === TEST_TOKEN, 'embedded apiToken must equal the test token');
        assert.equal(s.accID, accountId);
        assert.equal(s.accEmail, email);
        assert.equal(s.mainDomain, `${SCRIPT_NAME}.${zoneName}`);
        assert.ok(s.trPass === trPass && s.securePath === secpath && s.vlUUID === uuid,
            'embedded panel identity must equal the generated values');
        assert.ok(up.script.endsWith(workerJs), 'panel release source must follow the settings');

        assert.deepEqual(mock.domains, [{ hostname: `${SCRIPT_NAME}.${zoneName}`, service: SCRIPT_NAME }]);
        assert.deepEqual(mock.settings[SCRIPT_NAME], { workers_dev: false });

        // خروجی متادیتا فقط هدرهای authorization/content-type را پاس داده
        for (const c of mock.calls) {
            const names = [...(c.headers?.keys?.() || [])];
            for (const n of names) assert.ok(['authorization', 'content-type'].includes(n), `unexpected header forwarded: ${n}`);
        }

        // همه‌ی فراخوانی‌های خروجی فقط به api.cloudflare.com یا ریلیز گیت‌هاب رفته‌اند
        for (const c of mock.calls) {
            assert.ok(
                c.url.startsWith('https://api.cloudflare.com/client/v4/') ||
                c.url.startsWith('https://github.com/CheginiSoroush/flash-panel/'),
                `unexpected outbound URL: ${c.url}`,
            );
        }
        // ترتیب گام‌ها: verify, accounts, zones, scripts, kv, release, upload, domains, settings
        const apiPaths = mock.calls.filter(c => c.url.includes('api.cloudflare')).map(c => new URL(c.url).pathname.replace('/client/v4', ''));
        assert.deepEqual(apiPaths, [
            '/user/tokens/verify', '/accounts', '/zones',
            `/accounts/${accountId}/workers/scripts`,
            `/accounts/${accountId}/storage/kv/namespaces`,
            `/accounts/${accountId}/workers/scripts/${SCRIPT_NAME}`,
            `/accounts/${accountId}/workers/domains`,
            `/accounts/${accountId}/workers/scripts/${SCRIPT_NAME}/settings`,
        ]);

        // URL نهایی پنل — مسیر مخفی از تولیدکننده‌ی واقعی
        const panelUrl = `https://${SCRIPT_NAME}.${zoneName}/${secpath}/panel`;
        assert.match(panelUrl, new RegExp(`^https://${SCRIPT_NAME}\\.${ZONE_NAME}/[0-9a-f]+/panel$`));
    } finally {
        globalThis.fetch = origFetch;
    }
});
