import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeGeminiModels, isValidGeminiModelId } from './gemini-models.js';

test('Gemini model discovery normalizes only callable Gemini generation models', () => {
  const models = normalizeGeminiModels([
    { name: 'models/gemini-3.8-flash', displayName: 'Gemini 3.8 Flash', supportedGenerationMethods: ['generateContent'] },
    { name: 'models/text-embedding-004', displayName: 'Embedding', supportedGenerationMethods: ['embedContent'] },
    { name: 'models/gemini-3.5-flash-lite', supportedGenerationMethods: ['generateContent'] },
    { name: 'models/gemini-unsupported', supportedGenerationMethods: ['countTokens'] }
  ]);
  assert.deepEqual(models.map((model) => model.id), ['gemini-3.5-flash-lite', 'gemini-3.8-flash']);
  assert.equal(models[0].displayName, 'gemini-3.5-flash-lite');
  assert.equal(isValidGeminiModelId('gemini-3.8-flash'), true);
  assert.equal(isValidGeminiModelId('models/gemini-3.8-flash'), false);
  assert.equal(isValidGeminiModelId('text-embedding-004'), false);
});
