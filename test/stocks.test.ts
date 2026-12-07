import { describe, it, expect } from 'vitest';
import { tickerFromXStock } from '@/lib/stocks/reference';

describe('tickerFromXStock', () => {
  it('strips the x suffix from xStock symbols', () => {
    expect(tickerFromXStock('NVDAx')).toBe('NVDA');
    expect(tickerFromXStock('TSLAx')).toBe('TSLA');
    expect(tickerFromXStock('SPYx')).toBe('SPY');
    expect(tickerFromXStock('QQQx')).toBe('QQQ');
  });

  it('returns null for empty or non-ticker input', () => {
    expect(tickerFromXStock('')).toBeNull();
    expect(tickerFromXStock('x')).toBeNull();
  });
});
