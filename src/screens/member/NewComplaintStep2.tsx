import Feather from '@expo/vector-icons/Feather';
import { useEffect, useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AppText } from '../../components/AppText';
import { AttachSheet, DraftStrip } from '../../components/Attachments';
import { Button } from '../../components/Button';
import { Chip } from '../../components/Chip';
import { CategoryIcon } from '../../components/ComplaintCard';
import { Screen, ScreenHeader } from '../../components/Layout';
import { StepProgress } from '../../components/StepProgress';
import { TextField } from '../../components/TextField';
import { useToast } from '../../components/Toast';
import { repo } from '../../data';
import { getCategory } from '../../domain/categories';
import { complaintNo } from '../../domain/labels';
import type { AttachmentDraft, GeoPoint } from '../../domain/types';
import { LIMITS, validateDescription, validateLocation } from '../../domain/validation';
import { getCurrentPoint, LocationError } from '../../media/currentLocation';
import type { RootScreenProps } from '../../navigation/types';
import { useMe } from '../../state/AuthContext';
import { errorText } from '../../state/DataContext';
import { colors, layout } from '../../theme';
import { accuracyText, openInMaps } from '../../utils/maps';
import { t } from '../../i18n';
import { ResolveNotice } from '../../components/ResolveNotice';
import { appendText, DictateButton } from '../../components/Voice';

export function NewComplaintStep2Screen({ navigation, route }: RootScreenProps<'NewComplaintStep2'>) {
  const { category, subCategory } = route.params;
  const me = useMe();
  const toast = useToast();
  const insets = useSafeAreaInsets();
  const [location, setLocation] = useState('');
  const [description, setDescription] = useState('');
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [touched, setTouched] = useState({ location: false, description: false });
  const [loading, setLoading] = useState(false);
  const [media, setMedia] = useState<AttachmentDraft[]>([]);
  const [attachOpen, setAttachOpen] = useState(false);
  const remaining = LIMITS.attachmentsMax - media.length;
  const [geo, setGeo] = useState<GeoPoint | null>(null);
  const [locating, setLocating] = useState(false);

  const pinLocation = async () => {
    if (locating) return;
    setLocating(true);
    try {
      setGeo(await getCurrentPoint());
    } catch (e) {
      toast(e instanceof LocationError ? e.message : 'Could not find your location. Try again.', 'error');
    } finally {
      setLocating(false);
    }
  };

  useEffect(() => {
    repo.locationSuggestions().then(setSuggestions);
  }, []);

  const locErr = validateLocation(location);
  const descErr = validateDescription(description);
  const ready = !locErr && !descErr;

  const submit = async () => {
    setTouched({ location: true, description: true });
    if (!ready || loading) return;
    setLoading(true);
    const draft = { category, subCategory, location, description, attachments: media, geo };
    try {
      const similar = await repo.findSimilar(me.id, category, location);
      if (similar.length > 0) {
        setLoading(false);
        navigation.navigate('SimilarReports', { draft });
        return;
      }
      const c = await repo.createComplaint(me.id, draft);
      toast(t('Complaint {n} raised', { n: complaintNo(c.number) }));
      navigation.reset({ index: 1, routes: [{ name: 'Main' }, { name: 'ComplaintThread', params: { id: c.id } }] });
    } catch (e) {
      toast(errorText(e), 'error');
      setLoading(false);
    }
  };

  return (
    <Screen>
      <ScreenHeader title="New complaint" back />
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
        <ResolveNotice />
          <StepProgress step={2} of={2} />
          <View style={styles.picked}>
            <CategoryIcon category={category} size={40} />
            <View style={{ flex: 1 }}>
              <AppText variant="label" color={colors.textSecondary}>
                {t(getCategory(category).name)}
              </AppText>
              <AppText variant="bodyStrong">{t(subCategory)}</AppText>
            </View>
            <Button title="Change" variant="text" compact onPress={() => navigation.goBack()} />
          </View>

          <TextField
            label="Where is the problem?"
            helper="Example, Gate 2 near the water tank"
            value={location}
            onChangeText={setLocation}
            onBlur={() => setTouched((t) => ({ ...t, location: true }))}
            error={touched.location ? locErr : null}
            maxLength={LIMITS.locationMax}
          />
          {suggestions.length > 0 ? (
            <View style={styles.chips}>
              {suggestions.map((s) => (
                <Chip key={s} label={s} icon="map-pin" selected={location.trim().toLowerCase() === s.toLowerCase()} onPress={() => setLocation(s)} />
              ))}
            </View>
          ) : null}
          {geo ? (
            <View style={styles.geoBox}>
              <Feather name="crosshair" size={18} color={colors.primary} />
              <View style={{ flex: 1 }}>
                <AppText variant="bodyStrong">{t('GPS location added')}</AppText>
                <AppText variant="caption" color={colors.textSecondary}>
                  {[accuracyText(geo), 'shared with the people handling this complaint'].filter(Boolean).join(', ')}
                </AppText>
              </View>
              <Button title="View" variant="text" compact onPress={() => openInMaps(geo).catch(() => undefined)} />
              <Pressable
                onPress={() => setGeo(null)}
                accessibilityRole="button"
                accessibilityLabel={t('Remove GPS location')}
                hitSlop={10}
                style={styles.geoRemove}
              >
                <Feather name="x" size={18} color={colors.textSecondary} />
              </Pressable>
            </View>
          ) : (
            <View style={{ gap: 4 }}>
              <Button
                title={locating ? 'Finding your location…' : 'Use my current location'}
                icon="crosshair"
                variant="secondary"
                compact
                loading={locating}
                style={{ alignSelf: 'flex-start' }}
                onPress={pinLocation}
              />
              <AppText variant="caption" color={colors.textSecondary}>
                {t('Optional. Tap it when you are at the spot so the team can find it on the map.')}
              </AppText>
            </View>
          )}

          <TextField
            label="Describe the problem"
            value={description}
            onChangeText={setDescription}
            onBlur={() => setTouched((t) => ({ ...t, description: true }))}
            error={touched.description ? descErr : null}
            multiline
            counter={{ value: description.trim().length, max: LIMITS.descriptionMax }}
            maxLength={LIMITS.descriptionMax + 20}
            placeholder={t('What did you see? Since when?')}
          />
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: -8 }}>
            <DictateButton onText={(s) => setDescription((d) => appendText(d, s).slice(0, LIMITS.descriptionMax))} />
            <AppText variant="caption" color={colors.textSecondary} style={{ flex: 1 }}>
              {t('Tap the mic and speak, in Hindi or English. You can also add a voice note below.')}
            </AppText>
          </View>
          <View style={{ gap: 4 }}>
            <AppText variant="label">Photos, videos or voice note (optional)</AppText>
            <AppText variant="caption" color={colors.textSecondary}>
              Up to {LIMITS.attachmentsMax}. Videos up to {LIMITS.videoMaxSeconds} seconds.
            </AppText>
            <DraftStrip items={media} onRemove={(i) => setMedia((m) => m.filter((_, j) => j !== i))} />
            {remaining > 0 ? (
              <Button
                title={media.length === 0 ? 'Add photo, video or voice note' : 'Add more'}
                icon="camera"
                variant="secondary"
                compact
                style={{ alignSelf: 'flex-start', marginTop: 8 }}
                onPress={() => setAttachOpen(true)}
              />
            ) : null}
          </View>

          <View style={styles.note}>
            <Feather name="lock" size={16} color={colors.textSecondary} />
            <AppText variant="caption" color={colors.textSecondary} style={{ flex: 1 }}>
              {t('Only you, the admin and people added to this complaint can see it.')}
            </AppText>
          </View>
        </ScrollView>
        <View style={[styles.footer, { paddingBottom: insets.bottom + 12 }]}>
          <Button title="Submit complaint" onPress={submit} disabled={!ready} loading={loading} />
        </View>
      </KeyboardAvoidingView>
      <AttachSheet
        visible={attachOpen}
        onClose={() => setAttachOpen(false)}
        remaining={remaining}
        onPicked={(d) => setMedia((m) => [...m, ...d].slice(0, LIMITS.attachmentsMax))}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  scroll: { paddingHorizontal: layout.screenPadding, paddingBottom: 24, gap: 12 },
  picked: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 12,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: -4, marginBottom: 4 },
  note: { flexDirection: 'row', gap: 8, alignItems: 'center' },
  geoBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 8,
    paddingLeft: 12,
    paddingRight: 8,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  geoRemove: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  footer: {
    paddingHorizontal: layout.screenPadding,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    backgroundColor: colors.surface,
  },
});
