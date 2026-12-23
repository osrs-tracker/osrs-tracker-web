import { RequestHandler } from 'express';

/** Angular's route matching and Express' params both throw on a path that isn't valid UTF-8, which would be a 500. */
export function malformedPathMiddleware(): RequestHandler {
  return (req, res, next) => {
    try {
      decodeURIComponent(req.path);
    } catch {
      res.status(400).send('Bad Request');
      return;
    }
    next();
  };
}
