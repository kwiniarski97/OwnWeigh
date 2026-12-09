import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Alert, Keyboard, Pressable, StyleSheet, View, useWindowDimensions } from 'react-native';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { IconButton } from 'react-native-paper';
import { usePreventRemove, useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { useAppTheme } from '../theme/theme';
import { useMotion } from '../theme/motion';
import { SHEET_HANDLE_HEIGHT, SheetContext, type SheetApi } from './sheet-context';
import { dragOffset, releaseAction } from './sheet-rules';
import { useKeyboardTop } from './use-keyboard-top';

const EXIT_MS = 200;

/**
 * Bottom sheet for a `transparentModal` route with no screen animation. Replaces the native form
 * sheet, which on Android always closes on a downward swipe: here only the handle strip drags the
 * sheet (a swipe on the fields scrolls them), and while the form has changes (`useSheetDirty`) a
 * swipe, a scrim tap or Back asks before anything is lost. Every close, Back included, goes
 * through the router, so the exit animation and the question live in one place.
 */
export function BottomSheet({ children }: { children: ReactNode }) {
  const { t } = useTranslation();
  const theme = useAppTheme();
  const router = useRouter();
  const { reduced, spring } = useMotion();
  const { height: windowHeight } = useWindowDimensions();
  const keyboardTop = useKeyboardTop();
  const [containerHeight, setContainerHeight] = useState(windowHeight);
  // Under edge-to-edge the window does not shrink for the keyboard, so lift the sheet above it.
  // Where the window does shrink, the container ends at the keyboard and the lift is 0.
  const lift = keyboardTop === null ? 0 : Math.max(0, containerHeight - keyboardTop);

  const offset = useSharedValue(windowHeight);
  const scrim = useSharedValue(0);
  const sheetHeight = useRef(windowHeight);
  const dirty = useRef(false);
  const allowed = useRef(false);
  const leaving = useRef(false);
  const asking = useRef(false);
  const [prevent, setPrevent] = useState(true);

  useEffect(() => {
    offset.value = withSpring(0, spring('snappy'));
    scrim.value = withTiming(1, { duration: reduced ? 0 : EXIT_MS });
    // Enter once; later changes of the motion setting must not replay it.
  }, []);

  const api = useMemo<SheetApi>(
    () => ({
      setDirty: (d) => {
        dirty.current = d;
      },
      allowClose: () => {
        allowed.current = true;
      },
    }),
    [],
  );

  function settle() {
    offset.value = withSpring(0, spring('snappy'));
  }

  function leave(repeat: () => void) {
    leaving.current = true;
    setPrevent(false);
    Keyboard.dismiss();
    const ms = reduced ? 0 : EXIT_MS;
    offset.value = withTiming(sheetHeight.current + lift, { duration: ms });
    scrim.value = withTiming(0, { duration: ms });
    setTimeout(repeat, ms);
  }

  function confirmDiscard(onDiscard: () => void) {
    settle();
    if (asking.current) return;
    asking.current = true;
    const done = () => {
      asking.current = false;
    };
    Alert.alert(
      t('log.discard.title'),
      t('log.discard.body'),
      [
        { text: t('common.cancel'), style: 'cancel', onPress: done },
        {
          text: t('log.discard.confirm'),
          style: 'destructive',
          onPress: () => {
            done();
            onDiscard();
          },
        },
      ],
      { cancelable: true, onDismiss: done },
    );
  }

  usePreventRemove(prevent, ({ repeat }) => {
    if (leaving.current) return;
    if (dirty.current && !allowed.current) confirmDiscard(() => leave(repeat));
    else leave(repeat);
  });

  const requestClose = () => router.back();

  const pan = Gesture.Pan()
    .runOnJS(true)
    .activeOffsetY([-8, 8])
    .onUpdate((e) => {
      offset.value = dragOffset(e.translationY, dirty.current);
    })
    .onEnd((e) => {
      const action = releaseAction({
        translation: e.translationY,
        velocity: e.velocityY,
        height: sheetHeight.current,
      });
      if (action === 'close') requestClose();
      else settle();
    });

  const sheetStyle = useAnimatedStyle(() => ({ transform: [{ translateY: offset.value }] }));
  const scrimStyle = useAnimatedStyle(() => ({ opacity: scrim.value }));

  return (
    <View style={{ flex: 1 }} onLayout={(e) => setContainerHeight(e.nativeEvent.layout.height)}>
      <Animated.View
        style={[StyleSheet.absoluteFill, { backgroundColor: theme.colors.backdrop }, scrimStyle]}
      >
        <Pressable
          testID="sheet-scrim"
          style={StyleSheet.absoluteFill}
          onPress={requestClose}
          // The close button below is the accessible way out.
          importantForAccessibility="no-hide-descendants"
          accessible={false}
        />
      </Animated.View>
      <Animated.View
        testID="sheet"
        onLayout={(e) => {
          sheetHeight.current = e.nativeEvent.layout.height;
        }}
        style={[
          styles.sheet,
          { bottom: lift, backgroundColor: theme.colors.elevation.level1 },
          sheetStyle,
        ]}
      >
        <GestureDetector gesture={pan}>
          <View style={styles.handleStrip}>
            <View
              style={[styles.handle, { backgroundColor: theme.colors.onSurfaceVariant }]}
              accessible={false}
            />
            <IconButton
              testID="sheet-close"
              icon="close"
              accessibilityLabel={t('common.close')}
              onPress={requestClose}
              style={styles.close}
            />
          </View>
        </GestureDetector>
        <SheetContext.Provider value={api}>{children}</SheetContext.Provider>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  sheet: {
    position: 'absolute',
    left: 0,
    right: 0,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    overflow: 'hidden',
  },
  handleStrip: { height: SHEET_HANDLE_HEIGHT, alignItems: 'center', justifyContent: 'center' },
  handle: { width: 32, height: 4, borderRadius: 2, opacity: 0.4 },
  close: { position: 'absolute', right: 4, top: 0, margin: 0 },
});
