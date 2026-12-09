import Feather from '@expo/vector-icons/Feather';
import { useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AppText } from '../../components/AppText';
import { Button } from '../../components/Button';
import { ScreenHeader } from '../../components/Layout';
import { TextField } from '../../components/TextField';
import { useToast } from '../../components/Toast';
import { repo } from '../../data';
import { DomainError } from '../../domain/errors';
import { validatePassword } from '../../domain/validation';
import { t } from '../../i18n';
import type { RootScreenProps } from '../../navigation/types';
import { useAuth } from '../../state/AuthContext';
import { errorText } from '../../state/DataContext';
import { colors, layout } from '../../theme';

/**
 * Forgot password: a 6 digit code is emailed, then the person sets a new password.
 * Every other phone signed in to the account is signed out (useful when a phone is lost).
 */
export function ForgotPasswordScreen({ route }: RootScreenProps<'ForgotPassword'>) {
  const { resetPassword } = useAuth();
  const toast = useToast();
  const insets = useSafeAreaInsets();
  const [step, setStep] = useState<'email' | 'code'>('email');
  const [email, setEmail] = useState(route.params?.email ?? '');
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<{ email?: string; code?: string; newPassword?: string; form?: string }>({});
  const [loading, setLoading] = useState(false);

  const sendCode = async () => {
    setLoading(true);
    setErrors({});
    try {
      await repo.requestPasswordReset(email);
      setStep('code');
      toast('If an account uses this email, a code is on its way');
    } catch (e) {
      setErrors(e instanceof DomainError && e.field ? { [e.field]: e.message } : { form: errorText(e) });
    } finally {
      setLoading(false);
    }
  };

  const save = async () => {
    const pw = validatePassword(password);
    if (pw) return setErrors({ newPassword: pw });
    setLoading(true);
    setErrors({});
    try {
      await resetPassword(email, code, password);
      toast('Password changed. Other phones were signed out.');
    } catch (e) {
      setErrors(e instanceof DomainError && e.field ? { [e.field]: e.message } : { form: errorText(e) });
      setLoading(false);
    }
  };

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: colors.background }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <View style={{ paddingTop: insets.top }}>
        <ScreenHeader title="Forgot password" back />
      </View>
      <ScrollView contentContainerStyle={[styles.scroll, { paddingBottom: insets.bottom + 24 }]} keyboardShouldPersistTaps="handled">
        {step === 'email' ? (
          <>
            <AppText color={colors.textSecondary}>{t('Enter the email of your account. We will send a 6 digit code to it.')}</AppText>
            <TextField
              label="Email"
              value={email}
              onChangeText={(v) => {
                setEmail(v);
                setErrors({});
              }}
              error={errors.email}
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="email-address"
              autoComplete="email"
              returnKeyType="send"
              onSubmitEditing={sendCode}
            />
            {errors.form ? <AppText color={colors.danger}>{errors.form}</AppText> : null}
            <Button title="Send code" icon="mail" onPress={sendCode} loading={loading} disabled={!email.trim()} />
          </>
        ) : (
          <>
            <View style={styles.info}>
              <Feather name="mail" size={18} color={colors.primary} />
              <AppText variant="label" color={colors.primaryDark} style={{ flex: 1 }}>
                {t('Check {email} for the code. It can take a minute. Look in spam too.', { email: email.trim() })}
              </AppText>
            </View>
            <TextField
              label="6 digit code"
              value={code}
              onChangeText={(v) => {
                setCode(v.replace(/\D/g, '').slice(0, 6));
                setErrors({});
              }}
              error={errors.code}
              keyboardType="number-pad"
              autoComplete="one-time-code"
              textContentType="oneTimeCode"
              maxLength={6}
            />
            <TextField
              label="New password"
              value={password}
              onChangeText={(v) => {
                setPassword(v);
                setErrors({});
              }}
              error={errors.newPassword}
              secureToggle
              autoCapitalize="none"
              autoComplete="new-password"
              helper="At least 8 characters, with letters and a number"
            />
            {errors.form ? <AppText color={colors.danger}>{errors.form}</AppText> : null}
            <Button title="Save new password" onPress={save} loading={loading} disabled={code.length !== 6 || !password} />
            <Button title="Send the code again" variant="text" onPress={sendCode} disabled={loading} />
          </>
        )}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  scroll: { paddingHorizontal: layout.screenPadding, gap: 12, paddingTop: 8 },
  info: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: colors.primarySoft, borderRadius: 12, padding: 12 },
});
