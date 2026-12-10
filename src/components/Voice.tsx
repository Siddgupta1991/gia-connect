import Feather from '@expo/vector-icons/Feather';
import {
  AudioModule,
  RecordingPresets,
  setAudioModeAsync,
  useAudioPlayer,
  useAudioPlayerStatus,
  useAudioRecorder,
  useAudioRecorderState,
} from 'expo-audio';
import { ExpoSpeechRecognitionModule, useSpeechRecognitionEvent } from 'expo-speech-recognition';
import { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import type { AttachmentDraft } from '../domain/types';
import { LIMITS } from '../domain/validation';
import { currentLang, t } from '../i18n';
import { colors } from '../theme';
import { AppText } from './AppText';
import { Button } from './Button';
import { BottomSheet } from './Overlays';
import { useToast } from './Toast';

export function formatClock(ms: number | null): string {
  const total = Math.max(0, Math.round((ms ?? 0) / 1000));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

// ---------- Recording a voice note ----------

/** Sheet that records one voice note (up to 3 minutes) and hands it back as an attachment draft. */
export function VoiceRecorderSheet({ visible, onClose, onRecorded }: { visible: boolean; onClose: () => void; onRecorded: (d: AttachmentDraft) => void }) {
  return visible ? <RecorderBody onClose={onClose} onRecorded={onRecorded} /> : null;
}

function RecorderBody({ onClose, onRecorded }: { onClose: () => void; onRecorded: (d: AttachmentDraft) => void }) {
  const toast = useToast();
  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const state = useAudioRecorderState(recorder, 250);
  const [started, setStarted] = useState(false);
  const stopping = useRef(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const perm = await AudioModule.requestRecordingPermissionsAsync();
        if (!perm.granted) {
          toast('Allow the microphone in Settings to record', 'error');
          onClose();
          return;
        }
        await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
        await recorder.prepareToRecordAsync();
        if (cancelled) return;
        recorder.record({ forDuration: LIMITS.voiceMaxSeconds });
        setStarted(true);
      } catch {
        toast('Could not record. Try again.', 'error');
        onClose();
      }
    })();
    return () => {
      cancelled = true;
      if (recorder.isRecording) recorder.stop().catch(() => {});
    };
    // The recorder is created once for this sheet.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const finish = async (keep: boolean) => {
    if (stopping.current) return;
    stopping.current = true;
    const durationMs = state.durationMillis;
    try {
      await recorder.stop();
      await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true });
      const uri = recorder.uri;
      if (keep && uri && durationMs >= 500) onRecorded({ kind: 'audio', uri, width: 0, height: 0, durationMs });
    } catch {
      toast('Could not record. Try again.', 'error');
    }
    onClose();
  };

  // forDuration stops the recorder by itself at the limit: keep what was recorded.
  useEffect(() => {
    if (started && !state.isRecording && state.durationMillis > 0) finish(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [started, state.isRecording]);

  return (
    <BottomSheet visible onClose={() => finish(false)} title="Voice note">
      <View style={styles.recBox}>
        <View style={styles.recDot} />
        <AppText variant="screenTitle">{formatClock(state.durationMillis)}</AppText>
        <AppText color={colors.textSecondary}>/ {formatClock(LIMITS.voiceMaxSeconds * 1000)}</AppText>
      </View>
      <AppText center color={colors.textSecondary}>
        {t(started ? 'Recording…' : 'Voice note')} {t('Tap stop when you are done.')}
      </AppText>
      <View style={{ flexDirection: 'row', gap: 12 }}>
        <Button title="Cancel" variant="secondary" style={{ flex: 1 }} onPress={() => finish(false)} />
        <Button title="Stop" icon="square" style={{ flex: 1 }} disabled={!started} onPress={() => finish(true)} />
      </View>
    </BottomSheet>
  );
}

// ---------- Playing a voice note ----------

/** A compact play bar for a voice note: play/pause, progress and length. */
export function VoicePlayer({ uri, durationMs, width = 220, onRemove }: { uri: string; durationMs: number | null; width?: number; onRemove?: () => void }) {
  const player = useAudioPlayer(uri, { updateInterval: 250 });
  const status = useAudioPlayerStatus(player);
  const total = status.duration > 0 ? status.duration * 1000 : (durationMs ?? 0);
  const at = status.currentTime * 1000;
  const progress = total > 0 ? Math.min(1, at / total) : 0;

  useEffect(() => {
    if (status.didJustFinish) player.seekTo(0).catch(() => {});
  }, [status.didJustFinish, player]);

  const toggle = () => {
    if (status.playing) player.pause();
    else player.play();
  };

  return (
    <View style={[styles.player, { width }]}>
      <Pressable
        onPress={toggle}
        accessibilityRole="button"
        accessibilityLabel={t(status.playing ? 'Pause' : 'Play')}
        hitSlop={8}
        style={styles.playBtn}
      >
        <Feather name={status.playing ? 'pause' : 'play'} size={18} color={colors.onPrimary} style={status.playing ? undefined : { marginLeft: 2 }} />
      </Pressable>
      <View style={{ flex: 1, gap: 4 }}>
        <View style={styles.track}>
          <View style={[styles.fill, { width: `${progress * 100}%` }]} />
        </View>
        <AppText variant="caption" color={colors.textSecondary}>
          <Feather name="mic" size={11} /> {status.playing || at > 0 ? `${formatClock(at)} / ` : ''}
          {formatClock(total)}
        </AppText>
      </View>
      {onRemove ? (
        <Pressable onPress={onRemove} accessibilityRole="button" accessibilityLabel={t('Remove')} hitSlop={10} style={styles.removeVoice}>
          <Feather name="x" size={16} color={colors.textSecondary} />
        </Pressable>
      ) : null}
    </View>
  );
}

// ---------- Speak to type ----------

/**
 * Mic button that turns speech into text, in Hindi or English to match the app language.
 * Each finished phrase is passed to onText; the field keeps whatever was typed before.
 */
export function DictateButton({ onText, size = 40 }: { onText: (text: string) => void; size?: number }) {
  const toast = useToast();
  const [listening, setListening] = useState(false);
  const [available] = useState(() => {
    try {
      return ExpoSpeechRecognitionModule.isRecognitionAvailable();
    } catch {
      return false;
    }
  });

  useSpeechRecognitionEvent('start', () => setListening(true));
  useSpeechRecognitionEvent('end', () => setListening(false));
  useSpeechRecognitionEvent('result', (e) => {
    const text = e.results[0]?.transcript?.trim();
    if (e.isFinal && text) onText(text);
  });
  useSpeechRecognitionEvent('error', (e) => {
    setListening(false);
    if (e.error === 'aborted' || e.error === 'no-speech') return;
    if (e.error === 'not-allowed') toast('Allow the microphone to type by voice', 'error');
    else toast('Typing by voice is not available on this phone', 'error');
  });

  if (!available) return null;

  const toggle = async () => {
    if (listening) {
      ExpoSpeechRecognitionModule.stop();
      return;
    }
    try {
      const perm = await ExpoSpeechRecognitionModule.requestPermissionsAsync();
      if (!perm.granted) {
        toast('Allow the microphone to type by voice', 'error');
        return;
      }
      ExpoSpeechRecognitionModule.start({
        lang: currentLang() === 'hi' ? 'hi-IN' : 'en-IN',
        interimResults: false,
        continuous: true,
        addsPunctuation: true,
      });
    } catch {
      toast('Typing by voice is not available on this phone', 'error');
    }
  };

  return (
    <Pressable
      onPress={toggle}
      accessibilityRole="button"
      accessibilityLabel={t(listening ? 'Stop listening' : 'Speak to type')}
      hitSlop={6}
      style={[styles.dictate, { width: size, height: size, borderRadius: size / 2 }, listening && { backgroundColor: colors.danger }]}
    >
      <Feather name={listening ? 'mic-off' : 'mic'} size={size * 0.5} color={listening ? colors.onPrimary : colors.primary} />
    </Pressable>
  );
}

/** Adds dictated text to what is already in a field, with a space between. */
export function appendText(current: string, add: string): string {
  if (!current.trim()) return add;
  return /\s$/.test(current) ? current + add : `${current} ${add}`;
}

const styles = StyleSheet.create({
  recBox: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, paddingVertical: 12 },
  recDot: { width: 14, height: 14, borderRadius: 7, backgroundColor: colors.danger },
  player: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 8,
    paddingHorizontal: 10,
    borderRadius: 14,
    backgroundColor: colors.primarySoft,
  },
  playBtn: { width: 36, height: 36, borderRadius: 18, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center' },
  track: { height: 4, borderRadius: 2, backgroundColor: 'rgba(0,0,0,0.12)', overflow: 'hidden' },
  fill: { height: 4, backgroundColor: colors.primary },
  removeVoice: { padding: 4 },
  dictate: { backgroundColor: colors.primarySoft, alignItems: 'center', justifyContent: 'center' },
});
