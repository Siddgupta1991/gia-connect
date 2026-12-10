import Feather from '@expo/vector-icons/Feather';
import { StyleSheet, View } from 'react-native';
import { t } from '../i18n';
import { colors } from '../theme';
import { AppText } from './AppText';

/** The association's promise, shown in red at the top of every open complaint and the new-complaint form. */
export const RESOLVE_PROMISE = 'Any complaint generated will be resolved within 7 days';

export function ResolveNotice() {
  return (
    <View style={styles.box} accessibilityRole="alert">
      <Feather name="clock" size={18} color={colors.danger} />
      <AppText variant="bodyStrong" color={colors.danger} style={{ flex: 1 }}>
        {t(RESOLVE_PROMISE)}
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  box: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: colors.dangerSoft,
    borderColor: colors.danger,
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
});
