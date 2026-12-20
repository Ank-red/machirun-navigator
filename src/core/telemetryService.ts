/** オプトイン式 E2EE 移動ログ収集・封筒書き出し／送信サービス（既定 Fail-Closed） */

import { invoke } from "@tauri-apps/api/core";
import { TelemetryCollector } from "@ankred/toolkit-machirun/telemetry";
import type {
  EncryptedTelemetryEnvelope,
  PositionSample,
  TelemetryPublicKeyConfig,
} from "@ankred/toolkit-machirun";
import { IS_TAURI } from "./platform.ts";

/**
 * 公開鍵設定 JSON 文字列を検証・解析する
 */
export function parseTelemetryPublicKeyJson(
  rawJson: string,
): TelemetryPublicKeyConfig | null {
  const trimmed = rawJson.trim();
  if (!trimmed) return null;
  try {
    const parsed = JSON.parse(trimmed) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return null;
    }
    const obj = parsed as Record<string, unknown>;
    if (
      typeof obj.keyId === "string" &&
      obj.keyId.trim().length > 0 &&
      typeof obj.publicKeyBase64Url === "string" &&
      /^[A-Za-z0-9_-]+$/.test(obj.publicKeyBase64Url)
    ) {
      return {
        keyId: obj.keyId.trim(),
        publicKeyBase64Url: obj.publicKeyBase64Url,
      };
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * 暗号化済み移動ログ封筒を Tauri 保存ダイアログでローカルへ書き出す
 */
export async function exportTelemetryEnvelopeToFile(
  envelope: EncryptedTelemetryEnvelope,
): Promise<string | null> {
  if (!IS_TAURI) {
    throw new Error("移動ログ封筒の書き出しはデスクトップアプリ版専用です");
  }
  return invoke<string | null>("save_telemetry_envelope", {
    envelopeJson: JSON.stringify(envelope, null, 2),
  });
}

/**
 * 暗号化済み移動ログ封筒を HTTPS Drop Box URL へ POST 送信する
 */
export async function sendTelemetryEnvelopeToDropbox(
  endpointUrl: string,
  envelope: EncryptedTelemetryEnvelope,
): Promise<number> {
  if (!IS_TAURI) {
    throw new Error("移動ログ封筒の送信はデスクトップアプリ版専用です");
  }
  return invoke<number>("post_telemetry_envelope", {
    endpointUrl,
    envelopeJson: JSON.stringify(envelope),
  });
}

/**
 * 既定 `optedIn = false`（Fail-Closed）で移動ログ収集器を生成する
 */
export function createFailClosedTelemetryCollector(): TelemetryCollector {
  return new TelemetryCollector({
    optedIn: false,
    minDistanceM: 5,
    bucketDurationMs: 60_000,
    maxBufferSize: 500,
  });
}

/**
 * 同意済みかつデスクトップ環境の場合のみサンプルを記録する
 */
export function recordTelemetryIfAllowed(
  collector: TelemetryCollector,
  sample: PositionSample,
): boolean {
  if (!IS_TAURI || !collector.optedIn) {
    return false;
  }
  return collector.recordSample(sample);
}
