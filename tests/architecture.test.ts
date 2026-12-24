import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const SRC = path.resolve(import.meta.dirname, '../src');
const SERVER = path.resolve(import.meta.dirname, '../server');

function listTsFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...listTsFiles(full));
    else if (entry.name.endsWith('.ts') || entry.name.endsWith('.tsx')) out.push(full);
  }
  return out;
}

function importsOf(file: string): string[] {
  const text = fs.readFileSync(file, 'utf8');
  const out: string[] = [];
  for (const match of text.matchAll(/from\s+['"]([^'"]+)['"]/g)) {
    if (match[1]) out.push(match[1]);
  }
  return out;
}

test('layering: core/data/sim never depend on client/server or Three.js', () => {
  const layers: Array<{ dir: string; forbidden: RegExp }> = [
    { dir: 'core', forbidden: /^(\.\.\/(data|sim|client|server)\/|three$)/ },
    { dir: 'data', forbidden: /^(\.\.\/(sim|client|server)\/|three$)/ },
    { dir: 'sim', forbidden: /^(\.\.\/(client|server)\/|three$)/ },
  ];
  for (const { dir, forbidden } of layers) {
    for (const file of listTsFiles(path.join(SRC, dir))) {
      for (const imp of importsOf(file)) {
        assert.equal(
          forbidden.test(imp),
          false,
          `${path.relative(SRC, file)} imports forbidden dependency "${imp}"`,
        );
      }
    }
  }
});

test('layer hygiene: pure modules avoid DOM/localStorage and any casts', () => {
  const dirs = ['core', 'data', 'sim'];
  for (const dir of dirs) {
    for (const file of listTsFiles(path.join(SRC, dir))) {
      const text = fs.readFileSync(file, 'utf8');
      const rel = path.relative(SRC, file);
      assert.equal(/:\s*any\b|as\s+any\b/.test(text), false, `${rel} uses any`);
      assert.equal(/\b(localStorage|sessionStorage)\b/.test(text), false, `${rel} touches storage`);
    }
  }
});

function listRuntimeFiles(): string[] {
  return [
    ...listTsFiles(path.join(SRC, 'client')),
    ...listTsFiles(path.join(SRC, 'online')),
    ...listTsFiles(SERVER),
  ];
}

test('runtime hygiene: client/online/server avoid explicit any', () => {
  for (const file of listRuntimeFiles()) {
    const text = fs.readFileSync(file, 'utf8');
    const rel = path.relative(path.resolve(import.meta.dirname, '..'), file);
    assert.equal(/:\s*any\b|as\s+any\b/.test(text), false, `${rel} uses any`);
  }
});

test('file size guard: new runtime modules stay splittable and legacy budgets only shrink', () => {
  const legacyBudgets: Record<string, number> = {
    'src/client/worldMode.ts': 960,
    'src/client/scenes.ts': 1000,
    'src/client/knight.ts': 870,
    'server/server.ts': 670,
  };
  for (const file of listRuntimeFiles()) {
    const rel = path.relative(path.resolve(import.meta.dirname, '..'), file).replace(/\\/g, '/');
    const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/).length;
    const budget = legacyBudgets[rel];
    if (budget !== undefined) {
      assert.ok(lines <= budget, `${rel} grew to ${lines} lines (budget ${budget}); split instead of growing`);
    } else {
      assert.ok(lines <= 600, `${rel} is ${lines} lines (>600); split it into focused modules`);
    }
  }
});
