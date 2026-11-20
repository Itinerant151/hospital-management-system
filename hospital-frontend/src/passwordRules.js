export const PASSWORD_MIN = 8;
export const PASSWORD_MAX = 64;
export const PASSWORD_HINT = `${PASSWORD_MIN} to ${PASSWORD_MAX} characters, with at least one letter and one number.`;

// Returns an error message, or an empty string when the password is fine.
export function validatePassword(value) {
  if (!value) return 'Enter a password.';
  if (value.length < PASSWORD_MIN) return `Use at least ${PASSWORD_MIN} characters.`;
  if (value.length > PASSWORD_MAX) return `Use no more than ${PASSWORD_MAX} characters.`;
  if (!/\p{L}/u.test(value)) return 'Include at least one letter.';
  if (!/\d/.test(value)) return 'Include at least one number.';
  return '';
}