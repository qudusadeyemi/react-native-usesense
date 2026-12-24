/**
 * Per-item upload events (UPLOAD-v1 spec section 5).
 *
 * From the native SDKs with the upload update, `UPLOAD_STARTED`,
 * `UPLOAD_PROGRESS` and `UPLOAD_COMPLETED` fire for every upload item, not
 * only the face scan, and `UPLOAD_FAILED` is new. Older native SDKs send none
 * of the per-item fields, iOS sends every value as a string and Android sends
 * numbers and booleans, so every field is optional and parsed leniently: a
 * missing or unreadable value is `undefined`, never an error.
 */

/** What an upload item carries (`kind` on the wire). */
export type UploadItemKind =
  | 'face_scan'
  | 'document'
  | 'proof_of_address'
  | 'frontage_photo'
  | 'door_photo'
  | 'door_keyframe'
  | 'video';

const KINDS: readonly string[] = [
  'face_scan',
  'document',
  'proof_of_address',
  'frontage_photo',
  'door_photo',
  'door_keyframe',
  'video',
];

/** The per-item fields of an `UPLOAD_*` event, typed. */
export interface UseSenseUploadInfo {
  /** Stable id of the item, the same on every event for that item. */
  itemId?: string;
  /** The item's kind, when it is one this version knows. */
  kind?: UploadItemKind;
  /** The raw `kind` value as sent, known or not. */
  kindName?: string;
  /** Bytes sent so far. */
  bytesSent?: number;
  /** Bytes to send in all. */
  bytesTotal?: number;
  /** Progress from 0 to 100. */
  percent?: number;
  /** Why the upload failed (`UPLOAD_FAILED` only). */
  reason?: string;
  /** Whether trying again may work (`UPLOAD_FAILED` only). */
  retryable?: boolean;
}

const UPLOAD_EVENTS: readonly string[] = [
  'UPLOAD_STARTED',
  'UPLOAD_PROGRESS',
  'UPLOAD_COMPLETED',
  'UPLOAD_FAILED',
];

/** Whether `type` is one of the `UPLOAD_*` event types. */
export function isUploadEventType(type: unknown): boolean {
  return typeof type === 'string' && UPLOAD_EVENTS.includes(type);
}

function str(v: unknown): string | undefined {
  if (v === null || v === undefined) return undefined;
  if (typeof v !== 'string' && typeof v !== 'number' && typeof v !== 'boolean') {
    return undefined;
  }
  const s = String(v);
  return s.length > 0 ? s : undefined;
}

function num(v: unknown): number | undefined {
  if (typeof v === 'number') return Number.isFinite(v) ? v : undefined;
  if (typeof v === 'string' && v.trim() !== '') {
    const n = Number(v);
    return Number.isFinite(n) ? n : undefined;
  }
  return undefined;
}

function bool(v: unknown): boolean | undefined {
  if (typeof v === 'boolean') return v;
  if (typeof v === 'number') return v !== 0;
  if (typeof v === 'string') {
    const s = v.toLowerCase();
    if (s === 'true' || s === '1') return true;
    if (s === 'false' || s === '0') return false;
  }
  return undefined;
}

/**
 * Reads the per-item upload fields from an event's `data`. Unset fields are
 * left out, so `{}` means the native SDK sent none (older SDKs).
 */
export function parseUploadInfo(data: unknown): UseSenseUploadInfo {
  const d = (data && typeof data === 'object' ? data : {}) as Record<string, unknown>;
  const kindName = str(d.kind);
  const info: UseSenseUploadInfo = {
    itemId: str(d.item_id),
    kind: kindName !== undefined && KINDS.includes(kindName)
      ? (kindName as UploadItemKind)
      : undefined,
    kindName,
    bytesSent: num(d.bytes_sent),
    bytesTotal: num(d.bytes_total),
    percent: num(d.percent),
    reason: str(d.reason),
    retryable: bool(d.retryable),
  };
  (Object.keys(info) as (keyof UseSenseUploadInfo)[]).forEach((k) => {
    if (info[k] === undefined) delete info[k];
  });
  return info;
}
