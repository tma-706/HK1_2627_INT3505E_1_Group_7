export function retryDeadline(response: Response) {
  const retry = Number(response.headers.get('Retry-After'));
  return Date.now() + (Number.isInteger(retry) && retry > 0 && retry <= 900 ? retry : 900) * 1000;
}
