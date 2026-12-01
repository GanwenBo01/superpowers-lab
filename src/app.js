import {
  INITIAL_COUNT,
  increment,
  decrement,
  reset,
  canDecrement,
} from './counter.js';

const display = document.querySelector('[data-count]');
const decrementButton = document.querySelector('[data-action="decrement"]');
const incrementButton = document.querySelector('[data-action="increment"]');
const resetButton = document.querySelector('[data-action="reset"]');

let count = INITIAL_COUNT;

function render() {
  display.textContent = String(count);
  decrementButton.disabled = !canDecrement(count);
}

incrementButton.addEventListener('click', () => {
  count = increment(count);
  render();
});

decrementButton.addEventListener('click', () => {
  count = decrement(count);
  render();
});

resetButton.addEventListener('click', () => {
  count = reset();
  render();
});

render();
