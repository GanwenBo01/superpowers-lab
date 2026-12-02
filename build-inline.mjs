#!/usr/bin/env node
// Inline all <link rel="stylesheet"> and the ES-module entry (plus its relative
// imports) into a single self-contained HTML file.
//
// Usage: node build-inline.mjs [inputHtml] [outputHtml]
// Defaults: index.html -> dist/index.html

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve, basename } from 'node:path';

const ROOT = process.cwd();
const inputHtml = resolve(ROOT, process.argv[2] || 'index.html');
const outputHtml = resolve(ROOT, process.argv[3] || 'dist/index.html');

const IMPORT_RE = /import\s+\{([\s\S]*?)\}\s+from\s+['"]([^'"]+)['"];?/g;

function extractExports(body) {
  const names = new Set();
  const patterns = [
    /export\s+(?:async\s+)?function\s+([A-Za-z_$][\w$]*)/g,
    /export\s+(?:const|let|var)\s+([A-Za-z_$][\w$]*)/g,
    /export\s+class\s+([A-Za-z_$][\w$]*)/g,
  ];
  for (const re of patterns) {
    for (const m of body.matchAll(re)) names.add(m[1]);
  }
  return [...names];
}

const cache = new Map();

function loadModule(absPath) {
  if (cache.has(absPath)) return cache.get(absPath);
  const src = readFileSync(absPath, 'utf8');
  const imports = [];

  const body = src.replace(IMPORT_RE, (_full, names, spec) => {
    imports.push({
      names: names.split(',').map((s) => s.trim()).filter(Boolean),
      spec,
      absPath: resolve(dirname(absPath), spec),
    });
    return '';
  });

  const exports = extractExports(body);
  // Strip only statement-level `export ` (line start) to avoid touching strings.
  const cleanBody = body.replace(/(^|\n)\s*export\s+/g, '$1');

  const mod = { absPath, body: cleanBody, imports, exports };
  cache.set(absPath, mod);
  for (const imp of imports) loadModule(imp.absPath);
  return mod;
}

// Post-order DFS => dependencies come before dependents.
function topoOrder(absPath, seen = new Set(), order = []) {
  if (seen.has(absPath)) return order;
  seen.add(absPath);
  const mod = loadModule(absPath);
  for (const imp of mod.imports) topoOrder(imp.absPath, seen, order);
  order.push(mod);
  return order;
}

function buildBundle(entryAbs) {
  const order = topoOrder(entryAbs);

  // Assign a unique module key per file (basename without extension).
  const keyByPath = new Map();
  const used = new Set();
  for (const mod of order) {
    let key = basename(mod.absPath).replace(/\.m?js$/, '');
    let unique = key;
    let i = 2;
    while (used.has(unique)) unique = `${key}${i++}`;
    used.add(unique);
    keyByPath.set(mod.absPath, unique);
  }

  let out = 'const __modules = {};\n';
  for (const mod of order) {
    const key = keyByPath.get(mod.absPath);
    const depLines = mod.imports
      .map((imp) => {
        const depKey = keyByPath.get(imp.absPath);
        return `  const { ${imp.names.join(', ')} } = __modules[${JSON.stringify(depKey)}];`;
      })
      .join('\n');
    const ret = mod.exports.length ? `  return { ${mod.exports.join(', ')} };` : '';
    out += `__modules[${JSON.stringify(key)}] = (function () {\n${depLines}\n${mod.body}\n${ret}\n})();\n`;
  }
  return `(function () {\n'use strict';\n${out}})();\n`;
}

function replaceOnce(html, re, replacer) {
  if (!re.test(html)) return html;
  return html.replace(re, replacer);
}

let html = readFileSync(inputHtml, 'utf8');

// 1) Inline stylesheet(s).
html = html.replace(
  /<link\b[^>]*\brel=["']stylesheet["'][^>]*\bhref=["']([^"']+)["'][^>]*>/gi,
  (_m, href) => {
    const css = readFileSync(resolve(dirname(inputHtml), href), 'utf8');
    return `<style>\n${css}\n</style>`;
  },
);

// 2) Inline the module entry + its dependency graph.
const scriptRe = /<script\b[^>]*\btype=["']module["'][^>]*\bsrc=["']([^"']+)["'][^>]*><\/script>/i;
const scriptMatch = html.match(scriptRe);
if (!scriptMatch) {
  console.error('No <script type="module" src="..."> found in', inputHtml);
  process.exit(1);
}
const entryAbs = resolve(dirname(inputHtml), scriptMatch[1]);
const bundle = buildBundle(entryAbs);
html = replaceOnce(html, scriptRe, () => `<script>\n${bundle}</script>`);

mkdirSync(dirname(outputHtml), { recursive: true });
writeFileSync(outputHtml, html, 'utf8');

const kb = (Buffer.byteLength(html, 'utf8') / 1024).toFixed(1);
console.log(`Inlined ${cache.size} module(s) + CSS -> ${outputHtml} (${kb} KB)`);
