import { NativeConnection, Worker } from '@temporalio/worker';
import * as activities from './activities';
import { config } from './config';
import { logger } from './logger';
import { closeRedis } from './redis';
import { retry } from './retry';

async function main() {
  const connection = await retry('temporal', () => NativeConnection.connect({ address: config.temporalAddress }));
  const worker = await Worker.create({
    connection,
    namespace: config.temporalNamespace,
    taskQueue: config.taskQueue,
    workflowsPath: require.resolve('./workflows'),
    activities,
  });
  logger.info({ taskQueue: config.taskQueue, address: config.temporalAddress }, 'worker started');
  await worker.run(); // resolves on SIGINT/SIGTERM
  await closeRedis();
  await connection.close();
}

main().catch((err) => {
  logger.error({ err: err.message }, 'worker crashed');
  process.exit(1);
});
