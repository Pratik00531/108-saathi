import { toLang } from '../transcribe';

describe('automatic language per sentence', () => {
  it('recognises English, Hinglish, Hindi and Gujarati', () => {
    expect(toLang('eng', 'Please help, my father fell down and he is not breathing')).toBe('en');
    expect(toLang('hin', 'Bhaiya jaldi aao, mere papa gir gaye hain')).toBe('mix');
    expect(toLang('hin', 'सर से बहुत खून निकल रहा है')).toBe('hi');
    expect(toLang('guj', 'મારી પત્નીને દુખાવો શરૂ થયો છે')).toBe('gu');
    expect(toLang('hin', 'मेरे papa को chest pain हो रहा है')).toBe('mix');
    // Gujarati that the engine wrote in Devanagari or Roman
    expect(toLang('mar', 'हाँ, ते भान मा छे, वात करे छे')).toBe('gu');
    expect(toLang('eng', 'Shwaas le chhe pan dukhavo bau chhe')).toBe('gu');
  });
});
