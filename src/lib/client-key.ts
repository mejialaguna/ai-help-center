/**
 * The visitor key for rate limits. It trusts `x-forwarded-for`, so use it only
 * behind a proxy that overwrites that header (see README "Limits").
 */
export function clientKey(request: Request): string {
  const forwarded = request.headers.get('x-forwarded-for');
  return forwarded?.split(',')[0]?.trim() || 'local';
}
