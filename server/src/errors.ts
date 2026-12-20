export class HttpError extends Error {
  constructor(public status: number, message: string, public code?: string) {
    super(message);
  }
}

export function asyncHandler(
  fn: (req: any, res: any, next: any) => Promise<unknown>,
) {
  return (req: any, res: any, next: any) => {
    fn(req, res, next).catch(next);
  };
}
