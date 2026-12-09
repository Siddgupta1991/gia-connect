import { ScrollView, StyleSheet, View } from 'react-native';
import { AppText } from '../../components/AppText';
import { Screen, ScreenHeader } from '../../components/Layout';
import { PRIVACY_EN, PRIVACY_HI, PRIVACY_UPDATED } from '../../content/privacy';
import { t, useLang } from '../../i18n';
import { colors, layout } from '../../theme';

export function PrivacyScreen() {
  const { lang } = useLang();
  const sections = lang === 'hi' ? PRIVACY_HI : PRIVACY_EN;
  return (
    <Screen edges={['top', 'bottom']}>
      <ScreenHeader title="Privacy policy" subtitle={t('Updated {date}', { date: PRIVACY_UPDATED })} back />
      <ScrollView contentContainerStyle={styles.scroll}>
        {sections.map((s) => (
          <View key={s.title} style={{ gap: 4 }}>
            <AppText variant="bodyStrong" accessibilityRole="header">
              {s.title}
            </AppText>
            <AppText color={colors.textSecondary}>{s.body}</AppText>
          </View>
        ))}
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  scroll: { padding: layout.screenPadding, gap: 18, paddingBottom: 40 },
});
