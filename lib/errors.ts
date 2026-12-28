const TURKISH_CHARS = /[\u011E\u011F\u0130\u0131\u015E\u015F\u00C7\u00E7\u00D6\u00F6\u00DC\u00FC]/;

const KNOWN_MESSAGES: Array<[RegExp, string]> = [
  [/invalid login credentials/i, 'E-posta veya şifre hatalı.'],
  [/email not confirmed/i, 'E-posta adresiniz henüz doğrulanmadı. Gelen kutunuzu kontrol edin.'],
  [/user already registered|already been registered/i, 'Bu e-posta adresiyle kayıtlı bir hesap var.'],
  [/password should be at least|password.*too short/i, 'Şifre en az 8 karakter olmalıdır.'],
  [/unable to validate email|invalid email/i, 'Geçerli bir e-posta adresi girin.'],
  [/email rate limit|over_email_send_rate_limit/i, 'Çok fazla e-posta isteği gönderildi. Lütfen biraz bekleyin.'],
  [/failed to fetch|network request failed|networkerror|load failed|fetch failed/i, 'Sunucuya bağlanılamadı. İnternet bağlantınızı kontrol edin.'],
  [/row-level security|row level security|permission denied|not authorized|jwt/i, 'Bu işlem için yetkiniz yok veya oturumunuzun süresi doldu.'],
  [/duplicate key/i, 'Bu kayıt zaten mevcut.'],
  [/invalid input syntax for type uuid/i, 'Geçersiz kayıt bilgisi.'],
];

export function isNetworkError(error: unknown): boolean {
  const message = extractRawMessage(error);
  return /failed to fetch|network request failed|networkerror|load failed|fetch failed|timeout/i.test(message);
}

export function extractRawMessage(error: unknown): string {
  if (!error) return '';
  if (typeof error === 'string') return error;
  if (error instanceof Error) return error.message;
  if (typeof error === 'object') {
    const obj = error as Record<string, unknown>;
    if (typeof obj.message === 'string') return obj.message;
    if (typeof obj.error_description === 'string') return obj.error_description;
    if (typeof obj.msg === 'string') return obj.msg;
    if (typeof obj.error === 'string') return obj.error;
    if (typeof obj.details === 'string') return obj.details;
  }
  return '';
}

/** All user-facing errors are Turkish. RPC errors already arrive in Turkish. */
export function getErrorMessage(error: unknown, fallback = 'Bir hata oluştu. Lütfen tekrar deneyin.'): string {
  const raw = extractRawMessage(error).trim();
  if (!raw) return fallback;
  for (const [pattern, message] of KNOWN_MESSAGES) {
    if (pattern.test(raw)) return message;
  }
  if (TURKISH_CHARS.test(raw)) return raw;
  return fallback;
}
