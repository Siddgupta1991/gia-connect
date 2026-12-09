import Feather from '@expo/vector-icons/Feather';
import { useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { AppText } from '../../components/AppText';
import { Button } from '../../components/Button';
import { Card } from '../../components/Card';
import { Screen, ScreenHeader } from '../../components/Layout';
import { TextField } from '../../components/TextField';
import { useToast } from '../../components/Toast';
import { repo } from '../../data';
import { t } from '../../i18n';
import { unregisterPush } from '../../push/push';
import { useAuth, useMe } from '../../state/AuthContext';
import { errorText } from '../../state/DataContext';
import { colors, layout } from '../../theme';

const GONE = [
  'Your mobile number, email, address and membership number',
  'Your photo',
  'Your sign-in: you cannot log in again with this email',
];

export function DeleteAccountScreen() {
  const me = useMe();
  const { signOut } = useAuth();
  const toast = useToast();
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const remove = async () => {
    setBusy(true);
    setError(null);
    try {
      await unregisterPush();
      await repo.deleteAccount(me.id, password);
      toast('Your account was deleted');
      await signOut();
    } catch (e) {
      const msg = errorText(e);
      if (/password/i.test(msg)) setError(msg);
      else toast(msg, 'error');
      setBusy(false);
    }
  };

  return (
    <Screen edges={['top', 'bottom']}>
      <ScreenHeader title="Delete my account" back />
      <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
        <Card style={{ gap: 10 }}>
          <AppText variant="bodyStrong">{t('This is deleted for good:')}</AppText>
          {GONE.map((g) => (
            <View key={g} style={styles.item}>
              <Feather name="trash-2" size={18} color={colors.danger} />
              <AppText style={{ flex: 1 }}>{t(g)}</AppText>
            </View>
          ))}
          <AppText color={colors.textSecondary}>
            {t('Complaints you raised stay in the association’s records under "Deleted member", so the GIA can finish the work.')}
          </AppText>
        </Card>
        {me.role === 'admin' ? (
          <AppText color={colors.amber}>{t('You are an admin. Hand over admin to someone first.')}</AppText>
        ) : null}
        <TextField label="Your password" value={password} onChangeText={setPassword} secureToggle autoCapitalize="none" error={error} />
        <Button title="Delete my account" variant="danger" icon="trash-2" onPress={remove} loading={busy} disabled={!password} />
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  scroll: { padding: layout.screenPadding, gap: 16 },
  item: { flexDirection: 'row', gap: 10, alignItems: 'center' },
});
