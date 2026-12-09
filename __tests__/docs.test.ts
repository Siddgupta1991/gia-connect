import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { renderPrivacyMarkdown } from '../src/content/privacyMarkdown';

// docs/privacy.md is the web copy of the in-app policy. Regenerate: UPDATE_DOCS=1 npx vitest run __tests__/docs.test.ts
describe('web privacy page', () => {
  it('matches the policy shown in the app', () => {
    const want = renderPrivacyMarkdown();
    if (process.env.UPDATE_DOCS) writeFileSync('docs/privacy.md', want);
    expect(existsSync('docs/privacy.md') ? readFileSync('docs/privacy.md', 'utf8') : '').toBe(want);
  });
});
