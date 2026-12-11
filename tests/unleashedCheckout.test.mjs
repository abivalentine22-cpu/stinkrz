import test from 'node:test';
import assert from 'node:assert/strict';
import { createCheckoutAttempt, checkoutErrorMessage } from '../src/lib/unleashedCheckout.js';
test('checkout attempts work in iPhone browsers without crypto.randomUUID', () => {
  const crypto = { getRandomValues: bytes => { bytes.fill(7); return bytes; } };
  assert.equal(createCheckoutAttempt(crypto), '07'.repeat(16));
  assert.equal(createCheckoutAttempt({ randomUUID: () => 'uuid' }), 'uuid');
  assert.match(createCheckoutAttempt({}), /^[a-z0-9-]{16,80}$/);
});
test('checkout displays useful server or connection errors without raw exception content', () => {
  assert.equal(checkoutErrorMessage({ response: { data: { error: 'Price unavailable.' } } }), 'Price unavailable.');
  assert.match(checkoutErrorMessage({ response: { status: 401 } }), /sign back in/);
  assert.match(checkoutErrorMessage({ response: { status: 404 } }), /published version/);
  assert.match(checkoutErrorMessage({ code: 'ERR_NETWORK' }), /connection/);
  assert.equal(checkoutErrorMessage(Error('sensitive detail')).includes('sensitive detail'), false);
});
