import { ZodError } from 'zod';
import mongoose from 'mongoose';
import { config } from '../config.js';

// Throw this anywhere in a route: `throw new HttpError(404, 'Project not found')`.
// Express 5 catches errors from async handlers and sends them to errorHandler.
export class HttpError extends Error {
  constructor(status, message, details) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

export function notFound(req, _res, next) {
  next(new HttpError(404, `Route not found: ${req.method} ${req.originalUrl}`));
}

// eslint-disable-next-line no-unused-vars
export function errorHandler(err, req, res, _next) {
  if (err instanceof ZodError) {
    const details = err.issues.map((i) => ({ field: i.path.join('.'), message: i.message }));
    return res.status(400).json({ message: details[0]?.message || 'Invalid input', details });
  }
  if (err instanceof mongoose.Error.CastError) {
    return res.status(404).json({ message: 'Not found' });
  }
  if (err?.type === 'entity.too.large') {
    return res.status(413).json({ message: 'Request body is too large' });
  }
  const status = err.status || 500;
  if (status >= 500 && !config.isTest) console.error(`[error] ${req.method} ${req.originalUrl}`, err);
  res.status(status).json({
    message: status >= 500 ? 'Something went wrong on the server' : err.message,
    ...(err.details ? { details: err.details } : {}),
  });
}
