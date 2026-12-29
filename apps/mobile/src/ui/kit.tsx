import { Image } from 'expo-image';
import { useState, type ComponentRef, type ReactNode, type Ref } from 'react';
import {
  ActivityIndicator, KeyboardAvoidingView, Modal, Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View,
  type GestureResponderEvent, type StyleProp, type TextInputProps, type TextStyle, type ViewStyle,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { img, type Person } from '@/lib/api';
import { feel } from '@/lib/feel';
import { C, LOOKS, useLook, useWide, type Look } from '@/lib/theme';
import { Icon, PixelText, Wordmark } from './pixel';

// ---------------------------------------------------------------- text

export function T({ children, style, dim, small, bold, color, lines }: { children: ReactNode; style?: StyleProp<TextStyle>; dim?: boolean; small?: boolean; bold?: boolean; color?: string; lines?: number }) {
  const s = useStyles();
  return (
    <Text numberOfLines={lines} style={[s.text, small && s.small, dim && { color: C.dim }, bold && { fontWeight: '700' }, color ? { color } : null, style]}>
      {children}
    </Text>
  );
}

/** Small capitals above a control. */
export function Label({ children }: { children: string }) {
  const s = useStyles();
  const { smooth } = useLook();
  return <Text style={s.label}>{smooth ? children : children.toUpperCase()}</Text>;
}

// ---------------------------------------------------------------- screen

/** Content never grows wider than this, so lines stay readable on a tablet or a phone held sideways. */
const MAX_WIDTH = 720;

/** `brand` is for the screen whose heading is the app's own name: it is drawn as the wordmark instead of as plain letters. */
export function Screen({ title, brand, right, children, refreshing, onRefresh, onBack }: { title: string; brand?: boolean; right?: ReactNode; children: ReactNode; refreshing?: boolean; onRefresh?: () => void; onBack?: () => void }) {
  const insets = useSafeAreaInsets();
  const wide = useWide();
  const s = useStyles();
  const sides = { paddingLeft: insets.left + 16, paddingRight: insets.right + 16 };
  return (
    <View style={{ flex: 1, backgroundColor: C.bg }}>
      <View style={[s.header, sides, { paddingTop: insets.top + (wide ? 6 : 10) }, wide && { paddingBottom: 6, minHeight: 46 }]}>
        <View style={s.headerRow}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, flexShrink: 1 }}>
            {onBack ? <IconBtn icon="back" label="Back" onPress={onBack} /> : null}
            {brand ? <Wordmark px={3} color={C.gold} /> : <PixelText text={title} px={title.length > 14 ? 2 : 3} color={C.gold} />}
          </View>
          {right}
        </View>
      </View>
      <ScrollView
        automaticallyAdjustKeyboardInsets
        contentContainerStyle={[s.body, sides, { paddingBottom: 40 + (onBack ? insets.bottom : 0) }]}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        refreshControl={onRefresh ? <RefreshControl refreshing={!!refreshing} onRefresh={onRefresh} tintColor={C.gold} /> : undefined}>
        <View style={s.column}>{children}</View>
      </ScrollView>
    </View>
  );
}

export function Section({ title, right, children }: { title: string; right?: ReactNode; children: ReactNode }) {
  return (
    <View style={{ gap: 10 }}>
      <View style={row.spread}>
        <PixelText text={title} px={2} color={C.ink} />
        {right}
      </View>
      {children}
    </View>
  );
}

export function Card({ children, style, accent }: { children: ReactNode; style?: StyleProp<ViewStyle>; accent?: string }) {
  const s = useStyles();
  return <View style={[s.card, accent ? { borderColor: accent } : null, style]}>{children}</View>;
}

/** One line of a list: a score, a level, a friend. */
export function Line({ children, accent, lit }: { children: ReactNode; accent?: string; lit?: boolean }) {
  const s = useStyles();
  return <View style={[s.line, accent ? { borderColor: accent } : null, lit && { backgroundColor: C.bg3 }]}>{children}</View>;
}

/** Without this a sheet opened while the phone is sideways would force the screen upright. */
export const ANY_WAY_UP: ('portrait' | 'landscape-left' | 'landscape-right')[] = ['portrait', 'landscape-left', 'landscape-right'];

/** A panel that slides up over whatever is showing. Its content starts afresh every time it opens. */
export function Sheet({ open, title, onClose, children }: { open: boolean; title: string; onClose: () => void; children: ReactNode }) {
  return (
    <Modal visible={open} transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent supportedOrientations={ANY_WAY_UP}>
      {open ? <SheetPanel title={title} onClose={onClose}>{children}</SheetPanel> : null}
    </Modal>
  );
}

function SheetPanel({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const insets = useSafeAreaInsets();
  const { r } = useLook();
  return (
    <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
      <Pressable style={[StyleSheet.absoluteFill, { backgroundColor: '#000000a0' }]} onPress={onClose} accessibilityLabel="Close" accessibilityRole="button" />
      <View pointerEvents="none" style={{ flex: 1, minHeight: 24 }} />
      <View style={{ flexShrink: 1, backgroundColor: C.bg, borderTopWidth: 2, borderColor: C.gold, borderTopLeftRadius: r(24), borderTopRightRadius: r(24), paddingTop: 16, gap: 14 }}>
        <View style={[row.spread, { paddingLeft: insets.left + 16, paddingRight: insets.right + 16 }]}>
          <PixelText text={title} px={2} color={C.gold} />
          <IconBtn icon="close" label="Close" onPress={onClose} />
        </View>
        <ScrollView style={{ flexShrink: 1 }} keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 14, paddingLeft: insets.left + 16, paddingRight: insets.right + 16, paddingBottom: insets.bottom + 16 }}>
          {children}
        </ScrollView>
      </View>
    </KeyboardAvoidingView>
  );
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
  const s = useStyles();
  const { smooth } = useLook();
  const t = TONES[tone];
  const off = disabled || busy;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={hint}
      accessibilityState={{ disabled: !!off, busy: !!busy }}
      disabled={off}
      onPressIn={() => feel('press')}
      onPress={onPress}
      hitSlop={small ? 8 : 4}
      style={({ pressed }) => [
        s.btn,
        small && s.btnSmall,
        { backgroundColor: t.bg, opacity: off ? 0.5 : 1 },
        pressed && (smooth ? { transform: [{ scale: 0.97 }], opacity: 0.85 } : { borderBottomWidth: 2, marginTop: small ? 2 : 3 }),
        style,
      ]}>
      {busy ? <ActivityIndicator color={t.fg} size="small" /> : <Text style={[s.btnText, small && s.btnTextSmall, { color: t.fg }]}>{smooth ? label : label.toUpperCase()}</Text>}
    </Pressable>
  );
}

/** A square button holding one icon. */
export function IconBtn({ icon, label, onPress }: { icon: 'back' | 'close' | 'more'; label: string; onPress: () => void }) {
  const s = useStyles();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPressIn={() => feel('tap')} onPress={onPress} hitSlop={12} style={({ pressed }) => [s.iconBtn, pressed && { backgroundColor: C.bg3 }]}>
      <Icon name={icon} px={icon === 'more' ? 2 : 3} color={C.ink} />
    </Pressable>
  );
}

/** The text input inside a Field: what a `ref` on one reaches, so a form can move on to its next field. */
export type FieldInput = ComponentRef<typeof TextInput>;

export function Field({ label, style, ...rest }: TextInputProps & { label?: string; ref?: Ref<FieldInput> }) {
  const s = useStyles();
  return (
    <View style={{ gap: 6 }}>
      {label ? <Label>{label}</Label> : null}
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
  const s = useStyles();
  const { smooth } = useLook();
  return (
    <View style={s.seg} accessibilityRole="tablist">
      {options.map(([v, label]) => (
        <Pressable
          key={v}
          accessibilityRole="tab"
          accessibilityLabel={label}
          accessibilityState={{ selected: v === value }}
          onPress={() => {
            if (v !== value) feel('tap');
            onChange(v);
          }}
          style={[s.segItem, v === value && { backgroundColor: C.gold }]}>
          <Text style={[s.segText, v === value && { color: C.deep }]}>{smooth ? label : label.toUpperCase()}</Text>
        </Pressable>
      ))}
    </View>
  );
}

/** A row of small toggles that scrolls sideways (game filters and the like). */
export function Chips<V extends string>({ value, options, onChange }: { value: V; options: [NoInfer<V>, string][]; onChange: (v: NoInfer<V>) => void }) {
  const s = useStyles();
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingHorizontal: 16 }} style={{ marginHorizontal: -16, flexGrow: 0 }}>
      {options.map(([v, label]) => (
        <Pressable
          key={v}
          accessibilityRole="button"
          accessibilityState={{ selected: v === value }}
          onPress={() => {
            if (v !== value) feel('tap');
            onChange(v);
          }}
          style={[s.chip, v === value && { borderColor: C.gold, backgroundColor: C.bg3 }]}>
          <Text style={[s.chipText, v === value && { color: C.gold }]}>{label}</Text>
        </Pressable>
      ))}
    </ScrollView>
  );
}

/** An on/off switch with its description on the left. */
export function Toggle({ label, note, value, onChange }: { label: string; note?: string; value: boolean; onChange: (on: boolean) => void }) {
  const s = useStyles();
  return (
    <Pressable
      accessibilityRole="switch"
      accessibilityLabel={label}
      accessibilityHint={note}
      accessibilityState={{ checked: value }}
      onPress={() => {
        feel('tap');
        onChange(!value);
      }}
      style={[row.spread, { minHeight: 44 }]}>
      <View style={row.grow}>
        <T bold>{label}</T>
        {note ? <T small dim>{note}</T> : null}
      </View>
      <View style={[s.track, value && { backgroundColor: C.teal }]}>
        <View style={[s.knob, { alignSelf: value ? 'flex-end' : 'flex-start' }]} />
      </View>
    </Pressable>
  );
}

const STEPS = 10;
/** A volume bar of ten blocks: tap or drag along it. */
export function Level({ label, value, onChange }: { label: string; value: number; onChange: (v: number) => void }) {
  const s = useStyles();
  const [width, setWidth] = useState(0);
  const lit = Math.round(value * STEPS);
  const set = (n: number) => {
    const next = Math.max(0, Math.min(STEPS, n));
    if (next === lit) return;
    feel('tap');
    onChange(next / STEPS);
  };
  // The left tenth of the first block means silence.
  const drag = (e: GestureResponderEvent) => width > 0 && set(Math.ceil((e.nativeEvent.locationX / width) * STEPS - 0.1));
  return (
    <View style={{ gap: 6 }}>
      <View style={row.spread}>
        <T bold>{label}</T>
        <T small dim>{lit === 0 ? 'Off' : `${lit * 10}%`}</T>
      </View>
      <View
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel={label}
        accessibilityValue={{ min: 0, max: 100, now: lit * 10 }}
        accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
        onAccessibilityAction={(e) => set(lit + (e.nativeEvent.actionName === 'increment' ? 1 : -1))}
        onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
        onStartShouldSetResponder={() => true}
        onResponderTerminationRequest={() => false}
        onResponderGrant={drag}
        onResponderMove={drag}
        style={s.level}>
        {Array.from({ length: STEPS }, (_, i) => (
          <View key={i} pointerEvents="none" style={[s.block, i < lit && { backgroundColor: C.gold, borderColor: C.gold }]} />
        ))}
      </View>
    </View>
  );
}

export function Tag({ label, color = C.dim }: { label: string; color?: string }) {
  const s = useStyles();
  const { smooth } = useLook();
  return (
    <View style={[s.tag, { borderColor: color }]}>
      <Text style={[s.tagText, { color }]}>{smooth ? label[0].toUpperCase() + label.slice(1) : label.toUpperCase()}</Text>
    </View>
  );
}

// ---------------------------------------------------------------- pictures

/** Pixel art from the server, asked for at twice the shown size so the hard edges survive. */
export function Avatar({ user, size = 40 }: { user: Pick<Person, 'avatarUrl' | 'accent'>; size?: number }) {
  const look = useLook();
  return <Image source={{ uri: img(user.avatarUrl, `px=${size * 3}`) }} style={{ width: size, height: size, borderWidth: 2, borderRadius: look.r(size / 2), borderColor: user.accent || C.line, backgroundColor: C.deep }} contentFit="cover" accessibilityIgnoresInvertColors />;
}

export function GameIcon({ url, size = 56 }: { url: string; size?: number }) {
  const look = useLook();
  return <Image source={{ uri: img(url, 's=12') }} style={{ width: size, height: size, borderWidth: look.smooth ? 0 : 2, borderRadius: look.r(size * 0.22), borderColor: '#000', backgroundColor: C.deep }} contentFit="contain" accessibilityIgnoresInvertColors />;
}

// ---------------------------------------------------------------- states

export function Note({ children, tone }: { children: ReactNode; tone?: 'error' | 'ok' }) {
  const s = useStyles();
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

// ---------------------------------------------------------------- styles, once for each look

function makeStyles({ smooth, font, r, bw }: Look) {
  return StyleSheet.create({
    text: { color: C.ink, fontFamily: font, fontSize: smooth ? 15 : 14, lineHeight: smooth ? 21 : 20 },
    small: { fontSize: smooth ? 13 : 12, lineHeight: smooth ? 18 : 17 },
    header: { paddingBottom: 12, borderBottomWidth: smooth ? StyleSheet.hairlineWidth : 2, borderBottomColor: C.line, backgroundColor: C.deep, minHeight: 56, justifyContent: 'center' },
    headerRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', width: '100%', maxWidth: MAX_WIDTH, alignSelf: 'center' },
    body: { paddingTop: 16 },
    column: { width: '100%', maxWidth: MAX_WIDTH, alignSelf: 'center', gap: 22 },
    iconBtn: { width: 34, height: 34, alignItems: 'center', justifyContent: 'center', borderWidth: bw, borderRadius: r(17), borderColor: C.line, backgroundColor: C.bg2 },
    card: { backgroundColor: C.bg2, borderWidth: bw, borderRadius: r(18), borderColor: C.line, padding: 14, gap: 10, overflow: smooth ? 'hidden' : 'visible' },
    line: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 10, borderWidth: bw, borderRadius: r(14), borderColor: C.line, backgroundColor: C.bg2 },
    btn: { minHeight: 46, paddingHorizontal: 16, alignItems: 'center', justifyContent: 'center', borderWidth: smooth ? 0 : 2, borderBottomWidth: smooth ? 0 : 5, borderRadius: r(14), borderColor: '#000' },
    btnSmall: { minHeight: 34, paddingHorizontal: smooth ? 14 : 10, borderBottomWidth: smooth ? 0 : 4, borderRadius: r(17) },
    btnText: { fontFamily: font, fontSize: smooth ? 16 : 14, fontWeight: '700', letterSpacing: smooth ? 0 : 1 },
    btnTextSmall: { fontSize: smooth ? 14 : 12 },
    label: { color: C.dim, fontFamily: font, fontSize: smooth ? 13 : 11, letterSpacing: smooth ? 0 : 1.5 },
    input: { minHeight: 46, paddingHorizontal: 12, color: C.ink, fontFamily: font, fontSize: 16, backgroundColor: C.deep, borderWidth: bw, borderRadius: r(12), borderColor: C.line },
    seg: { flexDirection: 'row', borderWidth: smooth ? 0 : 2, borderColor: '#000', backgroundColor: C.deep, borderRadius: r(13), padding: smooth ? 3 : 0 },
    segItem: { flex: 1, minHeight: 40, paddingHorizontal: 4, alignItems: 'center', justifyContent: 'center', borderRadius: r(10) },
    segText: { color: C.dim, fontFamily: font, fontSize: smooth ? 14 : 12, fontWeight: '700', letterSpacing: smooth ? 0 : 1, textAlign: 'center' },
    chip: { minHeight: 34, paddingHorizontal: 12, justifyContent: 'center', borderWidth: bw, borderRadius: r(17), borderColor: C.line, backgroundColor: C.bg2 },
    chipText: { color: C.dim, fontFamily: font, fontSize: smooth ? 14 : 12 },
    track: { width: 54, height: 30, padding: 3, backgroundColor: C.deep, borderWidth: bw, borderColor: smooth ? C.line : '#000', borderRadius: r(15) },
    knob: { width: smooth ? 22 : 20, height: smooth ? 22 : 20, backgroundColor: C.ink, borderRadius: r(11) },
    level: { flexDirection: 'row', gap: 4, paddingVertical: 9 },
    block: { flex: 1, height: 22, backgroundColor: C.deep, borderWidth: bw, borderColor: C.line, borderRadius: r(6) },
    tag: { alignSelf: 'flex-start', paddingHorizontal: smooth ? 8 : 6, paddingVertical: 2, borderWidth: 1, borderRadius: r(10) },
    tagText: { fontFamily: font, fontSize: smooth ? 12 : 10, letterSpacing: smooth ? 0 : 1 },
    note: { borderWidth: bw, borderStyle: 'dashed', borderRadius: r(14), padding: 12 },
  });
}
const SHEETS = { pixel: makeStyles(LOOKS.pixel), smooth: makeStyles(LOOKS.smooth) };
const useStyles = () => SHEETS[useLook().smooth ? 'smooth' : 'pixel'];

export const row = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  spread: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  grow: { flex: 1, minWidth: 0 },
});
