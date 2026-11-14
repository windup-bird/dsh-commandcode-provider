import assert from 'node:assert/strict';
import test from 'node:test';

import { apply, Config, name } from '../lib/index.js';

function field(value) {
    return { get: () => value };
}

function fakeConfig(values = {}) {
    const base = {
        apiKeyEnv: 'COMMANDCODE_API_KEY',
        baseURL: 'https://api.commandcode.ai',
        maxTokens: 4096,
        defaultContextWindow: 100000,
        maxRequestImageBytes: 2_097_152,
        plan: 'auto',
        retryPolicy: undefined,
        http1: false,
        modelsUrl: 'https://api.commandcode.ai/provider/v1/models',
        ...values,
    };
    const config = {};
    for (const [key, value] of Object.entries(base)) config[key] = field(value);
    config.__values = base;
    return config;
}

function fakeContext() {
    const state = {
        adapter: undefined,
        providers: undefined,
        directory: [],
        discovery: undefined,
        routes: new Map(),
        events: [],
        handlers: new Map(),
        replaceCalls: 0,
    };
    const adapterRegistration = () => {
        const dispose = () => {};
        dispose.replace = () => {
            state.replaceCalls += 1;
        };
        return dispose;
    };
    const directoryRegistration = () => {
        const dispose = () => {};
        dispose.replace = (entries) => {
            state.directory = entries;
            state.replaceCalls += 1;
        };
        return dispose;
    };
    const ctx = {
        fiber: { entry: { options: { id: 'commandcode-provider' } } },
        llm: {
            registerAdapter(providers, adapter) {
                state.providers = providers;
                state.adapter = adapter;
                return adapterRegistration();
            },
            registerConfigurableProviders(entries) {
                state.directory = entries;
                return directoryRegistration();
            },
            registerModelDiscovery(ns, discover) {
                state.discovery = { ns, discover };
                return () => {};
            },
        },
        logger: {
            info: () => {},
            warn: () => {},
            error: () => {},
        },
        on(event, handler) {
            state.handlers.set(event, handler);
            return () => {};
        },
        emit(event, ...args) {
            state.events.push([event, ...args]);
        },
        get(service) {
            if (service === 'credentials') {
                return {
                    resolve: async () => ({ value: 'user_test' }),
                    describe: async () => ({ configured: false, writable: true }),
                    set: async () => {},
                    unset: async () => {},
                };
            }
            return undefined;
        },
        inject(_deps, callback) {
            callback({
                ...ctx,
                webServer: {
                    protocol: 'http:',
                    getOrigin: () => 'http://127.0.0.1:3080',
                    register(route) {
                        state.routes.set(route.path, route.handler);
                        return () => state.routes.delete(route.path);
                    },
                },
                effect(execute) {
                    const disposer = execute();
                    return { dispose: disposer };
                },
            });
        },
    };
    return { ctx, state };
}

async function waitFor(predicate, timeoutMs = 2000) {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
        if (predicate()) return;
        await new Promise((resolve) => setTimeout(resolve, 10));
    }
    throw new Error('timed out waiting for condition');
}

test('registers the provider route, directory, discovery, and web routes', async () => {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = async (input) => {
        const url = String(input);
        if (url.includes('/provider/v1/models')) {
            return new Response(
                JSON.stringify({
                    data: [
                        { id: 'alpha/cheap', name: 'Cheap', context_length: 1000 },
                        { id: 'beta/premium', name: 'Premium', context_length: 2000 },
                    ],
                }),
                { status: 200 },
            );
        }
        if (url.includes('models.md')) {
            return new Response(
                [
                    '| Id (use EXACTLY this) | Name | Context | Efforts | $/1M in/out · cache read | Min plan | Best for |',
                    '|---|---|---|---|---|---|---|',
                    '| `alpha/cheap` | Cheap | 1K | low, high | $1/$2 | Go and above | fast |',
                    '| `beta/premium` | Premium | 2K | high | $3/$4 | Pro and above | strong |',
                ].join('\n'),
                { status: 200 },
            );
        }
        if (url.endsWith('/alpha/whoami')) {
            return new Response(JSON.stringify({ org: { id: 'org_1' } }), { status: 200 });
        }
        if (url.includes('/alpha/billing/subscriptions')) {
            return new Response(JSON.stringify({ data: { planId: 'go' } }), { status: 200 });
        }
        return new Response('{}', { status: 404 });
    };
    try {
        const { ctx, state } = fakeContext();
        apply(ctx, fakeConfig());
        await waitFor(() => state.events.some(([event]) => event === 'llm/models-updated'));

        assert.equal(name, 'commandcode-provider');
        assert.deepEqual(state.providers, ['commandcode']);
        assert.equal(state.directory[0].provider, 'commandcode');
        assert.deepEqual(state.directory[0].nativeAuth, {
            env: ['COMMANDCODE_API_KEY'],
            oauth: true,
        });
        assert.equal(state.directory[0].settingsNs, 'commandcode-provider');
        assert.equal(state.discovery.ns, 'commandcode-provider');
        assert.ok(state.routes.has('/commandcode/login'));
        assert.ok(state.routes.has('/commandcode/login/start'));
        assert.ok(state.routes.has('/commandcode/login/callback'));
        assert.ok(!state.routes.has('/commandcode/status'));

        const adapter = state.adapter;
        assert.equal(adapter.providerInfo('commandcode').name, 'Command Code');
        const models = await adapter.listModels('commandcode');
        assert.deepEqual(models.map((model) => model.id), ['alpha/cheap']);
        const resolved = await adapter.resolveModel('commandcode', 'alpha/cheap');
        assert.equal(resolved.context.contextWindow, 1000);
        assert.deepEqual(resolved.reasoning.efforts.map((effort) => effort.id), ['off', 'low', 'high']);

        const discovered = await state.discovery.discover({ provider: 'commandcode' });
        assert.deepEqual(discovered.map((model) => model.id), ['alpha/cheap']);
        assert.deepEqual(discovered[0].inputModalities, ['text', 'image']);
    } finally {
        globalThis.fetch = originalFetch;
    }
});

test('exposes the expected config schema defaults', () => {
    assert.equal(typeof Config, 'function');
    const config = Config({});
    assert.equal(config.apiKeyEnv.get(), 'COMMANDCODE_API_KEY');
    assert.equal(config.baseURL.get(), 'https://api.commandcode.ai');
    assert.equal(config.plan.get(), 'auto');
});
