// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * node pack-vsix.js <repository> [--out <file>] [--base-content-url <url>] [--base-images-url <url>]
 *
 * A .vsix is a zip with the extension under extension/ and two descriptor files (make-manifest.js); VS Code needs
 * nothing else for a local install. The extension's files are the fixed list in OWN. It has no run-time packages.
 */
const cp = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const manifest = require('./make-manifest');

const OWN = ['package.json', 'extension.js', 'README.md', 'ThirdPartyNotices.txt', 'src', 'images/icon.png'];

function stage(root, dir) {
  const into = path.join(dir, 'extension');
  const files = [];
  const copy = (rel) => {
    const from = path.join(root, rel);
    const st = fs.lstatSync(from);
    if (st.isSymbolicLink()) return;
    if (st.isDirectory()) {
      for (const name of fs.readdirSync(from).sort()) copy(`${rel}/${name}`);
      return;
    }
    fs.mkdirSync(path.dirname(path.join(into, rel)), { recursive: true });
    fs.copyFileSync(from, path.join(into, rel));
    files.push(rel);
  };
  for (const rel of OWN) {
    if (!fs.existsSync(path.join(root, rel))) throw new Error(`no ${rel} in ${root}`);
    copy(rel);
  }
  fs.copyFileSync(path.join(root, 'LICENSE'), path.join(into, 'LICENSE.txt'));
  files.push('LICENSE.txt');
  return files;
}

/*
 * Marketplace pages show README.md without the files beside it, so the packed copy points its relative links at the
 * repository.
 */
function rebaseLinks(text, contentBase, imagesBase) {
  const dir = (url) => (url && !url.endsWith('/') ? `${url}/` : url);
  const [content, images] = [dir(contentBase), dir(imagesBase || contentBase)];
  return text.replace(/(!?)(\[[^\]]*\]\()([^)\s]+)/g, (all, bang, head, target) => {
    const base = bang ? images : content;
    if (!base || target.startsWith('#') || /^[a-z][a-z0-9+.-]*:/i.test(target)) return all;
    return `${bang}${head}${base}${target.replace(/^\.?\//, '')}`;
  });
}

module.exports = { stage, rebaseLinks, OWN };

if (require.main === module) {
  const args = process.argv.slice(2);
  const option = (name) => {
    const at = args.indexOf(name);
    return at >= 0 ? args.splice(at, 2)[1] || '' : '';
  };
  const outArg = option('--out');
  const contentBase = option('--base-content-url');
  const imagesBase = option('--base-images-url');
  const root = fs.realpathSync(path.resolve(args[0] || path.join(__dirname, '..')));
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  const out = path.resolve(outArg || path.join(root, 'build', `${pkg.publisher}.${pkg.name}-${pkg.version}.vsix`));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'opencode-agent-plus-pack-'));
  let status = 1;
  try {
    const files = stage(root, dir);
    if (contentBase || imagesBase) {
      const readme = path.join(dir, 'extension', 'README.md');
      fs.writeFileSync(readme, rebaseLinks(fs.readFileSync(readme, 'utf8'), contentBase, imagesBase));
    }
    manifest.write(dir);
    fs.rmSync(out, { force: true });
    const zip = cp.spawnSync('zip', ['-q', '-r', '-X', out, '[Content_Types].xml', 'extension.vsixmanifest', 'extension'], { cwd: dir, stdio: 'inherit' });
    if (zip.status === 0) {
      console.log(`${out} (${files.length} files, ${(fs.statSync(out).size / 1024).toFixed(1)} KB)`);
      status = 0;
    } else console.error(zip.error ? `pack.sh: the zip command could not run (${zip.error.code || zip.error.message}); install zip` : 'pack.sh: zip failed');
  } catch (e) {
    console.error(`pack.sh: ${e.message}`);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
  process.exit(status);
}
