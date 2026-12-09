/** A rule was broken. The message is written for the person using the app; `field` names the form field. */
export class DomainError extends Error {
  constructor(
    message: string,
    public field?: string,
  ) {
    super(message);
    this.name = 'DomainError';
  }
}
