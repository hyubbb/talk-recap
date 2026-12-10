import "server-only";
import { getSupabase } from "@/lib/supabase/server";
import { unavailable } from "./http";

export async function checkReadiness(): Promise<void> {
  const db = getSupabase();
  if (!db) throw unavailable();
  const { error } = await db
    .from("orders")
    .select(
      "ait_synth_ready_at,ait_completed_at,ait_anon_key_encrypted,ait_chunk_hashes",
    )
    .limit(1);
  if (error) throw unavailable();
  const { data, error: rpcError } = await db.rpc("ait_ready");
  if (rpcError || data !== true) throw unavailable();
}
