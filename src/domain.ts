export type SlotId = 'morning' | 'midday' | 'afternoon';
export type Verdict = 'ALLOW' | 'CONFLICT' | 'NEEDS_CLARIFICATION';
export const reasons = {
  ALLOW: 'QUIET_ACTIVITY',
  CONFLICT: 'AUDIBLE_ACTIVITY',
  NEEDS_CLARIFICATION: 'SOUND_UNSPECIFIED',
} as const;
export interface Slot { id: SlotId; time: string; title: string; incumbent: string; booking: string }
export interface Decision {
  id: string; actor: string; slot: SlotId; activity: string; booking: string;
  verdict: Verdict; reason: typeof reasons[Verdict];
}

export const policy = 'Quiet Co-use v1. Activities must not require speech audible to the incumbent group or audible media. Silent individual work and headphone listening are permitted.';
export const demoSlots: Slot[] = [
  { id: 'morning', time: '09:00–10:00', title: 'Exam preparation', incumbent: 'Individual revision. The group needs quiet throughout the session.', booking: '' },
  { id: 'midday', time: '11:30–12:30', title: 'Silent reading club', incumbent: 'Participants read silently and need quiet throughout the session.', booking: '' },
  { id: 'afternoon', time: '14:00–15:00', title: 'Independent study', incumbent: 'Participants study individually and need quiet throughout the session.', booking: '' },
];
export const scenarios: Record<SlotId, { name: string; activity: string; verdict: Verdict }> = {
  morning: { name: 'Silent laptop work', activity: 'Two visitors will work silently on muted laptops. They will use headphones and take calls outside the room.', verdict: 'ALLOW' },
  midday: { name: 'Pronunciation practice', activity: 'A Spanish pronunciation workshop where attendees repeat each phrase aloud and give each other verbal feedback.', verdict: 'CONFLICT' },
  afternoon: { name: 'Workshop format TBD', activity: 'A small group will run a planning workshop. The format and sound requirements are still to be decided.', verdict: 'NEEDS_CLARIFICATION' },
};
export const outcomes: Record<Verdict, { title: string; detail: string }> = {
  ALLOW: { title: 'Co-use approved', detail: 'Silent work meets the quiet-use rule. The second booking can be assigned.' },
  CONFLICT: { title: 'Activities conflict', detail: 'Audible activity conflicts with the incumbent booking. The second seat stays open.' },
  NEEDS_CLARIFICATION: { title: 'More detail needed', detail: 'Describe whether participants will speak or play audio. The second seat stays open until a compatible request is approved.' },
};
export const normalizeActivity = (value: string) => value.replace(/[\u0009-\u000d\u001c-\u0020\u0085\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000]+/gu, ' ').replace(/^ | $/g, '');
export const isRequestId = (value: unknown): value is string => typeof value === 'string' && /^[a-f0-9]{72}$/.test(value);
export const isSlotId = (value: unknown): value is SlotId => typeof value === 'string' && Object.hasOwn(scenarios, value);
export const isVerdict = (value: unknown): value is Verdict => typeof value === 'string' && Object.hasOwn(reasons, value);

export function decisionFromRecord(value: unknown): Decision {
  const d = value as Partial<Decision> | null;
  if (!d || !isRequestId(d.id) || !isSlotId(d.slot) || !isVerdict(d.verdict) ||
      d.reason !== reasons[d.verdict] || typeof d.activity !== 'string' ||
      typeof d.actor !== 'string' || !/^0x[0-9a-f]{40}$/i.test(d.actor) ||
      d.booking !== (d.verdict === 'ALLOW' ? d.id : '')) {
    throw new Error('The finalized decision has an unexpected format.');
  }
  if (d.id.slice(0, 40) !== d.actor.slice(2).toLowerCase()) throw new Error('Decision ID does not belong to its reviewer.');
  return d as Decision;
}
