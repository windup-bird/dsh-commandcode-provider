/**
 * Optional browser-login routes for Command Code.
 *
 * The provider is configured on dsh's built-in Models page (API key + model
 * picker), so these routes exist only for the browser hand-off: open
 * `/commandcode/login`, authenticate in Command Code Studio, and let it POST
 * the key back to `/commandcode/login/callback`. The callback is the only
 * route that accepts a foreign Origin, and it is protected by the per-attempt
 * state token. No response ever contains the API key.
 *
 * @module dsh-commandcode-provider/web
 */
import { CALLBACK_ORIGINS, isAllowedCallbackOrigin } from './oauth.js';

const BODY_LIMIT = 64 * 1024;

function sendJson(res, status, value) {
    const body = JSON.stringify(value);
    res.writeHead(status, {
        'content-type': 'application/json; charset=utf-8',
        'content-length': Buffer.byteLength(body),
        'cache-control': 'no-store',
    });
    res.end(body);
}

function readBody(req) {
    return new Promise((resolve, reject) => {
        let body = '';
        let settled = false;
        const fail = (error) => {
            if (settled) return;
            settled = true;
            reject(error);
        };
        req.setEncoding('utf8');
        req.on('data', (chunk) => {
            body += chunk;
            if (body.length > BODY_LIMIT) {
                fail(new Error('request body too large'));
                req.destroy();
            }
        });
        req.on('end', () => {
            if (settled) return;
            settled = true;
            resolve(body);
        });
        req.on('error', fail);
    });
}

async function readJson(req) {
    const body = await readBody(req);
    if (body.trim().length === 0) return {};
    try {
        const parsed = JSON.parse(body);
        return parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
    } catch {
        throw new Error('invalid JSON body');
    }
}

/** The request's own origin, preferring forwarded headers behind a proxy. */
function requestOrigin(req, ctx, fallbackOrigin) {
    const forwardedProto = req.headers['x-forwarded-proto'];
    const forwardedHost = req.headers['x-forwarded-host'];
    const proto = (typeof forwardedProto === 'string' ? forwardedProto.split(',')[0] : undefined)?.trim()
        || (ctx.webServer.protocol === 'https:' ? 'https' : 'http');
    const host = (typeof forwardedHost === 'string' ? forwardedHost.split(',')[0] : undefined)?.trim()
        || req.headers.host;
    try {
        if (host !== undefined && host.length > 0) return new URL(`${proto}://${host}`).origin;
    } catch {
        // Fall through to the listener origin.
    }
    try {
        return ctx.webServer.getOrigin();
    } catch {
        return fallbackOrigin;
    }
}

/** Whether a fetch from this Origin is the same page that serves the route. */
function isSameOrigin(req, origin) {
    if (origin === undefined || origin.length === 0) return true;
    try {
        const parsed = new URL(origin);
        const host = req.headers['x-forwarded-host'] ?? req.headers.host;
        if (typeof host !== 'string' || host.length === 0) return false;
        return parsed.host === host.split(',')[0].trim();
    } catch {
        return false;
    }
}

function setCallbackCors(req, res) {
    const origin = req.headers.origin;
    if (origin !== undefined && CALLBACK_ORIGINS.includes(origin)) {
        res.setHeader('access-control-allow-origin', origin);
        res.setHeader('vary', 'origin');
        res.setHeader('access-control-allow-methods', 'POST, OPTIONS');
        res.setHeader('access-control-allow-headers', req.headers['access-control-request-headers'] ?? 'content-type');
        res.setHeader('access-control-allow-private-network', 'true');
        res.setHeader('access-control-allow-credentials', 'true');
    }
}

/**
 * Register the optional login routes. Returns the disposers the caller ties to
 * its fiber.
 * @param {import('@deepseek-ai/cordis').Context} ctx - context carrying webServer.
 * @param {{ startLogin: (origin: string) => object, finishLogin: (payload: object) => Promise<object> }} api
 *   plugin-owned login operations.
 */
export function registerWebRoutes(ctx, api) {
    const disposers = [];
    const route = (path, handler) => {
        disposers.push(ctx.webServer.register({ kind: 'exact', path, handler }));
    };

    const redirectToLogin = (req, res) => {
        try {
            const value = api.startLogin(requestOrigin(req, ctx, 'http://127.0.0.1:3080'));
            res.writeHead(302, { location: value.url, 'cache-control': 'no-store' });
            res.end();
        } catch (error) {
            sendJson(res, 500, { error: error instanceof Error ? error.message : String(error) });
        }
    };

    route('/commandcode/login', async (req, res) => {
        if (req.method !== 'GET' && req.method !== 'HEAD') return sendJson(res, 405, { error: 'method not allowed' });
        redirectToLogin(req, res);
    });

    route('/commandcode/login/start', async (req, res) => {
        if (req.method === 'GET' || req.method === 'HEAD') return redirectToLogin(req, res);
        if (req.method !== 'POST') return sendJson(res, 405, { error: 'method not allowed' });
        if (!isSameOrigin(req, req.headers.origin)) return sendJson(res, 403, { error: 'cross-origin request refused' });
        try {
            const body = await readJson(req);
            const fallback = requestOrigin(req, ctx, 'http://127.0.0.1:3080');
            let origin = fallback;
            const candidate = body.origin;
            if (typeof candidate === 'string' && candidate.length > 0) {
                try {
                    const parsed = new URL(candidate);
                    if ((parsed.protocol === 'http:' || parsed.protocol === 'https:') && isSameOrigin(req, parsed.origin)) {
                        origin = parsed.origin;
                    }
                } catch {
                    // Keep the request origin.
                }
            }
            sendJson(res, 200, api.startLogin(origin));
        } catch (error) {
            sendJson(res, 400, { error: error instanceof Error ? error.message : String(error) });
        }
    });

    route('/commandcode/login/callback', async (req, res) => {
        setCallbackCors(req, res);
        if (req.method === 'OPTIONS') {
            if (!isAllowedCallbackOrigin(req.headers.origin)) return sendJson(res, 403, { success: false, error: 'Origin not allowed' });
            res.writeHead(204);
            res.end();
            return;
        }
        if (req.method !== 'POST') return sendJson(res, 405, { success: false, error: 'Method not allowed. Use POST.' });
        if (!isAllowedCallbackOrigin(req.headers.origin)) {
            return sendJson(res, 403, { success: false, error: 'Origin not allowed' });
        }
        let payload;
        try {
            payload = await readJson(req);
        } catch (error) {
            return sendJson(res, 400, { success: false, error: error instanceof Error ? error.message : String(error) });
        }
        try {
            const value = await api.finishLogin(payload);
            if (value.ok === false) return sendJson(res, 200, { success: true, status: 'error' });
            return sendJson(res, 200, { success: true });
        } catch (error) {
            return sendJson(res, 400, { success: false, error: error instanceof Error ? error.message : String(error) });
        }
    });

    return disposers;
}
