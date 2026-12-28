export function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()) && email.trim().length <= 254;
}

export function validatePassword(password: string): string | null {
  if (password.length < 8) return 'Şifre en az 8 karakter olmalıdır.';
  if (password.length > 72) return 'Şifre en fazla 72 karakter olabilir.';
  return null;
}

export function validateFullName(name: string): string | null {
  const trimmed = name.trim();
  if (trimmed.length < 2) return 'Ad soyad en az 2 karakter olmalıdır.';
  if (trimmed.length > 60) return 'Ad soyad en fazla 60 karakter olabilir.';
  return null;
}

export function normalizeInviteCode(code: string): string {
  return code.replace(/\s+/g, '').toUpperCase();
}

export function validateInviteCode(code: string): string | null {
  if (!code.trim()) return 'Davet kodu gerekli.';
  if (code.trim().length !== 10) return 'Davet kodu 10 karakter olmalıdır.';
  return null;
}
