import Feather from '@expo/vector-icons/Feather';
import { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { AppText } from '../../components/AppText';
import { Button } from '../../components/Button';
import { Card } from '../../components/Card';
import { Screen, ScreenHeader } from '../../components/Layout';
import { useToast } from '../../components/Toast';
import { complaintsInMonth, istMonth, monthlyReport, monthTitle, withinPromise } from '../../domain/report';
import { t } from '../../i18n';
import { useData } from '../../state/DataContext';
import { colors, layout } from '../../theme';
import { shareFile, XLSX_MIME } from '../../utils/shareFile';
import { buildXlsx } from '../../utils/xlsx';

/** Admin: download or share one month's complaints as an Excel sheet. */
export function ExportReportScreen() {
  const { complaints, users } = useData();
  const toast = useToast();
  const now = new Date().toISOString();
  const months = useMemo(() => {
    const cur = istMonth(now);
    return Array.from({ length: 12 }, (_, i) => {
      const total = cur.year * 12 + cur.month - i;
      return { year: Math.floor(total / 12), month: total % 12 };
    });
    // Recalculate only when the screen opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [pick, setPick] = useState(months[0]);
  const [busy, setBusy] = useState(false);

  const list = complaintsInMonth(complaints, pick.year, pick.month);
  const resolved = list.filter((c) => c.status === 'resolved').length;
  const onTime = list.filter((c) => withinPromise(c, now) === 'Yes').length;
  const overdue = list.filter((c) => withinPromise(c, now) === 'Overdue').length;

  const exportNow = async () => {
    setBusy(true);
    try {
      const bytes = buildXlsx(monthlyReport(complaints, users, pick.year, pick.month, new Date().toISOString()));
      const name = `GIA-complaints-${pick.year}-${String(pick.month + 1).padStart(2, '0')}.xlsx`;
      await shareFile(name, bytes, XLSX_MIME, t('GIA complaints, {month}', { month: monthTitle(pick.year, pick.month) }));
    } catch {
      toast('Could not make the Excel file. Try again.', 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen>
      <ScreenHeader title="Monthly report" back />
      <ScrollView contentContainerStyle={styles.scroll}>
        <AppText color={colors.textSecondary}>
          {t('Pick a month. The Excel file lists every complaint raised that month with who raised it, status, people working on it and whether it was resolved within 7 days.')}
        </AppText>
        <View style={styles.grid}>
          {months.map((m) => {
            const on = m.year === pick.year && m.month === pick.month;
            const n = complaintsInMonth(complaints, m.year, m.month).length;
            return (
              <Pressable
                key={`${m.year}-${m.month}`}
                onPress={() => setPick(m)}
                accessibilityRole="radio"
                accessibilityState={{ selected: on }}
                accessibilityLabel={`${monthTitle(m.year, m.month)}, ${t('{n} complaints', { n })}`}
                style={[styles.month, on && styles.monthOn]}
              >
                <AppText variant="bodyStrong" color={on ? colors.onPrimary : colors.textPrimary}>
                  {monthTitle(m.year, m.month)}
                </AppText>
                <AppText variant="caption" color={on ? colors.onPrimary : colors.textSecondary}>
                  {t('{n} complaints', { n })}
                </AppText>
              </Pressable>
            );
          })}
        </View>
        <Card style={{ gap: 6 }}>
          <AppText variant="sectionTitle">{monthTitle(pick.year, pick.month)}</AppText>
          <AppText>{t('{n} complaints', { n: list.length })}</AppText>
          <AppText color={colors.textSecondary}>
            {t('{a} resolved, {b} within 7 days', { a: resolved, b: onTime })}
          </AppText>
          {overdue > 0 ? (
            <AppText color={colors.danger}>
              <Feather name="alert-triangle" size={14} /> {t('{n} still open after 7 days', { n: overdue })}
            </AppText>
          ) : null}
        </Card>
        <Button title="Export to Excel" icon="download" loading={busy} disabled={list.length === 0} onPress={exportNow} />
        {list.length === 0 ? (
          <AppText variant="caption" center color={colors.textSecondary}>
            {t('No complaints were raised in this month.')}
          </AppText>
        ) : null}
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  scroll: { padding: layout.screenPadding, gap: 16, paddingBottom: 40 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  month: {
    width: '48%',
    flexGrow: 1,
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  monthOn: { backgroundColor: colors.primary, borderColor: colors.primary },
});
