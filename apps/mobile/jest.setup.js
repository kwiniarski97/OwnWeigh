/* global jest */
// Reanimated's native worklets runtime does not load under jest, so stub the few APIs we use.
// NOTE: any new reanimated export used by a component must be added to this stub, or rntests break.
// Animated components render as their plain React Native counterparts; animations are no-ops.
// expo-router's JS tabs pull in an ESM-only dependency jest can't load; screens only read the tab bar
// height context from it (undefined: not inside the tabs).
jest.mock('expo-router/js-tabs', () => ({
  BottomTabBarHeightContext: require('react').createContext(undefined),
}));

jest.mock('react-native-reanimated', () => {
  const RN = require('react-native');
  const builder = () => {
    const b = {};
    for (const m of ['springify', 'damping', 'stiffness', 'mass', 'duration', 'delay']) b[m] = () => b;
    return b;
  };
  const sv = (v) => ({ value: v });
  const Animated = {
    View: RN.View,
    Text: RN.Text,
    ScrollView: RN.ScrollView,
    createAnimatedComponent: (c) => c,
  };
  return {
    __esModule: true,
    default: Animated,
    ...Animated,
    FadeInDown: builder(),
    LinearTransition: builder(),
    Easing: { linear: (t) => t },
    useSharedValue: sv,
    useAnimatedStyle: (f) => f(),
    useDerivedValue: (f) => ({ value: f() }),
    cancelAnimation: () => undefined,
    withSpring: (v) => v,
    withTiming: (v) => v,
    withRepeat: (v) => v,
  };
});
