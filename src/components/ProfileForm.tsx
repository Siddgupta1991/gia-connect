import Feather from '@expo/vector-icons/Feather';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import type { Designation } from '../domain/types';
import { DESIGNATIONS, type ProfileFields } from '../domain/validation';
import { t } from '../i18n';
import { PickError, takeSelfie } from '../media/pickMedia';
import { colors } from '../theme';
import { AppText } from './AppText';
import { Avatar } from './Avatar';
import { ChipRow } from './Chip';
import { TextField } from './TextField';
import { useToast } from './Toast';

export const DESIGNATION_LABEL: Record<Designation, string> = { owner: 'Owner', manager: 'Manager', staff: 'Staff' };

type Errors = Partial<Record<keyof ProfileFields, string | null>>;

/** Name, contact and company fields. Used by sign-up and Edit profile. */
export function ProfileForm({
  value,
  onChange,
  errors,
  onBlur,
  notes,
}: {
  value: ProfileFields;
  onChange: (k: keyof ProfileFields, v: string) => void;
  errors: Errors;
  onBlur?: (k: keyof ProfileFields) => void;
  /** Extra text under a field, e.g. "Needs the admin's approval". */
  notes?: Partial<Record<keyof ProfileFields, string>>;
}) {
  const field = (k: keyof ProfileFields) => ({
    value: value[k],
    onChangeText: (v: string) => onChange(k, v),
    onBlur: () => onBlur?.(k),
    error: errors[k] ?? null,
    helper: notes?.[k],
  });
  return (
    <View style={{ gap: 8 }}>
      <TextField label="Full name" {...field('name')} autoComplete="name" autoCapitalize="words" />
      <TextField
        label="Mobile number"
        {...field('mobile')}
        onChangeText={(v) => onChange('mobile', v.replace(/[^\d+ ]/g, '').slice(0, 15))}
        keyboardType="phone-pad"
        autoComplete="tel"
        helper={notes?.mobile ?? 'Members can call you from the app'}
      />
      <TextField label="Email" {...field('email')} keyboardType="email-address" autoCapitalize="none" autoCorrect={false} autoComplete="email" />
      <TextField label="Company name" {...field('industryName')} autoCapitalize="words" />
      <View style={{ gap: 6 }}>
        <AppText variant="label" color={colors.textSecondary}>
          {t('Designation')}
        </AppText>
        <ChipRow
          scroll={false}
          options={DESIGNATIONS.map((d) => ({ value: d, label: DESIGNATION_LABEL[d] }))}
          value={value.designation}
          onChange={(d) => onChange('designation', d)}
        />
        {errors.designation ? (
          <AppText variant="caption" color={colors.danger}>
            {t(errors.designation)}
          </AppText>
        ) : null}
      </View>
      <TextField label="GIA membership number" {...field('membershipNo')} autoCapitalize="characters" autoCorrect={false} />
      <TextField label="Plot number" {...field('plotNo')} autoCapitalize="characters" />
      <TextField label="Full address" {...field('address')} multiline autoCapitalize="sentences" />
    </View>
  );
}

/** Profile photo: taken with the front camera only. */
export function PhotoTaker({ name, photo, onPhoto, error }: { name: string; photo: string | null; onPhoto: (uri: string) => void; error?: string | null }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const take = async () => {
    setBusy(true);
    try {
      const d = await takeSelfie();
      if (d) onPhoto(d.uri);
    } catch (e) {
      toast(e instanceof PickError ? e.message : 'Could not open the camera', 'error');
    } finally {
      setBusy(false);
    }
  };
  return (
    <View style={styles.photoWrap}>
      <Pressable onPress={take} disabled={busy} accessibilityRole="button" accessibilityLabel={t(photo ? 'Take the photo again' : 'Take your photo')}>
        <Avatar name={name || '?'} photo={photo} size={112} />
        <View style={styles.camera}>
          <Feather name="camera" size={18} color={colors.onPrimary} />
        </View>
      </Pressable>
      <AppText variant="label" color={error ? colors.danger : colors.textSecondary} center>
        {t(error ?? (photo ? 'Tap to take it again' : 'Tap to take your photo with the front camera'))}
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  photoWrap: { alignItems: 'center', gap: 8, paddingVertical: 8 },
  camera: {
    position: 'absolute',
    right: 0,
    bottom: 0,
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: colors.surface,
  },
});
