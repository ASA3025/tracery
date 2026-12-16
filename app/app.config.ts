import type { ConfigContext, ExpoConfig } from 'expo/config';

/**
 * Adds Google Sign-In only when its iOS client id is set (EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID,
 * e.g. in eas.json). Without it the app builds as before and hides the Google button.
 */
export default ({ config }: ConfigContext): ExpoConfig => {
  const iosClientId = process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID ?? '';
  const plugins = [...(config.plugins ?? [])];
  if (iosClientId) {
    const iosUrlScheme = `com.googleusercontent.apps.${iosClientId.replace('.apps.googleusercontent.com', '')}`;
    plugins.push(['@react-native-google-signin/google-signin', { iosUrlScheme }]);
  }
  return { ...config, plugins } as ExpoConfig;
};
