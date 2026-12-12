import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.join(__dirname, '..');
const DIST_DIR = path.join(ROOT_DIR, 'dist', 'fresnel');
const DIST_SERVER_DIR = path.join(DIST_DIR, 'server');

function copyDirRecursive(srcDir, destDir) {
  if (!fs.existsSync(srcDir)) return;
  fs.mkdirSync(destDir, { recursive: true });
  for (const entry of fs.readdirSync(srcDir, { withFileTypes: true })) {
    const srcPath = path.join(srcDir, entry.name);
    const destPath = path.join(destDir, entry.name);
    if (entry.isDirectory()) {
      copyDirRecursive(srcPath, destPath);
    } else if (entry.isFile()) {
      fs.copyFileSync(srcPath, destPath);
    }
  }
}

function buildApp() {
  const angularJsonPath = path.join(ROOT_DIR, 'angular.json');
  const angularConfig = JSON.parse(fs.readFileSync(angularJsonPath, 'utf-8'));

  // Temporarily omit outputMode during ng build so @angular-devkit/build-angular:application
  // builds dist/fresnel/browser without requiring @angular/ssr, then restore outputMode: "server"
  // in finally so AI Studio's archive handler packages the full-stack server bundle (app.tar.gz).
  const cliConfig = structuredClone(angularConfig);
  if (cliConfig?.projects?.fresnel?.architect?.build?.options) {
    delete cliConfig.projects.fresnel.architect.build.options.outputMode;
  }

  fs.writeFileSync(angularJsonPath, JSON.stringify(cliConfig, null, 2) + '\n', 'utf-8');

  let buildStatus = 0;
  try {
    // Invoke Angular CLI through Node so this works on both Windows and Unix runners.
    const ngEntrypoint = path.join(ROOT_DIR, 'node_modules', '@angular', 'cli', 'bin', 'ng.js');
    const res = spawnSync(process.execPath, [ngEntrypoint, 'build'], {
      cwd: ROOT_DIR,
      stdio: 'inherit'
    });
    buildStatus = res.status ?? 1;
    if (res.error) {
      console.error(res.error);
      buildStatus = 1;
    }
  } finally {
    if (angularConfig?.projects?.fresnel?.architect?.build?.options) {
      angularConfig.projects.fresnel.architect.build.options.outputMode = 'server';
    }
    fs.writeFileSync(angularJsonPath, JSON.stringify(angularConfig, null, 2) + '\n', 'utf-8');
  }

  if (buildStatus !== 0) {
    process.exit(buildStatus);
  }

  // Copy backend server/, agent/, public/, server.ts, and metadata.json into dist/fresnel/
  fs.mkdirSync(DIST_SERVER_DIR, { recursive: true });
  copyDirRecursive(path.join(ROOT_DIR, 'server'), DIST_SERVER_DIR);
  copyDirRecursive(path.join(ROOT_DIR, 'agent'), path.join(DIST_DIR, 'agent'));
  copyDirRecursive(path.join(ROOT_DIR, 'public'), path.join(DIST_DIR, 'public'));

  for (const rootFile of ['server.ts', 'metadata.json', '.env.example']) {
    const srcFile = path.join(ROOT_DIR, rootFile);
    if (fs.existsSync(srcFile)) {
      fs.copyFileSync(srcFile, path.join(DIST_DIR, rootFile));
    }
  }

  // Create dist/fresnel/server/server.mjs entrypoint expected by AI Studio full-stack Angular deployment
  const serverMjsContent = `import { startFresnelServer, resolvePortAndHost } from './index.js';

const { port, host } = resolvePortAndHost();
startFresnelServer(port, host);
`;
  fs.writeFileSync(path.join(DIST_SERVER_DIR, 'server.mjs'), serverMjsContent, 'utf-8');
}

buildApp();
