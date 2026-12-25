export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export function required(result, message = 'Record not found.') {
  if (!result.rowCount) throw new HttpError(404, message);
  return result.rows[0];
}
