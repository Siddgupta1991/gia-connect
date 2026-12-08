import { useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AppText } from '../../components/AppText';
import { Button } from '../../components/Button';
import { Screen, ScreenHeader } from '../../components/Layout';
import { TextField } from '../../components/TextField';
import { useToast } from '../../components/Toast';
import { repo } from '../../data';
import { DomainError } from '../../domain/engine';
import { LIMITS } from '../../domain/validation';
import type { RootScreenProps } from '../../navigation/types';
import { useMe } from '../../state/AuthContext';
import { errorText } from '../../state/DataContext';
import { colors, layout } from '../../theme';

export function ChangePasswordScreen({ navigation }: RootScreenProps<'ChangePassword'>) {
  const me = useMe();
  const toast = useToast();
  const insets = useSafeAreaInsets();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [again, setAgain] = useState('');
  const [errors, setErrors] = useState<Record<string, string | null>>({});
  const [busy, setBusy] = useState(false);

  const save = async () => {
    const e: Record<string, string | null> = {};
    if (!current) e.currentPassword = 'Enter your current password';
    if (next.length < LIMITS.passwordMin) e.newPassword = `Use at least ${LIMITS.passwordMin} characters`;
    else if (next === current) e.newPassword = 'Pick a password you have not used here';
    if (again !== next) e.again = 'The two passwords do not match';
    setErrors(e);
    if (Object.values(e).some(Boolean)) return;
    setBusy(true);
    try {
      await repo.changePassword(me.id, current, next);
      toast('Password changed');
      navigation.goBack();
    } catch (err) {
      if (err instanceof DomainError && err.field) setErrors({ [err.field]: err.message });
      else toast(errorText(err), 'error');
      setBusy(false);
    }
  };

  return (
    <Screen>
      <ScreenHeader title="Change password" back />
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
          <AppText color={colors.textSecondary}>Use a password only you know. You will stay signed in on this phone.</AppText>
          <TextField label="Current password" value={current} onChangeText={setCurrent} secureToggle autoCapitalize="none" error={errors.currentPassword} />
          <TextField label="New password" value={next} onChangeText={setNext} secureToggle autoCapitalize="none" error={errors.newPassword} helper={`At least ${LIMITS.passwordMin} characters`} />
          <TextField label="New password again" value={again} onChangeText={setAgain} secureToggle autoCapitalize="none" error={errors.again} />
        </ScrollView>
        <View style={[styles.footer, { paddingBottom: insets.bottom + 12 }]}>
          <Button title="Save password" onPress={save} loading={busy} />
        </View>
      </KeyboardAvoidingView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  scroll: { padding: layout.screenPadding, gap: 12 },
  footer: { paddingHorizontal: layout.screenPadding, paddingTop: 12, borderTopWidth: 1, borderTopColor: colors.border, backgroundColor: colors.surface },
});
