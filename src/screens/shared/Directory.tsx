import Feather from '@expo/vector-icons/Feather';
import { useMemo, useState, type ReactNode } from 'react';
import { FlatList, Linking, Pressable, StyleSheet, TextInput, View } from 'react-native';
import { AppText } from '../../components/AppText';
import { Avatar } from '../../components/Avatar';
import { RoleTag } from '../../components/Badges';
import { Screen, ScreenHeader } from '../../components/Layout';
import { DESIGNATION_LABEL } from '../../components/ProfileForm';
import { useToast } from '../../components/Toast';
import type { PublicUser } from '../../domain/types';
import { displayName } from '../../domain/labels';
import { t } from '../../i18n';
import { useRootNav } from '../../navigation/types';
import { useMe } from '../../state/AuthContext';
import { useData } from '../../state/DataContext';
import { colors, fonts, layout, MAX_FONT_SCALE } from '../../theme';

/** Opens the phone's own dialer with the number filled in. The app never places the call itself. */
export function useCall() {
  const toast = useToast();
  return (mobile: string) => {
    if (!mobile) return;
    Linking.openURL(`tel:${mobile.startsWith('+') ? mobile : `+91${mobile}`}`).catch(() => toast('Could not open the phone dialer', 'error'));
  };
}

export function CallButton({ person }: { person: PublicUser }) {
  const call = useCall();
  if (!person.mobile) return null;
  return (
    <Pressable
      onPress={() => call(person.mobile)}
      accessibilityRole="button"
      accessibilityLabel={t('Call {name}', { name: person.name })}
      hitSlop={4}
      style={({ pressed }) => [styles.call, pressed && { backgroundColor: '#BBF7D0' }]}
    >
      <Feather name="phone" size={20} color={colors.success} />
    </Pressable>
  );
}

export function matchesPerson(u: PublicUser, q: string): boolean {
  const s = q.trim().toLowerCase();
  if (!s) return true;
  return `${u.name} ${u.industryName} ${u.plotNo} ${u.designation} ${u.membershipNo} ${u.mobile}`.toLowerCase().includes(s);
}

export function PersonRow({ person, right, sub }: { person: PublicUser; right?: ReactNode; sub?: string }) {
  const nav = useRootNav();
  return (
    <Pressable
      onPress={() => nav.navigate('Person', { id: person.id })}
      accessibilityRole="button"
      accessibilityLabel={`${person.name}, ${person.industryName}`}
      style={({ pressed }) => [styles.row, pressed && { backgroundColor: '#F5F5F4' }]}
    >
      <Avatar name={person.name} photo={person.photoUri} size={48} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <AppText variant="bodyStrong" numberOfLines={1}>
          {displayName(person)}
        </AppText>
        <AppText variant="caption" color={colors.textSecondary} numberOfLines={1}>
          {sub ?? `${t(DESIGNATION_LABEL[person.designation])} · ${t('Plot {p}', { p: person.plotNo })}`}
        </AppText>
      </View>
      {right}
    </Pressable>
  );
}

export function SearchBox({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder: string }) {
  return (
    <View style={styles.search}>
      <Feather name="search" size={20} color={colors.textSecondary} />
      <TextInput
        value={value}
        onChangeText={onChange}
        placeholder={t(placeholder)}
        placeholderTextColor={colors.textHint}
        accessibilityLabel={t(placeholder)}
        maxFontSizeMultiplier={MAX_FONT_SCALE}
        style={styles.input}
        autoCorrect={false}
      />
      {value ? (
        <Pressable onPress={() => onChange('')} accessibilityRole="button" accessibilityLabel={t('Clear search')} hitSlop={8}>
          <Feather name="x" size={20} color={colors.textSecondary} />
        </Pressable>
      ) : null}
    </View>
  );
}

/** Every approved member, searchable, with a call button where the number may be seen. */
export function DirectoryScreen({ tab }: { tab?: boolean }) {
  const me = useMe();
  const { users } = useData();
  const [q, setQ] = useState('');
  const people = useMemo(
    () => users.filter((u) => u.status === 'approved' && u.id !== me.id && matchesPerson(u, q)),
    [users, me.id, q],
  );
  return (
    <Screen>
      <ScreenHeader title="Member directory" subtitle={t('{n} members', { n: people.length })} back={!tab} />
      <SearchBox value={q} onChange={setQ} placeholder="Search name, company or plot" />
      <FlatList
        data={people}
        keyExtractor={(u) => u.id}
        contentContainerStyle={{ paddingHorizontal: layout.screenPadding, paddingBottom: 24 }}
        keyboardShouldPersistTaps="handled"
        ListEmptyComponent={
          <AppText color={colors.textSecondary} center style={{ marginTop: 32 }}>
            {t(q ? 'Nobody matches this search' : 'No members yet')}
          </AppText>
        }
        renderItem={({ item }) => (
          <PersonRow
            person={item}
            right={
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                {item.role !== 'member' ? <RoleTag role={item.role} /> : null}
                <CallButton person={item} />
              </View>
            }
          />
        )}
      />
    </Screen>
  );
}

export function DirectoryTab() {
  return <DirectoryScreen tab />;
}

const styles = StyleSheet.create({
  search: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginHorizontal: layout.screenPadding,
    marginBottom: 8,
    paddingHorizontal: 14,
    minHeight: 48,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  input: { flex: 1, fontFamily: fonts.regular, fontSize: 16, color: colors.textPrimary, minHeight: 48 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10, paddingHorizontal: 4, borderRadius: 12 },
  call: { width: 48, height: 48, borderRadius: 24, backgroundColor: colors.successSoft, alignItems: 'center', justifyContent: 'center' },
});
