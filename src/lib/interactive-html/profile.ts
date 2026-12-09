import { createHash } from "node:crypto";
import {
  adaptAuthorToolHtml,
  decodePublicHtmlBytes,
  INTERACTIVE_HTML_PROFILE,
  normalizePublicHtml,
  validateAndAdaptPublicHtmlBytes,
  validatePublicHtml,
  type ProfileIssue,
} from "./profileCore";

export {
  adaptAuthorToolHtml,
  decodePublicHtmlBytes,
  INTERACTIVE_HTML_PROFILE,
  normalizePublicHtml,
  validatePublicHtml,
  type ProfileIssue,
};

export type PreparedPublicHtml = {
  html: string;
  byteLength: number;
  sha256: string;
  adaptations: string[];
};

export type PrepareResult =
  | { ok: true; value: PreparedPublicHtml }
  | { ok: false; issues: ProfileIssue[] };

export function sha256Hex(value: string | Uint8Array): string {
  return createHash("sha256").update(value).digest("hex");
}

/**
 * 准备公开副本。`adapt: true` 时对已识别的作者工具做有界适配；
 * 服务端校验使用 `adapt: false`，避免把“适配”当作放行手段。
 */
export function preparePublicHtml(
  bytes: Uint8Array,
  options: { adapt: boolean },
): PrepareResult {
  const validated = validateAndAdaptPublicHtmlBytes(bytes, options);
  if (!validated.ok) return validated;
  return {
    ok: true,
    value: {
      html: validated.value.html,
      byteLength: validated.value.byteLength,
      sha256: sha256Hex(validated.value.bytes),
      adaptations: validated.value.adaptations,
    },
  };
}
