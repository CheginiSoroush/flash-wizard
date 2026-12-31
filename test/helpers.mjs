// Mock Cloudflare API + panel release for tests.
// فیکِ رفتار api.cloudflare.com — فقط برای تست؛ هرگز توکن واقعی اینجا نیست.

export const ACCOUNT_ID = 'acc0fa7e1e5t';
export const ZONE_ID = 'z0ne0000000000000000000000000001';
export const KV_ID = 'kv0ns000000000000000000000000002';
export const SCRIPT_NAME = 'panel';
export const ZONE_NAME = 'example.com';
export const ACCOUNT_NAME = 'Test Account (soroush.test@example.com)';

const ok = (result) => Response.json({ success: true, result });
const bad = (status, message) => Response.json(
    { success: false, errors: [{ message }] },
    { status }
);

const jsonBody = (body) => JSON.parse(new TextDecoder().decode(body));

/**
 * Builds a stateful mock of api.cloudflare.com + the panel release URL.
 * The mock validates the Bearer token against `token` (never printed).
 */
export function createMockCloudflare({ token, panelSource = '"use strict"; // fake flash-panel release body\n', releaseStatus = 200 }) {
    const calls = [];        // record of every outbound fetch the worker made
    const uploads = {};      // parsed script uploads: name -> { metadata, script }
    const domains = [];      // attached workers domains
    const settings = {};     // per-script settings patches

    const parseMultipart = async (contentType, body) => {
        const res = new Response(body, { headers: { 'content-type': contentType } });
        const form = await res.formData();
        const out = {};
        for (const [k, v] of form.entries()) out[k] = typeof v === 'string' ? v : await v.text();
        return out;
    };

    const fetchImpl = async (url, init = {}) => {
        const u = new URL(url);
        calls.push({ url: u.toString(), method: init.method || 'GET', headers: init.headers });

        // ---- panel release download (proxy /release) ----
        if (u.toString() === 'https://github.com/CheginiSoroush/flash-panel/releases/latest/download/worker.js') {
            return new Response(panelSource, { status: releaseStatus, headers: { 'content-type': 'application/octet-stream' } });
        }
        if (u.origin !== 'https://api.cloudflare.com' || !u.pathname.startsWith('/client/v4')) {
            throw new Error('mock: unexpected outbound URL ' + u.origin + u.pathname);
        }

        const path = u.pathname.replace('/client/v4', '');
        const method = init.method || 'GET';
        const auth = (init.headers && (init.headers.get('authorization') || init.headers.authorization)) || '';

        if (auth !== `Bearer ${token}`) {
            return bad(400, 'Authentication error [code: 10000] Invalid Token');
        }

        // mimic: only authorization & content-type are forwarded by the wizard proxy
        const headerNames = [...(init.headers?.keys?.() || [])].sort();
        const extra = headerNames.filter(h => !['authorization', 'content-type'].includes(h));
        if (extra.length) {
            throw new Error('mock: unexpected header forwarded: ' + extra.join(','));
        }

        switch (`${method} ${path}`) {
            case 'GET /user/tokens/verify':
                return ok({ id: 'tok', status: 'active' });
            case 'GET /accounts':
                return ok([{ id: ACCOUNT_ID, name: ACCOUNT_NAME }]);
            case 'GET /zones': {
                if (u.search !== '?per_page=50') throw new Error('mock: unexpected zone query ' + u.search);
                return ok([{ id: ZONE_ID, name: ZONE_NAME, status: 'active' }]);
            }
            case `GET /accounts/${ACCOUNT_ID}/workers/scripts`:
                return ok(Object.keys(uploads).map(n => ({ id: n })));
            case `POST /accounts/${ACCOUNT_ID}/storage/kv/namespaces`: {
                const body = jsonBody(init.body);
                if (body.title !== 'flash-panel-kv') throw new Error('mock: unexpected KV title ' + body.title);
                return ok({ id: KV_ID, title: body.title });
            }
            case `PUT /accounts/${ACCOUNT_ID}/workers/scripts/${SCRIPT_NAME}`: {
                const ct = init.headers.get('content-type');
                const parts = await parseMultipart(ct, init.body);
                uploads[SCRIPT_NAME] = { metadata: JSON.parse(parts.metadata), script: parts['worker.js'] };
                return ok({ id: SCRIPT_NAME });
            }
            case `PUT /accounts/${ACCOUNT_ID}/workers/domains`: {
                const body = jsonBody(init.body);
                if (body.hostname !== `${SCRIPT_NAME}.${ZONE_NAME}` || body.service !== SCRIPT_NAME) {
                    throw new Error('mock: unexpected domain attach ' + JSON.stringify(body));
                }
                domains.push(body);
                return ok({ id: 'd0main', hostname: body.hostname });
            }
            case `PATCH /accounts/${ACCOUNT_ID}/workers/scripts/${SCRIPT_NAME}/settings`: {
                const ct = init.headers.get('content-type');
                const parts = await parseMultipart(ct, init.body);
                settings[SCRIPT_NAME] = JSON.parse(parts.settings);
                return ok({ workers_dev: false });
            }
            default:
                throw new Error('mock: unexpected call ' + method + ' ' + path);
        }
    };

    return { fetchImpl, calls, uploads, domains, settings };
}
