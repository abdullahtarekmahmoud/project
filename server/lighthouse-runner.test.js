import test from 'node:test';
import assert from 'node:assert/strict';
import { runLighthouse } from './lighthouse-runner.js';

test('Lighthouse runner rejects private and non-HTTP targets before launching Chrome', () => {
  assert.throws(() => runLighthouse('http://127.0.0.1:3000', { outputDir: '/tmp/fresnel-test' }), /Private and loopback/);
  assert.throws(() => runLighthouse('file:///etc/passwd', { outputDir: '/tmp/fresnel-test' }), /Only public HTTP/);
});

test('Lighthouse runner requires an output directory', () => {
  assert.throws(() => runLighthouse('https://example.com'), /output directory/);
});
