import fs from 'node:fs';
import path from 'node:path';

const src = path.resolve('src');
const files = fs
  .readdirSync(src)
  .filter((f) => f.endsWith('.tsx'))
  .map((f) => path.join(src, f));

for (const file of files) {
  let code = fs.readFileSync(file, 'utf8');
  if (!code.includes('setMessage') || !code.includes('message')) continue;
  if (file.endsWith('flash.tsx')) continue;

  let changed = false;

  if (!code.includes("from './flash.js'") && !code.includes('from "./flash.js"')) {
    // insert import after last import block line that starts with import
    const lines = code.split('\n');
    let lastImport = -1;
    for (let i = 0; i < lines.length; i++) {
      if (lines[i].startsWith('import ')) lastImport = i;
    }
    if (lastImport >= 0) {
      lines.splice(lastImport + 1, 0, "import { AlerteFlash } from './flash.js';");
      code = lines.join('\n');
      changed = true;
    }
  }

  const replacements = [
    [/{message && <p className="etat">\{message\}<\/p>}/g, '<AlerteFlash message={message} />'],
    [/{message && <p className="banner">\{message\}<\/p>}/g, '<AlerteFlash message={message} />'],
    [/{message && <p className="alerte">\{message\}<\/p>}/g, '<AlerteFlash message={message} />'],
    [
      /\{message && <p className=\{\/refus\|impossible\|racine\/i\.test\(message\) \? 'alerte' : 'message'\}>\{message\}<\/p>\}/g,
      '<AlerteFlash message={message} />',
    ],
  ];

  for (const [re, to] of replacements) {
    if (re.test(code)) {
      code = code.replace(re, to);
      changed = true;
    }
  }

  // Multi-line {message && ( ... )} → AlerteFlash, drop visual block
  const multi = /\{message && \(\s*<p className="[^"]+">\{message\}<\/p>\s*\)\}/g;
  if (multi.test(code)) {
    code = code.replace(multi, '<AlerteFlash message={message} />');
    changed = true;
  }

  // If still has inline message paragraph patterns with wrapper
  const multi2 =
    /\{message && \(\s*\n\s*<p className="[^"]+">\s*\{message\}\s*<\/p>\s*\n\s*\)\}/g;
  if (multi2.test(code)) {
    code = code.replace(multi2, '<AlerteFlash message={message} />');
    changed = true;
  }

  // Fallback: if file still renders message as visible etat/alerte/banner and has AlerteFlash import but no AlerteFlash usage near top content — inject once after opening contenu/ak-card-body
  if (
    code.includes('AlerteFlash') &&
    !code.includes('<AlerteFlash message={message}') &&
    /\{message &&/.test(code)
  ) {
    // Replace remaining {message && ( ... )} blocks that only show message text
    code = code.replace(
      /\{message && \(\s*[\s\S]*?\{message\}[\s\S]*?\)\}/g,
      (block) => {
        // only replace simple message banners (short blocks)
        if (block.length > 280) return block;
        if (!/className=/.test(block)) return block;
        changed = true;
        return '<AlerteFlash message={message} />';
      },
    );
  }

  if (changed) {
    fs.writeFileSync(file, code);
    console.log('patched', path.basename(file));
  }
}
