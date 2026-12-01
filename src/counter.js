export const INITIAL_COUNT = 0;
export const MIN_COUNT = 0;

export function increment(count) {
  return count + 1;
}

export function decrement(count) {
  return Math.max(MIN_COUNT, count - 1);
}

export function reset() {
  return INITIAL_COUNT;
}

export function canDecrement(count) {
  return count > MIN_COUNT;
}
