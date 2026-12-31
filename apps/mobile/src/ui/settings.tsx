import { APP_NAME } from '@engine/name';
import { BUTTON_COLORS, BUTTON_COLOR_NAMES, BUTTON_INK, type ButtonColor } from '@engine/prefs';
import Constants from 'expo-constants';
import type { ReactNode } from 'react';
import { Alert, Linking, Pressable, View } from 'react-native';

import { API } from '@/lib/api';
import { feel } from '@/lib/feel';
import { useMicPermission } from '@/lib/mic';
import { DEFAULTS, setSettings, useSettings } from '@/lib/settings';
import { openSite } from '@/lib/site';
import { C, useLook } from '@/lib/theme';
import { Btn, Card, Label, Level, Screen, Section, Segmented, T, Toggle } from './kit';

/** One row of the colours an action button can have. The chosen one wears the button's letter. */
function ButtonColours({ letter, value, onChange }: { letter: 'A' | 'B'; value: ButtonColor; onChange: (v: ButtonColor) => void }) {
  const look = useLook();
  return (
    <View style={{ flexDirection: 'row', gap: 6 }} accessibilityRole="radiogroup" accessibilityLabel={`${letter} button colour`}>
      {BUTTON_COLOR_NAMES.map((id) => {
        const c = BUTTON_COLORS[id];
        const on = id === value;
        return (
          <Pressable
            key={id}
            accessibilityRole="radio"
            accessibilityLabel={c.name}
            accessibilityState={{ checked: on }}
            hitSlop={3}
            onPress={() => {
              if (!on) feel('tap');
              onChange(id);
            }}
            style={{ flex: 1, maxWidth: 46, aspectRatio: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: c.flat, borderWidth: 3, borderRadius: look.r(23), borderColor: on ? C.ink : look.smooth ? c.flat : '#000' }}>
            {on ? <T bold color={BUTTON_INK}>{letter}</T> : null}
          </Pressable>
        );
      })}
    </View>
  );
}

/** The settings, shown as a tab and as a sheet over a room. Every change applies at once. */
export function SettingsView({ onBack, right }: { onBack?: () => void; right?: ReactNode }) {
  const set = useSettings();
  const mic = useMicPermission();
  const knob = set.steer === 'knob';

  const reset = () =>
    Alert.alert('Put every setting back?', 'This changes only the settings on this phone. Your account, friends and scores are not touched.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Reset', style: 'destructive', onPress: () => setSettings(DEFAULTS) },
    ]);

  return (
    <Screen title="Settings" onBack={onBack} right={right}>
      <Section title="Look">
        <Card>
          <Segmented value={set.look} onChange={(look) => setSettings({ look })} options={[['pixel', 'Pixel'], ['smooth', 'Smooth']]} />
          <T small dim>Smooth rounds off the menus, the lettering and the sprites. The games play exactly the same.</T>
        </Card>
      </Section>

      <Section title="Sound">
        <Card>
          <Level label="Music" value={set.music} onChange={(music) => setSettings({ music })} />
          <Level label="Effects" value={set.sound} onChange={(sound) => setSettings({ sound })} />
          <Level label="Voices" value={set.voice} onChange={(voice) => setSettings({ voice })} />
          <T small dim>Music is a game&apos;s tune. Effects are everything else a game plays, from a jump to an engine.</T>
        </Card>
      </Section>

      <Section title="Walkie-talkie">
        <Card>
          <Toggle label="Voice chat" note="Talk to the people in your room." value={set.voiceOn} onChange={(voiceOn) => setSettings({ voiceOn })} />
          {set.voiceOn ? (
            <>
              <Label>Talk button</Label>
              <Segmented value={set.talk} onChange={(talk) => setSettings({ talk })} options={[['hold', 'Hold to talk'], ['tap', 'Tap on and off']]} />
              {mic.status === 'granted' ? <T small dim>The microphone is allowed. It is only on while you are talking.</T> : null}
              {mic.status === 'ask' ? <Btn label="Allow the microphone" tone="ghost" onPress={() => void mic.ask()} /> : null}
              {mic.status === 'blocked' ? (
                <>
                  <T small dim>The microphone is blocked for this app, so you can listen but not talk.</T>
                  <Btn label="Open phone settings" tone="ghost" onPress={() => void Linking.openSettings()} />
                </>
              ) : null}
            </>
          ) : null}
          <T small dim>Only the people in your room can hear you. Nothing you say is recorded or kept.</T>
        </Card>
      </Section>

      <Section title="Vibration">
        <Card>
          <Segmented value={set.haptics} onChange={(haptics) => setSettings({ haptics })} options={[['off', 'Off'], ['buttons', 'Buttons'], ['full', 'Everything']]} />
          <T small dim>Buttons is a tap for every press, and for every shot while you hold fire. Everything adds your own hits, explosions and power-ups, and wins and invites.</T>
        </Card>
      </Section>

      <Section title="Controls">
        <Card>
          <Label>Move with</Label>
          <Segmented value={set.steer} onChange={(steer) => setSettings({ steer })} options={[['cross', 'D-pad'], ['knob', 'Thumb knob']]} />
          <T small dim>{knob ? 'A round knob that slides any way. Rest your thumb on it and push the way you want to go. Nothing is pressed until you push.' : 'A cross with four arms. Press the arm that points the way you want to go.'}</T>
          <Label>{knob ? 'Knob size' : 'D-pad size'}</Label>
          <Segmented value={set.dpad} onChange={(dpad) => setSettings({ dpad })} options={[['s', 'Small'], ['m', 'Medium'], ['l', 'Large']]} />
          <Label>A and B size</Label>
          <Segmented value={set.pad} onChange={(pad) => setSettings({ pad })} options={[['s', 'Small'], ['m', 'Medium'], ['l', 'Large']]} />
          <T small dim>The {knob ? 'knob' : 'd-pad'} also works when your thumb lands beside it. On a small phone, bigger controls leave a little less room for the picture.</T>
          <Toggle label="Left-handed" note="Puts A and B on the left and the pad on the right." value={set.lefty} onChange={(lefty) => setSettings({ lefty })} />
          <Label>A button colour</Label>
          <ButtonColours letter="A" value={set.btnA} onChange={(btnA) => setSettings({ btnA })} />
          <Label>B button colour</Label>
          <ButtonColours letter="B" value={set.btnB} onChange={(btnB) => setSettings({ btnB })} />
          <T small dim>Each game puts its own drawing on the buttons to show what they do.</T>
          <Label>Screen rotation</Label>
          <Segmented value={set.rotation} onChange={(rotation) => setSettings({ rotation })} options={[['auto', 'Auto'], ['portrait', 'Upright'], ['landscape', 'Sideways']]} />
          <T small dim>Auto turns with the phone, unless the phone&apos;s own rotation lock is on.</T>
        </Card>
      </Section>

      <Btn label="Reset all settings" tone="ghost" onPress={reset} />

      <Section title="About">
        <Card>
          <Btn label="Privacy policy" tone="ghost" hint={`Opens the ${APP_NAME} website`} onPress={() => openSite('/privacy')} />
          <Btn label="Terms" tone="ghost" hint={`Opens the ${APP_NAME} website`} onPress={() => openSite('/terms')} />
          <Btn label="Contact" tone="ghost" hint={`Opens the ${APP_NAME} website`} onPress={() => openSite('/contact')} />
          <T small dim>These open on the {APP_NAME} website.</T>
        </Card>
      </Section>
      <T small dim style={{ textAlign: 'center' }}>{APP_NAME} {Constants.expoConfig?.version ?? ''}{'\n'}Server {API}</T>
    </Screen>
  );
}
