import { waitUntil } from '@vercel/functions';
import { logger } from '../logger/index.js';
import { pollPendingOutboxEvents } from './outbox-dispatcher.js';

/**
 * Schedule an asynchronous background drain of pending transactional outbox
 * events on Vercel Fluid Compute without delaying the HTTP response.
 */
export function scheduleServerlessOutboxDrain(): void {
  try {
    waitUntil(
      pollPendingOutboxEvents(null).catch((err) => {
        logger.warn({ err }, 'Serverless outbox drain warning');
      }),
    );
  } catch (err) {
    logger.warn({ err }, 'Failed to register Vercel waitUntil outbox drain');
  }
}
