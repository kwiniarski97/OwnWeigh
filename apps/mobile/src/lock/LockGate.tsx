import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Modal, View } from 'react-native';
import { Button, Portal, Text } from 'react-native-paper';
import { useTranslation } from 'react-i18next';
import { useSession } from '../auth/session';
import { useAppTheme } from '../theme/theme';
import { Dialog } from '../ui/Dialog';
import { useLock } from './LockProvider';
import { PinPad } from './PinPad';
import type { PinResult } from './vault';

/**
 * Covers the whole app while the lock is on and not unlocked. A native Modal, so it also sits above formSheets.
 * Paper's Portal.Host is nested inside it, because dialogs rendered through the root host would open behind the Modal.
 */
export function LockGate() {
  const { t } = useTranslation();
  const theme = useAppTheme();
  const lock = useLock();
  const { account, signOut } = useSession();
  const [error, setError] = useState<string | null>(null);
  const [until, setUntil] = useState(0);
  const [seconds, setSeconds] = useState(0);
  const [forgot, setForgot] = useState(false);
  const [checking, setChecking] = useState(false);
  const prompting = useRef(false);

  const visible = lock.status === 'loading' || lock.status === 'locked';
  const locked = lock.status === 'locked';
  const bioOn = lock.bio === 'on';

  useEffect(() => {
    if (until <= Date.now()) {
      setSeconds(0);
      return;
    }
    const tick = () => setSeconds(Math.max(0, Math.ceil((until - Date.now()) / 1000)));
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [until]);

  const tryBiometrics = useCallback(async () => {
    if (prompting.current) return;
    prompting.current = true;
    try {
      await lock.unlockWithBiometrics();
    } catch {
      // the PIN always works; the button and the next return to the app try again
    } finally {
      prompting.current = false;
    }
  }, [lock]);

  // Fires when the gate appears, and again when the app returns to the foreground still locked
  // (the prompt cannot be shown while the app is in the background).
  const tryRef = useRef(tryBiometrics);
  tryRef.current = tryBiometrics;
  useEffect(() => {
    if (!locked || !bioOn) return;
    if (AppState.currentState === 'active') void tryRef.current();
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') void tryRef.current();
    });
    return () => sub.remove();
  }, [locked, bioOn]);

  async function onComplete(pin: string) {
    setChecking(true);
    // A store that cannot be read is not a wrong PIN: say the check failed and keep the pad usable.
    const r = await lock
      .unlockWithPin(pin)
      .catch((): PinResult => ({ ok: false, reason: 'error', retryAfterMs: 0 }))
      .finally(() => setChecking(false));
    if (r.ok) {
      setError(null);
      return;
    }
    if (r.retryAfterMs > 0) setUntil(Date.now() + r.retryAfterMs);
    setError(
      r.reason === 'wrong_pin'
        ? t('lock.wrongPin')
        : r.reason === 'error'
          ? t('lock.checkFailed')
          : null,
    );
  }

  async function confirmForgot() {
    setForgot(false);
    // Sign-out runs every step even when one fails, then rethrows: the account is gone either way, and
    // a failed step (left for the next sign-out to clean up) must not keep the user behind the gate.
    if (account) await signOut({ force: true }).catch(() => undefined);
    await lock.reset();
  }

  const waiting = seconds > 0;
  const message = waiting ? t('lock.tryAgainIn', { seconds }) : error;

  return (
    <Modal
      visible={visible}
      animationType="none"
      statusBarTranslucent
      onRequestClose={() => undefined}
    >
      <Portal.Host>
        <View
          testID={visible ? 'lock-gate' : undefined}
          style={{
            flex: 1,
            backgroundColor: theme.colors.background,
            alignItems: 'center',
            justifyContent: 'center',
            gap: 24,
            padding: 24,
          }}
        >
          {locked ? (
            <>
              <Text variant="headlineSmall">{t('lock.title')}</Text>
              <PinPad
                testID="lock-pad"
                onComplete={(pin) => void onComplete(pin)}
                disabled={waiting || checking}
                error={message}
              />
              {bioOn ? (
                <Button testID="lock-bio" icon="fingerprint" onPress={() => void tryBiometrics()}>
                  {t('lock.useBiometrics')}
                </Button>
              ) : null}
              <Button testID="lock-forgot" onPress={() => setForgot(true)}>
                {t('lock.forgot')}
              </Button>
            </>
          ) : null}
        </View>
        <Portal>
          <Dialog visible={forgot} onDismiss={() => setForgot(false)}>
            <Dialog.Title>{t('lock.forgotTitle')}</Dialog.Title>
            <Dialog.Content>
              <Text variant="bodyMedium">{t('lock.forgotBody')}</Text>
            </Dialog.Content>
            <Dialog.Actions>
              <Button onPress={() => setForgot(false)}>{t('lock.cancel')}</Button>
              <Button testID="lock-forgot-confirm" onPress={() => void confirmForgot()}>
                {t('lock.forgotConfirm')}
              </Button>
            </Dialog.Actions>
          </Dialog>
        </Portal>
      </Portal.Host>
    </Modal>
  );
}
