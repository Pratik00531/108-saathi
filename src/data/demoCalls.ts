import raw from './demo-calls.json';
import type { Lang, Speaker } from '../engine/types';

export interface DemoLine {
  t: number;
  speaker: Speaker;
  text: string;
  speak: string;
  lang: Lang;
  confidence: number;
  noise?: number;
  /** [scripted] dispatcher/crew action run after this line (demo only). */
  command?: string;
}

export interface DemoCall {
  id: string;
  title: string;
  description: string;
  caller: string;
  noise: number;
  lines: DemoLine[];
}

/** Synthetic demo calls only. No real caller or patient data. */
export const DEMO_CALLS = raw as DemoCall[];
