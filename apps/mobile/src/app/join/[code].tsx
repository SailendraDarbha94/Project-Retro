import { Redirect, useLocalSearchParams } from 'expo-router';

/** Opened by an invite link such as projectretro://join/ABCD. */
export default function JoinLink() {
  const { code } = useLocalSearchParams<{ code: string }>();
  const clean = String(code ?? '').toUpperCase();
  if (!/^[A-Z]{4}$/.test(clean)) return <Redirect href="/" />;
  return <Redirect href={{ pathname: '/room', params: { action: 'join', code: clean } }} />;
}
