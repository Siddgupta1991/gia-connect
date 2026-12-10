import { useMemo, useState } from 'react';
import { FlatList, View } from 'react-native';
import { AppText } from '../../components/AppText';
import { RoleTag } from '../../components/Badges';
import { ChipRow } from '../../components/Chip';
import { IconButton, Screen, ScreenHeader } from '../../components/Layout';
import type { PublicUser } from '../../domain/types';
import { t } from '../../i18n';
import { useRootNav } from '../../navigation/types';
import { useData } from '../../state/DataContext';
import { colors, layout } from '../../theme';
import { matchesPerson, PersonRow, SearchBox } from '../shared/Directory';
import { STATUS_TEXT } from '../shared/Person';

type Tab = 'requests' | 'active' | 'blocked';

/** People waiting for the admin's decision: new sign-ups and company or membership changes. */
export function needsDecision(u: PublicUser): boolean {
  return u.status === 'pending' || (u.status === 'approved' && (u.pendingIndustryName !== null || u.pendingMembershipNo !== null));
}

/** Admin: approve sign-ups and manage every account. */
export function PeopleScreen() {
  const { users } = useData();
  const nav = useRootNav();
  const requests = users.filter(needsDecision);
  const [tab, setTab] = useState<Tab>(requests.length > 0 ? 'requests' : 'active');
  const [q, setQ] = useState('');

  const shown = useMemo(() => {
    const list =
      tab === 'requests'
        ? users.filter(needsDecision)
        : tab === 'active'
          ? users.filter((u) => u.status === 'approved')
          : users.filter((u) => u.status === 'suspended' || u.status === 'rejected');
    return list.filter((u) => matchesPerson(u, q));
  }, [users, tab, q]);

  return (
    <Screen>
      <ScreenHeader title="People" subtitle={t('{n} members', { n: users.filter((u) => u.status === 'approved').length })}
        back
        right={<IconButton icon="user-plus" label={t('Create sub-admin')} onPress={() => nav.navigate('CreateStaff')} />}
      />
      <View style={{ paddingBottom: 8 }}>
        <ChipRow<Tab>
          options={[
            { value: 'requests', label: t('Requests ({n})', { n: requests.length }) },
            { value: 'active', label: 'Members' },
            { value: 'blocked', label: 'Suspended or not approved' },
          ]}
          value={tab}
          onChange={setTab}
        />
      </View>
      <SearchBox value={q} onChange={setQ} placeholder="Search name, company or plot" />
      <FlatList
        data={shown}
        keyExtractor={(u) => u.id}
        contentContainerStyle={{ paddingHorizontal: layout.screenPadding, paddingBottom: 24 }}
        keyboardShouldPersistTaps="handled"
        ListEmptyComponent={
          <AppText color={colors.textSecondary} center style={{ marginTop: 32 }}>
            {t(tab === 'requests' ? 'No requests waiting' : 'Nobody here')}
          </AppText>
        }
        renderItem={({ item }) => (
          <PersonRow
            person={item}
            sub={
              item.status === 'pending'
                ? `${t('New')} · ${t('Membership no. {n}', { n: item.membershipNo })}`
                : needsDecision(item)
                  ? t('Asked to change company or membership')
                  : item.status !== 'approved'
                    ? t(STATUS_TEXT[item.status])
                    : undefined
            }
            right={item.role !== 'member' ? <RoleTag role={item.role} /> : null}
          />
        )}
      />
    </Screen>
  );
}
