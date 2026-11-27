const { spawnSync } = require('child_process');
const path = require('path');
const pkg = require('../package.json');

const now = new Date();
const stamp = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
const configured = String(pkg.build?.artifactName || '${productName}-${version}.${ext}');
const name = configured.replace(/\$\{version\}/g, pkg.version).replace(/\$\{ext\}/g, 'exe').replace(/\.exe$/i, '') + `-${stamp}.exe`;
const cli = path.join(__dirname, '..', 'node_modules', 'electron-builder', 'out', 'cli', 'cli.js');
const result = spawnSync(process.execPath, [cli, '--win', 'nsis', `--config.artifactName=${name}`, ...process.argv.slice(2)], {
  cwd: path.join(__dirname, '..'),
  stdio: 'inherit',
  env: { ...process.env, NODE_OPTIONS: process.env.NODE_OPTIONS || '--experimental-require-module' }
});
process.exit(result.status == null ? 1 : result.status);
