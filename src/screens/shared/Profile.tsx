import Feather from '@expo/vector-icons/Feather';
import type { ComponentProps } from 'react';
import { useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { AppText } from '../../components/AppText';
import { Avatar } from '../../components/Avatar';
import { RoleTag } from '../../components/Badges';
import { Button } from '../../components/Button';
import { Card } from '../../components/Card';
import { LanguageSwitch } from '../../components/LanguageSwitch';
import { Screen } from '../../components/Layout';
import { ConfirmDialog } from '../../components/Overlays';
import { DESIGNATION_LABEL } from '../../components/ProfileForm';
import { TextField } from '../../components/TextField';
import { useToast } from '../../components/Toast';
import { repo } from '../../data';
import { t } from '../../i18n';
import { useRootNav } from '../../navigation/types';
import { useAuth, useMe } from '../../state/AuthContext';
import { errorText, useData } from '../../state/DataContext';
import { colors, layout } from '../../theme';
import { APP_VERSION, MADE_BY } from '../../utils/appInfo';
import { needsDecision } from '../admin/People';

function Row({ icon, label, value, note }: { icon: ComponentProps<typeof Feather>['name']; label: string; value: string; note?: string }) {
  if (!value && !note) return null;
  return (
    <View style={styles.row}>
      <Feather name={icon} size={20} color={colors.textSecondary} />
      <View style={{ flex: 1 }}>
        <AppText variant="label" color={colors.textSecondary}>
          {t(label)}
        </AppText>
        <AppText>{value}</AppText>
        {note ? (
          <AppText variant="caption" color={colors.amber}>
            {note}
          </AppText>
        ) : null}
      </View>
    </View>
  );
}

export function ProfileScreen() {
  const me = useMe();
  const { signOut, resetDemo, refreshMe } = useAuth();
  const { users } = useData();
  const toast = useToast();
  const nav = useRootNav();
  const [confirmReset, setConfirmReset] = useState(false);
  const [stepDown, setStepDown] = useState(false);
  const [password, setPassword] = useState('');
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const otherAdmins = users.filter((u) => u.role === 'admin' && u.status === 'approved' && u.id !== me.id).length;
  const requests = users.filter(needsDecision).length;

  const doReset = async () => {
    setBusy(true);
    try {
      await resetDemo();
      toast('Demo data reset');
    } catch (e) {
      toast(errorText(e), 'error');
      setBusy(false);
    }
  };

  const doStepDown = async () => {
    setBusy(true);
    setPasswordError(null);
    try {
      await repo.stepDown(me.id, password);
      toast('You are now a member');
      setStepDown(false);
      await refreshMe();
    } catch (e) {
      const msg = errorText(e);
      if (/password/i.test(msg)) setPasswordError(msg);
      else toast(msg, 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen>
      <ScrollView contentContainerStyle={styles.scroll}>
        <View style={styles.top}>
          <Avatar name={me.name} photo={me.photoUri} size={96} />
          <AppText variant="screenTitle" center>
            {me.name}
          </AppText>
          <RoleTag role={me.role} />
        </View>
        <Card style={{ gap: 4, paddingVertical: 8 }}>
          <Row
            icon="briefcase"
            label="Company"
            value={`${me.industryName} · ${t(DESIGNATION_LABEL[me.designation])}`}
            note={me.pendingIndustryName !== null ? t('Change to "{v}" waits for the admin', { v: me.pendingIndustryName }) : undefined}
          />
          <Row
            icon="credit-card"
            label="GIA membership number"
            value={me.membershipNo}
            note={me.pendingMembershipNo !== null ? t('Change to "{v}" waits for the admin', { v: me.pendingMembershipNo }) : undefined}
          />
          <Row icon="hash" label="Plot number" value={me.plotNo} />
          <Row icon="phone" label="Mobile" value={me.mobile} />
          <Row icon="mail" label="Email" value={me.email} />
          <Row icon="map-pin" label="Address" value={me.address} />
        </Card>
        <Button title="Edit profile" variant="secondary" icon="edit-2" onPress={() => nav.navigate('EditProfile')} />
        {me.role === 'admin' ? (
          <Button
            title={requests > 0 ? t('People and approvals ({n})', { n: requests }) : 'People and approvals'}
            variant={requests > 0 ? 'primary' : 'secondary'}
            icon="users"
            onPress={() => nav.navigate('People')}
          />
        ) : null}
        <Button title="Member directory" variant="secondary" icon="book-open" onPress={() => nav.navigate('Directory')} />

        <View style={{ gap: 8 }}>
          <AppText variant="label" color={colors.textSecondary}>
            {t('Language')}
          </AppText>
          <LanguageSwitch />
        </View>

        <Button title="Change password" variant="secondary" icon="key" onPress={() => nav.navigate('ChangePassword')} />
        {me.role === 'admin' && otherAdmins > 0 ? (
          <Button title="Step down as admin" variant="text" icon="user-minus" onPress={() => setStepDown(true)} />
        ) : null}
        <Button title="Privacy policy" variant="text" icon="shield" onPress={() => nav.navigate('Privacy')} />
        <Button title="Log out" variant="secondary" icon="log-out" onPress={signOut} />
        <Button title="Delete my account" variant="text" icon="trash-2" onPress={() => nav.navigate('DeleteAccount')} />
        {repo.mode === 'local' ? (
          <Button title="Reset demo data" variant="text" icon="refresh-ccw" onPress={() => setConfirmReset(true)} />
        ) : null}
        <View style={{ gap: 4, marginTop: 16 }}>
          <AppText variant="caption" color={colors.textHint} center>
            {t('GIA Connect version {v}', { v: APP_VERSION })}
          </AppText>
          <AppText variant="caption" color={colors.textHint} center>
            {MADE_BY}
          </AppText>
        </View>
      </ScrollView>
      <ConfirmDialog
        visible={confirmReset}
        title="Reset demo data?"
        message="All complaints, chats, alerts and new accounts on this phone will be deleted and the sample data loaded again. You will be logged out."
        confirmLabel="Reset data"
        destructive
        loading={busy}
        onConfirm={doReset}
        onCancel={() => setConfirmReset(false)}
      />
      <ConfirmDialog
        visible={stepDown}
        title="Step down as admin?"
        message="You become a member. The other admins keep running the app. Enter your password to confirm."
        confirmLabel="Step down"
        destructive
        loading={busy}
        onConfirm={doStepDown}
        onCancel={() => {
          setStepDown(false);
          setPassword('');
          setPasswordError(null);
        }}
      >
        <TextField label="Your password" value={password} onChangeText={setPassword} secureToggle autoCapitalize="none" error={passwordError} />
      </ConfirmDialog>
    </Screen>
  );
}

const styles = StyleSheet.create({
  scroll: { padding: layout.screenPadding, gap: 16, paddingBottom: 32 },
  top: { alignItems: 'center', gap: 8, paddingVertical: 16 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 10 },
});
