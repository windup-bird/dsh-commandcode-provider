import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

test('client bundle registers a provider-card slot on the Models page', () => {
    const code = readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8');
    let loaded;
    const window = {
        __ModuleLoader__: {
            load(entry) {
                loaded = entry;
            },
        },
    };
    const context = vm.createContext({ window });
    vm.runInContext(code, context, { filename: 'lib/client.js' });
    assert.equal(loaded.id, 'dsh-commandcode-provider');

    const exports = loaded.factory((request) => {
        assert.equal(request, 'react');
        return React;
    });
    assert.equal(exports.NS, 'commandcode');
    assert.deepEqual(Array.from(exports.inject), ['slots', 'locale', 'remote', 'remote.credentials', 'remote.llm']);

    const saved = [];
    const cleared = [];
    const dictionaries = {};
    const ctx = {
        effect(fn) {
            const dispose = fn();
            if (typeof dispose === 'function') dispose();
        },
        locale: {
            register(ns, dicts) {
                dictionaries[ns] = dicts;
                return () => {};
            },
            bind(ns) {
                return (key) => dictionaries[ns]?.zh?.[key] ?? key;
            },
        },
        remote: {
            credentials: {
                set: async (ref, value) => {
                    saved.push([ref, value]);
                    return { ok: true };
                },
                unset: async (ref) => {
                    cleared.push(ref);
                    return { ok: true };
                },
            },
            llm: {
                discoverModels: async () => ({ ok: true, value: [] }),
            },
        },
        slots: {
            inject(name, register) {
                assert.equal(name, 'settings.models.provider-card');
                register();
            },
            register(meta, component) {
                this.registered = { meta, component };
                return () => {};
            },
        },
    };
    exports.apply(ctx);
    assert.equal(ctx.slots.registered.meta.name, 'settings.models.provider-card');
    assert.equal(ctx.slots.registered.meta.key, 'commandcode-provider');
    assert.equal(typeof ctx.slots.registered.component, 'function');

    const actions = ctx.slots.registered.meta.inject();
    void actions.setCredential('COMMANDCODE_API_KEY', 'user_test');
    assert.deepEqual(saved, [['COMMANDCODE_API_KEY', 'user_test']]);
    void actions.unsetCredential('COMMANDCODE_API_KEY');
    assert.deepEqual(cleared, ['COMMANDCODE_API_KEY']);

    const markup = renderToStaticMarkup(
        React.createElement(ctx.slots.registered.component, {
            provider: {
                provider: 'commandcode',
                displayName: 'Command Code',
                settingsNs: 'commandcode-provider',
                settingsPath: [],
                nativeAuth: { env: ['COMMANDCODE_API_KEY'], oauth: true },
            },
            configured: true,
            keyConfigured: false,
            ...actions,
        }),
    );
    assert.match(markup, /Command Code API Key/);
    assert.match(markup, /保存/);
    assert.match(markup, /未配置/);
    assert.match(markup, /在上方填入 API Key/);
    assert.ok(dictionaries.commandCodeProvider.zh !== undefined);
    assert.ok(dictionaries.commandCodeProvider.en !== undefined);
});
