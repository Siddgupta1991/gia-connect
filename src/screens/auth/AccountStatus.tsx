import Feather from '@expo/vector-icons/Feather';
import { useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { AppText } from '../../components/AppText';
import { Button } from '../../components/Button';
import { Card } from '../../components/Card';
import { LanguageSwitch } from '../../components/LanguageSwitch';
import { Screen } from '../../components/Layout';
import { DESIGNATION_LABEL, PhotoTaker } from '../../components/ProfileForm';
import { useToast } from '../../components/Toast';
import { repo } from '../../data';
import { t } from '../../i18n';
import { useAuth, useMe } from '../../state/AuthContext';
import { errorText } from '../../state/DataContext';
import { colors, layout } from '../../theme';

/** What a signed in person sees while their account is pending, rejected or suspended. */
export function AccountStatusScreen() {
  const me = useMe();
  const { signOut, refreshMe, setMe } = useAuth();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [checking, setChecking] = useState(false);

  const pending = me.status === 'pending';
  const title = pending ? 'Waiting for approval' : me.status === 'suspended' ? 'Account suspended' : 'Account not approved';
  const body = pending
    ? 'Thank you for signing up. The GIA office will check your details and approve your account. You will get a notification when it is done.'
    : me.status === 'suspended'
      ? 'Your account is suspended. Please contact the GIA office.'
      : 'Your account request was not approved. Please contact the GIA office if you think this is a mistake.';

  const savePhoto = async (uri: string) => {
    setBusy(true);
    try {
      const r = await repo.updateProfile(me.id, { photoUri: uri });
      setMe(r.user);
      toast('Photo saved');
    } catch (e) {
      toast(errorText(e), 'error');
    } finally {
      setBusy(false);
    }
  };

  const check = async () => {
    setChecking(true);
    await refreshMe();
    setChecking(false);
  };

  return (
    <Screen edges={['top', 'bottom']}>
      <ScrollView contentContainerStyle={styles.scroll}>
        <View style={{ alignItems: 'flex-end' }}>
          <LanguageSwitch />
        </View>
        <View style={[styles.icon, { backgroundColor: pending ? colors.amberSoft : colors.dangerSoft }]}>
          <Feather name={pending ? 'clock' : 'slash'} size={32} color={pending ? colors.amber : colors.danger} />
        </View>
        <AppText variant="screenTitle" center accessibilityRole="header">
          {t(title)}
        </AppText>
        <AppText color={colors.textSecondary} center>
          {t(body)}
        </AppText>

        {pending && !me.photoUri ? (
          <Card style={{ gap: 8 }}>
            <AppText variant="bodyStrong" center>
              {t('Your photo is missing')}
            </AppText>
            <AppText color={colors.textSecondary} center>
              {t('The GIA office needs your photo to approve you.')}
            </AppText>
            <PhotoTaker name={me.name} photo={null} onPhoto={savePhoto} />
            {busy ? <AppText center>{t('Saving...')}</AppText> : null}
          </Card>
        ) : null}

        <Card style={{ gap: 4 }}>
          <AppText variant="bodyStrong">{me.name}</AppText>
          <AppText color={colors.textSecondary}>
            {me.industryName} · {t(DESIGNATION_LABEL[me.designation])}
          </AppText>
          <AppText color={colors.textSecondary}>
            {t('Membership no. {n}', { n: me.membershipNo })} · {t('Plot {p}', { p: me.plotNo })}
          </AppText>
          <AppText color={colors.textSecondary}>{me.email}</AppText>
        </Card>

        {pending ? <Button title="Check again" icon="refresh-cw" variant="secondary" onPress={check} loading={checking} /> : null}
        <Button title="Log out" icon="log-out" variant="text" onPress={signOut} />
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  scroll: { padding: layout.screenPadding, gap: 16, paddingBottom: 32 },
  icon: { width: 72, height: 72, borderRadius: 36, alignItems: 'center', justifyContent: 'center', alignSelf: 'center', marginTop: 16 },
});
