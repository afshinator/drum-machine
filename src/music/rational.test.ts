import {
  addRationals,
  compareRationals,
  divideRationals,
  MAX_RATIONAL_TERM,
  makeRational,
  rationalEquals,
} from './rational';

describe('exact rationals', () => {
  it('normalizes equivalent fractions to one canonical form', () => {
    expect(makeRational(2, 4)).toEqual({ numerator: 1, denominator: 2 });
    expect(makeRational(0, 7)).toEqual({ numerator: 0, denominator: 1 });
    expect(makeRational(-3, 9)).toEqual({ numerator: -1, denominator: 3 });
  });

  it('compares non-integer positions exactly without float rounding', () => {
    // Hand-derived: 1/3 = 2/6, 1/3 < 2/5 (5 < 6 after cross-multiplying), 2/3 > 3/5 (10 > 9).
    expect(rationalEquals(makeRational(1, 3), makeRational(2, 6))).toBe(true);
    expect(compareRationals(makeRational(1, 3), makeRational(2, 5))).toBe(-1);
    expect(compareRationals(makeRational(2, 3), makeRational(3, 5))).toBe(1);
    expect(compareRationals(makeRational(5, 5), makeRational(1, 1))).toBe(0);
  });

  it('adds and divides exact rationals (1/3 + 2/3 = 1)', () => {
    expect(addRationals(makeRational(1, 3), makeRational(2, 3))).toEqual({
      numerator: 1,
      denominator: 1,
    });
    expect(addRationals(makeRational(1, 6), makeRational(1, 3))).toEqual({
      numerator: 1,
      denominator: 2,
    });
    // 3/2 beats over a 4-beat bar = 3/8 of the bar.
    expect(divideRationals(makeRational(3, 2), makeRational(4, 1))).toEqual({
      numerator: 3,
      denominator: 8,
    });
  });

  it('keeps cross-products exact at the supported bound', () => {
    const nearMax = MAX_RATIONAL_TERM - 1;
    const oneLess = MAX_RATIONAL_TERM - 2;
    // (B-1)/(B) vs (B-2)/(B-1): cross-products are (B-1)^2 and (B-2)*B, differing by exactly 1.
    expect(
      compareRationals(makeRational(nearMax, MAX_RATIONAL_TERM), makeRational(oneLess, nearMax)),
    ).toBe(1);
    // Numerator (B-1)*B + 1*B = B^2 = 4,503,599,493,152,769 is exact in a JavaScript number.
    expect(
      addRationals(makeRational(nearMax, MAX_RATIONAL_TERM), makeRational(1, MAX_RATIONAL_TERM)),
    ).toEqual({ numerator: 1, denominator: 1 });
    expect(makeRational(MAX_RATIONAL_TERM, MAX_RATIONAL_TERM)).toEqual({
      numerator: 1,
      denominator: 1,
    });
  });

  it('rejects non-integers, non-positive denominators and values beyond the exact bound', () => {
    expect(() => makeRational(1.5, 2)).toThrow(/numerator must be an integer/);
    expect(() => makeRational(1, 0)).toThrow(/denominator must be positive/);
    expect(() => makeRational(1, -2)).toThrow(/denominator must be positive/);
    expect(() => makeRational(1, 2.5)).toThrow(/denominator must be an integer/);
    expect(() => makeRational(MAX_RATIONAL_TERM + 1, 1)).toThrow(/exact bound/);
    expect(() => makeRational(1, MAX_RATIONAL_TERM + 1)).toThrow(/exact bound/);
    expect(() =>
      addRationals(
        makeRational(MAX_RATIONAL_TERM - 1, MAX_RATIONAL_TERM),
        makeRational(MAX_RATIONAL_TERM - 1, MAX_RATIONAL_TERM),
      ),
    ).toThrow(/exact bound/);
  });

  it('rejects division by zero', () => {
    expect(() => divideRationals(makeRational(1, 1), makeRational(0, 1))).toThrow(
      /cannot divide by a zero rational/,
    );
  });
});
