import { Image } from 'expo-image';
import type { ReactNode } from 'react';
import {
  ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View,
  type StyleProp, type TextInputProps, type TextStyle, type ViewStyle,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { img, type Person } from '@/lib/api';
import { C, MONO } from '@/lib/theme';
import { ICONS, PixelIcon, PixelText } from './pixel';

// ---------------------------------------------------------------- text

export function T({ children, style, dim, small, bold, color, lines }: { children: ReactNode; style?: StyleProp<TextStyle>; dim?: boolean; small?: boolean; bold?: boolean; color?: string; lines?: number }) {
  return (
    <Text numberOfLines={lines} style={[s.text, small && s.small, dim && { color: C.dim }, bold && { fontWeight: '700' }, color ? { color } : null, style]}>
      {children}
    </Text>
  );
}

// ---------------------------------------------------------------- screen

export function Screen({ title, right, children, refreshing, onRefresh, onBack }: { title: string; right?: ReactNode; children: ReactNode; refreshing?: boolean; onRefresh?: () => void; onBack?: () => void }) {
  const insets = useSafeAreaInsets();
  return (
    <View style={{ flex: 1, backgroundColor: C.bg }}>
      <View style={[s.header, { paddingTop: insets.top + 10 }]}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, flexShrink: 1 }}>
          {onBack ? (
            <Pressable accessibilityRole="button" accessibilityLabel="Back" onPress={onBack} hitSlop={14} style={s.back}>
              <PixelIcon rows={ICONS.back} px={3} color={C.ink} />
            </Pressable>
          ) : null}
          <PixelText text={title} px={title.length > 14 ? 2 : 3} color={C.gold} />
        </View>
        {right}
      </View>
      <ScrollView
        automaticallyAdjustKeyboardInsets
        contentContainerStyle={[s.body, { paddingBottom: 40 + (onBack ? insets.bottom : 0) }]}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        refreshControl={onRefresh ? <RefreshControl refreshing={!!refreshing} onRefresh={onRefresh} tintColor={C.gold} /> : undefined}>
        {children}
      </ScrollView>
    </View>
  );
}

export function Section({ title, right, children }: { title: string; right?: ReactNode; children: ReactNode }) {
  return (
    <View style={{ gap: 10 }}>
      <View style={s.spread}>
        <PixelText text={title} px={2} color={C.ink} />
        {right}
      </View>
      {children}
    </View>
  );
}

export function Card({ children, style, accent }: { children: ReactNode; style?: StyleProp<ViewStyle>; accent?: string }) {
  return <View style={[s.card, accent ? { borderColor: accent } : null, style]}>{children}</View>;
}

// ---------------------------------------------------------------- controls

type Tone = 'gold' | 'teal' | 'ghost' | 'danger';
const TONES: Record<Tone, { bg: string; fg: string }> = {
  gold: { bg: C.gold, fg: C.deep },
  teal: { bg: C.teal, fg: C.deep },
  ghost: { bg: C.bg3, fg: C.ink },
  danger: { bg: C.coral, fg: C.deep },
};

/** A chunky arcade button: hard border, thick bottom edge that squashes when pressed. */
export function Btn({ label, onPress, tone = 'gold', small, busy, disabled, style, hint }: { label: string; onPress?: () => void; tone?: Tone; small?: boolean; busy?: boolean; disabled?: boolean; style?: StyleProp<ViewStyle>; hint?: string }) {
  const t = TONES[tone];
  const off = disabled || busy;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={hint}
      accessibilityState={{ disabled: !!off, busy: !!busy }}
      disabled={off}
      onPress={onPress}
      hitSlop={small ? 8 : 4}
      style={({ pressed }) => [
        s.btn,
        small && s.btnSmall,
        { backgroundColor: t.bg, opacity: off ? 0.5 : 1 },
        pressed && { borderBottomWidth: 2, marginTop: small ? 2 : 3 },
        style,
      ]}>
      {busy ? <ActivityIndicator color={t.fg} size="small" /> : <Text style={[s.btnText, small && { fontSize: 12 }, { color: t.fg }]}>{label.toUpperCase()}</Text>}
    </Pressable>
  );
}

export function Field({ label, style, ...rest }: TextInputProps & { label?: string }) {
  return (
    <View style={{ gap: 6 }}>
      {label ? <Text style={s.label}>{label.toUpperCase()}</Text> : null}
      <TextInput
        accessibilityLabel={label}
        placeholderTextColor="#6e6a92"
        selectionColor={C.gold}
        autoCorrect={false}
        {...rest}
        style={[s.input, style]}
      />
    </View>
  );
}

export function Segmented<V extends string>({ value, options, onChange }: { value: V; options: [NoInfer<V>, string][]; onChange: (v: NoInfer<V>) => void }) {
  return (
    <View style={s.seg} accessibilityRole="tablist">
      {options.map(([v, label]) => (
        <Pressable key={v} accessibilityRole="tab" accessibilityState={{ selected: v === value }} onPress={() => onChange(v)} style={[s.segItem, v === value && { backgroundColor: C.gold }]}>
          <Text style={[s.segText, v === value && { color: C.deep }]}>{label.toUpperCase()}</Text>
        </Pressable>
      ))}
    </View>
  );
}

/** A row of small toggles that scrolls sideways (game filters and the like). */
export function Chips<V extends string>({ value, options, onChange }: { value: V; options: [NoInfer<V>, string][]; onChange: (v: NoInfer<V>) => void }) {
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingHorizontal: 16 }} style={{ marginHorizontal: -16, flexGrow: 0 }}>
      {options.map(([v, label]) => (
        <Pressable key={v} accessibilityRole="button" accessibilityState={{ selected: v === value }} onPress={() => onChange(v)} style={[s.chip, v === value && { borderColor: C.gold, backgroundColor: C.bg3 }]}>
          <Text style={[s.chipText, v === value && { color: C.gold }]}>{label}</Text>
        </Pressable>
      ))}
    </ScrollView>
  );
}

export function Tag({ label, color = C.dim }: { label: string; color?: string }) {
  return (
    <View style={[s.tag, { borderColor: color }]}>
      <Text style={[s.tagText, { color }]}>{label.toUpperCase()}</Text>
    </View>
  );
}

// ---------------------------------------------------------------- pictures

/** Pixel art from the server, asked for at twice the shown size so the hard edges survive. */
export function Avatar({ user, size = 40 }: { user: Pick<Person, 'avatarUrl' | 'accent'>; size?: number }) {
  return <Image source={{ uri: img(user.avatarUrl, `px=${size * 3}`) }} style={{ width: size, height: size, borderWidth: 2, borderColor: user.accent || C.line, backgroundColor: C.deep }} contentFit="cover" accessibilityIgnoresInvertColors />;
}

export function GameIcon({ url, size = 56 }: { url: string; size?: number }) {
  return <Image source={{ uri: img(url, 's=12') }} style={{ width: size, height: size, borderWidth: 2, borderColor: '#000', backgroundColor: C.deep }} contentFit="contain" accessibilityIgnoresInvertColors />;
}

// ---------------------------------------------------------------- states

export function Note({ children, tone }: { children: ReactNode; tone?: 'error' | 'ok' }) {
  const color = tone === 'error' ? C.coral : tone === 'ok' ? C.green : C.line;
  return (
    <View style={[s.note, { borderColor: color }]} accessibilityRole={tone === 'error' ? 'alert' : undefined}>
      <T small color={tone === 'error' ? C.coral : tone === 'ok' ? C.green : C.dim}>{children}</T>
    </View>
  );
}

export function Loading() {
  return <ActivityIndicator color={C.gold} style={{ marginVertical: 24 }} />;
}

const s = StyleSheet.create({
  text: { color: C.ink, fontFamily: MONO, fontSize: 14, lineHeight: 20 },
  small: { fontSize: 12, lineHeight: 17 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingBottom: 12, borderBottomWidth: 2, borderBottomColor: C.line, backgroundColor: C.deep, minHeight: 56 },
  body: { padding: 16, gap: 22 },
  back: { width: 34, height: 34, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: C.line, backgroundColor: C.bg2 },
  spread: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  card: { backgroundColor: C.bg2, borderWidth: 2, borderColor: C.line, padding: 14, gap: 10 },
  btn: { minHeight: 46, paddingHorizontal: 16, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderBottomWidth: 5, borderColor: '#000' },
  btnSmall: { minHeight: 34, paddingHorizontal: 10, borderBottomWidth: 4 },
  btnText: { fontFamily: MONO, fontSize: 14, fontWeight: '700', letterSpacing: 1 },
  label: { color: C.dim, fontFamily: MONO, fontSize: 11, letterSpacing: 1.5 },
  input: { minHeight: 46, paddingHorizontal: 12, color: C.ink, fontFamily: MONO, fontSize: 16, backgroundColor: C.deep, borderWidth: 2, borderColor: C.line },
  seg: { flexDirection: 'row', borderWidth: 2, borderColor: '#000', backgroundColor: C.deep },
  segItem: { flex: 1, minHeight: 40, alignItems: 'center', justifyContent: 'center' },
  segText: { color: C.dim, fontFamily: MONO, fontSize: 12, fontWeight: '700', letterSpacing: 1 },
  chip: { minHeight: 34, paddingHorizontal: 12, justifyContent: 'center', borderWidth: 2, borderColor: C.line, backgroundColor: C.bg2 },
  chipText: { color: C.dim, fontFamily: MONO, fontSize: 12 },
  tag: { alignSelf: 'flex-start', paddingHorizontal: 6, paddingVertical: 2, borderWidth: 1 },
  tagText: { fontFamily: MONO, fontSize: 10, letterSpacing: 1 },
  note: { borderWidth: 2, borderStyle: 'dashed', padding: 12 },
});

export const row = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  spread: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  grow: { flex: 1, minWidth: 0 },
});
