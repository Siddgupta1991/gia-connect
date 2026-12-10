import Feather from '@expo/vector-icons/Feather';
import * as Clipboard from 'expo-clipboard';
import { useCallback, useEffect, useState, type ComponentProps } from 'react';
import { Linking, ScrollView, StyleSheet, View } from 'react-native';
import { AppText } from '../../components/AppText';
import { Avatar } from '../../components/Avatar';
import { RoleTag } from '../../components/Badges';
import { Button } from '../../components/Button';
import { Card } from '../../components/Card';
import { Screen, ScreenHeader } from '../../components/Layout';
import { BottomSheet, ConfirmDialog } from '../../components/Overlays';
import { DESIGNATION_LABEL } from '../../components/ProfileForm';
import { TextField } from '../../components/TextField';
import { useToast } from '../../components/Toast';
import { repo } from '../../data';
import { displayName, ROLE_LABEL } from '../../domain/labels';
import type { AccountEvent, AccountStatus, PublicUser, Role } from '../../domain/types';
import { t } from '../../i18n';
import type { RootScreenProps } from '../../navigation/types';
import { useMe } from '../../state/AuthContext';
import { errorText, useData } from '../../state/DataContext';
import { colors, layout } from '../../theme';
import { formatDateTime } from '../../utils/time';
import { useCall } from './Directory';

type IconName = ComponentProps<typeof Feather>['name'];

export const STATUS_TEXT: Record<AccountStatus, string> = {
  pending: 'Waiting for approval',
  approved: 'Active',
  rejected: 'Not approved',
  suspended: 'Suspended',
  deleted: 'Account deleted',
};

const EVENT_TEXT: Record<AccountEvent['kind'], string> = {
  registered: 'Signed up',
  approved: 'Approved',
  rejected: 'Not approved',
  suspended: 'Suspended',
  reactivated: 'Reactivated',
  role_changed: 'Role changed',
  admin_handover: 'Admin handed over',
  password_reset_by_admin: 'Temporary password given',
  profile_change_requested: 'Asked to change company or membership',
  profile_change_approved: 'Change approved',
  profile_change_rejected: 'Change not approved',
  deleted: 'Deleted their account',
};

function Detail({ icon, label, value, onPress }: { icon: IconName; label: string; value: string; onPress?: () => void }) {
  if (!value) return null;
  return (
    <View style={styles.detail}>
      <Feather name={icon} size={20} color={colors.textSecondary} />
      <View style={{ flex: 1 }}>
        <AppText variant="label" color={colors.textSecondary}>
          {t(label)}
        </AppText>
        <AppText selectable onPress={onPress} color={onPress ? colors.primary : undefined}>
          {value}
        </AppText>
      </View>
    </View>
  );
}

type Dialog =
  | null
  | { kind: 'reject' | 'suspend' }
  | { kind: 'handover' }
  | { kind: 'temp' }
  | { kind: 'tempShown'; password: string }
  | { kind: 'approve' };

/** One person: photo, company, contact (when allowed), and for the admin the account actions and history. */
export function PersonScreen({ route }: RootScreenProps<'Person'>) {
  const me = useMe();
  const toast = useToast();
  const call = useCall();
  const { userById } = useData();
  const [fetched, setFetched] = useState<PublicUser | null>(null);
  const person = userById(route.params.id) ?? fetched;
  const [history, setHistory] = useState<AccountEvent[]>([]);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [roleSheet, setRoleSheet] = useState(false);
  const [reason, setReason] = useState('');
  const [password, setPassword] = useState('');
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const isAdmin = me.role === 'admin';

  useEffect(() => {
    if (userById(route.params.id)) return;
    repo.getUser(route.params.id).then(setFetched).catch(() => {});
  }, [route.params.id, userById]);

  const loadHistory = useCallback(() => {
    if (isAdmin) repo.accountHistory(me.id, route.params.id).then(setHistory).catch(() => {});
  }, [isAdmin, me.id, route.params.id]);
  useEffect(loadHistory, [loadHistory, person?.status, person?.role]);

  if (!person) {
    return (
      <Screen>
        <ScreenHeader title="Person" back />
        <AppText center color={colors.textSecondary} style={{ marginTop: 32 }}>
          {t('This person is not available')}
        </AppText>
      </Screen>
    );
  }

  const run = async (fn: () => Promise<unknown>, done: string) => {
    setBusy(true);
    try {
      await fn();
      toast(done);
      setDialog(null);
      setRoleSheet(false);
      setReason('');
      loadHistory();
    } catch (e) {
      toast(errorText(e), 'error');
    } finally {
      setBusy(false);
    }
  };

  const withPassword = async (fn: () => Promise<unknown>, done: string) => {
    setBusy(true);
    setPasswordError(null);
    try {
      await fn();
      toast(done);
      setDialog(null);
      setPassword('');
    } catch (e) {
      const msg = errorText(e);
      if (/password/i.test(msg)) setPasswordError(msg);
      else toast(msg, 'error');
    } finally {
      setBusy(false);
    }
  };

  const giveTemp = async () => {
    setBusy(true);
    try {
      const pw = await repo.resetMemberPassword(me.id, person.id);
      setDialog({ kind: 'tempShown', password: pw });
      loadHistory();
    } catch (e) {
      toast(errorText(e), 'error');
      setDialog(null);
    } finally {
      setBusy(false);
    }
  };

  const self = person.id === me.id;
  const hasChange = person.pendingIndustryName !== null || person.pendingMembershipNo !== null;

  return (
    <Screen>
      <ScreenHeader title={displayName(person)} back />
      <ScrollView contentContainerStyle={styles.scroll}>
        <View style={styles.top}>
          <Avatar name={person.name} photo={person.photoUri} size={112} />
          <AppText variant="screenTitle" center>
            {person.name}
          </AppText>
          <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap', justifyContent: 'center' }}>
            <RoleTag role={person.role} />
            {person.status !== 'approved' ? (
              <View style={[styles.pill, { backgroundColor: person.status === 'pending' ? colors.amberSoft : colors.dangerSoft }]}>
                <AppText variant="label" color={person.status === 'pending' ? colors.amber : colors.danger}>
                  {t(STATUS_TEXT[person.status])}
                </AppText>
              </View>
            ) : null}
          </View>
        </View>

        {person.mobile && !self ? (
          <View style={{ flexDirection: 'row', gap: 12 }}>
            <Button title="Call" icon="phone" onPress={() => call(person.mobile)} style={{ flex: 1 }} />
            {person.email ? (
              <Button title="Email" icon="mail" variant="secondary" onPress={() => Linking.openURL(`mailto:${person.email}`)} style={{ flex: 1 }} />
            ) : null}
          </View>
        ) : null}

        <Card style={{ paddingVertical: 8 }}>
          <Detail icon="briefcase" label="Company" value={person.industryName} />
          <Detail icon="award" label="Designation" value={t(DESIGNATION_LABEL[person.designation])} />
          <Detail icon="hash" label="Plot number" value={person.plotNo} />
          <Detail icon="phone" label="Mobile" value={person.mobile} onPress={self ? undefined : () => call(person.mobile)} />
          <Detail icon="mail" label="Email" value={person.email} />
          <Detail icon="map-pin" label="Address" value={person.address} />
          <Detail icon="credit-card" label="GIA membership number" value={person.membershipNo} />
        </Card>
        {!person.mobile && !self ? (
          <AppText variant="caption" color={colors.textHint} center>
            {t('Contact details show when you share a complaint with this person.')}
          </AppText>
        ) : null}

        {isAdmin && hasChange ? (
          <Card style={{ gap: 8, borderColor: colors.amber, borderWidth: 1 }}>
            <AppText variant="bodyStrong">{t('Asked to change')}</AppText>
            {person.pendingIndustryName !== null ? (
              <AppText>{t('Company: {from} to {to}', { from: person.industryName, to: person.pendingIndustryName })}</AppText>
            ) : null}
            {person.pendingMembershipNo !== null ? (
              <AppText>{t('Membership no: {from} to {to}', { from: person.membershipNo, to: person.pendingMembershipNo })}</AppText>
            ) : null}
            <View style={{ flexDirection: 'row', gap: 12 }}>
              <Button title="Approve change" compact style={{ flex: 1 }} loading={busy} onPress={() => run(() => repo.decideProfileChange(me.id, person.id, true), 'Change approved')} />
              <Button title="Reject" compact variant="secondary" style={{ flex: 1 }} disabled={busy} onPress={() => run(() => repo.decideProfileChange(me.id, person.id, false), 'Change rejected')} />
            </View>
          </Card>
        ) : null}

        {isAdmin && !self && person.status !== 'deleted' ? (
          <View style={{ gap: 12 }}>
            <AppText variant="sectionTitle">{t('Admin actions')}</AppText>
            {person.status === 'pending' || person.status === 'rejected' ? (
              <Button title="Approve member" icon="check" onPress={() => setDialog({ kind: 'approve' })} />
            ) : null}
            {person.status === 'pending' ? (
              <Button title="Do not approve" icon="x" variant="secondary" onPress={() => setDialog({ kind: 'reject' })} />
            ) : null}
            {person.status === 'approved' ? (
              <>
                {person.role === 'moderator' ? (
                  <Button title="Remove sub-admin" icon="user-minus" variant="secondary" loading={busy} onPress={() => run(() => repo.setRole(me.id, person.id, 'member'), t('{name} is no longer a sub-admin', { name: person.name }))} />
                ) : null}
                <Button title="Change role" icon="shield" variant="secondary" onPress={() => setRoleSheet(true)} />
                <Button title="Hand over admin to this person" icon="repeat" variant="secondary" onPress={() => setDialog({ kind: 'handover' })} />
                <Button title="Give a temporary password" icon="key" variant="secondary" onPress={() => setDialog({ kind: 'temp' })} />
                {person.role !== 'admin' ? (
                  <Button title="Suspend account" icon="slash" variant="text" onPress={() => setDialog({ kind: 'suspend' })} />
                ) : null}
              </>
            ) : null}
            {person.status === 'suspended' ? (
              <Button title="Reactivate account" icon="rotate-ccw" onPress={() => run(() => repo.reactivateMember(me.id, person.id), 'Account reactivated')} loading={busy} />
            ) : null}
          </View>
        ) : null}

        {isAdmin && history.length > 0 ? (
          <View style={{ gap: 8 }}>
            <AppText variant="sectionTitle">{t('Account history')}</AppText>
            <Card style={{ gap: 10 }}>
              {history.map((e) => (
                <View key={e.id} style={{ gap: 2 }}>
                  <AppText variant="bodyStrong">{t(EVENT_TEXT[e.kind])}</AppText>
                  {e.detail ? <AppText color={colors.textSecondary}>{e.detail}</AppText> : null}
                  <AppText variant="caption" color={colors.textHint}>
                    {formatDateTime(e.createdAt)}
                    {e.actorId && e.actorId !== e.userId ? ` · ${userById(e.actorId)?.name ?? ''}` : ''}
                  </AppText>
                </View>
              ))}
            </Card>
          </View>
        ) : null}
      </ScrollView>

      <ConfirmDialog
        visible={dialog?.kind === 'approve'}
        title="Approve this member?"
        message={t('{name} will be able to raise complaints and appear in the member directory. Check the photo and membership number first.', { name: person.name })}
        confirmLabel="Approve"
        loading={busy}
        onConfirm={() => run(() => repo.approveMember(me.id, person.id), 'Member approved')}
        onCancel={() => setDialog(null)}
      />
      <ConfirmDialog
        visible={dialog?.kind === 'reject' || dialog?.kind === 'suspend'}
        title={dialog?.kind === 'reject' ? 'Do not approve?' : 'Suspend this account?'}
        message={dialog?.kind === 'reject' ? 'The person cannot use the app. They are signed out.' : 'The person is signed out and cannot use the app until you reactivate the account.'}
        confirmLabel={dialog?.kind === 'reject' ? 'Do not approve' : 'Suspend'}
        destructive
        loading={busy}
        onConfirm={() =>
          dialog?.kind === 'reject'
            ? run(() => repo.rejectMember(me.id, person.id, reason), 'Request not approved')
            : run(() => repo.suspendMember(me.id, person.id, reason), 'Account suspended')
        }
        onCancel={() => setDialog(null)}
      >
        <TextField label="Reason (for the record)" value={reason} onChangeText={setReason} />
      </ConfirmDialog>
      <ConfirmDialog
        visible={dialog?.kind === 'handover'}
        title="Hand over admin?"
        message={t('{name} becomes the admin and you become a member. Enter your password to confirm.', { name: person.name })}
        confirmLabel="Hand over"
        destructive
        loading={busy}
        onConfirm={() => withPassword(() => repo.handOverAdmin(me.id, person.id, password), 'Admin handed over')}
        onCancel={() => {
          setDialog(null);
          setPassword('');
          setPasswordError(null);
        }}
      >
        <TextField label="Your password" value={password} onChangeText={setPassword} secureToggle autoCapitalize="none" error={passwordError} />
      </ConfirmDialog>
      <ConfirmDialog
        visible={dialog?.kind === 'temp'}
        title="Give a temporary password?"
        message={t('Use this when {name} cannot reset the password by email. Their current password stops working and they are signed out. They must choose a new password when they sign in.', { name: person.name })}
        confirmLabel="Create password"
        loading={busy}
        onConfirm={giveTemp}
        onCancel={() => setDialog(null)}
      />
      <ConfirmDialog
        visible={dialog?.kind === 'tempShown'}
        title="Temporary password"
        message={t('Tell {name} this password. It is shown only once.', { name: person.name })}
        confirmLabel="Copy password"
        cancelLabel="Done"
        onConfirm={() => {
          if (dialog?.kind === 'tempShown') Clipboard.setStringAsync(dialog.password).then(() => toast('Copied'));
        }}
        onCancel={() => setDialog(null)}
      >
        <AppText selectable variant="screenTitle" center style={{ letterSpacing: 4 }}>
          {dialog?.kind === 'tempShown' ? dialog.password : ''}
        </AppText>
      </ConfirmDialog>
      <BottomSheet visible={roleSheet} onClose={() => setRoleSheet(false)} title={t('Role for {name}', { name: person.name })}>
        {(['member', 'moderator', 'admin'] as Role[]).map((r) => (
          <Button
            key={r}
            title={t(ROLE_LABEL[r]) + (person.role === r ? ' ✓' : '')}
            variant={person.role === r ? 'primary' : 'secondary'}
            disabled={busy || person.role === r}
            onPress={() => run(() => repo.setRole(me.id, person.id, r), t('Role changed to {role}', { role: t(ROLE_LABEL[r]) }))}
          />
        ))}
        <AppText variant="caption" color={colors.textSecondary}>
          {t('Sub-admins work on complaints they are added to. Making someone admin adds a co-admin; you stay admin too.')}
        </AppText>
      </BottomSheet>
    </Screen>
  );
}

const styles = StyleSheet.create({
  scroll: { padding: layout.screenPadding, gap: 16, paddingBottom: 40 },
  top: { alignItems: 'center', gap: 8, paddingVertical: 8 },
  detail: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 10 },
  pill: { paddingHorizontal: 10, paddingVertical: 3, borderRadius: 999 },
});
