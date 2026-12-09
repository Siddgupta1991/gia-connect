import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { CATEGORIES } from '../src/domain/categories';
import { AUDIENCE_LABEL, ROLE_LABEL, SEVERITY_LABEL, STATUS_LABEL } from '../src/domain/labels';
import { HI } from '../src/i18n/hi';

function files(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) files(p, out);
    else if (/\.tsx?$/.test(name) && !name.endsWith('.d.ts')) out.push(p);
  }
  return out;
}

const sources = files('src').filter((f) => !f.includes('i18n'));
const code = sources.map((f) => readFileSync(f, 'utf8')).join('\n');
const unquote = (s: string) => s.replace(/\\'/g, "'").replace(/\\"/g, '"');

const Q = String.raw`'((?:[^'\\]|\\.)*)'`;

/** Texts the app shows: t('...') calls, label props of shared components, and error messages. */
function uiTexts(): Set<string> {
  const found = new Set<string>();
  const add = (re: RegExp) => {
    for (const m of code.matchAll(re)) found.add(unquote(m[1]));
  };
  add(new RegExp(String.raw`\bt\(\s*` + Q, 'g'));
  add(new RegExp(String.raw`\bt\(\s*\w+ === 1 \? ` + Q, 'g'));
  add(new RegExp(String.raw`\bt\(\s*\w+ === 1 \? '(?:[^'\\]|\\.)*' : ` + Q, 'g'));
  add(/\b(?:title|label|subtitle|message|confirmLabel|cancelLabel|helper|placeholder|hint)="([^"{]+)"/g);
  add(new RegExp(String.raw`new (?:DomainError|ApiError)\(\s*` + Q, 'g'));
  add(new RegExp(String.raw`\btoast\(\s*` + Q, 'g'));
  for (const c of CATEGORIES) [c.name, ...c.subCategories].forEach((x) => found.add(x));
  for (const rec of [STATUS_LABEL, SEVERITY_LABEL, ROLE_LABEL, AUDIENCE_LABEL]) Object.values(rec).forEach((x) => found.add(x));
  return found;
}

describe('Hindi', () => {
  it('has a Hindi text for everything the app shows', () => {
    const missing = [...uiTexts()].filter((s) => /[a-z]/i.test(s) && !(s in HI)).sort();
    expect(missing).toEqual([]);
  });

  it('keeps every {placeholder} in the Hindi texts', () => {
    const names = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort().join(',');
    const bad = Object.entries(HI).filter(([en, hi]) => names(en) !== names(hi));
    expect(bad).toEqual([]);
  });
});
