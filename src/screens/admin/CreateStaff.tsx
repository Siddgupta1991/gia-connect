import * as Clipboard from 'expo-clipboard';
import { useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, View } from 'react-native';
import { AppText } from '../../components/AppText';
import { Button } from '../../components/Button';
import { ChipRow } from '../../components/Chip';
import { Screen, ScreenHeader } from '../../components/Layout';
import { ConfirmDialog } from '../../components/Overlays';
import { TextField } from '../../components/TextField';
import { useToast } from '../../components/Toast';
import { repo } from '../../data';
import type { StaffInput } from '../../domain/accounts';
import { DomainError } from '../../domain/errors';
import { validateProfile } from '../../domain/validation';
import { t } from '../../i18n';
import { useRootNav } from '../../navigation/types';
import { useMe } from '../../state/AuthContext';
import { errorText } from '../../state/DataContext';
import { colors, layout } from '../../theme';

type Field = 'name' | 'industryName' | 'mobile' | 'email';

/** Admin: creates a sub-admin (or another admin) whose account works at once with a one-time password. */
export function CreateStaffScreen() {
  const me = useMe();
  const nav = useRootNav();
  const toast = useToast();
  const [form, setForm] = useState<StaffInput>({ name: '', industryName: '', mobile: '', email: '', role: 'moderator' });
  const [tried, setTried] = useState(false);
  const [serverErrors, setServerErrors] = useState<Partial<Record<Field, string>>>({});
  const [busy, setBusy] = useState(false);
  const [created, setCreated] = useState<{ name: string; email: string; password: string } | null>(null);

  const set = (k: keyof StaffInput, v: string) => {
    setForm((f) => ({ ...f, [k]: v }));
    setServerErrors((e) => ({ ...e, [k]: undefined }));
  };
  const local = validateProfile({ ...form, designation: 'staff', membershipNo: '', plotNo: '', address: '' }, true);
  const show = (k: Field) => (tried ? (serverErrors[k] ?? local[k] ?? null) : (serverErrors[k] ?? null));

  const save = async () => {
    setTried(true);
    if (local.name || local.industryName || local.mobile || local.email) return;
    setBusy(true);
    try {
      const r = await repo.createStaff(me.id, form);
      setCreated({ name: r.user.name, email: r.user.email ?? form.email, password: r.password });
    } catch (e) {
      if (e instanceof DomainError && e.field) setServerErrors({ [e.field]: e.message });
      else toast(errorText(e), 'error');
    } finally {
      setBusy(false);
    }
  };

  const roleText = form.role === 'admin' ? t('Admin') : t('Sub-admin');

  return (
    <Screen>
      <ScreenHeader title={form.role === 'admin' ? 'Create admin' : 'Create sub-admin'} back />
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={{ padding: layout.screenPadding, gap: 16, paddingBottom: 40 }} keyboardShouldPersistTaps="handled">
          <ChipRow<StaffInput['role']>
            options={[
              { value: 'moderator', label: 'Sub-admin' },
              { value: 'admin', label: 'Admin' },
            ]}
            value={form.role}
            onChange={(r) => setForm((f) => ({ ...f, role: r }))}
          />
          <AppText variant="caption" color={colors.textSecondary}>
            {form.role === 'admin'
              ? t('An admin can do everything you can, including managing accounts.')
              : t('A sub-admin works on the complaints you add them to, can raise complaints and can see members’ contact details.')}
          </AppText>
          <TextField label="Full name" value={form.name} onChangeText={(v) => set('name', v)} error={show('name')} autoCapitalize="words" />
          <TextField label="Company name" value={form.industryName} onChangeText={(v) => set('industryName', v)} error={show('industryName')} autoCapitalize="words" />
          <TextField label="Mobile number" value={form.mobile} onChangeText={(v) => set('mobile', v)} error={show('mobile')} keyboardType="phone-pad" maxLength={14} />
          <TextField label="Email" value={form.email} onChangeText={(v) => set('email', v)} error={show('email')} keyboardType="email-address" autoCapitalize="none" autoCorrect={false} />
          <AppText variant="caption" color={colors.textSecondary}>
            {t('The account works at once. You get a temporary password to give them; they choose their own at first sign-in.')}
          </AppText>
          <View>
            <Button title={t('Create {role}', { role: roleText })} icon="user-plus" loading={busy} onPress={save} />
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
      <ConfirmDialog
        visible={created !== null}
        title="Account created"
        message={created ? t('Tell {name} to sign in with {email} and this temporary password. It is shown only once.', { name: created.name, email: created.email }) : ''}
        confirmLabel="Copy password"
        cancelLabel="Done"
        onConfirm={() => {
          if (created) Clipboard.setStringAsync(created.password).then(() => toast('Copied'));
        }}
        onCancel={() => {
          setCreated(null);
          nav.goBack();
        }}
      >
        <AppText selectable variant="screenTitle" center style={{ letterSpacing: 4 }}>
          {created?.password ?? ''}
        </AppText>
      </ConfirmDialog>
    </Screen>
  );
}
