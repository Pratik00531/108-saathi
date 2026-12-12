import { describe, expect, it } from 'vitest';
// @ts-expect-error JS module
import { isOutOfScopeScript, EXPECTED_LANGS } from '../../../server/asrProviders.mjs';

describe('noise heard as another language never becomes caller words', () => {
  it('flags Russian, Turkish, Arabic, Chinese as out of scope', () => {
    for (const t of ['Соедините.', 'Я с вами.', 'Хорошо.', 'Yok, boş. Tamam, lütfen kapatın.', 'Sağ olasın.', 'Benim otağımda da bir şey yok.', 'مرحبا', '你好']) {
      expect(isOutOfScopeScript(t), t).toBe(true);
    }
  });
  it('keeps English, Hinglish, Hindi, Gujarati and mixed script', () => {
    for (const t of ['Hello, can you hear me?', 'Papa saans nahi le rahe', 'नानी जी ज़मीन पे पड़ी हैं', 'મારા પપ્પા ભાનમાં નથી', 'Uncle को दिल का दौरा पड़ा है', 'Call back 98765 43210', 'ok']) {
      expect(isOutOfScopeScript(t), t).toBe(false);
    }
  });
  it('asks the engine for Hindi, Gujarati and English by default', () => {
    expect(EXPECTED_LANGS).toEqual(['en', 'hi', 'gu']);
  });
});
