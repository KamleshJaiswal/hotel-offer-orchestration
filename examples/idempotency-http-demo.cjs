
const { randomUUID } = require('node:crypto');

const key = `payment-${randomUUID()}`;

const url =
  'http://127.0.0.1:3000/api/demo/payments';

async function sendRequest(index) {
  const started = Date.now();

  const response = await fetch(url, {
    method: 'POST',

    headers: {
      'Content-Type': 'application/json',
      'Idempotency-Key': key
    },

    body: JSON.stringify({
      loanId: 'LOAN-101',
      amount: 5000
    }),

    signal: AbortSignal.timeout(10000)
  });

  const body = await response.json();

  return {
    request: index,
    status: response.status,
    replayed: response.headers.get(
      'Idempotency-Replayed'
    ),
    paymentId: body.paymentId ?? '-',
    durationMs: Date.now() - started
  };
}

async function main() {
  const results = await Promise.all(
    Array.from(
      { length: 20 },
      (_, index) => sendRequest(index + 1)
    )
  );

  console.table(results);

  const created = results.filter(
    result =>
      result.status === 201 &&
      result.replayed === 'false'
  );

  const conflicts = results.filter(
    result => result.status === 409
  );

  const replays = results.filter(
    result => result.replayed === 'true'
  );

  console.log('New payments:', created.length);
  console.log('Conflicts:', conflicts.length);
  console.log('Replayed:', replays.length);

  const retry = await sendRequest(21);

  console.log('Retry after completion:');
  console.table([retry]);

  if (
    created.length !== 1 ||
    retry.status !== 201 ||
    retry.replayed !== 'true' ||
    retry.paymentId !== created[0]?.paymentId
  ) {
    throw new Error('Idempotency verification failed');
  }

  console.log('Idempotency verification passed');
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
