import { describe, it, expect } from 'vitest';
import { basisPct } from '@/lib/derivatives/funding';

describe('basisPct', () => {
  it('is positive when the perp trades above spot (contango)', () => {
    expect(basisPct(102, 100)).toBeCloseTo(2, 6);
  });
  it('is negative when the perp trades below spot (backwardation)', () => {
    expect(basisPct(98, 100)).toBeCloseTo(-2, 6);
  });
  it('is 0 when spot or perp price is missing', () => {
    expect(basisPct(100, 0)).toBe(0);
    expect(basisPct(0, 100)).toBe(0);
  });
});
