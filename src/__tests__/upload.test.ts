/**
 * UPLOAD-v1: the `upload` copy group reaches the native module unchanged,
 * and the per-item upload fields on `UPLOAD_*` events are parsed leniently
 * (iOS strings, Android numbers, nothing from older native SDKs).
 */

const initializeMock = jest.fn();
const emitterAddListener = jest.fn();

jest.mock('react-native', () => ({
  NativeModules: {
    UseSenseModule: { initialize: initializeMock },
  },
  NativeEventEmitter: jest.fn().mockImplementation(() => ({
    addListener: emitterAddListener,
  })),
  Platform: {
    select: (obj: { default?: string }) => obj.default ?? '',
  },
}));

import { UseSense, parseUploadInfo, isUploadEventType, withUploadInfo } from '../index';
import type { FlowCopy, UploadCopy, UseSenseEvent } from '../index';

const ALL_KEYS: Required<UploadCopy> = {
  preparing: 'Getting your photo ready',
  sending: 'Sending your {item}',
  sendingSize: '{sent} of {total}',
  checking: 'Checking it can be read',
  checkingPhoto: 'Checking your photo',
  checkingHint: 'Usually under 10 seconds',
  checkingHintLong: 'This can take up to 20 seconds',
  added: 'Photo {n} added',
  documentAdded: 'Document received',
  slow: 'This is taking longer than usual',
  verySlow: 'Still sending. Keep waiting, or try again on a better connection.',
  keepWaiting: 'Keep waiting',
  offline: "You're offline. Your photos are saved and will send when you're back online.",
  failed: "Couldn't send this {item}. Your {item} is saved.",
  retry: 'Try again',
  retake: 'Retake photo {n}',
  cancel: 'Cancel',
  waiting: 'Finishing your uploads',
  summary: '{added} added · {sending} sending · {waiting} waiting',
  itemPhoto: 'photo',
  itemDocument: 'document',
  itemScan: 'scan',
};

describe('copy.upload', () => {
  beforeEach(() => {
    initializeMock.mockReset();
    initializeMock.mockResolvedValue(undefined);
  });

  it('forwards every SPEC key under branding.copy.upload', async () => {
    const copy: FlowCopy = {
      upload: ALL_KEYS,
      capture: { upload: { title: 'Uploading' } },
    };
    await UseSense.initialize({ apiKey: 'sk_sandbox_x', branding: { copy } });

    const sent = initializeMock.mock.calls[0][0];
    expect(sent.branding.copy.upload).toEqual(ALL_KEYS);
    expect(Object.keys(sent.branding.copy.upload)).toHaveLength(22);
    // The face-capture group is separate and untouched.
    expect(sent.branding.copy.capture.upload).toEqual({ title: 'Uploading' });
  });
});

describe('upload events', () => {
  it('knows the UPLOAD_* types', () => {
    expect(isUploadEventType('UPLOAD_STARTED')).toBe(true);
    expect(isUploadEventType('UPLOAD_PROGRESS')).toBe(true);
    expect(isUploadEventType('UPLOAD_COMPLETED')).toBe(true);
    expect(isUploadEventType('UPLOAD_FAILED')).toBe(true);
    expect(isUploadEventType('CAPTURE_STARTED')).toBe(false);
    expect(isUploadEventType(undefined)).toBe(false);
  });

  it('parses Android numbers and booleans', () => {
    expect(
      parseUploadInfo({
        item_id: 'doc-1',
        kind: 'proof_of_address',
        bytes_sent: 512000,
        bytes_total: 2048000,
        percent: 25,
      }),
    ).toEqual({
      itemId: 'doc-1',
      kind: 'proof_of_address',
      kindName: 'proof_of_address',
      bytesSent: 512000,
      bytesTotal: 2048000,
      percent: 25,
    });
  });

  it('parses iOS strings', () => {
    expect(
      parseUploadInfo({
        item_id: 'face',
        kind: 'face_scan',
        bytes_sent: '100',
        bytes_total: '400',
        percent: '25',
        retryable: 'false',
        reason: 'network',
      }),
    ).toEqual({
      itemId: 'face',
      kind: 'face_scan',
      kindName: 'face_scan',
      bytesSent: 100,
      bytesTotal: 400,
      percent: 25,
      reason: 'network',
      retryable: false,
    });
  });

  it('never throws on missing or odd fields (older native SDKs)', () => {
    expect(parseUploadInfo(undefined)).toEqual({});
    expect(parseUploadInfo(null)).toEqual({});
    expect(parseUploadInfo({ progress: '0.4' })).toEqual({});
    expect(
      parseUploadInfo({
        item_id: '',
        kind: 'hologram',
        bytes_sent: 'lots',
        percent: [1],
        retryable: 'maybe',
        reason: { nested: true },
      }),
    ).toEqual({ kindName: 'hologram' });
  });

  it('addListener adds the typed upload fields to UPLOAD_* events only', () => {
    emitterAddListener.mockReset();
    emitterAddListener.mockReturnValue({ remove: jest.fn() });
    const received: UseSenseEvent[] = [];
    UseSense.addListener((e) => received.push(e));
    const handler = emitterAddListener.mock.calls[0][1] as (e: UseSenseEvent) => void;

    handler({
      type: 'UPLOAD_FAILED',
      timestamp: 1,
      data: { item_id: 'door-2', kind: 'door_photo', reason: 'timeout', retryable: 'true' },
    });
    handler({ type: 'UPLOAD_PROGRESS', timestamp: 2, data: { progress: '0.5' } });
    handler({ type: 'CAPTURE_STARTED', timestamp: 3 });

    expect(received[0].type).toBe('UPLOAD_FAILED');
    expect(received[0].upload).toEqual({
      itemId: 'door-2',
      kind: 'door_photo',
      kindName: 'door_photo',
      reason: 'timeout',
      retryable: true,
    });
    // Older native SDK: the event still arrives, raw data intact.
    expect(received[1].upload).toEqual({});
    expect(received[1].data).toEqual({ progress: '0.5' });
    expect(received[2].upload).toBeUndefined();
  });

  it('withUploadInfo leaves other events as they are', () => {
    const e: UseSenseEvent = { type: 'DECISION_RECEIVED', timestamp: 1 };
    expect(withUploadInfo(e)).toBe(e);
  });
});
