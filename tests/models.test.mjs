import assert from 'node:assert/strict';
import test from 'node:test';

import {
    buildModels,
    detectPlan,
    minPlanRank,
    normalizePlanId,
    parseCatalog,
    planIncludes,
} from '../lib/models.js';
import { buildAuthUrl, sanitizeApiKey, validateApiKey } from '../lib/oauth.js';

const CATALOG = [
    '| Id (use EXACTLY this) | Name | Context | Efforts | $/1M in/out · cache read | Min plan | Best for |',
    '|---|---|---|---|---|---|---|',
    '| `alpha/cheap` | Cheap | 1M | low, high | $1/$2 | Go and above | fast |',
    '| `beta/premium` | Premium | 1M | low, medium, high, xhigh, max | $2/$4 | Pro and above | strong |',
    '| `gamma/goat` | Goat | 256K | — | $3/$6 | GOAT and above | mid |',
    '| `delta/max` | Max | 1M | high | $4/$8 | Max | top |',
].join('\n');

test('parses the CLI catalog and filters by plan', () => {
    const catalog = parseCatalog(CATALOG);
    assert.equal(catalog.get('alpha/cheap').minPlan, 'Go and above');
    assert.deepEqual(catalog.get('beta/premium').efforts, ['low', 'medium', 'high', 'xhigh', 'max']);
    assert.equal(catalog.get('gamma/goat').efforts, undefined);

    const listing = [
        { id: 'alpha/cheap', name: 'Cheap', contextWindow: 1_000_000 },
        { id: 'beta/premium', name: 'Premium', contextWindow: 1_000_000 },
        { id: 'gamma/goat', name: 'Goat', contextWindow: 262_144 },
        { id: 'delta/max', name: 'Max', contextWindow: 1_000_000 },
        { id: 'unknown/new', name: 'New', contextWindow: 100_000 },
    ];

    assert.deepEqual(
        buildModels(listing, catalog, 'go').map((model) => model.id),
        ['alpha/cheap', 'unknown/new'],
    );
    assert.deepEqual(
        buildModels(listing, catalog, 'goat').map((model) => model.id),
        ['alpha/cheap', 'gamma/goat', 'unknown/new'],
    );
    assert.deepEqual(
        buildModels(listing, catalog, 'pro').map((model) => model.id),
        ['alpha/cheap', 'beta/premium', 'gamma/goat', 'unknown/new'],
    );
    const sorted = listing.map((model) => model.id).sort();
    assert.deepEqual(
        buildModels(listing, catalog, 'provider').map((model) => model.id),
        sorted,
    );
    assert.deepEqual(
        buildModels(listing, catalog, undefined).map((model) => model.id),
        sorted,
    );
});

test('normalizes plan ids and ranks', () => {
    assert.equal(normalizePlanId('go'), 'go');
    assert.equal(normalizePlanId('go-v1'), 'go');
    assert.equal(normalizePlanId('individual-go-v1'), 'go');
    assert.equal(normalizePlanId('individual-provider'), 'provider');
    assert.equal(normalizePlanId('GOAT'), 'goat');
    assert.equal(normalizePlanId('pro'), 'pro');
    assert.equal(normalizePlanId('teams-pro'), 'pro');
    assert.equal(normalizePlanId('provider'), 'provider');
    assert.equal(normalizePlanId('individual-provider'), 'provider');
    assert.equal(normalizePlanId('max'), 'max');
    assert.equal(normalizePlanId('ultra'), 'ultra');
    assert.equal(normalizePlanId('mystery'), undefined);
    assert.equal(minPlanRank('Go and above'), 1);
    assert.equal(minPlanRank('GOAT and above'), 2);
    assert.equal(minPlanRank('Pro and above'), 3);
    assert.equal(minPlanRank('Max'), 4);
    assert.equal(planIncludes('go', 'Go and above'), true);
    assert.equal(planIncludes('go', 'GOAT and above'), false);
    assert.equal(planIncludes(undefined, 'Max'), true);
});

test('detects the account plan through whoami and subscriptions', async () => {
    const seen = [];
    const fetchImpl = async (url) => {
        seen.push(String(url));
        if (String(url).endsWith('/alpha/whoami')) {
            return new Response(JSON.stringify({ org: { id: 'org_1', login: 'acme' } }), { status: 200 });
        }
        if (String(url).includes('/alpha/billing/subscriptions')) {
            return new Response(JSON.stringify({ data: { planId: 'go' } }), { status: 200 });
        }
        return new Response('{}', { status: 404 });
    };
    assert.equal(await detectPlan('user_key', 'https://api.example.test', fetchImpl), 'go');
    assert.ok(seen[0].endsWith('/alpha/whoami'));
    assert.ok(seen[1].includes('orgId=org_1'));
});

test('degrades to no plan when the alpha endpoints fail', async () => {
    const fetchImpl = async () => new Response('nope', { status: 500 });
    assert.equal(await detectPlan('user_key', 'https://api.example.test', fetchImpl), undefined);
    assert.equal(await detectPlan(undefined, 'https://api.example.test', fetchImpl), undefined);
});

test('builds the Studio callback URL and sanitizes pasted keys', () => {
    const url = new URL(buildAuthUrl('http://127.0.0.1:3080/commandcode/login/callback', 'state_1'));
    assert.equal(url.origin, 'https://commandcode.ai');
    assert.equal(url.pathname, '/studio/auth/cli');
    assert.equal(url.searchParams.get('callback'), 'http://127.0.0.1:3080/commandcode/login/callback');
    assert.equal(url.searchParams.get('state'), 'state_1');
    assert.equal(sanitizeApiKey('  user_abc\n'), 'user_abc');
    assert.equal(sanitizeApiKey('\u001b[200~user_abc\u001b[201~'), 'user_abc');
});

test('validates a key against whoami', async () => {
    await validateApiKey('user_ok', {
        apiBase: 'https://api.example.test',
        fetchImpl: async (url, init) => {
            assert.ok(String(url).endsWith('/alpha/whoami'));
            assert.equal(init.headers.authorization, 'Bearer user_ok');
            return new Response(JSON.stringify({ ok: true }), { status: 200 });
        },
    });
    await assert.rejects(
        validateApiKey('user_bad', {
            apiBase: 'https://api.example.test',
            fetchImpl: async () => new Response('{}', { status: 401 }),
        }),
        /Invalid Command Code API key/,
    );
});
