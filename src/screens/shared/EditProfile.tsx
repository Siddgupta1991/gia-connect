import Feather from '@expo/vector-icons/Feather';
import { useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AppText } from '../../components/AppText';
import { Button } from '../../components/Button';
import { Screen, ScreenHeader } from '../../components/Layout';
import { PhotoTaker, ProfileForm } from '../../components/ProfileForm';
import { useToast } from '../../components/Toast';
import { repo } from '../../data';
import { DomainError } from '../../domain/errors';
import { validateProfile, type ProfileFields } from '../../domain/validation';
import { t } from '../../i18n';
import type { RootScreenProps } from '../../navigation/types';
import { useAuth, useMe } from '../../state/AuthContext';
import { errorText } from '../../state/DataContext';
import { colors, layout } from '../../theme';

export function EditProfileScreen({ navigation }: RootScreenProps<'EditProfile'>) {
  const me = useMe();
  const { setMe } = useAuth();
  const toast = useToast();
  const insets = useSafeAreaInsets();
  const [form, setForm] = useState<ProfileFields>({
    name: me.name,
    email: me.email,
    mobile: me.mobile,
    industryName: me.pendingIndustryName ?? me.industryName,
    designation: me.designation,
    membershipNo: me.pendingMembershipNo ?? me.membershipNo,
    plotNo: me.plotNo,
    address: me.address,
  });
  const [photo, setPhoto] = useState<string | null>(null);
  const [serverErrors, setServerErrors] = useState<Partial<Record<keyof ProfileFields, string>>>({});
  const [busy, setBusy] = useState(false);

  const staff = me.role !== 'member';
  const errors = { ...validateProfile(form, staff), ...serverErrors };
  const needsApproval = me.status === 'approved';

  const save = async () => {
    if (Object.keys(validateProfile(form, staff)).length > 0) return;
    setBusy(true);
    try {
      const r = await repo.updateProfile(me.id, { ...form, ...(photo ? { photoUri: photo } : {}) });
      setMe(r.user);
      toast(r.waiting ? 'Saved. The company or membership change waits for the admin.' : 'Profile saved');
      navigation.goBack();
    } catch (e) {
      if (e instanceof DomainError && e.field) setServerErrors({ [e.field]: e.message });
      else toast(errorText(e), 'error');
      setBusy(false);
    }
  };

  return (
    <Screen>
      <ScreenHeader title="Edit profile" back />
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
          <PhotoTaker name={form.name} photo={photo ?? me.photoUri} onPhoto={setPhoto} />
          {needsApproval ? (
            <View style={styles.info}>
              <Feather name="info" size={18} color={colors.primary} />
              <AppText variant="label" color={colors.primaryDark} style={{ flex: 1 }}>
                {t('A new company name or membership number is checked by the admin before it shows.')}
              </AppText>
            </View>
          ) : null}
          <ProfileForm
            value={form}
            onChange={(k, v) => {
              setForm((f) => ({ ...f, [k]: v }));
              setServerErrors((s) => ({ ...s, [k]: undefined }));
            }}
            errors={errors}
            notes={
              needsApproval
                ? {
                    industryName: me.pendingIndustryName !== null ? 'Waiting for the admin' : undefined,
                    membershipNo: me.pendingMembershipNo !== null ? 'Waiting for the admin' : undefined,
                  }
                : undefined
            }
          />
        </ScrollView>
        <View style={[styles.footer, { paddingBottom: insets.bottom + 12 }]}>
          <Button title="Save" onPress={save} loading={busy} />
        </View>
      </KeyboardAvoidingView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  scroll: { padding: layout.screenPadding, gap: 12, paddingBottom: 24 },
  info: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: colors.primarySoft, borderRadius: 12, padding: 12 },
  footer: { paddingHorizontal: layout.screenPadding, paddingTop: 12, borderTopWidth: 1, borderTopColor: colors.border, backgroundColor: colors.surface },
});
