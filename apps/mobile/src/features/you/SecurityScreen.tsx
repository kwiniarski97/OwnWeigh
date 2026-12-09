import { useState } from 'react';
import { View } from 'react-native';
import { Button, Divider, List, Portal, Switch, Text } from 'react-native-paper';
import { useTranslation } from 'react-i18next';
import { AUTO_LOCK_CHOICES_MS } from '../../lock/auto-lock';
import { useLock } from '../../lock/LockProvider';
import { PinPad } from '../../lock/PinPad';
import type { PinResult } from '../../lock/vault';
import { useAppTheme } from '../../theme/theme';
import { Dialog } from '../../ui/Dialog';
import { ScreenScrollView } from '../../ui/ScreenScrollView';
import { flushListItem } from '../../ui/SectionHeader';

type Flow = 'enable' | 'change' | 'disable';

/** Prompts that make up each flow; for enable and change the last two entries must match. */
const STEPS: Record<Flow, string[]> = {
  enable: ['newPin', 'repeatPin'],
  change: ['currentPin', 'newPin', 'repeatPin'],
  disable: ['currentPin'],
};

const AUTO_LOCK_KEY: Record<number, string> = {
  0: 'autoLockImmediately',
  30_000: 'autoLock30',
  60_000: 'autoLock60',
  300_000: 'autoLock300',
};

function PinDialog({
  flow,
  onSubmit,
  onDismiss,
}: {
  flow: Flow;
  onSubmit: (pins: string[]) => Promise<string | null>;
  onDismiss: () => void;
}) {
  const { t } = useTranslation();
  const steps = STEPS[flow];
  const confirms = flow !== 'disable';
  const [pins, setPins] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onComplete(pin: string) {
    const index = pins.length;
    if (confirms && index === steps.length - 1 && pin !== pins[index - 1]) {
      // Start the new-PIN pair again; the current PIN (change flow) is kept.
      setPins(pins.slice(0, index - 1));
      setError(t('you.security.pinMismatch'));
      return;
    }
    const next = [...pins, pin];
    setError(null);
    if (next.length < steps.length) {
      setPins(next);
      return;
    }
    setBusy(true);
    // A failure that is not a PIN result (a store or key error) gets a generic message, never a stuck pad.
    const failure = await onSubmit(next).catch(() => t('you.security.failed'));
    setBusy(false);
    if (failure) {
      setPins([]);
      setError(failure);
    }
  }

  return (
    <Portal>
      <Dialog visible onDismiss={onDismiss}>
        <Dialog.Title>
          {t(
            `you.security.${flow === 'enable' ? 'enable' : flow === 'change' ? 'changePin' : 'disable'}`,
          )}
        </Dialog.Title>
        <Dialog.Content style={{ alignItems: 'center', gap: 12 }}>
          <Text variant="bodyMedium">
            {flow === 'disable' && pins.length === 0
              ? t('you.security.disableBody')
              : t(`you.security.${steps[pins.length]}`)}
          </Text>
          <PinPad
            key={pins.length}
            testID="sec-pad"
            onComplete={(p) => void onComplete(p)}
            disabled={busy}
            error={error}
          />
        </Dialog.Content>
        <Dialog.Actions>
          <Button onPress={onDismiss}>{t('lock.cancel')}</Button>
        </Dialog.Actions>
      </Dialog>
    </Portal>
  );
}

export function SecurityScreen() {
  const { t } = useTranslation();
  const theme = useAppTheme();
  const lock = useLock();
  const [flow, setFlow] = useState<Flow | null>(null);
  const [offerBio, setOfferBio] = useState(false);
  const [pickAutoLock, setPickAutoLock] = useState(false);
  const on = lock.status === 'unlocked';

  function failure(r: PinResult): string | null {
    if (r.ok) return null;
    if (r.retryAfterMs > 0)
      return t('you.security.tryAgainIn', { seconds: Math.ceil(r.retryAfterMs / 1000) });
    if (r.reason === 'photos') return t('you.security.disableFailed');
    if (r.reason === 'database') return t('you.security.disableDbFailed');
    return t(r.reason === 'error' ? 'you.security.checkFailed' : 'you.security.wrongPin');
  }

  async function submit(pins: string[]): Promise<string | null> {
    if (flow === 'enable') {
      await lock.enable(pins[0]);
      setFlow(null);
      if (lock.bioAvailable) setOfferBio(true);
      return null;
    }
    const r =
      flow === 'change' ? await lock.changePin(pins[0], pins[1]) : await lock.disable(pins[0]);
    if (r.ok) setFlow(null);
    return failure(r);
  }

  return (
    <ScreenScrollView contentContainerStyle={{ padding: 24, gap: 8 }}>
      <Text variant="bodyMedium" style={{ color: theme.colors.onSurfaceVariant, marginBottom: 8 }}>
        {t('you.security.hint')}
      </Text>
      {on ? (
        <View>
          <List.Item
            {...flushListItem}
            title={t('you.security.biometrics')}
            description={lock.bio === 'broken' ? t('you.security.bioBroken') : undefined}
            right={() => (
              <Switch
                testID="sec-bio"
                value={lock.bio === 'on'}
                // turning it off needs no sensor; only turning it on does
                disabled={!lock.bioAvailable && lock.bio !== 'on'}
                onValueChange={(v) =>
                  // a failure leaves the switch showing the stored state
                  void (v ? lock.enableBiometrics() : lock.disableBiometrics()).catch(
                    () => undefined,
                  )
                }
              />
            )}
          />
          <Divider />
          <List.Item
            {...flushListItem}
            testID="sec-autolock"
            title={t('you.security.autoLock')}
            description={t(`you.security.${AUTO_LOCK_KEY[lock.autoLockMs] ?? 'autoLock30'}`)}
            onPress={() => setPickAutoLock(true)}
          />
          <Divider />
          <List.Item
            {...flushListItem}
            testID="sec-change"
            title={t('you.security.changePin')}
            onPress={() => setFlow('change')}
          />
          <Divider />
          <List.Item
            {...flushListItem}
            testID="sec-disable"
            title={t('you.security.disable')}
            titleStyle={{ color: theme.colors.error }}
            onPress={() => setFlow('disable')}
          />
        </View>
      ) : (
        <Button testID="sec-enable" mode="contained" onPress={() => setFlow('enable')}>
          {t('you.security.enable')}
        </Button>
      )}

      {flow ? (
        <PinDialog key={flow} flow={flow} onSubmit={submit} onDismiss={() => setFlow(null)} />
      ) : null}

      <Portal>
        <Dialog visible={pickAutoLock} onDismiss={() => setPickAutoLock(false)}>
          <Dialog.Title>{t('you.security.autoLock')}</Dialog.Title>
          <Dialog.Content>
            {AUTO_LOCK_CHOICES_MS.map((ms) => (
              <List.Item
                key={ms}
                testID={`sec-autolock-${ms}`}
                title={t(`you.security.${AUTO_LOCK_KEY[ms]}`)}
                right={(p) => (ms === lock.autoLockMs ? <List.Icon {...p} icon="check" /> : null)}
                onPress={() => {
                  setPickAutoLock(false);
                  void lock.setAutoLockMs(ms).catch(() => undefined);
                }}
              />
            ))}
          </Dialog.Content>
        </Dialog>
        <Dialog visible={offerBio} onDismiss={() => setOfferBio(false)}>
          <Dialog.Title>{t('you.security.bioOfferTitle')}</Dialog.Title>
          <Dialog.Content>
            <Text variant="bodyMedium">{t('you.security.bioOfferBody')}</Text>
          </Dialog.Content>
          <Dialog.Actions>
            <Button onPress={() => setOfferBio(false)}>{t('you.security.notNow')}</Button>
            <Button
              testID="sec-bio-offer-yes"
              onPress={() => {
                setOfferBio(false);
                void lock.enableBiometrics().catch(() => undefined);
              }}
            >
              {t('you.security.enableAction')}
            </Button>
          </Dialog.Actions>
        </Dialog>
      </Portal>
    </ScreenScrollView>
  );
}
