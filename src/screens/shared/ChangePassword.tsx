import { useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AppText } from '../../components/AppText';
import { Button } from '../../components/Button';
import { Screen, ScreenHeader } from '../../components/Layout';
import { TextField } from '../../components/TextField';
import { useToast } from '../../components/Toast';
import { repo } from '../../data';
import { DomainError } from '../../domain/errors';
import { validatePassword } from '../../domain/validation';
import { t } from '../../i18n';
import { useAuth, useMe } from '../../state/AuthContext';
import { errorText } from '../../state/DataContext';
import { colors, layout } from '../../theme';

/**
 * Changes the password and signs out every other phone. `forced` is shown after the admin set a
 * temporary password: the person cannot use the app until they choose their own.
 */
export function ChangePasswordForm({ forced, onDone }: { forced?: boolean; onDone?: () => void }) {
  const me = useMe();
  const { refreshMe, signOut } = useAuth();
  const toast = useToast();
  const insets = useSafeAreaInsets();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [again, setAgain] = useState('');
  const [errors, setErrors] = useState<Record<string, string | null>>({});
  const [busy, setBusy] = useState(false);

  const save = async () => {
    const e: Record<string, string | null> = {};
    if (!current) e.currentPassword = forced ? 'Enter the temporary password' : 'Enter your current password';
    e.newPassword = validatePassword(next);
    if (!e.newPassword && next === current) e.newPassword = 'Choose a different password';
    if (again !== next) e.again = 'The two passwords do not match';
    setErrors(e);
    if (Object.values(e).some(Boolean)) return;
    setBusy(true);
    try {
      await repo.changePassword(me.id, current, next);
      toast('Password changed. Other phones were signed out.');
      await refreshMe();
      onDone?.();
    } catch (err) {
      if (err instanceof DomainError && err.field) setErrors({ [err.field]: err.message });
      else toast(errorText(err), 'error');
      setBusy(false);
    }
  };

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
        <AppText color={colors.textSecondary}>
          {t(
            forced
              ? 'The GIA office gave you a temporary password. Choose your own password to continue.'
              : 'Use a password only you know. Other phones signed in to your account will be signed out.',
          )}
        </AppText>
        <TextField
          label={forced ? 'Temporary password' : 'Current password'}
          value={current}
          onChangeText={setCurrent}
          secureToggle
          autoCapitalize="none"
          error={errors.currentPassword}
        />
        <TextField
          label="New password"
          value={next}
          onChangeText={setNext}
          secureToggle
          autoCapitalize="none"
          autoComplete="new-password"
          error={errors.newPassword}
          helper="At least 8 characters, with letters and a number"
        />
        <TextField label="New password again" value={again} onChangeText={setAgain} secureToggle autoCapitalize="none" error={errors.again} />
        {forced ? <Button title="Log out" variant="text" icon="log-out" onPress={signOut} /> : null}
      </ScrollView>
      <View style={[styles.footer, { paddingBottom: insets.bottom + 12 }]}>
        <Button title="Save password" onPress={save} loading={busy} />
      </View>
    </KeyboardAvoidingView>
  );
}

export function ChangePasswordScreen({ navigation }: { navigation: { goBack: () => void } }) {
  return (
    <Screen>
      <ScreenHeader title="Change password" back />
      <ChangePasswordForm onDone={() => navigation.goBack()} />
    </Screen>
  );
}

/** Shown instead of the app until a temporary password is replaced. */
export function MustChangePasswordScreen() {
  return (
    <Screen>
      <ScreenHeader title="Choose a new password" />
      <ChangePasswordForm forced />
    </Screen>
  );
}

const styles = StyleSheet.create({
  scroll: { padding: layout.screenPadding, gap: 12 },
  footer: { paddingHorizontal: layout.screenPadding, paddingTop: 12, borderTopWidth: 1, borderTopColor: colors.border, backgroundColor: colors.surface },
});
