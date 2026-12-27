import { Request, Response, NextFunction } from 'express';
import { randomUUID } from 'crypto';
import { setRequestId, clearRequestId, createRequestLogger } from '../logger';

export function requestIdMiddleware(req: Request, res: Response, next: NextFunction) {
  // Extract or generate request ID
  const requestId = (req.headers['x-request-id'] as string) || randomUUID();

  // Set on request for downstream use
  setRequestId(req, requestId);

  // Set response header for client correlation
  res.setHeader('X-Request-ID', requestId);

  // Attach logger to request
  (req as any).log = createRequestLogger(req);

  // Log request start
  (req as any).log.info({
    method: req.method,
    url: req.url,
    query: req.query,
    params: req.params,
  }, 'Request started');

  // Capture response finish for logging
  const startTime = Date.now();
  res.on('finish', () => {
    const duration = Date.now() - startTime;
    (req as any).log.info({
      statusCode: res.statusCode,
      durationMs: duration,
      contentLength: res.getHeader('content-length'),
    }, 'Request completed');
    clearRequestId(req);
  });

  next();
}

export function getRequestLogger(req: Request) {
  return (req as any).log || createRequestLogger(req);
}