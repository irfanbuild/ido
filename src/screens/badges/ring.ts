// The maths of a badge's progress ring, pure so a test can check it.
export const RING_SIZE = 46;
export const RING_WIDTH = 5;
export const RING_R = (RING_SIZE - RING_WIDTH) / 2;

export function ringArc(part: number): { arc: number; circumference: number; percent: number } {
  const p = Math.min(1, Math.max(0, part));
  const circumference = 2 * Math.PI * RING_R;
  return { arc: p * circumference, circumference, percent: p < 1 ? Math.min(99, Math.round(p * 100)) : 100 };
}
