import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import test from 'node:test';

import { registerWebRoutes } from '../lib/web.js';

async function withRoutes(api, run) {
    const routes = new Map();
    let port;
    const server = createServer((req, res) => {
        const pathname = new URL(req.url ?? '/', 'http://localhost').pathname;
        const handler = routes.get(pathname);
        if (handler === undefined) {
            res.writeHead(404, { 'content-type': 'text/plain' });
            res.end('not found');
            return;
        }
        Promise.resolve(handler(req, res)).catch((error) => {
            if (!res.headersSent) res.writeHead(500, { 'content-type': 'text/plain' });
            res.end(String(error));
        });
    });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    port = server.address().port;
    const ctx = {
        webServer: {
            protocol: 'http:',
            getOrigin: () => `http://127.0.0.1:${port}`,
            register(route) {
                routes.set(route.path, route.handler);
                return () => routes.delete(route.path);
            },
        },
    };
    const disposers = registerWebRoutes(ctx, api);
    try {
        return await run(`http://127.0.0.1:${port}`);
    } finally {
        for (const dispose of disposers) dispose();
        server.close();
        await once(server, 'close');
    }
}

function fakeApi() {
    const state = { loggedIn: undefined, origin: undefined, login: { status: 'idle' } };
    return {
        state,
        api: {
            startLogin(origin) {
                state.origin = origin;
                state.login = { status: 'pending' };
                return {
                    url: 'https://commandcode.ai/studio/auth/cli?state=s1',
                    state: 's1',
                    expiresAt: Date.now() + 60_000,
                };
            },
            async finishLogin(payload) {
                state.login = { status: 'success' };
                if (payload.state !== 's1') throw new Error('invalid login state');
                if (payload.apiKey !== 'user_cb') throw new Error('bad key');
                state.loggedIn = payload.apiKey;
                return { ok: true };
            },
        },
    };
}

test('login redirect alias starts the browser login', async () => {
    const { api, state } = fakeApi();
    await withRoutes(api, async (origin) => {
        const response = await fetch(`${origin}/commandcode/login`, { redirect: 'manual' });
        assert.equal(response.status, 302);
        assert.ok(response.headers.get('location').startsWith('https://commandcode.ai/'));
        assert.equal(state.origin, origin);
    });
});

test('POST login/start returns the Studio URL and respects the request origin', async () => {
    const { api, state } = fakeApi();
    await withRoutes(api, async (origin) => {
        let response = await fetch(`${origin}/commandcode/login/start`, {
            method: 'POST',
            headers: { 'content-type': 'application/json', origin },
            body: JSON.stringify({ origin }),
        });
        assert.equal(response.status, 200);
        const body = await response.json();
        assert.equal(body.state, 's1');
        assert.ok(body.url.startsWith('https://commandcode.ai/studio/auth/cli?'));
        assert.equal(state.origin, origin);

        response = await fetch(`${origin}/commandcode/login/start`, {
            method: 'POST',
            headers: { 'content-type': 'application/json', origin: 'https://evil.example' },
            body: '{}',
        });
        assert.equal(response.status, 403);
    });
});

test('browser callback handles CORS and settles the login', async () => {
    const { api, state } = fakeApi();
    await withRoutes(api, async (origin) => {
        await fetch(`${origin}/commandcode/login/start`, {
            method: 'POST',
            headers: { 'content-type': 'application/json', origin },
            body: JSON.stringify({ origin }),
        });

        let response = await fetch(`${origin}/commandcode/login/callback`, {
            method: 'OPTIONS',
            headers: {
                origin: 'https://commandcode.ai',
                'access-control-request-method': 'POST',
                'access-control-request-headers': 'content-type',
            },
        });
        assert.equal(response.status, 204);
        assert.equal(response.headers.get('access-control-allow-origin'), 'https://commandcode.ai');
        assert.equal(response.headers.get('access-control-allow-private-network'), 'true');

        response = await fetch(`${origin}/commandcode/login/callback`, {
            method: 'POST',
            headers: { 'content-type': 'application/json', origin: 'https://commandcode.ai' },
            body: JSON.stringify({
                state: 's1',
                apiKey: 'user_cb',
                userId: 'u1',
                userName: 'User',
                keyName: 'cli',
            }),
        });
        assert.equal(response.status, 200);
        assert.deepEqual(await response.json(), { success: true });
        assert.equal(state.loggedIn, 'user_cb');

        response = await fetch(`${origin}/commandcode/login/callback`, {
            method: 'POST',
            headers: { 'content-type': 'application/json', origin: 'https://evil.example' },
            body: JSON.stringify({ state: 's1', apiKey: 'user_cb' }),
        });
        assert.equal(response.status, 403);
    });
});
