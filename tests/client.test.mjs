import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import React from 'react';
import ReactDOM from 'react-dom';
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

    const modules = { react: React, 'react-dom': ReactDOM };
    const exports = loaded.factory((request) => {
        assert.ok(Object.hasOwn(modules, request), `unexpected require: ${request}`);
        return modules[request];
    });
    assert.equal(exports.NS, 'commandcode');
    assert.deepEqual(Array.from(exports.inject), ['slots', 'locale', 'remote', 'remote.credentials', 'remote.llm']);

    const saved = [];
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

    const props = {
        provider: {
            provider: 'commandcode',
            displayName: 'Command Code',
            settingsNs: 'commandcode-provider',
            settingsPath: [],
            nativeAuth: { env: ['COMMANDCODE_API_KEY'], oauth: true },
        },
        configured: true,
        ...actions,
    };
    const markup = renderToStaticMarkup(
        React.createElement(ctx.slots.registered.component, { ...props, keyConfigured: false }),
    );
    // The card is the provider editor body: key and catalog are shown directly
    // and there is no second fold inside the editor.
    assert.doesNotMatch(markup, /<details/);
    assert.match(markup, /Command Code API Key/);
    assert.match(markup, /未配置/);
    assert.match(markup, /模型/);
    assert.match(markup, /刷新/);
    assert.match(markup, /保存/);
    assert.doesNotMatch(markup, /清除/);

    const configuredMarkup = renderToStaticMarkup(
        React.createElement(ctx.slots.registered.component, { ...props, keyConfigured: true }),
    );
    assert.match(configuredMarkup, /已配置，粘贴新的 Key 可替换/);
    assert.match(configuredMarkup, /刷新/);
    assert.match(configuredMarkup, /加载中/);
    assert.doesNotMatch(configuredMarkup, /清除/);

    assert.ok(dictionaries.commandCodeProvider.zh !== undefined);
    assert.ok(dictionaries.commandCodeProvider.en !== undefined);
});
