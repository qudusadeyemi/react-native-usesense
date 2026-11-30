import React, { useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  Alert,
  Switch,
  ActivityIndicator,
  ScrollView,
  Platform,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  UseSense,
  UseSenseError,
  UseSenseEnvironment,
  UseSenseFlows,
  FlowError,
  type SessionType,
} from 'react-native-usesense';
import type { Navigation } from '../navigation';
import { createTokenBody } from '../demoToken';

// Public API base for creating flow runs and for the SDK Flow runner. Sandbox
// vs production is selected by the API key + the x-environment header.
const API_BASE = 'https://api.usesense.ai';

type Props = {
  navigation: Navigation;
};

// AsyncStorage keys — match the semantics of iOS's @AppStorage("apiKey")
// and Android's SharedPreferences("api_key").
const STORAGE_KEY_API_KEY = 'usesense_example_api_key';
const STORAGE_KEY_USE_PRODUCTION = 'usesense_example_use_production';

export default function HomeScreen({ navigation }: Props) {
  const [apiKey, setApiKey] = useState('');
  const [apiKeyVisible, setApiKeyVisible] = useState(false);
  const [useProduction, setUseProduction] = useState(false);
  const [identityId, setIdentityId] = useState('');
  const [flowId, setFlowId] = useState('');
  const [clientToken, setClientToken] = useState('');
  const [tokenSessionType, setTokenSessionType] = useState<SessionType>('enrollment');
  const [remoteId, setRemoteId] = useState('');
  const [loading, setLoading] = useState(false);

  // Tracks the key the SDK is currently initialized for. If the user
  // changes the key (or flips the environment toggle), we force a
  // re-init on next tap so the new values take effect.
  const initializedForRef = useRef<string | null>(null);

  // Restore persisted state on first render.
  useEffect(() => {
    (async () => {
      try {
        const [storedKey, storedProd] = await Promise.all([
          AsyncStorage.getItem(STORAGE_KEY_API_KEY),
          AsyncStorage.getItem(STORAGE_KEY_USE_PRODUCTION),
        ]);
        if (storedKey) setApiKey(storedKey);
        if (storedProd === 'true') setUseProduction(true);
      } catch {
        // AsyncStorage read failures are non-fatal for the example
        // app — the user can just retype their key if persistence
        // didn't work on this device.
      }
    })();
  }, []);

  // Persist API key and environment as they change.
  useEffect(() => {
    AsyncStorage.setItem(STORAGE_KEY_API_KEY, apiKey).catch(() => {});
  }, [apiKey]);
  useEffect(() => {
    AsyncStorage.setItem(
      STORAGE_KEY_USE_PRODUCTION,
      useProduction ? 'true' : 'false',
    ).catch(() => {});
  }, [useProduction]);

  // Ensure the SDK is initialized with the currently-entered key
  // before starting a session. Returns `true` if the SDK is ready,
  // `false` if the key is empty or initialization fails.
  const ensureInitialized = async (): Promise<boolean> => {
    const trimmed = apiKey.trim();
    if (!trimmed) return false;
    const stateKey = `${trimmed}|${useProduction ? 'prod' : 'sandbox'}`;
    if (initializedForRef.current === stateKey) return true;
    try {
      await UseSense.initialize({
        apiKey: trimmed,
        environment: (useProduction
          ? 'production'
          : 'sandbox') as UseSenseEnvironment,
      });
      initializedForRef.current = stateKey;
      return true;
    } catch (err) {
      const e = err as UseSenseError;
      Alert.alert(
        'Initialization Failed',
        `${e.code ?? 'unknown'}: ${e.message ?? 'SDK could not be initialized.'}`,
      );
      return false;
    }
  };

  // Client-token sessions keep the API key off the device: initialize with
  // the environment only (no key). The token must match that environment.
  const ensureInitializedForToken = async (): Promise<boolean> => {
    const stateKey = `token|${useProduction ? 'prod' : 'sandbox'}`;
    if (initializedForRef.current === stateKey) return true;
    try {
      await UseSense.initialize({ environment: useProduction ? 'production' : 'sandbox' });
      initializedForRef.current = stateKey;
      return true;
    } catch (err) {
      const e = err as UseSenseError;
      Alert.alert('Initialization Failed', `${e.code ?? 'unknown'}: ${e.message ?? ''}`);
      return false;
    }
  };

  const showSessionError = (error: unknown) => {
    const err = error as UseSenseError;
    switch (err.code) {
      case 'USER_CANCELLED':
        // User cancelled: silent.
        break;
      case 'CAMERA_PERMISSION_DENIED':
        Alert.alert('Camera Required', 'Camera access is required for identity verification.');
        break;
      case 'NETWORK_ERROR':
      case 'NETWORK_TIMEOUT':
        Alert.alert('Network Error', 'Check your internet connection and try again.');
        break;
      default:
        Alert.alert(
          'Verification Failed',
          `${err.code ?? 'unknown'}: ${err.message ?? 'Session could not be completed.'}`,
        );
    }
  };

  // Stands in for YOUR server: in production your backend calls
  // POST /v1/sessions/create-token with its secret key and hands the app only
  // the single-use client_token. The example does it inline so the flow can be
  // tried end to end.
  const mintClientToken = async () => {
    const key = apiKey.trim();
    if (!key) {
      Alert.alert('API Key Required', 'Enter an API key to mint a demo client token, or paste a token.');
      return;
    }
    if (tokenSessionType === 'authentication' && !identityId.trim()) {
      Alert.alert('Identity ID Required', 'Enter an identity ID (Authentication card) for authentication tokens.');
      return;
    }
    setLoading(true);
    try {
      const res = await fetch(`${API_BASE}/v1/sessions/create-token`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': key,
          'x-environment': useProduction ? 'production' : 'sandbox',
        },
        // platform must be the device's: 'ios' or 'android' (the server 400s otherwise).
        body: JSON.stringify(createTokenBody(tokenSessionType, Platform.OS, identityId)),
      });
      if (!res.ok) {
        throw new Error(`Could not create a client token (HTTP ${res.status}): ${await res.text()}`);
      }
      const data = (await res.json()) as { client_token?: string };
      if (!data.client_token) throw new Error('No client_token in the response.');
      setClientToken(data.client_token);
    } catch (error) {
      Alert.alert('Token Failed', error instanceof Error ? error.message : String(error));
    } finally {
      setLoading(false);
    }
  };

  const handleTokenSession = async (embedded: boolean) => {
    const token = clientToken.trim();
    if (!token) return;
    if (!(await ensureInitializedForToken())) return;
    // Single-use: clear it so the next run takes a fresh token.
    setClientToken('');
    if (embedded) {
      navigation.navigate('EmbeddedCapture', {
        launch: { kind: 'token', clientToken: token, sessionType: tokenSessionType },
      });
      return;
    }
    setLoading(true);
    try {
      const result = await UseSense.startVerificationWithToken({
        clientToken: token,
        sessionType: tokenSessionType,
      });
      navigation.navigate('Result', { result });
    } catch (error) {
      showSessionError(error);
    } finally {
      setLoading(false);
    }
  };

  const handleEmbeddedEnrollment = async () => {
    if (!(await ensureInitialized())) return;
    navigation.navigate('EmbeddedCapture', {
      launch: { kind: 'request', request: { sessionType: 'enrollment' } },
    });
  };

  const handleRemote = async (kind: 'enrollment' | 'verification') => {
    const id = remoteId.trim();
    if (!id) return;
    if (!(await ensureInitialized())) return;
    setLoading(true);
    try {
      const { decision } =
        kind === 'enrollment'
          ? await UseSense.startRemoteEnrollment(id)
          : await UseSense.startRemoteVerification(id);
      Alert.alert(kind === 'enrollment' ? 'Remote Enrollment' : 'Remote Verification', `Decision: ${decision}`);
    } catch (error) {
      showSessionError(error);
    } finally {
      setLoading(false);
    }
  };

  const handleSession = async (
    sessionType: 'enrollment' | 'authentication',
  ) => {
    if (sessionType === 'authentication' && !identityId.trim()) {
      Alert.alert(
        'Identity ID Required',
        'Enter an identity ID for authentication sessions.',
      );
      return;
    }

    if (!(await ensureInitialized())) return;

    setLoading(true);
    try {
      const result = await UseSense.startVerification({
        sessionType,
        identityId:
          sessionType === 'authentication' ? identityId.trim() : undefined,
      });
      navigation.navigate('Result', { result });
    } catch (error) {
      showSessionError(error);
    } finally {
      setLoading(false);
    }
  };

  // Run a Flow. Flows are token-based and do NOT use UseSense.initialize: the
  // host backend creates the run and returns flowRunId + sdkToken. The example
  // does that inline with the API key so a developer can test a flow end to end,
  // then hands the minted credentials to the native Flow runner.
  const handleFlow = async () => {
    const key = apiKey.trim();
    const flow = flowId.trim();
    if (!key) {
      Alert.alert('API Key Required', 'Enter your API key to run a flow.');
      return;
    }
    if (!flow) {
      Alert.alert('Flow ID Required', 'Enter a Flow ID (looks like flw_...).');
      return;
    }

    setLoading(true);
    try {
      const res = await fetch(`${API_BASE}/v1/flow-runs`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': key,
          'x-environment': useProduction ? 'production' : 'sandbox',
        },
        body: JSON.stringify({
          flowId: flow,
          subject: { externalRef: 'react-native-demo-user' },
          mint_sdk_token: true,
          sdk_version: 'react-native-demo',
        }),
      });
      if (!res.ok) {
        throw new Error(
          `Could not create flow run (HTTP ${res.status}): ${await res.text()}`,
        );
      }
      const data = (await res.json()) as {
        flowRun: { id: string };
        sdkToken?: string;
      };
      if (!data.sdkToken) {
        throw new Error('No sdkToken returned (mint_sdk_token).');
      }

      const result = await UseSenseFlows.runFlow({
        flowRunId: data.flowRun.id,
        sdkToken: data.sdkToken,
        apiBaseUrl: API_BASE,
      });
      if (result.pendingReason === 'awaiting_observation') {
        // An address check now runs over the next few nights.
        navigation.navigate('Address');
        return;
      }
      Alert.alert(
        'Flow Finished',
        `State: ${result.state}${result.outcome ? `\nOutcome: ${result.outcome}` : ''}`,
      );
    } catch (error) {
      if (error instanceof FlowError) {
        if (error.code === 'cancelled') return; // user backed out — silent
        Alert.alert('Flow Failed', `${error.code}: ${error.message}`);
      } else {
        Alert.alert(
          'Flow Failed',
          error instanceof Error ? error.message : String(error),
        );
      }
    } finally {
      setLoading(false);
    }
  };

  const hasKey = apiKey.trim().length > 0;
  const hasToken = clientToken.trim().length > 0;
  const hasRemoteId = remoteId.trim().length > 0;

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={styles.content}
      keyboardShouldPersistTaps="handled"
    >
      <View style={styles.header}>
        <Text style={styles.title}>Human Presence Verification</Text>
        <Text style={styles.subtitle}>
          Verify that a real human is behind the camera
        </Text>
      </View>

      <View style={styles.card}>
        <Text style={styles.cardTitle}>Configuration</Text>

        {/* API key input — masked by default, persisted across launches. */}
        <View style={styles.inputRow}>
          <TextInput
            style={[styles.input, styles.inputFlex]}
            placeholder="API Key (sk_sandbox_... or sk_prod_...)"
            placeholderTextColor="#6B7280"
            value={apiKey}
            onChangeText={(text) => {
              setApiKey(text);
              // Force re-init on next tap if the key changed.
              initializedForRef.current = null;
            }}
            secureTextEntry={!apiKeyVisible}
            autoCapitalize="none"
            autoCorrect={false}
          />
          <TouchableOpacity
            onPress={() => setApiKeyVisible((v) => !v)}
            style={styles.eyeButton}
          >
            <Text style={styles.eyeButtonText}>
              {apiKeyVisible ? 'Hide' : 'Show'}
            </Text>
          </TouchableOpacity>
        </View>

        {/* Production / Sandbox toggle. */}
        <View style={styles.toggleRow}>
          <Text style={styles.toggleLabel}>Production</Text>
          <Switch
            value={useProduction}
            onValueChange={(v) => {
              setUseProduction(v);
              initializedForRef.current = null;
            }}
            trackColor={{ false: '#374151', true: '#4F7CFF' }}
          />
        </View>

        {!hasKey && (
          <Text style={styles.warning}>
            Enter your API key from watchtower.usesense.ai
          </Text>
        )}
      </View>

      <View style={styles.card}>
        <Text style={styles.cardTitle}>Enrollment</Text>
        <Text style={styles.cardDescription}>
          First-time face registration. Creates a new identity record after
          1:N duplicate scan.
        </Text>
        <TouchableOpacity
          style={[
            styles.button,
            styles.enrollButton,
            (!hasKey || loading) && styles.buttonDisabled,
          ]}
          onPress={() => handleSession('enrollment')}
          disabled={!hasKey || loading}
        >
          {loading ? (
            <ActivityIndicator color="#FFFFFF" />
          ) : (
            <Text style={styles.buttonText}>Enroll</Text>
          )}
        </TouchableOpacity>
        <TouchableOpacity
          style={[
            styles.button,
            styles.secondaryButton,
            (!hasKey || loading) && styles.buttonDisabled,
          ]}
          onPress={handleEmbeddedEnrollment}
          disabled={!hasKey || loading}
        >
          <Text style={styles.buttonText}>Enroll in this screen (embedded)</Text>
        </TouchableOpacity>
      </View>

      <View style={styles.card}>
        <Text style={styles.cardTitle}>Keep the API key off the device</Text>
        <Text style={styles.cardDescription}>
          Your server calls POST /v1/sessions/create-token and hands the app a
          single-use client token; the app never holds a key. Paste a token from
          your server, or mint a demo one with the API key above (standing in for
          your server).
        </Text>
        <View style={styles.segmentRow}>
          {(['enrollment', 'authentication', 'liveness'] as const).map((type) => (
            <TouchableOpacity
              key={type}
              style={[styles.segment, tokenSessionType === type && styles.segmentActive]}
              onPress={() => setTokenSessionType(type)}
            >
              <Text style={styles.segmentText}>{type}</Text>
            </TouchableOpacity>
          ))}
        </View>
        <TextInput
          style={styles.input}
          placeholder="Client token (cli_tok_...)"
          placeholderTextColor="#6B7280"
          value={clientToken}
          onChangeText={setClientToken}
          autoCapitalize="none"
          autoCorrect={false}
        />
        <TouchableOpacity
          style={[styles.button, styles.secondaryButton, (!hasKey || loading) && styles.buttonDisabled]}
          onPress={mintClientToken}
          disabled={!hasKey || loading}
        >
          <Text style={styles.buttonText}>Mint a demo token with my API key</Text>
        </TouchableOpacity>
        <View style={styles.buttonRow}>
          <TouchableOpacity
            style={[styles.button, styles.rowButton, styles.tokenButton, (!hasToken || loading) && styles.buttonDisabled]}
            onPress={() => handleTokenSession(false)}
            disabled={!hasToken || loading}
          >
            <Text style={styles.buttonText}>Full screen</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.button, styles.rowButton, styles.tokenButton, (!hasToken || loading) && styles.buttonDisabled]}
            onPress={() => handleTokenSession(true)}
            disabled={!hasToken || loading}
          >
            <Text style={styles.buttonText}>Embedded</Text>
          </TouchableOpacity>
        </View>
      </View>

      <View style={styles.card}>
        <Text style={styles.cardTitle}>Authentication</Text>
        <Text style={styles.cardDescription}>
          Verify a returning user against their enrolled face template
          (1:1 + 1:N).
        </Text>
        <TextInput
          style={styles.input}
          placeholder="Identity ID (e.g. idn_abc123)"
          placeholderTextColor="#6B7280"
          value={identityId}
          onChangeText={setIdentityId}
          autoCapitalize="none"
          autoCorrect={false}
        />
        <TouchableOpacity
          style={[
            styles.button,
            styles.authButton,
            (!hasKey || !identityId.trim() || loading) && styles.buttonDisabled,
          ]}
          onPress={() => handleSession('authentication')}
          disabled={!hasKey || !identityId.trim() || loading}
        >
          {loading ? (
            <ActivityIndicator color="#FFFFFF" />
          ) : (
            <Text style={styles.buttonText}>Authenticate</Text>
          )}
        </TouchableOpacity>
      </View>

      <View style={styles.card}>
        <Text style={styles.cardTitle}>Remote enrollment / verification</Text>
        <Text style={styles.cardDescription}>
          Run a hosted remote enrollment (enr_...) or remote verification by its
          ID, from a link your server or the dashboard created.
        </Text>
        <TextInput
          style={styles.input}
          placeholder="Remote enrollment or session ID"
          placeholderTextColor="#6B7280"
          value={remoteId}
          onChangeText={setRemoteId}
          autoCapitalize="none"
          autoCorrect={false}
        />
        <View style={styles.buttonRow}>
          <TouchableOpacity
            style={[styles.button, styles.rowButton, styles.remoteButton, (!hasKey || !hasRemoteId || loading) && styles.buttonDisabled]}
            onPress={() => handleRemote('enrollment')}
            disabled={!hasKey || !hasRemoteId || loading}
          >
            <Text style={styles.buttonText}>Enrollment</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.button, styles.rowButton, styles.remoteButton, (!hasKey || !hasRemoteId || loading) && styles.buttonDisabled]}
            onPress={() => handleRemote('verification')}
            disabled={!hasKey || !hasRemoteId || loading}
          >
            <Text style={styles.buttonText}>Verification</Text>
          </TouchableOpacity>
        </View>
      </View>

      <View style={styles.card}>
        <Text style={styles.cardTitle}>Run a Flow</Text>
        <Text style={styles.cardDescription}>
          Run an operator-authored Flow (e.g. document + face steps). The example
          creates the run with your API key, then launches the native Flow runner.
        </Text>
        <TextInput
          style={styles.input}
          placeholder="Flow ID (e.g. flw_abc123)"
          placeholderTextColor="#6B7280"
          value={flowId}
          onChangeText={setFlowId}
          autoCapitalize="none"
          autoCorrect={false}
        />
        <TouchableOpacity
          style={[
            styles.button,
            styles.flowButton,
            (!hasKey || !flowId.trim() || loading) && styles.buttonDisabled,
          ]}
          onPress={handleFlow}
          disabled={!hasKey || !flowId.trim() || loading}
        >
          {loading ? (
            <ActivityIndicator color="#FFFFFF" />
          ) : (
            <Text style={styles.buttonText}>Run a Flow</Text>
          )}
        </TouchableOpacity>
      </View>

      <TouchableOpacity
        style={styles.eventLogLink}
        onPress={() => navigation.navigate('DeviceCheck')}
      >
        <Text style={styles.eventLogLinkText}>Silent device check (Your KYC)</Text>
      </TouchableOpacity>

      <TouchableOpacity
        style={styles.eventLogLink}
        onPress={() => navigation.navigate('Address')}
      >
        <Text style={styles.eventLogLinkText}>Address check (Human at Address)</Text>
      </TouchableOpacity>

      <TouchableOpacity
        style={styles.eventLogLink}
        onPress={() => navigation.navigate('EventLog')}
      >
        <Text style={styles.eventLogLinkText}>View Event Log</Text>
      </TouchableOpacity>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#0F0F23' },
  content: { padding: 20 },
  header: { marginBottom: 24 },
  title: {
    fontSize: 22,
    fontWeight: '700',
    color: '#FFFFFF',
    marginBottom: 4,
  },
  subtitle: { fontSize: 14, color: '#9CA3AF' },
  card: {
    backgroundColor: '#1A1A2E',
    borderRadius: 12,
    padding: 20,
    marginBottom: 16,
  },
  cardTitle: {
    fontSize: 18,
    fontWeight: '600',
    color: '#FFFFFF',
    marginBottom: 8,
  },
  cardDescription: {
    fontSize: 13,
    color: '#9CA3AF',
    marginBottom: 16,
    lineHeight: 18,
  },
  inputRow: { flexDirection: 'row', alignItems: 'center' },
  inputFlex: { flex: 1 },
  input: {
    backgroundColor: '#0F0F23',
    borderRadius: 8,
    padding: 12,
    color: '#FFFFFF',
    fontSize: 14,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: '#2D2D44',
  },
  eyeButton: {
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginBottom: 12,
    marginLeft: 8,
    backgroundColor: '#0F0F23',
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#2D2D44',
  },
  eyeButtonText: { color: '#9CA3AF', fontSize: 12, fontWeight: '600' },
  toggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 4,
  },
  toggleLabel: { color: '#D1D5DB', fontSize: 14 },
  warning: {
    marginTop: 8,
    color: '#FBBF24',
    fontSize: 12,
  },
  button: { borderRadius: 8, padding: 14, alignItems: 'center' },
  enrollButton: { backgroundColor: '#4F7CFF' },
  authButton: { backgroundColor: '#00D4AA' },
  flowButton: { backgroundColor: '#A855F7' },
  tokenButton: { backgroundColor: '#F97316' },
  remoteButton: { backgroundColor: '#0EA5E9' },
  secondaryButton: { backgroundColor: '#2D2D44', marginTop: 8, marginBottom: 8 },
  buttonRow: { flexDirection: 'row', gap: 8 },
  rowButton: { flex: 1 },
  segmentRow: { flexDirection: 'row', gap: 6, marginBottom: 12 },
  segment: {
    flex: 1,
    paddingVertical: 8,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#2D2D44',
    alignItems: 'center',
  },
  segmentActive: { backgroundColor: '#2D2D44', borderColor: '#F97316' },
  segmentText: { color: '#FFFFFF', fontSize: 12 },
  buttonDisabled: { opacity: 0.4 },
  buttonText: { color: '#FFFFFF', fontSize: 16, fontWeight: '600' },
  eventLogLink: { alignItems: 'center', paddingVertical: 12 },
  eventLogLinkText: { color: '#818CF8', fontSize: 14, fontWeight: '500' },
});
