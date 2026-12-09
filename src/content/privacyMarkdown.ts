import { PRIVACY_EN, PRIVACY_HI, PRIVACY_UPDATED, type PolicySection } from './privacy';

const section = (s: PolicySection) => `## ${s.title}\n\n${s.body}\n`;

/** The privacy policy as a web page (docs/privacy.md), in English then Hindi. */
export function renderPrivacyMarkdown(): string {
  return [
    '# GIA Connect privacy policy',
    '',
    `Last updated: ${PRIVACY_UPDATED}`,
    '',
    ...PRIVACY_EN.map(section),
    'To delete your account, see [Delete your GIA Connect account](delete-account.md).',
    '',
    '---',
    '',
    '# GIA Connect गोपनीयता नीति',
    '',
    ...PRIVACY_HI.map(section),
  ].join('\n');
}
