/** How strong a new password looks. Only a guide for the artist: the server's one rule is the length. */
export const PASSWORD_MIN = 8;

export type PasswordStrength = { level: 0 | 1 | 2 | 3 | 4; label: 'Too short' | 'Weak' | 'Fair' | 'Good' | 'Strong'; tip: string | null };

const COMMON = ['password', 'passcode', 'qwerty', 'qwertyuiop', 'asdfghjkl', 'iloveyou', 'welcome', 'letmein', 'admin', 'football', 'liverpool', 'arsenal', 'chelsea', 'monkey', 'dragon', 'sunshine', 'princess', 'superman', 'pokemon', 'tattoo', 'tattoos', 'tracery'];
const LEET: Record<string, string> = { '0': 'o', '1': 'i', '3': 'e', '4': 'a', '5': 's', '7': 't', '@': 'a', '$': 's', '!': 'i' };

/** True when every character is one step on from the last, up or down (12345678, hgfedcba). */
function isRun(s: string): boolean {
  const step = s.charCodeAt(1) - s.charCodeAt(0);
  if (Math.abs(step) !== 1) return false;
  return [...s].every((_, i) => i === 0 || s.charCodeAt(i) - s.charCodeAt(i - 1) === step);
}

function isGuessable(password: string, email: string): boolean {
  const lower = password.toLowerCase();
  if (new Set(lower).size < 5 || isRun(lower)) return true;
  // "Password123!" and "P4ssw0rd1" are still just "password".
  const trimmed = lower.replace(/[^a-z]+$/, '').replace(/^[^a-z@$]+/, '');
  const unleet = [...trimmed].map((c) => LEET[c] ?? c).join('');
  if (COMMON.includes(trimmed) || COMMON.includes(unleet)) return true;
  const name = email.trim().toLowerCase().split('@')[0];
  return name.length >= 4 && lower.includes(name) && lower.length - name.length < 6;
}

export function passwordStrength(password: string, email = ''): PasswordStrength {
  if (password.length < PASSWORD_MIN) return { level: 0, label: 'Too short', tip: `Use at least ${PASSWORD_MIN} characters` };
  if (isGuessable(password, email)) return { level: 1, label: 'Weak', tip: 'Easy to guess. Try a few unrelated words' };

  const kinds = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter((r) => r.test(password)).length;
  const length = password.length >= 20 ? 3 : password.length >= 16 ? 2 : password.length >= 12 ? 1 : 0;
  const score = kinds + length;
  if (score <= 2) return { level: 1, label: 'Weak', tip: 'Make it longer, or add numbers and symbols' };
  if (score === 3) return { level: 2, label: 'Fair', tip: 'A few more characters would help' };
  if (score === 4) return { level: 3, label: 'Good', tip: null };
  return { level: 4, label: 'Strong', tip: null };
}
