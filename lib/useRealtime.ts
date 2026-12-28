'use client';

import * as React from 'react';
import type { RealtimePostgresChangesPayload } from '@supabase/supabase-js';
import { createClient } from '@/lib/supabase/client';
import { generateUuid } from '@/lib/format';

export type RealtimeTable =
  | 'payments'
  | 'installments'
  | 'installment_fee_waivers'
  | 'installment_reschedule_logs'
  | 'subscription_credit_movements'
  | 'subscriptions'
  | 'consumers'
  | 'collectors'
  | 'products'
  | 'product_price_history'
  | 'packages'
  | 'package_items'
  | 'reward_payouts'
  | 'collector_reward_entries'
  | 'app_settings'
  | 'arisan_periods'
  | 'tenants'
  | 'profile_invitations'
  | 'profiles'
  | 'app_roles'
  | 'suppliers'
  | 'purchase_orders'
  | 'purchase_order_items'
  | 'inventory_movements'
  | 'package_deliveries'
  | 'app_messages'
  | 'app_message_reads';

export type RealtimeStatus = 'connecting' | 'subscribed' | 'error';

export type RealtimePayload = RealtimePostgresChangesPayload<Record<string, unknown>>;

/**
 * Hook langganan Supabase Realtime (postgres_changes) yang aman & efisien:
 * - Mematuhi RLS SELECT di Postgres (kolektor tidak pernah menerima event HPP atau tenant lain)
 * - Multiplex 1 channel per halaman untuk beberapa tabel sekaligus
 * - Debounce otomatis (default 450ms) agar transaksi multi-baris hanya memicu 1x silent refresh
 * - Opsional `onEvent` dipanggil langsung (tanpa debounce) dengan payload event untuk Toast instan
 * - Membersihkan channel & timer otomatis saat unmount
 */
export function useSupabaseRealtime(
  tables: readonly RealtimeTable[],
  onChange: () => void,
  options?: {
    debounceMs?: number;
    enabled?: boolean;
    onEvent?: (table: RealtimeTable, payload: RealtimePayload) => void;
  }
): RealtimeStatus {
  const debounceMs = options?.debounceMs ?? 450;
  const enabled = options?.enabled ?? true;
  const [status, setStatus] = React.useState<RealtimeStatus>('connecting');

  const onChangeRef = React.useRef(onChange);
  React.useEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);

  const onEventRef = React.useRef(options?.onEvent);
  React.useEffect(() => {
    onEventRef.current = options?.onEvent;
  }, [options?.onEvent]);

  const tablesKey = tables.join(',');

  React.useEffect(() => {
    if (!enabled || !tablesKey) return;

    const tableList = tablesKey.split(',') as RealtimeTable[];
    const supabase = createClient();
    const channelName = `rt-${tablesKey.replace(/,/g, '_')}-${generateUuid().slice(0, 8)}`;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const triggerDebounced = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        timer = null;
        onChangeRef.current();
      }, debounceMs);
    };

    const channel = supabase.channel(channelName);
    for (const tbl of tableList) {
      channel.on(
        'postgres_changes',
        { event: '*', schema: 'public', table: tbl },
        (payload) => {
          if (onEventRef.current) {
            try {
              onEventRef.current(tbl, payload as RealtimePayload);
            } catch {
              // Jangan biarkan error handler event memutus langganan
            }
          }
          triggerDebounced();
        }
      );
    }

    channel.subscribe((state) => {
      if (state === 'SUBSCRIBED') {
        setStatus('subscribed');
      } else if (state === 'CHANNEL_ERROR' || state === 'TIMED_OUT') {
        setStatus('error');
      } else {
        setStatus('connecting');
      }
    });

    return () => {
      if (timer) clearTimeout(timer);
      void supabase.removeChannel(channel);
    };
  }, [tablesKey, debounceMs, enabled]);

  return status;
}
