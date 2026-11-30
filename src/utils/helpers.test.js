import { describe, expect, it } from 'vitest';
import {
  base64ToUtf8,
  getDataFilename,
  isReservedFilename,
  sanitizeForDisplay,
  utf8ToBase64
} from './helpers';

describe('UTF-8 base64 helpers', () => {
  it('round-trips ASCII, accented text, non-Latin scripts, and emoji', () => {
    const payload = JSON.stringify({
      members: ['José', '太郎', 'Deven'],
      expenses: [
        { description: 'Café & Ramen 🍜🍕 — naïve résumé', amount: 42.5 }
      ]
    });

    const encoded = utf8ToBase64(payload);
    expect(base64ToUtf8(encoded)).toBe(payload);
  });

  it('decodes GitHub line-wrapped base64 payloads cleanly', () => {
    const text = 'Trip to Zürich 🏔️ & Montréal';
    const encoded = utf8ToBase64(text);
    const wrapped = encoded.match(/.{1,12}/g).join('\n');

    expect(base64ToUtf8(wrapped)).toBe(text);
  });
});

describe('group filename and sanitization helpers', () => {
  it('maps default and custom group names safely', () => {
    expect(getDataFilename('default')).toBe('data.json');
    expect(getDataFilename('Trip to Smoky!')).toBe('data_trip_to_smoky.json');
    expect(getDataFilename('CON')).toBe('data_group_con.json');
    expect(getDataFilename('!!!')).toBe('data_group.json');
  });

  it('detects reserved filenames case-insensitively', () => {
    expect(isReservedFilename('aux')).toBe(true);
    expect(isReservedFilename('LPT1')).toBe(true);
    expect(isReservedFilename('trip')).toBe(false);
  });

  it('strips angle brackets for display messages', () => {
    expect(sanitizeForDisplay('<script>alert(1)</script>')).toBe('scriptalert(1)/script');
  });
});
