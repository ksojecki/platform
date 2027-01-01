const MAX_EMAIL_LENGTH = 254;
const LOCAL_SEGMENT_PATTERN = /^[A-Za-z0-9_'+-]+$/;
const LOCAL_END_PATTERN = /[A-Za-z0-9_+-]$/;
const DOMAIN_LABEL_PATTERN = /^[A-Za-z0-9][A-Za-z0-9-]*$/;
const TLD_PATTERN = /^[A-Za-z]{2,}$/;

function isValidLocalPart(local: string): boolean {
  const segments = local.split('.');
  return (
    segments.every((segment) => LOCAL_SEGMENT_PATTERN.test(segment)) &&
    LOCAL_END_PATTERN.test(local)
  );
}

function isValidDomainPart(domain: string): boolean {
  const labels = domain.split('.');
  if (labels.length < 2) {
    return false;
  }
  const tld = labels.at(-1) ?? '';
  if (!TLD_PATTERN.test(tld)) {
    return false;
  }
  return labels.slice(0, -1).every((label) => DOMAIN_LABEL_PATTERN.test(label));
}

/**
 * Linear-time email format check aligned with the client login/register Zod email schema.
 */
export function isValidEmailAddress(email: string): boolean {
  if (email.length === 0 || email.length > MAX_EMAIL_LENGTH) {
    return false;
  }
  const atIndex = email.indexOf('@');
  if (atIndex <= 0 || atIndex !== email.lastIndexOf('@')) {
    return false;
  }
  return isValidLocalPart(email.slice(0, atIndex)) && isValidDomainPart(email.slice(atIndex + 1));
}
