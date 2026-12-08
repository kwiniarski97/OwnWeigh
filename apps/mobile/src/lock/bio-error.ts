/**
 * expo-secure-store reports a failed biometric read as an error whose text is partly the system's own
 * (localized) message. Only a missing enrolment or an invalidated key means the copy is dead; a dismissed
 * prompt, a timeout, a lockout or a prompt already open are temporary and must not switch the fingerprint off.
 */
export function classifyBioError(message: string): 'cancelled' | 'unavailable' {
  return /no biometrics|not enrolled|invalidat/i.test(message) ? 'unavailable' : 'cancelled';
}
