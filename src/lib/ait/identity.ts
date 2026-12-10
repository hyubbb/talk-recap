import "server-only";
import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
} from "node:crypto";
import { aitConfig } from "./config";
import { unavailable } from "./http";

function key() {
  const cfg = aitConfig();
  if (!cfg) throw unavailable();
  return createHash("sha256")
    .update(`ait-identity-v1:${cfg.orderSecret}`)
    .digest();
}

export function encryptIdentity(anonKey: string, orderNo: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(), iv);
  cipher.setAAD(Buffer.from(orderNo));
  const ciphertext = Buffer.concat([
    cipher.update(anonKey, "utf8"),
    cipher.final(),
  ]);
  return [iv, cipher.getAuthTag(), ciphertext]
    .map((part) => part.toString("base64url"))
    .join(".");
}

export function decryptIdentity(value: string, orderNo: string): string {
  try {
    const [iv, tag, ciphertext] = value
      .split(".")
      .map((part) => Buffer.from(part, "base64url"));
    const decipher = createDecipheriv("aes-256-gcm", key(), iv);
    decipher.setAAD(Buffer.from(orderNo));
    decipher.setAuthTag(tag);
    return Buffer.concat([
      decipher.update(ciphertext),
      decipher.final(),
    ]).toString("utf8");
  } catch {
    throw unavailable();
  }
}
