import test from 'node:test';
import assert from 'node:assert/strict';
import { runLighthouse } from './lighthouse-runner.js';

test('Lighthouse runner rejects private and non-HTTP targets before launching Chrome', async () => {
  await assert.rejects(() => runLighthouse('http://127.0.0.1:3000', { outputDir: '/tmp/fresnel-test' }), /Localhost|private|restricted/i);
  await assert.rejects(() => runLighthouse('file:///etc/passwd', { outputDir: '/tmp/fresnel-test' }), /Only http/);
});

test('Lighthouse runner requires an output directory', async () => {
  await assert.rejects(() => runLighthouse('https://example.com'), /output directory/);
});
