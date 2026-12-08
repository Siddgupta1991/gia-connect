import { useMemo, useState } from 'react';
import { FlatList, Pressable, StyleSheet, TextInput, View } from 'react-native';
import Feather from '@expo/vector-icons/Feather';
import { AppText } from '../../components/AppText';
import { Avatar } from '../../components/Avatar';
import { RoleTag } from '../../components/Badges';
import { Screen, ScreenHeader } from '../../components/Layout';
import { BottomSheet } from '../../components/Overlays';
import { useToast } from '../../components/Toast';
import { repo } from '../../data';
import type { PublicUser } from '../../domain/types';
import { useMe } from '../../state/AuthContext';
import { errorText, useData } from '../../state/DataContext';
import { colors, fonts, layout, MAX_FONT_SCALE } from '../../theme';

/** Admin: everyone registered, with the option to make a member a moderator or back. */
export function PeopleScreen() {
  const me = useMe();
  const toast = useToast();
  const { users } = useData();
  const [q, setQ] = useState('');
  const [picked, setPicked] = useState<PublicUser | null>(null);
  const [busy, setBusy] = useState(false);

  const shown = useMemo(() => {
    const t = q.trim().toLowerCase();
    return t ? users.filter((u) => `${u.name} ${u.industryName} ${u.username} ${u.plotNo}`.toLowerCase().includes(t)) : users;
  }, [users, q]);

  const setRole = async (role: 'member' | 'moderator') => {
    if (!picked) return;
    setBusy(true);
    try {
      await repo.setRole(me.id, picked.id, role);
      toast(`${picked.name} is now a ${role}`);
      setPicked(null);
    } catch (e) {
      toast(errorText(e), 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen>
      <ScreenHeader title="People" subtitle={`${users.length} registered`} back />
      <View style={styles.search}>
        <Feather name="search" size={20} color={colors.textSecondary} />
        <TextInput
          value={q}
          onChangeText={setQ}
          placeholder="Search name, industry or plot"
          placeholderTextColor={colors.textHint}
          accessibilityLabel="Search people"
          maxFontSizeMultiplier={MAX_FONT_SCALE}
          style={styles.input}
        />
      </View>
      <FlatList
        data={shown}
        keyExtractor={(u) => u.id}
        contentContainerStyle={{ paddingHorizontal: layout.screenPadding, paddingBottom: 24 }}
        renderItem={({ item }) => {
          const editable = item.role !== 'admin' && item.id !== me.id;
          return (
            <Pressable
              onPress={() => editable && setPicked(item)}
              disabled={!editable}
              accessibilityRole={editable ? 'button' : undefined}
              accessibilityLabel={`${item.name}, ${item.role}`}
              accessibilityHint={editable ? 'Change role' : undefined}
              style={({ pressed }) => [styles.row, pressed && { backgroundColor: '#F5F5F4' }]}
            >
              <Avatar name={item.name} size={40} />
              <View style={{ flex: 1, minWidth: 0 }}>
                <AppText variant="bodyStrong" numberOfLines={1}>
                  {item.name}
                </AppText>
                <AppText variant="caption" color={colors.textSecondary} numberOfLines={1}>
                  {item.industryName} · Plot {item.plotNo} · {item.mobile}
                </AppText>
              </View>
              <RoleTag role={item.role} />
            </Pressable>
          );
        }}
      />
      <BottomSheet visible={!!picked} onClose={() => setPicked(null)} title={picked ? `Role for ${picked.name}` : ''}>
        {(['member', 'moderator'] as const).map((r) => (
          <Pressable
            key={r}
            onPress={() => setRole(r)}
            disabled={busy || picked?.role === r}
            accessibilityRole="button"
            accessibilityState={{ selected: picked?.role === r }}
            style={({ pressed }) => [styles.option, pressed && { backgroundColor: '#F5F5F4' }]}
          >
            <Feather name={picked?.role === r ? 'check-circle' : 'circle'} size={22} color={colors.primary} />
            <View style={{ flex: 1 }}>
              <AppText variant="bodyStrong">{r === 'member' ? 'Member' : 'Moderator'}</AppText>
              <AppText variant="caption" color={colors.textSecondary}>
                {r === 'member' ? 'Raises complaints and sees only their own.' : 'Works on complaints they are added to and updates status.'}
              </AppText>
            </View>
          </Pressable>
        ))}
      </BottomSheet>
    </Screen>
  );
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
  option: { flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 64, paddingHorizontal: 8, borderRadius: 12 },
});
