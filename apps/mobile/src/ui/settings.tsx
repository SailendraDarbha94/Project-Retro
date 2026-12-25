import Constants from 'expo-constants';
import type { ReactNode } from 'react';
import { Alert, Linking } from 'react-native';

import { API } from '@/lib/api';
import { useMicPermission } from '@/lib/mic';
import { DEFAULTS, setSettings, useSettings } from '@/lib/settings';
import { openSite } from '@/lib/site';
import { Btn, Card, Label, Level, Screen, Section, Segmented, T, Toggle } from './kit';

/** The settings, shown as a tab and as a sheet over a room. Every change applies at once. */
export function SettingsView({ onBack, right }: { onBack?: () => void; right?: ReactNode }) {
  const set = useSettings();
  const mic = useMicPermission();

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
          <Level label="Game sounds" value={set.sound} onChange={(sound) => setSettings({ sound })} />
          <Level label="Voices" value={set.voice} onChange={(voice) => setSettings({ voice })} />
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
          <T small dim>Everything adds hits, explosions, wins and invites to the taps of the buttons.</T>
        </Card>
      </Section>

      <Section title="Controls">
        <Card>
          <Label>Button size</Label>
          <Segmented value={set.pad} onChange={(pad) => setSettings({ pad })} options={[['s', 'Small'], ['m', 'Medium'], ['l', 'Large']]} />
          <Toggle label="Left-handed" note="Puts A and B on the left and the pad on the right." value={set.lefty} onChange={(lefty) => setSettings({ lefty })} />
          <Label>Screen rotation</Label>
          <Segmented value={set.rotation} onChange={(rotation) => setSettings({ rotation })} options={[['auto', 'Auto'], ['portrait', 'Upright'], ['landscape', 'Sideways']]} />
          <T small dim>Auto turns with the phone, unless the phone&apos;s own rotation lock is on.</T>
        </Card>
      </Section>

      <Btn label="Reset all settings" tone="ghost" onPress={reset} />

      <Section title="About">
        <Card>
          <Btn label="Privacy policy" tone="ghost" hint="Opens the Project Retro website" onPress={() => openSite('/privacy')} />
          <Btn label="Terms" tone="ghost" hint="Opens the Project Retro website" onPress={() => openSite('/terms')} />
          <Btn label="Contact" tone="ghost" hint="Opens the Project Retro website" onPress={() => openSite('/contact')} />
          <T small dim>These open on the Project Retro website.</T>
        </Card>
      </Section>
      <T small dim style={{ textAlign: 'center' }}>Project Retro {Constants.expoConfig?.version ?? ''}{'\n'}Server {API}</T>
    </Screen>
  );
}
