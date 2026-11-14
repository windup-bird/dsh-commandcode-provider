import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import test from 'node:test';

import { CommandCodeAdapter } from '../lib/adapter.js';
import { LlmError } from '@deepseek-ai/dsh-llm';

async function withGateway(handler, run) {
    const server = createServer(async (req, res) => {
        try {
            await handler(req, res);
        } catch (error) {
            res.writeHead(500, { 'content-type': 'application/json' });
            res.end(JSON.stringify({ error: { message: String(error) } }));
        }
    });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const { port } = server.address();
    try {
        return await run(`http://127.0.0.1:${port}`);
    } finally {
        server.close();
        await once(server, 'close');
    }
}

function adapterFor(baseURL) {
    return new CommandCodeAdapter({
        displayName: 'Command Code',
        baseURL,
        maxTokens: 4096,
        defaultContextWindow: 100000,
        maxRequestImageBytes: 2_097_152,
        retryPolicy: undefined,
        http1: false,
        models: () => [
            {
                id: 'test-model',
                name: 'Test Model',
                contextWindow: 100000,
                imageInput: false,
                efforts: ['low', 'high'],
            },
        ],
        resolveApiKey: async () => 'user_test_key',
    });
}

function baseOptions(overrides = {}) {
    return {
        provider: 'commandcode',
        model: 'test-model',
        maxTokens: 128,
        messages: [{ role: 'user', content: [{ type: 'text', text: 'hi' }] }],
        ...overrides,
    };
}

async function collect(stream) {
    const chunks = [];
    for await (const chunk of stream) chunks.push(chunk);
    return chunks;
}

test('streams text, usage, and finish from the gateway', async () => {
    let capturedBody;
    let capturedHeaders;
    await withGateway(async (req, res) => {
        capturedHeaders = req.headers;
        const pieces = [];
        for await (const piece of req) pieces.push(piece);
        capturedBody = JSON.parse(Buffer.concat(pieces).toString('utf8'));
        res.writeHead(200, { 'content-type': 'application/x-ndjson' });
        res.end(
            [
                { type: 'text-start' },
                { type: 'text-delta', text: 'hello ' },
                { type: 'text-delta', text: 'world' },
                { type: 'text-end' },
                {
                    type: 'finish-step',
                    usage: {
                        inputTokens: 10,
                        outputTokens: 2,
                        inputTokenDetails: { noCacheTokens: 10, cacheReadTokens: 0 },
                        outputTokenDetails: { textTokens: 2 },
                    },
                },
                { type: 'finish', finishReason: 'stop' },
            ]
                .map((event) => JSON.stringify(event))
                .join('\n') + '\n',
        );
    }, async (baseURL) => {
        const adapter = adapterFor(baseURL);
        const chunks = await collect(adapter.stream(baseOptions()));

        assert.equal(capturedHeaders.authorization, 'Bearer user_test_key');
        assert.ok(capturedHeaders['x-command-code-version']);
        assert.equal(capturedBody.params.model, 'test-model');
        assert.equal(capturedBody.params.messages[0].role, 'user');
        assert.equal(capturedBody.params.messages[0].content, 'hi');
        assert.equal(capturedBody.params.max_tokens, 128);

        const text = chunks
            .filter((chunk) => chunk.type === 'text-delta')
            .map((chunk) => chunk.text)
            .join('');
        assert.equal(text, 'hello world');
        assert.ok(chunks.some((chunk) => chunk.type === 'block-start' && chunk.blockType === 'text'));
        assert.ok(chunks.some((chunk) => chunk.type === 'block-end' && chunk.block.type === 'text'));
        const usage = chunks.find((chunk) => chunk.type === 'usage');
        assert.deepEqual(usage.usage, {
            inputTokens: 10,
            outputTokens: 2,
            cacheReadTokens: 0,
        });
        const finish = chunks.find((chunk) => chunk.type === 'finish');
        assert.deepEqual(finish.reason, { kind: 'stop' });
    });
});

test('maps a tool call into a complete harness block', async () => {
    await withGateway(async (req, res) => {
        for await (const _ of req) {
            // drain
        }
        res.writeHead(200, { 'content-type': 'application/x-ndjson' });
        res.end(
            [
                { type: 'tool-call', toolCallId: 'call_1', toolName: 'lookup', input: { q: 'x' } },
                { type: 'finish', finishReason: 'tool_calls' },
            ]
                .map((event) => JSON.stringify(event))
                .join('\n') + '\n',
        );
    }, async (baseURL) => {
        const adapter = adapterFor(baseURL);
        const chunks = await collect(adapter.stream(baseOptions()));
        const start = chunks.find((chunk) => chunk.type === 'block-start' && chunk.blockType === 'tool-call');
        assert.ok(start);
        const delta = chunks.find((chunk) => chunk.type === 'tool-call-delta');
        assert.equal(delta.id, 'call_1');
        assert.equal(delta.name, 'lookup');
        assert.equal(delta.argumentsDelta, '{"q":"x"}');
        const end = chunks.find((chunk) => chunk.type === 'block-end' && chunk.block.type === 'tool-call');
        assert.equal(end.block.id, 'call_1');
        assert.equal(end.block.name, 'lookup');
        assert.deepEqual(JSON.parse(end.block.arguments), { q: 'x' });
        assert.deepEqual(chunks.find((chunk) => chunk.type === 'finish').reason, { kind: 'tool-calls' });
    });
});

test('maps gateway HTTP failures to stable LlmError codes', async () => {
    await withGateway(async (req, res) => {
        for await (const _ of req) {
            // drain
        }
        res.writeHead(403, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ success: false, error: { code: 'upgrade_required', message: 'upgrade required' } }));
    }, async (baseURL) => {
        const adapter = adapterFor(baseURL);
        await assert.rejects(
            collect(adapter.stream(baseOptions())),
            (error) => error instanceof LlmError && error.code === 'PERMISSION',
        );
    });
});

test('maps an in-stream error event', async () => {
    await withGateway(async (req, res) => {
        for await (const _ of req) {
            // drain
        }
        res.writeHead(200, { 'content-type': 'application/x-ndjson' });
        res.end(
            JSON.stringify({
                type: 'error',
                error: { message: 'rate limited', statusCode: 429 },
            }) + '\n',
        );
    }, async (baseURL) => {
        const adapter = adapterFor(baseURL);
        await assert.rejects(
            collect(adapter.stream(baseOptions())),
            (error) => error instanceof LlmError && error.code === 'RATE_LIMIT',
        );
    });
});
