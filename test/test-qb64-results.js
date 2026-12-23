'use strict';

/**
 * Compares the built-in transpiler with QB64 2.1 and QB64-PE 4.8.1.
 *
 * test/fixtures/qb64-results.txt and qb64pe-results.txt hold small programs
 * together with what the real compiler printed for them. Every program runs in a process and a folder
 * of its own, a few at a time.
 */

const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');

const Transpiler = require('../src/compiler/parser');

// Compiled tests run from out/test; the fixtures stay in test/fixtures.
const FIXTURES = ['qb64-results.txt', 'qb64pe-results.txt'].map((name) =>
  path.join(__dirname, '..', '..', 'test', 'fixtures', name),
);
const TIMEOUT_MS = 20000;
const WORKERS = 4;

console.log('\n🧪 QB64 Result Tests\n');

/** @returns {{name: string, source: string, expected: string}[]} */
function readPrograms() {
  return FIXTURES
    .flatMap((file) => fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n').split(/^## /m).slice(1))
    .map((block) => {
      const nameEnd = block.indexOf('\n');
      const resultStart = block.lastIndexOf('\n=> ');
      return {
        name: block.slice(0, nameEnd),
        source: block.slice(nameEnd + 1, resultStart),
        expected: block.slice(resultStart + 4).trim(),
      };
    });
}

/** @returns {Promise<string>} what the program printed, one character per byte */
function run(source, folder) {
  const script = path.join(folder, 'program.js');
  fs.writeFileSync(script, new Transpiler().transpile(source, 'node'));
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [script], { cwd: folder, timeout: TIMEOUT_MS });
    let output = '';
    let errors = '';
    child.stdout.setEncoding('latin1').on('data', (text) => (output += text));
    child.stderr.setEncoding('utf8').on('data', (text) => (errors += text));
    child.on('error', reject);
    child.on('close', (_code, signal) => {
      if (signal) reject(new Error(`did not finish within ${TIMEOUT_MS} ms`));
      else resolve(output.replace(/\r/g, '') + errors);
    });
    child.stdin.end();
  });
}

async function main() {
  const programs = readPrograms();
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'qbasic-nexus-results-'));
  let next = 0;
  let passed = 0;
  let failed = 0;

  async function work() {
    while (next < programs.length) {
      const index = next++;
      const { name, source, expected } = programs[index];
      const folder = path.join(root, String(index));
      fs.mkdirSync(folder);
      try {
        const output = await run(source, folder);
        const actual = expected.startsWith('sha1:')
          ? `sha1:${crypto.createHash('sha1').update(output, 'latin1').digest('hex')}`
          : JSON.stringify(output);
        if (actual !== expected) throw new Error(`\n     QB64: ${expected}\n     here: ${actual}`);
        console.log(`  ✅ ${name}`);
        passed++;
      } catch (error) {
        console.log(`  ❌ ${name}: ${error.message}`);
        failed++;
      }
    }
  }

  try {
    await Promise.all(Array.from({ length: WORKERS }, work));
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }

  console.log(`\n📊 Results: ${passed} passed, ${failed} failed`);
  if (failed > 0 || passed === 0) process.exitCode = 1;
}

main();
