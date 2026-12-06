import { useState } from 'react';
import { ScrollView } from 'react-native';
import { Button, HelperText, Text } from 'react-native-paper';
import { Redirect, useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { reminderRuleFields } from '@wr/shared';
import { useSession } from '../../auth/session';
import type { AppDb } from '../../db/schema';
import { requestNotificationPermission } from '../../reminders/permissions';
import {
  DEFAULT_RULE_SCHEDULES,
  saveRule,
  type RuleKind,
  type RuleValue,
} from '../../reminders/rules-repo';
import { listActiveMedications } from '../log/shot-defaults';
import { RuleToggle } from '../reminders/RuleToggle';

export function RemindersStep() {
  const { account, db } = useSession();
  if (!account) return <Redirect href="/onboarding/server" />;
  if (!db) return null;
  return <RemindersView db={db} me={account.userId} />;
}

const off = (k: RuleKind): RuleValue => ({ enabled: false, schedule: DEFAULT_RULE_SCHEDULES[k] });

function RemindersView({ db, me }: { db: AppDb; me: string }) {
  const { t } = useTranslation();
  const router = useRouter();
  const [permission, setPermission] = useState<'granted' | 'denied' | null>(null);
  const [rules, setRules] = useState<Record<RuleKind, RuleValue>>({
    weigh_in: off('weigh_in'),
    measurement: off('measurement'),
  });
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);

  function leave() {
    // Onboarding is over: Back must not return to it.
    if (router.canDismiss()) router.dismissAll();
    router.replace('/(tabs)');
  }

  async function onAllow() {
    setPermission(await requestNotificationPermission());
  }

  async function onContinue() {
    if (busy) return;
    setFailed(false);
    const enabled = (Object.keys(rules) as RuleKind[]).filter((k) => rules[k].enabled);
    if (enabled.some((k) => !reminderRuleFields.schedule.safeParse(rules[k].schedule).success)) {
      setFailed(true);
      return;
    }
    setBusy(true);
    try {
      // Not asked yet, but reminders will exist (a rule or a medication): ask now.
      if (permission === null && (enabled.length > 0 || listActiveMedications(db, me).length > 0))
        await requestNotificationPermission().catch(() => undefined);
      for (const k of enabled) saveRule(db, me, k, rules[k], Date.now());
      leave();
    } catch {
      setFailed(true);
      setBusy(false);
    }
  }

  return (
    <ScrollView
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', padding: 24, gap: 16 }}
    >
      <Text variant="headlineMedium">{t('onboarding.reminders.title')}</Text>
      <Text variant="bodyMedium">{t('onboarding.reminders.why')}</Text>
      <Button mode="outlined" testID="allow-notifications" onPress={() => void onAllow()}>
        {t('onboarding.reminders.allow')}
      </Button>
      {permission !== null ? (
        <Text variant="bodyMedium">
          {t(
            permission === 'granted'
              ? 'onboarding.reminders.allowed'
              : 'onboarding.reminders.denied',
          )}
        </Text>
      ) : null}
      <RuleToggle
        testID="rule-weigh_in"
        label={t('onboarding.reminders.weighIn')}
        value={rules.weigh_in}
        onChange={(v) => setRules((r) => ({ ...r, weigh_in: v }))}
      />
      <RuleToggle
        testID="rule-measurement"
        label={t('onboarding.reminders.measurement')}
        value={rules.measurement}
        onChange={(v) => setRules((r) => ({ ...r, measurement: v }))}
      />
      <HelperText type="error" visible={failed}>
        {t('onboarding.reminders.saveFailed')}
      </HelperText>
      <Button mode="contained" testID="continue" onPress={() => void onContinue()} disabled={busy}>
        {t('onboarding.reminders.continue')}
      </Button>
      <Button mode="text" testID="skip" onPress={leave} disabled={busy}>
        {t('onboarding.reminders.skip')}
      </Button>
    </ScrollView>
  );
}
