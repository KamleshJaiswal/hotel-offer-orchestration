
import { Router } from 'express';
import { randomUUID } from 'node:crypto';

import { getRedis } from '../redis';
import { IdempotencyService } from '../idempotency/service';

export const paymentRouter = Router();

paymentRouter.post('/payments', async (req, res, next) => {
  const key = req.get('Idempotency-Key');

  if (
    !key ||
    !/^[a-zA-Z0-9_-]{1,128}$/.test(key)
  ) {
    return res.status(400).json({
      error: 'A valid Idempotency-Key is required'
    });
  }

  const { loanId, amount } = req.body ?? {};

  if (
    typeof loanId !== 'string' ||
    !loanId.trim() ||
    loanId.length > 128 ||
    !Number.isSafeInteger(amount) ||
    amount <= 0
  ) {
    return res.status(400).json({
      error: 'Invalid payment payload'
    });
  }

  const payload = {
    loanId: loanId.trim(),
    amount
  };

  // Fixed scope for local demonstration only.
  // Production must derive this from authentication.
  const scope = 'demo-customer:POST:payments';

  const service = new IdempotencyService(
    getRedis(),
    60,
    86400
  );

  try {
    const reservation = await service.reserve(
      scope,
      key,
      payload
    );

    switch (reservation.type) {
      case 'CONFLICT':
        return res.status(409).json({
          error: 'Key already used with another payload'
        });

      case 'IN_PROGRESS':
        res.set('Retry-After', '1');

        return res.status(409).json({
          error: 'Payment is already processing'
        });

      case 'UNCERTAIN':
        return res.status(409).json({
          error: 'Payment requires reconciliation'
        });

      case 'REPLAY':
        res.set('Idempotency-Replayed', 'true');

        return res
          .status(reservation.response.statusCode)
          .json(reservation.response.body);

      case 'ACQUIRED': {
        try {
          // Simulate processing time.
          await new Promise(resolve =>
            setTimeout(resolve, 1500)
          );

          const response = {
            statusCode: 201,
            body: {
              paymentId: randomUUID(),
              loanId: payload.loanId,
              amount: payload.amount,
              status: 'SUCCESS'
            }
          };

          await service.complete(
            scope,
            key,
            reservation.owner,
            payload,
            response
          );

          res.set('Idempotency-Replayed', 'false');

          return res
            .status(response.statusCode)
            .json(response.body);

        } catch (error) {
          try {
            await service.markUncertain(
              scope,
              key,
              reservation.owner,
              payload
            );
          } catch (recordError) {
            console.error(
              'Could not record uncertain outcome',
              recordError
            );
          }

          return next(error);
        }
      }
    }
  } catch (error) {
    return next(error);
  }
});
