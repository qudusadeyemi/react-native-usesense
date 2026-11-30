import React, { useCallback, useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import {
  AddressError,
  UseSenseAddress,
  type AddressObservationStatus,
} from 'react-native-usesense';

/**
 * Human at Address demo: the address check a Flow's observation step set up
 * on this phone, and the native progress screen.
 *
 * Behind a build flag until the native SDKs with the address module are
 * released: Android `useSenseAddress=true` in android/gradle.properties, iOS
 * `USESENSE_ADDRESS=1 pod install`, each with a native SDK that has the
 * module (see the example README). Without the flag the example builds as
 * before and this screen says the module is not in the build.
 *
 * The native configure lines are already in MainApplication.kt and
 * AppDelegate.mm.
 */
export default function AddressScreen() {
  const [available, setAvailable] = useState(false);
  const [status, setStatus] = useState<AddressObservationStatus | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(async () => {
    try {
      setStatus(await UseSenseAddress.status());
    } catch (e) {
      setMessage(e instanceof AddressError ? `${e.code}: ${e.message}` : String(e));
    }
  }, []);

  useEffect(() => {
    UseSenseAddress.isAvailable().then(setAvailable);
    refresh();
  }, [refresh]);

  const open = async () => {
    setBusy(true);
    setMessage(null);
    try {
      const r = await UseSenseAddress.open();
      if (!r.opened) setMessage('No address check runs on this phone.');
      setStatus(r.status);
    } catch (e) {
      setMessage(e instanceof AddressError ? `${e.code}: ${e.message}` : String(e));
    } finally {
      setBusy(false);
    }
  };

  const stop = async () => {
    setBusy(true);
    setMessage(null);
    try {
      await UseSenseAddress.stop();
      setMessage('Stopped.');
      await refresh();
    } catch (e) {
      setMessage(e instanceof AddressError ? `${e.code}: ${e.message}` : String(e));
    } finally {
      setBusy(false);
    }
  };

  const rows: [string, string][] = status
    ? [
        ['Window', status.windowId ?? 'unknown'],
        ['Route', status.route ?? 'unknown'],
        ['Collecting', status.collecting ? 'yes' : 'no'],
        ['Health', status.health ?? 'unknown'],
        ...(status.unitsNeeded != null
          ? [['Units', `${status.unitsConfirmed ?? 0} of ${status.unitsNeeded}`] as [string, string]]
          : []),
        ...(status.nextAction ? [['Next', status.nextAction] as [string, string]] : []),
        ...(status.endsAt ? [['Ends', new Date(status.endsAt).toLocaleString()] as [string, string]] : []),
        ...(status.notWorkingReason ? [['Not working', status.notWorkingReason] as [string, string]] : []),
      ]
    : [];

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      <Text style={styles.description}>
        A Flow with an address observation step ends in state pending (awaiting_observation). The
        phone then confirms the address over a few nights, or the person checks in.
      </Text>

      {!available ? (
        <Text style={styles.warning}>
          This build has no address module. Build with useSenseAddress=true (Android) or
          USESENSE_ADDRESS=1 pod install (iOS) against a native SDK that ships it.
        </Text>
      ) : status ? (
        <View style={styles.card}>
          {rows.map(([k, v]) => (
            <View key={k} style={styles.row}>
              <Text style={styles.key}>{k}</Text>
              <Text style={styles.value}>{v}</Text>
            </View>
          ))}
        </View>
      ) : (
        <Text style={styles.description}>No address check runs on this phone.</Text>
      )}

      <TouchableOpacity
        style={[styles.button, (busy || !available) && styles.disabled]}
        disabled={busy || !available}
        onPress={open}
      >
        <Text style={styles.buttonText}>Open</Text>
      </TouchableOpacity>
      <View style={styles.actions}>
        <TouchableOpacity
          style={[styles.button, styles.secondary, styles.flex, (busy || !available) && styles.disabled]}
          disabled={busy || !available}
          onPress={refresh}
        >
          <Text style={styles.buttonText}>Refresh</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.button, styles.secondary, styles.flex, (busy || !status) && styles.disabled]}
          disabled={busy || !status}
          onPress={stop}
        >
          <Text style={styles.buttonText}>Stop the check</Text>
        </TouchableOpacity>
      </View>
      {message ? <Text style={styles.message}>{message}</Text> : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#0F0F23' },
  content: { padding: 20 },
  description: { color: '#9CA3AF', fontSize: 13, lineHeight: 18, marginBottom: 16 },
  warning: { color: '#FBBF24', fontSize: 13, lineHeight: 18, marginBottom: 16 },
  card: { backgroundColor: '#1A1A2E', borderRadius: 8, padding: 12, marginBottom: 16 },
  row: { flexDirection: 'row', paddingVertical: 4 },
  key: { color: '#9CA3AF', width: 110, fontSize: 14 },
  value: { color: '#FFFFFF', flex: 1, fontSize: 14 },
  actions: { flexDirection: 'row', gap: 12, marginTop: 12 },
  flex: { flex: 1 },
  button: {
    backgroundColor: '#4F7CFF',
    borderRadius: 8,
    paddingVertical: 14,
    alignItems: 'center',
  },
  secondary: { backgroundColor: '#2D2D44' },
  disabled: { opacity: 0.5 },
  buttonText: { color: '#FFFFFF', fontWeight: '600' },
  message: { color: '#FFFFFF', fontSize: 13, marginTop: 16 },
});
