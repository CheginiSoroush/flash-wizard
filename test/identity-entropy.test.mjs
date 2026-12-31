// تست «آنتروپی هویت پنل» — UUID، رمز Trojan و مسیر مخفی، همه مستقیماً از
// کد واقعی public/script.js استخراج و با spec امنیتی جدید مقایسه می‌شوند.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const frontendSrc = readFileSync(new URL('../public/script.js', import.meta.url), 'utf8');

const extractGen = (name) => {
    const m = frontendSrc.match(new RegExp(`const ${name} = ((?:.|\\n)*?);\\n`));
    assert.ok(m, `generator ${name} not found in public/script.js`);
    return eval('(' + m[1] + ')');
};
const genUUID = extractGen('genUUID');
const genPass = extractGen('genPass');
const genPath = extractGen('genPath');

const N = 500;

test('generators use crypto.getRandomValues (CSPRNG), never Math.random', () => {
    assert.match(frontendSrc, /genPass = \(\) => btoa\(String\.fromCharCode\(\.\.\.crypto\.getRandomValues/);
    assert.match(frontendSrc, /genPath = \(\) => \[\.\.\.crypto\.getRandomValues/);
    assert.doesNotMatch(frontendSrc, /Math\.random/);
});

test('Trojan password: 15 random bytes = 120 bits → 20 base64 chars, no padding', () => {
    const samples = new Set(Array.from({ length: N }, genPass));
    assert.equal(samples.size, N, 'every generated password must be unique');
    for (const p of samples) {
        assert.match(p, /^[A-Za-z0-9+/]{20}$/, 'password must be exactly 20 unpadded base64 chars');
    }
});

test('secure path: 16 random bytes = 128 bits → 32 lowercase hex chars', () => {
    const samples = new Set(Array.from({ length: N }, genPath));
    assert.equal(samples.size, N, 'every generated path must be unique');
    for (const p of samples) {
        assert.match(p, /^[0-9a-f]{32}$/, 'secure path must be exactly 32 hex chars');
    }
});

test('vless UUID: valid RFC-4122 v4 and unique', () => {
    const samples = new Set(Array.from({ length: N }, genUUID));
    assert.equal(samples.size, N);
    for (const u of samples) {
        assert.match(u, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    }
});

test('all three identity values are independent of each other', () => {
    for (let i = 0; i < 50; i++) {
        const a = genPass(), b = genPath(), c = genUUID();
        assert.ok(a !== b && b !== c && a !== c);
    }
});
