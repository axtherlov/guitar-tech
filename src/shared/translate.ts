// Spanish -> English translation through the server (/api/admin/translate).

/** Translates each Spanish string. Throws Error('SESSION_EXPIRED') if the admin session is no longer valid. */
export async function translateTexts(texts: string[], token: string): Promise<string[]> {
  if (texts.length === 0) return [];
  const res = await fetch('/api/admin/translate', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ texts }),
  });
  if (res.status === 401 || res.status === 403) throw new Error('SESSION_EXPIRED');
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'No se pudo traducir.');
  return data.translations as string[];
}
