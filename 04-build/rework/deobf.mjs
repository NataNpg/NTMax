import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const srcDir = process.argv[2];
const outDir = process.argv[3];
fs.mkdirSync(outDir, { recursive: true });

function scanBalanced(src, startIdx, openCh, closeCh) {
  let depth = 0, i = startIdx, str = null, esc = false;
  for (; i < src.length; i++) {
    const ch = src[i];
    if (str) {
      if (esc) { esc = false; continue; }
      if (ch === '\\') { esc = true; continue; }
      if (ch === str) str = null;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === '`') { str = ch; continue; }
    if (ch === openCh) depth++;
    else if (ch === closeCh) { depth--; if (depth === 0) return i; }
  }
  return -1;
}
function extractFn(src, name) {
  const re = new RegExp(`function\\s+${name.replace(/\$/g,'\\$')}\\s*\\([^)]*\\)\\s*\\{`);
  const m = re.exec(src);
  if (!m) return null;
  const open = src.indexOf('{', m.index);
  const end = scanBalanced(src, open, '{', '}');
  if (end < 0) return null;
  return src.slice(m.index, end + 1);
}

for (const fn of fs.readdirSync(srcDir)) {
  if (!fn.endsWith('.js')) continue;
  let src = fs.readFileSync(path.join(srcDir, fn), 'utf8');
  const names = new Set();
  for (const m of src.matchAll(/function\s+(_[A-Za-z0-9]+)_b\s*\(/g)) names.add(m[1]);
  let total = 0;
  for (const name of names) {
    const fa = extractFn(src, `${name}_a`);
    const fb = extractFn(src, `${name}_b`);
    if (!fa || !fb) { console.error('MISSING', fn, name, !!fa, !!fb); continue; }
    let rot = '';
    const endTag = `}(${name}_a,`;
    const pos = src.indexOf(endTag);
    if (pos >= 0) {
      // rotation IIFE text: function(a,b){...}(name_a,0x...)
      let s = src.lastIndexOf('(function(a,b){', pos);
      if (s >= 0) {
        s += 1;
        const ob = src.indexOf('{', s);
        const be = scanBalanced(src, ob, '{', '}');
        if (be > 0 && src[be + 1] === '(') {
          const pe = scanBalanced(src, be + 1, '(', ')');
          if (pe > 0) rot = src.slice(s, pe + 1);
        }
      }
    }
    const ctx = { parseInt, Math };
    vm.createContext(ctx);
    try {
      ctx.__src = fa + '\n' + fb + '\n(' + rot + ');';
      vm.runInContext(ctx.__src, ctx);
    } catch (e) { console.error('EVALERR', fn, name, e.message); continue; }
    const aliases = new Set([`${name}_b`]);
    let grew = true;
    while (grew) {
      grew = false;
      const alt = [...aliases].map(a => a.replace(/\$/g, '\\$')).join('|');
      const reAs = new RegExp(`([A-Za-z_$][\\w$]*)\\s*=\\s*(?:${alt})\\b`, 'g');
      for (const am of src.matchAll(reAs)) { if (!aliases.has(am[1])) { aliases.add(am[1]); grew = true; } }
    }
    for (const al of aliases) {
      const callRe = new RegExp(`(?<![\\w$.])${al.replace(/\$/g,'\\$')}\\((0x[0-9a-fA-F]+)\\)`, 'g');
      src = src.replace(callRe, (all, hex) => {
        try {
          const v = ctx[`${name}_b`](parseInt(hex, 16));
          if (typeof v !== 'string') return all;
          total++;
          return JSON.stringify(v);
        } catch (e) { return all; }
      });
    }
  }
  fs.writeFileSync(path.join(outDir, fn), src);
  console.log(fn, 'replaced', total);
}
