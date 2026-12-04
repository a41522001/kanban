type Translate = (key: string) => string;

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const AUTH_EMAIL_MAX_LENGTH = 320;

export const validateAuthEmail = (value: string, t: Translate): string[] | undefined => {
  const email = value.trim();
  if (email === '') return [t('validation.required')];
  if (email.length > AUTH_EMAIL_MAX_LENGTH) return [t('validation.emailMaxLength')];
  if (!EMAIL_PATTERN.test(email)) return [t('validation.email')];
  return undefined;
};
