/**
 * What a visitor is shown for each of the 15 specialist types: its name and
 * one fixed line saying what that kind of specialist looks at. The line is a
 * standing description, not a report of what the model is thinking.
 *
 * Copy rule (owner, 2026-12-31): the panel is always "AI specialists", and a
 * single member is "your AI neurologist", never a bare "neurologist". A plain
 * name is used only for a real doctor the visitor should go and see.
 */
import type { PanelMember, SpecialistId } from './types';

const LABELS: Record<string, { label: string; brief: string }> = {
  neurologist: { label: 'Neurologist', brief: 'The brain, nerves and muscles' },
  rheumatologist: { label: 'Rheumatologist', brief: 'Joints, and conditions where the body attacks its own tissue' },
  cardiologist: { label: 'Cardiologist', brief: 'The heart and circulation' },
  immunologist: { label: 'Immunologist', brief: 'The immune system, allergies and autoimmune patterns' },
  endocrinologist: { label: 'Endocrinologist', brief: 'Hormones, the thyroid and metabolism' },
  gastroenterologist: { label: 'Gastroenterologist', brief: 'The gut, liver and digestion' },
  geneticist: { label: 'Geneticist', brief: 'Inherited conditions, including ones that show up in adults' },
  hematologist: { label: 'Hematologist', brief: 'The blood and bone marrow' },
  psychiatrist: { label: 'Psychiatrist', brief: 'Mood, thinking and sleep, and how they affect the body' },
  oncologist: { label: 'Oncologist', brief: 'Cancers and conditions that can look like them' },
  pulmonologist: { label: 'Pulmonologist', brief: 'The lungs and breathing' },
  nephrologist: { label: 'Nephrologist', brief: 'The kidneys' },
  ophthalmologist: { label: 'Ophthalmologist', brief: 'The eyes and vision' },
  dermatologist: { label: 'Dermatologist', brief: 'The skin, hair and nails' },
  'general-internist': { label: 'General internist', brief: 'The whole picture, with common explanations checked first' },
};

/** The two that review every case. */
export const EVERY_CASE: SpecialistId[] = ['geneticist', 'general-internist'];

export function specialistLabel(type: SpecialistId): string {
  return LABELS[type]?.label ?? type.replace(/-/g, ' ').replace(/^\w/, (c) => c.toUpperCase());
}

/** "AI neurologist", for "From your AI neurologist". */
export function aiSpecialistName(type: SpecialistId): string {
  return `AI ${specialistLabel(type).toLowerCase()}`;
}

export function panelMember(type: SpecialistId): PanelMember {
  return {
    type,
    label: specialistLabel(type),
    every: EVERY_CASE.includes(type),
    brief: LABELS[type]?.brief ?? 'Reviews your case from its own field',
  };
}
