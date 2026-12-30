export type Rational = {
  readonly numerator: number;
  readonly denominator: number;
};

/**
 * Largest accepted numerator magnitude or denominator. With B = 2^26 - 1 every
 * cross-product (<= B^2) and cross-sum/difference (<= 2*B^2 = 2^53 - 2^28 + 2)
 * stays within Number.MAX_SAFE_INTEGER, so all intermediate arithmetic is exact.
 */
export const MAX_RATIONAL_TERM = 2 ** 26 - 1;

export function numeratorProblem(value: number): string | null {
  if (!Number.isInteger(value)) {
    return `must be an integer, received ${value}`;
  }
  if (Math.abs(value) > MAX_RATIONAL_TERM) {
    return `must be within exact bound ${MAX_RATIONAL_TERM}, received ${value}`;
  }
  return null;
}

export function denominatorProblem(value: number): string | null {
  if (!Number.isInteger(value)) {
    return `must be an integer, received ${value}`;
  }
  if (value <= 0) {
    return `must be positive, received ${value}`;
  }
  if (value > MAX_RATIONAL_TERM) {
    return `must be within exact bound ${MAX_RATIONAL_TERM}, received ${value}`;
  }
  return null;
}

function gcd(a: number, b: number): number {
  let x = Math.abs(a);
  let y = Math.abs(b);
  while (y !== 0) {
    const remainder = x % y;
    x = y;
    y = remainder;
  }
  return x;
}

function normalize(numerator: number, denominator: number): Rational {
  if (denominator === 0) {
    throw new RangeError('rational denominator must not be zero');
  }
  const sign = denominator < 0 ? -1 : 1;
  const divisor = gcd(numerator, denominator);
  const reduced = {
    numerator: (sign * numerator) / divisor,
    denominator: (sign * denominator) / divisor,
  };
  const numeratorError = numeratorProblem(reduced.numerator);
  if (numeratorError) {
    throw new RangeError(`rational numerator ${numeratorError}`);
  }
  const denominatorError = denominatorProblem(reduced.denominator);
  if (denominatorError) {
    throw new RangeError(`rational denominator ${denominatorError}`);
  }
  return reduced;
}

export function makeRational(numerator: number, denominator: number): Rational {
  const numeratorError = numeratorProblem(numerator);
  if (numeratorError) {
    throw new RangeError(`rational numerator ${numeratorError}`);
  }
  const denominatorError = denominatorProblem(denominator);
  if (denominatorError) {
    throw new RangeError(`rational denominator ${denominatorError}`);
  }
  return normalize(numerator, denominator);
}

export function compareRationals(a: Rational, b: Rational): -1 | 0 | 1 {
  const left = a.numerator * b.denominator;
  const right = b.numerator * a.denominator;
  if (left < right) return -1;
  if (left > right) return 1;
  return 0;
}

export function rationalEquals(a: Rational, b: Rational): boolean {
  return compareRationals(a, b) === 0;
}

export function addRationals(a: Rational, b: Rational): Rational {
  const numerator = a.numerator * b.denominator + b.numerator * a.denominator;
  const denominator = a.denominator * b.denominator;
  return normalize(numerator, denominator);
}

export function divideRationals(a: Rational, b: Rational): Rational {
  if (b.numerator === 0) {
    throw new RangeError('cannot divide by a zero rational');
  }
  const numerator = a.numerator * b.denominator;
  const denominator = a.denominator * b.numerator;
  return normalize(numerator, denominator);
}
