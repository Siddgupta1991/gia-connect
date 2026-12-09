import { useEffect, useState } from 'react';
import { Image, StyleSheet, View } from 'react-native';
import { repo } from '../data';
import { colors, fonts } from '../theme';
import { AppText } from './AppText';

const PALETTE = [
  { bg: '#EEF2FF', fg: '#4338CA' },
  { bg: '#FEF3C7', fg: '#92400E' },
  { bg: '#DCFCE7', fg: '#166534' },
  { bg: '#FCE7F3', fg: '#9D174D' },
  { bg: '#E0F2FE', fg: '#075985' },
  { bg: '#EDE9FE', fg: '#5B21B6' },
];

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const a = parts[0]?.[0] ?? '?';
  const b = parts.length > 1 ? parts[parts.length - 1][0] : '';
  return (a + b).toUpperCase();
}

function pick(name: string) {
  let h = 0;
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return PALETTE[h % PALETTE.length];
}

/** A viewing link for a stored profile photo. Null while loading or when there is none. */
export function usePhotoUrl(path: string | null | undefined): string | null {
  const [got, setGot] = useState<{ path: string; url: string | null } | null>(null);
  useEffect(() => {
    if (!path) return;
    let alive = true;
    repo
      .photoUrl(path)
      .then((url) => alive && setGot({ path, url }))
      .catch(() => alive && setGot({ path, url: null }));
    return () => {
      alive = false;
    };
  }, [path]);
  return path && got?.path === path ? got.url : null;
}

/** The person's photo, or their initials on a coloured circle. `photo` is a stored path or a local file. */
export function Avatar({ name, size = 40, ring, photo }: { name: string; size?: number; ring?: boolean; photo?: string | null }) {
  const c = pick(name);
  const local = photo && /^(file|content|blob|data|https?):/.test(photo) ? photo : null;
  const stored = usePhotoUrl(local ? null : photo);
  const src = local ?? stored;
  const round = { width: size, height: size, borderRadius: size / 2 };
  if (src)
    return (
      <Image
        source={{ uri: src }}
        accessibilityLabel={name}
        style={[round, { backgroundColor: c.bg }, ring && { borderWidth: 2, borderColor: colors.surface }]}
      />
    );
  return (
    <View
      accessibilityLabel={name}
      style={[styles.base, round, { backgroundColor: c.bg }, ring && { borderWidth: 2, borderColor: colors.surface }]}
    >
      <AppText style={{ fontFamily: fonts.semibold, fontSize: Math.max(13, size * 0.38) }} color={c.fg} maxFontSizeMultiplier={1}>
        {initials(name)}
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  base: { alignItems: 'center', justifyContent: 'center' },
});
