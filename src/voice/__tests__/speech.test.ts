import { describe, expect, it } from 'vitest';
import { looksLikeHindi, speechLangFor } from '../speech';

describe('speech language helpers', () => {
  it('maps UI language codes to Indian Web Speech locales with en-IN default', () => {
    expect(speechLangFor('en')).toBe('en-IN');
    expect(speechLangFor('hi')).toBe('hi-IN');
    expect(speechLangFor('gu')).toBe('gu-IN');
  });

  it('does not misclassify ordinary English emergency sentences as Hindi', () => {
    expect(looksLikeHindi('Hello, my dad had an accident, heavy bleeding')).toBe(false);
    expect(looksLikeHindi('Please help, a man is choking in Koramangala')).toBe(false);
    expect(looksLikeHindi('My father is unconscious and not breathing')).toBe(false);
  });

  it('detects Devanagari and Romanized Hindi speech so browser STT can auto-switch to hi-IN', () => {
    expect(looksLikeHindi('मेरा भाई गिर गया')).toBe(true);
    expect(looksLikeHindi('Mera bhai gir gaya, bahut khoon nikal raha hai')).toBe(true);
    expect(looksLikeHindi('Papa saans nahi le rahe hain')).toBe(true);
  });
});
