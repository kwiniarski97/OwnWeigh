import Constants from 'expo-constants';

export function isDevBuild(): boolean {
  return Constants.expoConfig?.extra?.variant === 'development';
}

/** The URL scheme of this variant, as set in app.config.ts. */
export function appScheme(): string {
  const scheme = Constants.expoConfig?.scheme;
  return (Array.isArray(scheme) ? scheme[0] : scheme) ?? 'weightrecord';
}
