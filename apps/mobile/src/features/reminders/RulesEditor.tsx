import { useState } from 'react';
import { View } from 'react-native';
import { HelperText } from 'react-native-paper';
import { useTranslation } from 'react-i18next';
import { reminderRuleFields } from '@wr/shared';
import type { AppDb } from '../../db/schema';
import {
  DEFAULT_RULE_SCHEDULES,
  getRule,
  saveRule,
  type RuleKind,
  type RuleValue,
} from '../../reminders/rules-repo';
import { RuleToggle } from './RuleToggle';

const KINDS: RuleKind[] = ['weigh_in', 'measurement'];

function initial(db: AppDb, me: string): Record<RuleKind, RuleValue> {
  const out = {} as Record<RuleKind, RuleValue>;
  for (const k of KINDS) {
    const r = getRule(db, me, k);
    out[k] = r
      ? { enabled: r.enabled, schedule: r.schedule }
      : { enabled: false, schedule: DEFAULT_RULE_SCHEDULES[k] };
  }
  return out;
}

/** Measurement and weigh-in rules; every valid change is saved at once. */
export function RulesEditor({ db, me }: { db: AppDb; me: string }) {
  const { t } = useTranslation();
  const [rules, setRules] = useState(() => initial(db, me));
  const [failed, setFailed] = useState(false);

  function change(kind: RuleKind, value: RuleValue) {
    setRules((r) => ({ ...r, [kind]: value }));
    // A half-typed schedule (e.g. an empty "every N days") stays on screen but is not saved yet.
    if (!reminderRuleFields.schedule.safeParse(value.schedule).success) return;
    try {
      saveRule(db, me, kind, value, Date.now());
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }

  return (
    <View style={{ gap: 16 }}>
      {KINDS.map((k) => (
        <RuleToggle
          key={k}
          testID={`rule-${k}`}
          label={t(`you.reminders.${k === 'weigh_in' ? 'weighIn' : 'measurement'}`)}
          value={rules[k]}
          onChange={(v) => change(k, v)}
        />
      ))}
      <HelperText type="error" visible={failed}>
        {t('you.reminders.saveFailed')}
      </HelperText>
    </View>
  );
}
