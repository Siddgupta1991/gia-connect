import Feather from '@expo/vector-icons/Feather';
import { useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AppText } from '../../components/AppText';
import { Button } from '../../components/Button';
import { ScreenHeader } from '../../components/Layout';
import { PhotoTaker, ProfileForm } from '../../components/ProfileForm';
import { TextField } from '../../components/TextField';
import { DomainError } from '../../domain/errors';
import { validateRegister, type ProfileFields, type RegisterErrors, type RegisterInput } from '../../domain/validation';
import { t } from '../../i18n';
import type { RootScreenProps } from '../../navigation/types';
import { useAuth } from '../../state/AuthContext';
import { errorText } from '../../state/DataContext';
import { colors, layout } from '../../theme';

const EMPTY: RegisterInput = {
  name: '',
  email: '',
  mobile: '',
  industryName: '',
  designation: 'owner',
  membershipNo: '',
  plotNo: '',
  address: '',
  password: '',
  photoUri: null,
  consent: false,
};

export function CreateAccountScreen({ navigation }: RootScreenProps<'CreateAccount'>) {
  const { signUp } = useAuth();
  const insets = useSafeAreaInsets();
  const [form, setForm] = useState<RegisterInput>(EMPTY);
  const [touched, setTouched] = useState<Partial<Record<keyof RegisterInput, boolean>>>({});
  const [serverErrors, setServerErrors] = useState<RegisterErrors>({});
  const [submitted, setSubmitted] = useState(false);
  const [loading, setLoading] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const errors = { ...validateRegister(form), ...serverErrors };
  const show = (k: keyof RegisterInput) => ((submitted || touched[k]) && errors[k]) || null;

  const set = <K extends keyof RegisterInput>(k: K, v: RegisterInput[K]) => {
    setForm((f) => ({ ...f, [k]: v }));
    setServerErrors((s) => ({ ...s, [k]: undefined }));
    setFormError(null);
  };

  const submit = async () => {
    setSubmitted(true);
    if (Object.keys(validateRegister(form)).length > 0) {
      setFormError('Please fix the fields marked in red');
      return;
    }
    setLoading(true);
    try {
      await signUp(form);
    } catch (e) {
      if (e instanceof DomainError && e.field) setServerErrors({ [e.field]: e.message });
      else setFormError(errorText(e));
      setLoading(false);
    }
  };

  const fieldErrors = Object.fromEntries(
    (Object.keys(EMPTY) as (keyof RegisterInput)[]).map((k) => [k, show(k)]),
  ) as Partial<Record<keyof ProfileFields, string | null>>;

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: colors.background }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <View style={{ paddingTop: insets.top }}>
        <ScreenHeader title="Create account" back />
      </View>
      <ScrollView contentContainerStyle={[styles.scroll, { paddingBottom: insets.bottom + 24 }]} keyboardShouldPersistTaps="handled">
        <View style={styles.info}>
          <Feather name="info" size={18} color={colors.primary} />
          <AppText variant="label" color={colors.primaryDark} style={{ flex: 1 }}>
            {t('All fields are required. The GIA office checks your details and approves your account.')}
          </AppText>
        </View>
        <PhotoTaker name={form.name} photo={form.photoUri} onPhoto={(uri) => set('photoUri', uri)} error={show('photoUri')} />
        <ProfileForm
          value={form}
          onChange={(k, v) => set(k, v as never)}
          onBlur={(k) => setTouched((x) => ({ ...x, [k]: true }))}
          errors={fieldErrors}
        />
        <TextField
          label="Password"
          value={form.password}
          onChangeText={(v) => set('password', v)}
          onBlur={() => setTouched((x) => ({ ...x, password: true }))}
          error={show('password')}
          secureToggle
          autoCapitalize="none"
          autoComplete="new-password"
          helper="At least 8 characters, with letters and a number"
        />
        <Pressable
          onPress={() => set('consent', !form.consent)}
          accessibilityRole="checkbox"
          accessibilityState={{ checked: form.consent }}
          style={styles.consent}
        >
          <Feather name={form.consent ? 'check-square' : 'square'} size={24} color={show('consent') ? colors.danger : colors.primary} />
          <AppText style={{ flex: 1 }}>
            {t('I agree that GIA members can see my name, photo and company, and that people in my complaints, sub-admins and the admin can see my mobile number, email and address.')}
          </AppText>
        </Pressable>
        <Button title="Read the privacy policy" variant="text" icon="shield" onPress={() => navigation.navigate('Privacy')} />
        {formError ? (
          <AppText variant="label" color={colors.danger}>
            {t(formError)}
          </AppText>
        ) : null}
        <Button title="Create account" onPress={submit} loading={loading} />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  scroll: { paddingHorizontal: layout.screenPadding, gap: 8 },
  info: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: colors.primarySoft, borderRadius: 12, padding: 12 },
  consent: { flexDirection: 'row', gap: 12, alignItems: 'flex-start', paddingVertical: 8 },
});
