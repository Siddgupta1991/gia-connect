import { Pressable, StyleSheet, View } from 'react-native';
import { useLang, type Lang } from '../i18n';
import { colors, fonts } from '../theme';
import { AppText } from './AppText';

const OPTIONS: { value: Lang; label: string }[] = [
  { value: 'en', label: 'English' },
  { value: 'hi', label: 'हिंदी' },
];

/** English / हिंदी toggle. The whole app redraws in the chosen language. */
export function LanguageSwitch() {
  const { lang, setLang } = useLang();
  return (
    <View style={styles.wrap} accessibilityRole="radiogroup" accessibilityLabel="Language / भाषा">
      {OPTIONS.map((o) => {
        const on = o.value === lang;
        return (
          <Pressable
            key={o.value}
            onPress={() => setLang(o.value)}
            accessibilityRole="radio"
            accessibilityState={{ checked: on }}
            style={[styles.option, on && styles.on]}
          >
            <AppText style={{ fontFamily: on ? fonts.semibold : fonts.medium, fontSize: 15 }} color={on ? colors.onPrimary : colors.textSecondary}>
              {o.label}
            </AppText>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flexDirection: 'row', backgroundColor: '#F0EFEC', borderRadius: 999, padding: 4, alignSelf: 'flex-start' },
  option: { minHeight: 40, minWidth: 84, paddingHorizontal: 14, borderRadius: 999, alignItems: 'center', justifyContent: 'center' },
  on: { backgroundColor: colors.primary },
});
