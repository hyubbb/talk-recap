import "server-only";
import { X509Certificate } from "node:crypto";
import { createSecureContext } from "node:tls";

export interface AitConfig {
  appName: string;
  products: { lite: string; full: string };
  cert: string;
  key: string;
  orderSecret: string;
}

export function aitConfig(): AitConfig | null {
  const appName = process.env.AIT_APP_NAME ?? "";
  const lite = process.env.AIT_LITE_SKU?.trim();
  const full = process.env.AIT_FULL_SKU?.trim();
  const cert = process.env.AIT_MTLS_CERT?.replace(/\\n/g, "\n");
  const key = process.env.AIT_MTLS_KEY?.replace(/\\n/g, "\n");
  const orderSecret = process.env.AIT_ORDER_SECRET;
  if (
    !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(appName) ||
    !lite ||
    !full ||
    lite === full ||
    !cert ||
    !key ||
    !orderSecret ||
    orderSecret.length < 32 ||
    !process.env.OPENAI_API_KEY ||
    (process.env.LLM_PROVIDER ?? "openai") !== "openai" ||
    !process.env.SUPABASE_URL ||
    !process.env.SUPABASE_SECRET_KEY ||
    process.env.PAYMENT_REQUIRED !== "1"
  )
    return null;
  try {
    const parsed = new X509Certificate(cert);
    if (
      !(Date.parse(parsed.validFrom) <= Date.now()) ||
      !(Date.parse(parsed.validTo) > Date.now())
    )
      return null;
    createSecureContext({ cert, key });
  } catch {
    return null;
  }
  return { appName, products: { lite, full }, cert, key, orderSecret };
}
