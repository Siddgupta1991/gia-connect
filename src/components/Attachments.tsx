import Feather from '@expo/vector-icons/Feather';
import { useVideoPlayer, VideoView } from 'expo-video';
import { useState } from 'react';
import { Image, Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { Attachment, AttachmentDraft } from '../domain/types';
import { LIMITS } from '../domain/validation';
import { pickMedia, PickError, type PickSource } from '../media/pickMedia';
import { colors } from '../theme';
import { AppText } from './AppText';
import { BottomSheet } from './Overlays';
import { useToast } from './Toast';
import { t } from '../i18n';
import { VoicePlayer, VoiceRecorderSheet } from './Voice';

type Media = Attachment | AttachmentDraft;

export function formatDuration(ms: number | null): string {
  const total = Math.max(0, Math.round((ms ?? 0) / 1000));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

const SOURCES: { key: PickSource | 'voice'; label: string; icon: 'camera' | 'video' | 'image' | 'mic' }[] = [
  { key: 'photo', label: 'Take photo', icon: 'camera' },
  { key: 'video', label: `Record video (up to ${LIMITS.videoMaxSeconds} sec)`, icon: 'video' },
  { key: 'library', label: 'Choose from gallery', icon: 'image' },
  { key: 'voice', label: 'Record voice note (up to 3 min)', icon: 'mic' },
];

/** Bottom sheet with the three ways to add media. Calls onPicked with what the person chose. */
export function AttachSheet({
  visible,
  onClose,
  remaining,
  onPicked,
}: {
  visible: boolean;
  onClose: () => void;
  remaining: number;
  onPicked: (drafts: AttachmentDraft[]) => void;
}) {
  const toast = useToast();
  const [recording, setRecording] = useState(false);

  const choose = (source: PickSource | 'voice') => {
    onClose();
    if (source === 'voice') {
      setTimeout(() => setRecording(true), 350);
      return;
    }
    // Let the sheet finish closing first. iOS cannot open the camera while a modal is dismissing.
    setTimeout(async () => {
      try {
        const { drafts, tooLong } = await pickMedia(source, remaining);
        if (tooLong > 0) toast(t('Videos must be {s} seconds or shorter', { s: LIMITS.videoMaxSeconds }), 'error');
        if (drafts.length > 0) onPicked(drafts);
      } catch (e) {
        toast(e instanceof PickError ? e.message : 'Something went wrong', 'error');
      }
    }, 350);
  };

  return (
    <>
    <VoiceRecorderSheet visible={recording} onClose={() => setRecording(false)} onRecorded={(d) => onPicked([d])} />
    <BottomSheet visible={visible} onClose={onClose} title="Add photo, video or voice note">
      {SOURCES.map((s) => (
        <Pressable
          key={s.key}
          onPress={() => choose(s.key)}
          accessibilityRole="button"
          accessibilityLabel={s.label}
          style={({ pressed }) => [styles.sourceRow, pressed && { backgroundColor: '#F5F5F4' }]}
        >
          <View style={styles.sourceIcon}>
            <Feather name={s.icon} size={22} color={colors.primary} />
          </View>
          <AppText variant="bodyStrong" style={{ flex: 1 }}>
            {t(s.label)}
          </AppText>
        </Pressable>
      ))}
      <AppText variant="caption" color={colors.textSecondary}>
        You can add {remaining} more. Up to {LIMITS.attachmentsMax} in total.
      </AppText>
    </BottomSheet>
    </>
  );
}

/** One square thumbnail. Videos show a play mark and their length. */
export function MediaTile({
  item,
  size,
  onPress,
  onRemove,
}: {
  item: Media;
  size: number;
  onPress?: () => void;
  onRemove?: () => void;
}) {
  const video = item.kind === 'video';
  const label = video ? `Video, ${formatDuration(item.durationMs)}` : 'Photo';
  return (
    <View style={{ width: size, height: size }}>
      <Pressable
        onPress={onPress}
        disabled={!onPress}
        accessibilityRole={onPress ? 'button' : 'image'}
        accessibilityLabel={onPress ? `Open ${label.toLowerCase()}` : label}
        style={[styles.tile, { width: size, height: size }]}
      >
        {video ? (
          <View style={styles.videoTile}>
            <View style={styles.play}>
              <Feather name="play" size={size > 80 ? 22 : 16} color={colors.onPrimary} />
            </View>
            <AppText variant="caption" color={colors.onPrimary} style={styles.duration}>
              {formatDuration(item.durationMs)}
            </AppText>
          </View>
        ) : (
          <Image source={{ uri: item.uri }} style={StyleSheet.absoluteFill} resizeMode="cover" />
        )}
      </Pressable>
      {onRemove ? (
        <Pressable
          onPress={onRemove}
          accessibilityRole="button"
          accessibilityLabel={`Remove ${label.toLowerCase()}`}
          hitSlop={10}
          style={styles.remove}
        >
          <Feather name="x" size={14} color={colors.onPrimary} />
        </Pressable>
      ) : null}
    </View>
  );
}

/** Items being prepared, each with a remove button. */
export function DraftStrip({ items, onRemove, size = 72 }: { items: AttachmentDraft[]; onRemove: (index: number) => void; size?: number }) {
  if (items.length === 0) return null;
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.strip} keyboardShouldPersistTaps="handled">
      {items.map((d, i) =>
        d.kind === 'audio' ? (
          <View key={`${d.uri}-${i}`} style={{ height: size, justifyContent: 'center' }}>
            <VoicePlayer uri={d.uri} durationMs={d.durationMs} width={200} onRemove={() => onRemove(i)} />
          </View>
        ) : (
          <MediaTile key={`${d.uri}-${i}`} item={d} size={size} onRemove={() => onRemove(i)} />
        ),
      )}
    </ScrollView>
  );
}

/** Saved items. Tapping one opens it full screen. */
export function MediaGallery({ items, size = 96 }: { items: Media[] | undefined; size?: number }) {
  const [open, setOpen] = useState<Media | null>(null);
  if (!items || items.length === 0) return null;
  const visual = items.filter((a) => a.kind !== 'audio');
  const voices = items.filter((a) => a.kind === 'audio');
  return (
    <>
      {visual.length > 0 ? (
        <View style={styles.gallery}>
          {visual.map((a, i) => (
            <MediaTile key={'id' in a ? a.id : `${a.uri}-${i}`} item={a} size={size} onPress={() => setOpen(a)} />
          ))}
        </View>
      ) : null}
      {voices.map((a, i) => (
        <VoicePlayer key={'id' in a ? a.id : `${a.uri}-${i}`} uri={a.uri} durationMs={a.durationMs} />
      ))}
      {open ? <MediaViewer item={open} onClose={() => setOpen(null)} /> : null}
    </>
  );
}

export function MediaViewer({ item, onClose }: { item: Media; onClose: () => void }) {
  const insets = useSafeAreaInsets();
  return (
    <Modal visible animationType="fade" onRequestClose={onClose} statusBarTranslucent navigationBarTranslucent>
      <View style={styles.viewer}>
        {item.kind === 'video' ? (
          <VideoPlayerView uri={item.uri} />
        ) : (
          <Image source={{ uri: item.uri }} style={styles.full} resizeMode="contain" accessibilityLabel={t('Photo')} />
        )}
        <Pressable
          onPress={onClose}
          accessibilityRole="button"
          accessibilityLabel={t('Close')}
          style={[styles.close, { top: insets.top + 8 }]}
        >
          <Feather name="x" size={24} color={colors.onPrimary} />
        </Pressable>
      </View>
    </Modal>
  );
}

function VideoPlayerView({ uri }: { uri: string }) {
  const player = useVideoPlayer(uri, (p) => {
    p.play();
  });
  return <VideoView player={player} style={styles.full} nativeControls contentFit="contain" accessibilityLabel={t('Video')} />;
}

const styles = StyleSheet.create({
  sourceRow: { flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 56, paddingHorizontal: 8, borderRadius: 12 },
  sourceIcon: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tile: { borderRadius: 12, overflow: 'hidden', backgroundColor: '#E7E5E4' },
  videoTile: { flex: 1, backgroundColor: '#292524', alignItems: 'center', justifyContent: 'center' },
  play: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: 'rgba(255,255,255,0.25)',
    alignItems: 'center',
    justifyContent: 'center',
    paddingLeft: 3,
  },
  duration: { position: 'absolute', bottom: 4, right: 6 },
  remove: {
    position: 'absolute',
    top: -6,
    right: -6,
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: colors.textPrimary,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: colors.surface,
  },
  strip: { gap: 12, paddingTop: 8, paddingRight: 8 },
  gallery: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  viewer: { flex: 1, backgroundColor: '#000', justifyContent: 'center' },
  full: { width: '100%', height: '100%' },
  close: {
    position: 'absolute',
    right: 12,
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: 'rgba(0,0,0,0.5)',
    alignItems: 'center',
    justifyContent: 'center',
  },
});
