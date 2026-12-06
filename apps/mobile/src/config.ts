import Constants from 'expo-constants';

export function isDevBuild(): boolean {
  return Constants.expoConfig?.extra?.variant === 'development';
}
