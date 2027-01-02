/** Only these statuses mean the shop took the photo down; 403/429/5xx and timeouts say nothing about the photo. */
export function isDeadPhotoStatus(status: number): boolean {
  return status === 404 || status === 410;
}

/** True only for an http(s) photo the server answers with 404 or 410. Asks for headers and drops the body. */
export async function photoIsDead(url: string, timeoutMs = 8000): Promise<boolean> {
  if (!/^https?:\/\//i.test(url)) return false;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      headers: { "user-agent": "Mozilla/5.0 (compatible; notnew-photo-check)", accept: "image/*,*/*;q=0.5" },
      signal: controller.signal,
      redirect: "follow",
    });
    void res.body?.cancel();
    return isDeadPhotoStatus(res.status);
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}
