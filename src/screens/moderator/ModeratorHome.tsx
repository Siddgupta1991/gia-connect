import { View } from 'react-native';
import { AppText } from '../../components/AppText';
import { ComplaintList } from '../../components/ComplaintList';
import { Fab, Screen } from '../../components/Layout';
import { useRootNav } from '../../navigation/types';
import { useMe } from '../../state/AuthContext';
import { useData } from '../../state/DataContext';
import { colors, layout } from '../../theme';
import { t } from '../../i18n';

export function ModeratorHomeScreen() {
  const me = useMe();
  const nav = useRootNav();
  const { complaints } = useData();
  return (
    <Screen>
      <ComplaintList
        complaints={complaints}
        empty={{ icon: 'clipboard', title: 'Nothing assigned yet', text: 'Nothing assigned yet. The admin will add you to issues. Tap + to raise a complaint yourself.' }}
        header={
          <View style={{ paddingHorizontal: layout.screenPadding, paddingTop: 16 }}>
            <AppText variant="screenTitle" accessibilityRole="header">
              {t('My complaints')}
            </AppText>
            <AppText color={colors.textSecondary}>
              {me.name} · {t('{n} active', { n: complaints.filter((c) => c.status !== 'resolved').length })}
            </AppText>
          </View>
        }
      />
      <Fab label="Raise a new complaint" onPress={() => nav.navigate('NewComplaintStep1')} />
    </Screen>
  );
}
