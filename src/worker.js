// ⚡ Flash Wizard Worker — استاتیک از assets + پروکسی محدود API کلادفلر
// (api.cloudflare.com به مرورگرهای cross-origin CORS نمی‌ده — برای همین
//  ویزارد یه Worker ئه و درخواست‌ها از همین سرور به API کلادفلر می‌رن.
//  توکن کاربر از این سرور رد می‌شه ولی ذخیره/لاگ نمی‌شه — این فایل
//  هیچ console.log یا ذخیره‌سازی‌ای نداره و هدر Authorization رو
//  فقط به api.cloudflare.com پاس می‌ده.)
const CF_API = 'https://api.cloudflare.com/client/v4';
const PANEL_RELEASE = 'https://github.com/CheginiSoroush/flash-panel/releases/latest/download/worker.js';

// فقط همین مسیرها/متدها که خود ویزارد استفاده می‌کنه مجازن؛
// بقیه‌ی API کلادفلر از این پروکسی قابل دسترس نیست.
const ID = '[A-Za-z0-9_-]+';
const ALLOWED = [
    ['GET', /^\/user\/tokens\/verify$/],
    ['GET', /^\/accounts$/],
    ['GET', /^\/zones$/],
    ['GET', new RegExp(`^/accounts/${ID}/workers/scripts$`)],
    ['POST', new RegExp(`^/accounts/${ID}/storage/kv/namespaces$`)],
    ['PUT', new RegExp(`^/accounts/${ID}/workers/scripts/${ID}$`)],
    ['PUT', new RegExp(`^/accounts/${ID}/workers/domains$`)],
    ['PATCH', new RegExp(`^/accounts/${ID}/workers/scripts/${ID}/settings$`)],
];

// rate limit ساده‌ی per-IP (حافظه‌ای، per-isolate — ترمز سوءاستفاده‌ست،
// نه حد سراسری تضمینی)
const RATE_LIMIT = 60;          // درخواست
const RATE_WINDOW_MS = 60_000;  // در هر دقیقه
const hits = new Map();

function rateLimited(ip) {
    const now = Date.now();
    const recent = (hits.get(ip) || []).filter(t => now - t < RATE_WINDOW_MS);
    if (recent.length >= RATE_LIMIT) {
        hits.set(ip, recent);
        return true;
    }
    recent.push(now);
    hits.set(ip, recent);
    if (hits.size > 1000) { // جلوگیری از رشد بی‌نهایت حافظه
        for (const [k, v] of hits) {
            if (!v.length || now - v[v.length - 1] >= RATE_WINDOW_MS) hits.delete(k);
        }
    }
    return false;
}

const deny = (status, message) => Response.json(
    { success: false, errors: [{ message }] },
    { status }
);

export default {
    async fetch(request) {
        const url = new URL(request.url);

        // ---- پروکسی محدود Cloudflare API ----
        // /api/user/tokens/verify → https://api.cloudflare.com/client/v4/user/tokens/verify
        if (url.pathname.startsWith('/api/')) {
            // فقط هم‌مبدأ: درخواست cross-origin از سایت‌های دیگه رد می‌شه
            const origin = request.headers.get('origin');
            if (origin && origin !== url.origin) {
                return deny(403, 'cross-origin requests are not allowed');
            }

            const apiPath = url.pathname.slice(4);
            const allowed = ALLOWED.some(
                ([method, pattern]) => method === request.method && pattern.test(apiPath)
            );
            if (!allowed) {
                return deny(403, 'this Cloudflare API path is not used by the wizard');
            }

            const ip = request.headers.get('cf-connecting-ip') || 'unknown';
            if (rateLimited(ip)) {
                return deny(429, 'too many requests — wait a minute and retry');
            }

            const target = CF_API + apiPath + url.search;

            const headers = new Headers();
            for (const name of ['authorization', 'content-type']) {
                const value = request.headers.get(name);
                if (value) headers.set(name, value);
            }

            const init = { method: request.method, headers };
            if (request.method !== 'GET' && request.method !== 'HEAD') {
                // JSON و FormData رو شفاف پاس می‌ده (Content-Type و boundary حفظ می‌شه)
                init.body = await request.arrayBuffer();
            }

            try {
                const res = await fetch(target, init);
                return new Response(res.body, {
                    status: res.status,
                    headers: { 'Content-Type': 'application/json' }
                });
            } catch {
                return deny(502, 'wizard could not reach Cloudflare API');
            }
        }

        // ---- دانلود سورس پنل (release) — از شبکه کلادفلر ----
        if (url.pathname === '/release') {
            try {
                const res = await fetch(PANEL_RELEASE, { redirect: 'follow' });
                return new Response(res.body, {
                    status: res.status,
                    headers: { 'Content-Type': 'text/plain; charset=utf-8' }
                });
            } catch {
                return new Response('release fetch failed', { status: 502 });
            }
        }

        return new Response('Not Found', { status: 404 });
    }
};
