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
  it('does nothing on unknown input', () => {
    expect(parseCommand('hello world', ctx()).action).toBeNull();
  });
});

import { parseHandoffCommand } from '../handoffCommands';
describe('voice dictation with punctuation and capitals', () => {
  const ctx = { suggestedProtocolId: null, activeProtocolId: null, nextStepIndex: null, fieldValues: { incident: null, patients: null, conscious: null, breathing: null, bleeding: null, location: 'Isanpur', callback: null } };
  it('handles punctuation, capitals, English and Devanagari', () => {
    expect(parseCommand('Not breathing.', ctx).action).toMatchObject({ type: 'CONFIRM_FIELD', field: 'breathing', value: 'no' });
    expect(parseCommand('Unconscious.', ctx).action).toMatchObject({ type: 'CONFIRM_FIELD', field: 'conscious', value: 'no' });
    expect(parseCommand('Location confirm.', ctx).action).toMatchObject({ type: 'CONFIRM_FIELD', field: 'location' });
    expect(parseCommand('सांस नहीं।', ctx).action).toMatchObject({ type: 'CONFIRM_FIELD', field: 'breathing', value: 'no' });
    expect(parseHandoffCommand('Please dispatch.')).toBe('dispatch');
    expect(parseHandoffCommand('Correction approve!')).toBe('approve');
  });
});
