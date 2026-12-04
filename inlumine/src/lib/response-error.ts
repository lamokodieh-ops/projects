// The message a failed JSON reply carries in { error }, or the fallback when it has none.
// A reply that is not JSON at all, such as a proxy's error page, also gets the fallback.
export async function responseError(res: Response, fallback: string): Promise<string> {
  const data: { error?: unknown } = await res.json().catch(() => ({}));
  return typeof data.error === "string" ? data.error : fallback;
}
