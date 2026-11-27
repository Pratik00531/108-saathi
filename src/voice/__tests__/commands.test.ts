import { parseCommand, type CommandContext } from '../commands';

const ctx = (over: Partial<CommandContext> = {}): CommandContext => ({
  suggestedProtocolId: 'severe-bleeding',
  activeProtocolId: null,
  nextStepIndex: null,
  fieldValues: { incident: 'fall', patients: null, conscious: null, breathing: 'yes', bleeding: 'heavy', location: 'Naroda', callback: null },
  ...over,
});

describe('dispatcher commands', () => {
  it('confirms a field', () => {
    expect(parseCommand('khoon confirm', ctx()).action).toEqual({ type: 'CONFIRM_FIELD', field: 'bleeding' });
    expect(parseCommand('location confirm', ctx()).action).toEqual({ type: 'CONFIRM_FIELD', field: 'location' });
  });
  it('sets a value by voice', () => {
    expect(parseCommand('saans nahi', ctx()).action).toEqual({ type: 'CONFIRM_FIELD', field: 'breathing', value: 'no' });
    expect(parseCommand('teen log', ctx()).action).toEqual({ type: 'CONFIRM_FIELD', field: 'patients', value: '3' });
    expect(parseCommand('behosh hai', ctx()).action).toEqual({ type: 'CONFIRM_FIELD', field: 'conscious', value: 'no' });
  });
  it('marks a field wrong', () => {
    expect(parseCommand('location galat', ctx()).action).toEqual({ type: 'CLEAR_FIELD', field: 'location' });
  });
  it('confirms and rejects cards', () => {
    expect(parseCommand('card padho', ctx()).action).toEqual({ type: 'CONFIRM_PROTOCOL', id: 'severe-bleeding' });
    expect(parseCommand('card galat', ctx()).action).toEqual({ type: 'REJECT_PROTOCOL', id: 'severe-bleeding' });
    expect(parseCommand('card padho', ctx({ suggestedProtocolId: null })).action).toBeNull();
  });
  it('ticks the next step', () => {
    expect(parseCommand('step ho gaya', ctx({ activeProtocolId: 'severe-bleeding', nextStepIndex: 1 })).action).toEqual({ type: 'TICK_STEP', index: 1 });
  });
  it('overrides urgency', () => {
    expect(parseCommand('urgency critical', ctx()).action).toEqual({ type: 'OVERRIDE_URGENCY', level: 'CRITICAL' });
  });
  it('handles Wispr Flow punctuation and English commands', () => {
    expect(parseCommand('Khoon confirm.', ctx()).action).toEqual({ type: 'CONFIRM_FIELD', field: 'bleeding' });
    expect(parseCommand('Saans nahi!', ctx()).action).toEqual({ type: 'CONFIRM_FIELD', field: 'breathing', value: 'no' });
    expect(parseCommand('Card padho.', ctx()).action).toEqual({ type: 'CONFIRM_PROTOCOL', id: 'severe-bleeding' });
    expect(parseCommand('Not breathing.', ctx()).action).toEqual({ type: 'CONFIRM_FIELD', field: 'breathing', value: 'no' });
    expect(parseCommand('Unconscious.', ctx()).action).toEqual({ type: 'CONFIRM_FIELD', field: 'conscious', value: 'no' });
    expect(parseCommand('Switch card.', ctx()).action).toEqual({ type: 'CONFIRM_PROTOCOL', id: 'severe-bleeding' });
    expect(parseCommand('Next step.', ctx({ activeProtocolId: 'severe-bleeding', nextStepIndex: 2 })).action).toEqual({ type: 'TICK_STEP', index: 2 });
  });
  it('handles Devanagari and Gujarati voice commands', () => {
    expect(parseCommand('सांस नहीं।', ctx()).action).toEqual({ type: 'CONFIRM_FIELD', field: 'breathing', value: 'no' });
    expect(parseCommand('कार्ड पढ़ो', ctx()).action).toEqual({ type: 'CONFIRM_PROTOCOL', id: 'severe-bleeding' });
    expect(parseCommand('શ્વાસ નથી.', ctx()).action).toEqual({ type: 'CONFIRM_FIELD', field: 'breathing', value: 'no' });
    expect(parseCommand('કાર્ડ વાંચો', ctx()).action).toEqual({ type: 'CONFIRM_PROTOCOL', id: 'severe-bleeding' });
  });
  it('does nothing on unknown input', () => {
    expect(parseCommand('hello world', ctx()).action).toBeNull();
  });
});
