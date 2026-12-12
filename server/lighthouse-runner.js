import { spawn } from 'node:child_process';
import path from 'node:path';
import fs from 'node:fs';
import { validatePublicHttpUrl } from './live-url-probe.js';


function metric(audits, id) {
  const item = audits?.[id];
  return item && Number.isFinite(item.numericValue) ? {
    value: item.numericValue,
    displayValue: item.displayValue || String(item.numericValue),
    score: item.score ?? null
  } : null;
}

export async function runLighthouse(rawUrl, { outputDir, timeoutMs = 180000, executable } = {}) {
  if (!outputDir) throw new Error('An output directory is required.');
  const validated = await validatePublicHttpUrl(rawUrl);
  const url = new URL(validated.url);
  const out = path.resolve(outputDir);
  fs.mkdirSync(out, { recursive: true });
  const reportPath = path.join(out, 'lighthouse-' + Date.now() + '.json');
  const cli = executable || process.env.LIGHTHOUSE_CLI || 'lighthouse';
  return new Promise((resolve, reject) => {
    const child = spawn(cli, [
      url.href, '--output=json', '--output-path=' + reportPath,
      '--chrome-flags=--headless --no-sandbox', '--quiet'
    ], { shell: process.platform === 'win32' && cli.toLowerCase().endsWith('.cmd'), windowsHide: true, stdio: 'ignore' });
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error('Lighthouse run timed out after three minutes.'));
    }, timeoutMs);
    child.once('error', (error) => {
      clearTimeout(timer);
      reject(new Error(error.code === 'ENOENT'
        ? 'Lighthouse CLI was not found. Install Lighthouse CLI or configure LIGHTHOUSE_CLI, and ensure Chrome or Chromium is available.'
        : error.message));
    });
    child.once('close', (code) => {
      clearTimeout(timer);
      if (code !== 0 || !fs.existsSync(reportPath)) {
        reject(new Error('Lighthouse exited with code ' + code + '. Check that Chrome or Chromium is installed and the target is reachable.'));
        return;
      }
      try {
        const report = JSON.parse(fs.readFileSync(reportPath, 'utf8'));
        const categories = {};
        for (const [id, category] of Object.entries(report.categories || {})) {
          categories[id] = { title: category.title, score: category.score };
        }
        const audits = report.audits || {};
        resolve({
          lighthouseVersion: report.lighthouseVersion,
          requestedUrl: report.requestedUrl,
          finalDisplayedUrl: report.finalDisplayedUrl,
          fetchTime: report.fetchTime,
          categories,
          metrics: {
            FCP: metric(audits, 'first-contentful-paint'),
            LCP: metric(audits, 'largest-contentful-paint'),
            TBT: metric(audits, 'total-blocking-time'),
            CLS: metric(audits, 'cumulative-layout-shift'),
            SI: metric(audits, 'speed-index'),
            INP: metric(audits, 'interaction-to-next-paint')
          }
        });
        fs.rmSync(reportPath, { force: true });
      } catch (error) {
        reject(error);
      }
    });
  });
}
