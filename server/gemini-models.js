const MODEL_ID_RE = /^gemini[-a-zA-Z0-9._]*$/;

export function isValidGeminiModelId(value) {
  return typeof value === 'string' && MODEL_ID_RE.test(value);
}

export function normalizeGeminiModels(models) {
  if (!Array.isArray(models)) return [];
  return models
    .filter((model) => typeof model?.name === 'string' && /^models\\/gemini[-a-zA-Z0-9._]*$/.test(model.name))
    .filter((model) => Array.isArray(model.supportedGenerationMethods) && (
      model.supportedGenerationMethods.includes('generateContent') ||
      model.supportedGenerationMethods.includes('interactions')
    ))
    .map((model) => ({
      id: model.name.replace(/^models\\//, ''),
      displayName: String(model.displayName || model.name.replace(/^models\\//, '')).slice(0, 120),
      description: String(model.description || '').slice(0, 240),
      inputTokenLimit: Number.isFinite(model.inputTokenLimit) ? model.inputTokenLimit : null,
      outputTokenLimit: Number.isFinite(model.outputTokenLimit) ? model.outputTokenLimit : null,
      supportedGenerationMethods: model.supportedGenerationMethods
    }))
    .sort((a, b) => a.displayName.localeCompare(b.displayName));
}
