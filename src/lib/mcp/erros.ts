export class ErroPersistenciaMcp extends Error {
  constructor(
    public readonly status: 400 | 401 | 403 | 404 | 409 | 429 | 503,
    public readonly codigo: string,
    message: string,
  ) {
    super(message);
    this.name = "ErroPersistenciaMcp";
  }
}
