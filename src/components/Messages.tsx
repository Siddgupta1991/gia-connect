import { StyleSheet, View } from 'react-native';
import { colors } from '../theme';
import { formatTime } from '../utils/time';
import type { Attachment } from '../domain/types';
import { AppText } from './AppText';
import { MediaGallery } from './Attachments';

export function MessageBubble({ text, mine, senderName, createdAt, attachments }: {
  text: string;
  attachments?: Attachment[];
  mine: boolean;
  senderName: string;
  createdAt: string;
}) {
  return (
    <View style={[styles.row, mine ? styles.right : styles.left]}>
      <View style={[styles.bubble, mine ? styles.mine : styles.theirs]}>
        {!mine ? (
          <AppText variant="label" color={colors.primaryDark}>
            {senderName}
          </AppText>
        ) : null}
        {attachments && attachments.length > 0 ? (
          <View style={{ marginVertical: 4 }}>
            <MediaGallery items={attachments} size={attachments.length === 1 ? 200 : 96} />
          </View>
        ) : null}
        {text ? <AppText color={mine ? colors.onPrimary : colors.textPrimary}>{text}</AppText> : null}
        <AppText variant="caption" color={mine ? '#E0E7FF' : colors.textHint} style={{ alignSelf: 'flex-end' }}>
          {mine ? 'You · ' : ''}
          {formatTime(createdAt)}
        </AppText>
      </View>
    </View>
  );
}

export function SystemMessage({ text }: { text: string }) {
  return (
    <View style={styles.system}>
      <AppText variant="caption" color={colors.textSecondary} center>
        {text}
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', paddingHorizontal: 16, marginVertical: 4 },
  left: { justifyContent: 'flex-start' },
  right: { justifyContent: 'flex-end' },
  bubble: { maxWidth: '82%', paddingHorizontal: 14, paddingVertical: 10, borderRadius: 16, gap: 2 },
  mine: { backgroundColor: colors.primary, borderBottomRightRadius: 4 },
  theirs: { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, borderBottomLeftRadius: 4 },
  system: {
    alignSelf: 'center',
    backgroundColor: '#F0EFEC',
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 6,
    marginVertical: 6,
    marginHorizontal: 24,
  },
});
