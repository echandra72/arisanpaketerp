export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "17.2"
  }
  public: {
    Tables: {
      app_message_reads: {
        Row: {
          message_id: string
          read_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          message_id: string
          read_at?: string
          user_id: string
        }
        Update: {
          message_id?: string
          read_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "app_message_reads_message_id_fkey"
            columns: ["message_id"]
            isOneToOne: false
            referencedRelation: "app_messages"
            referencedColumns: ["id"]
          },
        ]
      }
      app_messages: {
        Row: {
          body: string
          created_at: string
          id: string
          parent_id: string | null
          priority: string
          related_url: string | null
          sender_collector_id: string | null
          sender_name: string
          sender_role: Database["public"]["Enums"]["user_role_enum"]
          sender_tenant_id: string | null
          sender_user_id: string
          source_module: string
          subject: string
          target_collector_id: string | null
          target_label: string
          target_scope: string
          target_tenant_id: string | null
        }
        ComputedFields: never
        Insert: {
          body: string
          created_at?: string
          id?: string
          parent_id?: string | null
          priority?: string
          related_url?: string | null
          sender_collector_id?: string | null
          sender_name?: string
          sender_role?: Database["public"]["Enums"]["user_role_enum"]
          sender_tenant_id?: string | null
          sender_user_id?: string
          source_module?: string
          subject: string
          target_collector_id?: string | null
          target_label?: string
          target_scope: string
          target_tenant_id?: string | null
        }
        Update: {
          body?: string
          created_at?: string
          id?: string
          parent_id?: string | null
          priority?: string
          related_url?: string | null
          sender_collector_id?: string | null
          sender_name?: string
          sender_role?: Database["public"]["Enums"]["user_role_enum"]
          sender_tenant_id?: string | null
          sender_user_id?: string
          source_module?: string
          subject?: string
          target_collector_id?: string | null
          target_label?: string
          target_scope?: string
          target_tenant_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "app_messages_parent_id_fkey"
            columns: ["parent_id"]
            isOneToOne: false
            referencedRelation: "app_messages"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "app_messages_sender_collector_id_fkey"
            columns: ["sender_collector_id"]
            isOneToOne: false
            referencedRelation: "collectors"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "app_messages_sender_collector_id_fkey"
            columns: ["sender_collector_id"]
            isOneToOne: false
            referencedRelation: "v_collector_reward_summary"
            referencedColumns: ["collector_id"]
          },
          {
            foreignKeyName: "app_messages_sender_tenant_id_fkey"
            columns: ["sender_tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "app_messages_target_collector_id_fkey"
            columns: ["target_collector_id"]
            isOneToOne: false
            referencedRelation: "collectors"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "app_messages_target_collector_id_fkey"
            columns: ["target_collector_id"]
            isOneToOne: false
            referencedRelation: "v_collector_reward_summary"
            referencedColumns: ["collector_id"]
          },
          {
            foreignKeyName: "app_messages_target_tenant_id_fkey"
            columns: ["target_tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      app_roles: {
        Row: {
          base_role: Database["public"]["Enums"]["user_role_enum"]
          code: string
          created_at: string
          created_by: string | null
          description: string | null
          id: string
          is_active: boolean
          is_system: boolean
          level: string
          name: string
          permissions: NonNullable<Json>
          tenant_id: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          base_role: Database["public"]["Enums"]["user_role_enum"]
          code: string
          created_at?: string
          created_by?: string | null
          description?: string | null
          id?: string
          is_active?: boolean
          is_system?: boolean
          level: string
          name: string
          permissions?: NonNullable<Json>
          tenant_id?: string | null
          updated_at?: string
        }
        Update: {
          base_role?: Database["public"]["Enums"]["user_role_enum"]
          code?: string
          created_at?: string
          created_by?: string | null
          description?: string | null
          id?: string
          is_active?: boolean
          is_system?: boolean
          level?: string
          name?: string
          permissions?: NonNullable<Json>
          tenant_id?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "app_roles_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      app_settings: {
        Row: {
          active_period_id: string | null
          bank_interest_rate_annual: number
          bank_options: string[]
          created_at: string
          default_reward_rate: number
          grace_period_days: number
          late_fee_enabled: boolean
          late_fee_fixed_amount: number
          late_fee_max_amount: number | null
          late_fee_rate: number
          late_fee_type: Database["public"]["Enums"]["late_fee_type_enum"]
          reward_includes_late_fee: boolean
          tenant_id: string
          updated_at: string
          updated_by: string | null
          wa_custom_variables: NonNullable<Json>
          wa_hidden_system_vars: string[]
          wa_overdue_template: string
          wa_receipt_template: string
          wa_reminder_template: string
        }
        ComputedFields: never
        Insert: {
          active_period_id?: string | null
          bank_interest_rate_annual?: number
          bank_options?: string[]
          created_at?: string
          default_reward_rate?: number
          grace_period_days?: number
          late_fee_enabled?: boolean
          late_fee_fixed_amount?: number
          late_fee_max_amount?: number | null
          late_fee_rate?: number
          late_fee_type?: Database["public"]["Enums"]["late_fee_type_enum"]
          reward_includes_late_fee?: boolean
          tenant_id: string
          updated_at?: string
          updated_by?: string | null
          wa_custom_variables?: NonNullable<Json>
          wa_hidden_system_vars?: string[]
          wa_overdue_template?: string
          wa_receipt_template?: string
          wa_reminder_template?: string
        }
        Update: {
          active_period_id?: string | null
          bank_interest_rate_annual?: number
          bank_options?: string[]
          created_at?: string
          default_reward_rate?: number
          grace_period_days?: number
          late_fee_enabled?: boolean
          late_fee_fixed_amount?: number
          late_fee_max_amount?: number | null
          late_fee_rate?: number
          late_fee_type?: Database["public"]["Enums"]["late_fee_type_enum"]
          reward_includes_late_fee?: boolean
          tenant_id?: string
          updated_at?: string
          updated_by?: string | null
          wa_custom_variables?: NonNullable<Json>
          wa_hidden_system_vars?: string[]
          wa_overdue_template?: string
          wa_receipt_template?: string
          wa_reminder_template?: string
        }
        Relationships: [
          {
            foreignKeyName: "app_settings_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: true
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fk_app_settings_active_period"
            columns: ["tenant_id", "active_period_id"]
            isOneToOne: false
            referencedRelation: "arisan_periods"
            referencedColumns: ["tenant_id", "id"]
          },
        ]
      }
      arisan_periods: {
        Row: {
          code: string
          created_at: string
          id: string
          is_active: boolean
          name: string
          start_date: string
          target_delivery_date: string | null
          tenant_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          code: string
          created_at?: string
          id?: string
          is_active?: boolean
          name: string
          start_date: string
          target_delivery_date?: string | null
          tenant_id: string
          updated_at?: string
        }
        Update: {
          code?: string
          created_at?: string
          id?: string
          is_active?: boolean
          name?: string
          start_date?: string
          target_delivery_date?: string | null
          tenant_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "arisan_periods_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      collector_reward_entries: {
        Row: {
          amount: number
          base_amount: number
          collector_id: string
          created_at: string
          created_by: string | null
          entry_type: Database["public"]["Enums"]["reward_entry_type_enum"]
          id: string
          notes: string | null
          payment_id: string | null
          payout_id: string | null
          reference_entry_id: string | null
          reward_rate_applied: number | null
          subscription_id: string | null
          tenant_id: string
        }
        ComputedFields: never
        Insert: {
          amount: number
          base_amount?: number
          collector_id: string
          created_at?: string
          created_by?: string | null
          entry_type: Database["public"]["Enums"]["reward_entry_type_enum"]
          id?: string
          notes?: string | null
          payment_id?: string | null
          payout_id?: string | null
          reference_entry_id?: string | null
          reward_rate_applied?: number | null
          subscription_id?: string | null
          tenant_id: string
        }
        Update: {
          amount?: number
          base_amount?: number
          collector_id?: string
          created_at?: string
          created_by?: string | null
          entry_type?: Database["public"]["Enums"]["reward_entry_type_enum"]
          id?: string
          notes?: string | null
          payment_id?: string | null
          payout_id?: string | null
          reference_entry_id?: string | null
          reward_rate_applied?: number | null
          subscription_id?: string | null
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "collector_reward_entries_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fk_reward_entries_collector"
            columns: ["tenant_id", "collector_id"]
            isOneToOne: false
            referencedRelation: "collectors"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "fk_reward_entries_collector"
            columns: ["tenant_id", "collector_id"]
            isOneToOne: false
            referencedRelation: "v_collector_reward_summary"
            referencedColumns: ["tenant_id", "collector_id"]
          },
          {
            foreignKeyName: "fk_reward_entries_payment"
            columns: ["tenant_id", "payment_id"]
            isOneToOne: false
            referencedRelation: "payments"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "fk_reward_entries_payout"
            columns: ["tenant_id", "payout_id"]
            isOneToOne: false
            referencedRelation: "reward_payouts"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "fk_reward_entries_reference"
            columns: ["tenant_id", "reference_entry_id"]
            isOneToOne: false
            referencedRelation: "collector_reward_entries"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "fk_reward_entries_subscription"
            columns: ["tenant_id", "subscription_id"]
            isOneToOne: false
            referencedRelation: "subscriptions"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "fk_reward_entries_subscription"
            columns: ["tenant_id", "subscription_id"]
            isOneToOne: false
            referencedRelation: "v_price_impact_analysis"
            referencedColumns: ["tenant_id", "subscription_id"]
          },
          {
            foreignKeyName: "fk_reward_entries_subscription"
            columns: ["tenant_id", "subscription_id"]
            isOneToOne: false
            referencedRelation: "v_subscription_overview"
            referencedColumns: ["tenant_id", "subscription_id"]
          },
        ]
      }
      collectors: {
        Row: {
          address: string | null
          bank_account_name: string | null
          bank_account_no: string | null
          bank_name: string | null
          collector_code: string
          created_at: string
          custom_reward_rate: number | null
          full_name: string
          id: string
          is_active: boolean
          joined_at: string
          latitude: number | null
          longitude: number | null
          notes: string | null
          phone: string
          tenant_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          address?: string | null
          bank_account_name?: string | null
          bank_account_no?: string | null
          bank_name?: string | null
          collector_code: string
          created_at?: string
          custom_reward_rate?: number | null
          full_name: string
          id?: string
          is_active?: boolean
          joined_at?: string
          latitude?: number | null
          longitude?: number | null
          notes?: string | null
          phone: string
          tenant_id: string
          updated_at?: string
        }
        Update: {
          address?: string | null
          bank_account_name?: string | null
          bank_account_no?: string | null
          bank_name?: string | null
          collector_code?: string
          created_at?: string
          custom_reward_rate?: number | null
          full_name?: string
          id?: string
          is_active?: boolean
          joined_at?: string
          latitude?: number | null
          longitude?: number | null
          notes?: string | null
          phone?: string
          tenant_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "collectors_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      consumers: {
        Row: {
          address: string | null
          collector_id: string
          consumer_code: string
          created_at: string
          full_name: string
          id: string
          is_active: boolean
          latitude: number | null
          longitude: number | null
          notes: string | null
          phone: string
          tenant_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          address?: string | null
          collector_id: string
          consumer_code: string
          created_at?: string
          full_name: string
          id?: string
          is_active?: boolean
          latitude?: number | null
          longitude?: number | null
          notes?: string | null
          phone: string
          tenant_id: string
          updated_at?: string
        }
        Update: {
          address?: string | null
          collector_id?: string
          consumer_code?: string
          created_at?: string
          full_name?: string
          id?: string
          is_active?: boolean
          latitude?: number | null
          longitude?: number | null
          notes?: string | null
          phone?: string
          tenant_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "consumers_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fk_consumers_collector"
            columns: ["tenant_id", "collector_id"]
            isOneToOne: false
            referencedRelation: "collectors"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "fk_consumers_collector"
            columns: ["tenant_id", "collector_id"]
            isOneToOne: false
            referencedRelation: "v_collector_reward_summary"
            referencedColumns: ["tenant_id", "collector_id"]
          },
        ]
      }
      installment_fee_waivers: {
        Row: {
          id: string
          installment_id: string
          payment_id: string | null
          reason: string
          reversal_reason: string | null
          reversed_at: string | null
          reversed_by: string | null
          subscription_id: string
          tenant_id: string
          waived_amount: number
          waived_at: string
          waived_by: string | null
        }
        ComputedFields: never
        Insert: {
          id?: string
          installment_id: string
          payment_id?: string | null
          reason: string
          reversal_reason?: string | null
          reversed_at?: string | null
          reversed_by?: string | null
          subscription_id: string
          tenant_id: string
          waived_amount: number
          waived_at?: string
          waived_by?: string | null
        }
        Update: {
          id?: string
          installment_id?: string
          payment_id?: string | null
          reason?: string
          reversal_reason?: string | null
          reversed_at?: string | null
          reversed_by?: string | null
          subscription_id?: string
          tenant_id?: string
          waived_amount?: number
          waived_at?: string
          waived_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "fk_fee_waivers_installment"
            columns: ["tenant_id", "installment_id"]
            isOneToOne: false
            referencedRelation: "installments"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "fk_fee_waivers_installment"
            columns: ["tenant_id", "installment_id"]
            isOneToOne: false
            referencedRelation: "v_installment_aging"
            referencedColumns: ["tenant_id", "installment_id"]
          },
          {
            foreignKeyName: "fk_fee_waivers_payment"
            columns: ["tenant_id", "payment_id"]
            isOneToOne: false
            referencedRelation: "payments"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "fk_fee_waivers_subscription"
            columns: ["tenant_id", "subscription_id"]
            isOneToOne: false
            referencedRelation: "subscriptions"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "fk_fee_waivers_subscription"
            columns: ["tenant_id", "subscription_id"]
            isOneToOne: false
            referencedRelation: "v_price_impact_analysis"
            referencedColumns: ["tenant_id", "subscription_id"]
          },
          {
            foreignKeyName: "fk_fee_waivers_subscription"
            columns: ["tenant_id", "subscription_id"]
            isOneToOne: false
            referencedRelation: "v_subscription_overview"
            referencedColumns: ["tenant_id", "subscription_id"]
          },
          {
            foreignKeyName: "installment_fee_waivers_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      installment_reschedule_logs: {
        Row: {
          changed_by: string | null
          created_at: string
          id: string
          installment_id: string
          installment_no: number
          mode: string
          new_due_date: string
          old_due_date: string
          reason: string
          subscription_id: string
          tenant_id: string
        }
        ComputedFields: never
        Insert: {
          changed_by?: string | null
          created_at?: string
          id?: string
          installment_id: string
          installment_no: number
          mode: string
          new_due_date: string
          old_due_date: string
          reason: string
          subscription_id: string
          tenant_id: string
        }
        Update: {
          changed_by?: string | null
          created_at?: string
          id?: string
          installment_id?: string
          installment_no?: number
          mode?: string
          new_due_date?: string
          old_due_date?: string
          reason?: string
          subscription_id?: string
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "installment_reschedule_logs_installment_id_fkey"
            columns: ["installment_id"]
            isOneToOne: false
            referencedRelation: "installments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "installment_reschedule_logs_installment_id_fkey"
            columns: ["installment_id"]
            isOneToOne: false
            referencedRelation: "v_installment_aging"
            referencedColumns: ["installment_id"]
          },
          {
            foreignKeyName: "installment_reschedule_logs_subscription_id_fkey"
            columns: ["subscription_id"]
            isOneToOne: false
            referencedRelation: "subscriptions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "installment_reschedule_logs_subscription_id_fkey"
            columns: ["subscription_id"]
            isOneToOne: false
            referencedRelation: "v_price_impact_analysis"
            referencedColumns: ["subscription_id"]
          },
          {
            foreignKeyName: "installment_reschedule_logs_subscription_id_fkey"
            columns: ["subscription_id"]
            isOneToOne: false
            referencedRelation: "v_subscription_overview"
            referencedColumns: ["subscription_id"]
          },
          {
            foreignKeyName: "installment_reschedule_logs_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      installments: {
        Row: {
          amount_due: number
          amount_paid: number
          created_at: string
          due_date: string
          id: string
          installment_no: number
          is_down_payment: boolean | null
          late_fee_assessed: number
          late_fee_paid: number
          late_fee_waived: number
          paid_at: string | null
          status: Database["public"]["Enums"]["installment_status_enum"]
          subscription_id: string
          tenant_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          amount_due: number
          amount_paid?: number
          created_at?: string
          due_date: string
          id?: string
          installment_no: number
          is_down_payment?: never
          late_fee_assessed?: number
          late_fee_paid?: number
          late_fee_waived?: number
          paid_at?: string | null
          status?: Database["public"]["Enums"]["installment_status_enum"]
          subscription_id: string
          tenant_id: string
          updated_at?: string
        }
        Update: {
          amount_due?: number
          amount_paid?: number
          created_at?: string
          due_date?: string
          id?: string
          installment_no?: number
          is_down_payment?: never
          late_fee_assessed?: number
          late_fee_paid?: number
          late_fee_waived?: number
          paid_at?: string | null
          status?: Database["public"]["Enums"]["installment_status_enum"]
          subscription_id?: string
          tenant_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "fk_installments_subscription"
            columns: ["tenant_id", "subscription_id"]
            isOneToOne: false
            referencedRelation: "subscriptions"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "fk_installments_subscription"
            columns: ["tenant_id", "subscription_id"]
            isOneToOne: false
            referencedRelation: "v_price_impact_analysis"
            referencedColumns: ["tenant_id", "subscription_id"]
          },
          {
            foreignKeyName: "fk_installments_subscription"
            columns: ["tenant_id", "subscription_id"]
            isOneToOne: false
            referencedRelation: "v_subscription_overview"
            referencedColumns: ["tenant_id", "subscription_id"]
          },
          {
            foreignKeyName: "installments_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      inventory_movements: {
        Row: {
          created_at: string
          created_by: string | null
          expiry_date: string | null
          id: string
          movement_type: string
          notes: string | null
          product_id: string
          qty_delta: number
          reference_id: string | null
          reference_number: string
          reference_type: string
          tenant_id: string
          unit_cost: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          expiry_date?: string | null
          id?: string
          movement_type: string
          notes?: string | null
          product_id: string
          qty_delta: number
          reference_id?: string | null
          reference_number: string
          reference_type: string
          tenant_id: string
          unit_cost?: number
        }
        Update: {
          created_at?: string
          created_by?: string | null
          expiry_date?: string | null
          id?: string
          movement_type?: string
          notes?: string | null
          product_id?: string
          qty_delta?: number
          reference_id?: string | null
          reference_number?: string
          reference_type?: string
          tenant_id?: string
          unit_cost?: number
        }
        Relationships: [
          {
            foreignKeyName: "inventory_movements_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inventory_movements_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "v_inventory_stock_summary"
            referencedColumns: ["product_id"]
          },
          {
            foreignKeyName: "inventory_movements_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      package_deliveries: {
        Row: {
          bast_number: string
          batch_code: string | null
          collector_id: string
          consumer_id: string
          created_at: string
          created_by: string | null
          delivered_at: string | null
          delivered_by: string | null
          delivery_latitude: number | null
          delivery_longitude: number | null
          delivery_mode: string
          handed_to_collector_at: string | null
          id: string
          notes: string | null
          packed_at: string | null
          proof_photo_path: string | null
          recipient_name: string | null
          recipient_relation: string | null
          status: string
          stock_deducted: boolean
          subscription_id: string
          tenant_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          bast_number?: string
          batch_code?: string | null
          collector_id: string
          consumer_id: string
          created_at?: string
          created_by?: string | null
          delivered_at?: string | null
          delivered_by?: string | null
          delivery_latitude?: number | null
          delivery_longitude?: number | null
          delivery_mode?: string
          handed_to_collector_at?: string | null
          id?: string
          notes?: string | null
          packed_at?: string | null
          proof_photo_path?: string | null
          recipient_name?: string | null
          recipient_relation?: string | null
          status?: string
          stock_deducted?: boolean
          subscription_id: string
          tenant_id: string
          updated_at?: string
        }
        Update: {
          bast_number?: string
          batch_code?: string | null
          collector_id?: string
          consumer_id?: string
          created_at?: string
          created_by?: string | null
          delivered_at?: string | null
          delivered_by?: string | null
          delivery_latitude?: number | null
          delivery_longitude?: number | null
          delivery_mode?: string
          handed_to_collector_at?: string | null
          id?: string
          notes?: string | null
          packed_at?: string | null
          proof_photo_path?: string | null
          recipient_name?: string | null
          recipient_relation?: string | null
          status?: string
          stock_deducted?: boolean
          subscription_id?: string
          tenant_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "package_deliveries_collector_id_fkey"
            columns: ["collector_id"]
            isOneToOne: false
            referencedRelation: "collectors"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "package_deliveries_collector_id_fkey"
            columns: ["collector_id"]
            isOneToOne: false
            referencedRelation: "v_collector_reward_summary"
            referencedColumns: ["collector_id"]
          },
          {
            foreignKeyName: "package_deliveries_consumer_id_fkey"
            columns: ["consumer_id"]
            isOneToOne: false
            referencedRelation: "consumers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "package_deliveries_subscription_id_fkey"
            columns: ["subscription_id"]
            isOneToOne: true
            referencedRelation: "subscriptions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "package_deliveries_subscription_id_fkey"
            columns: ["subscription_id"]
            isOneToOne: true
            referencedRelation: "v_price_impact_analysis"
            referencedColumns: ["subscription_id"]
          },
          {
            foreignKeyName: "package_deliveries_subscription_id_fkey"
            columns: ["subscription_id"]
            isOneToOne: true
            referencedRelation: "v_subscription_overview"
            referencedColumns: ["subscription_id"]
          },
          {
            foreignKeyName: "package_deliveries_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      package_items: {
        Row: {
          created_at: string
          id: string
          package_id: string
          product_id: string
          product_name_cache: string
          product_unit_cache: Database["public"]["Enums"]["product_unit_enum"]
          qty: number
          tenant_id: string
          unit_sell_price: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          package_id: string
          product_id: string
          product_name_cache?: string
          product_unit_cache?: Database["public"]["Enums"]["product_unit_enum"]
          qty: number
          tenant_id: string
          unit_sell_price: number
          updated_at?: string
        }
        Update: {
          created_at?: string
          id?: string
          package_id?: string
          product_id?: string
          product_name_cache?: string
          product_unit_cache?: Database["public"]["Enums"]["product_unit_enum"]
          qty?: number
          tenant_id?: string
          unit_sell_price?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "fk_package_items_package"
            columns: ["tenant_id", "package_id"]
            isOneToOne: false
            referencedRelation: "packages"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "fk_package_items_package"
            columns: ["tenant_id", "package_id"]
            isOneToOne: false
            referencedRelation: "v_package_bom_summary"
            referencedColumns: ["tenant_id", "package_id"]
          },
          {
            foreignKeyName: "fk_package_items_product"
            columns: ["tenant_id", "product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "fk_package_items_product"
            columns: ["tenant_id", "product_id"]
            isOneToOne: false
            referencedRelation: "v_inventory_stock_summary"
            referencedColumns: ["tenant_id", "product_id"]
          },
          {
            foreignKeyName: "package_items_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      packages: {
        Row: {
          bundle_discount_amount: number
          code: string
          created_at: string
          description: string | null
          id: string
          is_active: boolean
          name: string
          period_id: string | null
          tenant_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          bundle_discount_amount?: number
          code: string
          created_at?: string
          description?: string | null
          id?: string
          is_active?: boolean
          name: string
          period_id?: string | null
          tenant_id: string
          updated_at?: string
        }
        Update: {
          bundle_discount_amount?: number
          code?: string
          created_at?: string
          description?: string | null
          id?: string
          is_active?: boolean
          name?: string
          period_id?: string | null
          tenant_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "fk_packages_period"
            columns: ["tenant_id", "period_id"]
            isOneToOne: false
            referencedRelation: "arisan_periods"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "packages_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      payment_allocations: {
        Row: {
          created_at: string
          id: string
          installment_id: string
          late_fee_allocated: number
          payment_id: string
          principal_allocated: number
          reversed_at: string | null
          subscription_id: string
          tenant_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          installment_id: string
          late_fee_allocated?: number
          payment_id: string
          principal_allocated?: number
          reversed_at?: string | null
          subscription_id: string
          tenant_id: string
        }
        Update: {
          created_at?: string
          id?: string
          installment_id?: string
          late_fee_allocated?: number
          payment_id?: string
          principal_allocated?: number
          reversed_at?: string | null
          subscription_id?: string
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "fk_payment_allocations_installment"
            columns: ["tenant_id", "installment_id"]
            isOneToOne: false
            referencedRelation: "installments"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "fk_payment_allocations_installment"
            columns: ["tenant_id", "installment_id"]
            isOneToOne: false
            referencedRelation: "v_installment_aging"
            referencedColumns: ["tenant_id", "installment_id"]
          },
          {
            foreignKeyName: "fk_payment_allocations_payment"
            columns: ["tenant_id", "payment_id"]
            isOneToOne: false
            referencedRelation: "payments"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "fk_payment_allocations_subscription"
            columns: ["tenant_id", "subscription_id"]
            isOneToOne: false
            referencedRelation: "subscriptions"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "fk_payment_allocations_subscription"
            columns: ["tenant_id", "subscription_id"]
            isOneToOne: false
            referencedRelation: "v_price_impact_analysis"
            referencedColumns: ["tenant_id", "subscription_id"]
          },
          {
            foreignKeyName: "fk_payment_allocations_subscription"
            columns: ["tenant_id", "subscription_id"]
            isOneToOne: false
            referencedRelation: "v_subscription_overview"
            referencedColumns: ["tenant_id", "subscription_id"]
          },
          {
            foreignKeyName: "payment_allocations_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      payments: {
        Row: {
          amount: number
          collector_id: string
          created_at: string
          id: string
          idempotency_key: string | null
          late_fee_allocated: number
          notes: string | null
          paid_at: string
          payment_method: Database["public"]["Enums"]["payment_method_enum"]
          principal_allocated: number
          proof_path: string | null
          receipt_number: string
          rejected_at: string | null
          rejected_by: string | null
          rejection_reason: string | null
          reversal_reason: string | null
          reversed_at: string | null
          reversed_by: string | null
          status: Database["public"]["Enums"]["payment_status_enum"]
          submitted_by: string | null
          subscription_id: string
          target_installment_id: string | null
          tenant_id: string
          unallocated_credit_amount: number
          updated_at: string
          verified_at: string | null
          verified_by: string | null
        }
        ComputedFields: never
        Insert: {
          amount: number
          collector_id: string
          created_at?: string
          id?: string
          idempotency_key?: string | null
          late_fee_allocated?: number
          notes?: string | null
          paid_at?: string
          payment_method: Database["public"]["Enums"]["payment_method_enum"]
          principal_allocated?: number
          proof_path?: string | null
          receipt_number: string
          rejected_at?: string | null
          rejected_by?: string | null
          rejection_reason?: string | null
          reversal_reason?: string | null
          reversed_at?: string | null
          reversed_by?: string | null
          status?: Database["public"]["Enums"]["payment_status_enum"]
          submitted_by?: string | null
          subscription_id: string
          target_installment_id?: string | null
          tenant_id: string
          unallocated_credit_amount?: number
          updated_at?: string
          verified_at?: string | null
          verified_by?: string | null
        }
        Update: {
          amount?: number
          collector_id?: string
          created_at?: string
          id?: string
          idempotency_key?: string | null
          late_fee_allocated?: number
          notes?: string | null
          paid_at?: string
          payment_method?: Database["public"]["Enums"]["payment_method_enum"]
          principal_allocated?: number
          proof_path?: string | null
          receipt_number?: string
          rejected_at?: string | null
          rejected_by?: string | null
          rejection_reason?: string | null
          reversal_reason?: string | null
          reversed_at?: string | null
          reversed_by?: string | null
          status?: Database["public"]["Enums"]["payment_status_enum"]
          submitted_by?: string | null
          subscription_id?: string
          target_installment_id?: string | null
          tenant_id?: string
          unallocated_credit_amount?: number
          updated_at?: string
          verified_at?: string | null
          verified_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "fk_payments_collector"
            columns: ["tenant_id", "collector_id"]
            isOneToOne: false
            referencedRelation: "collectors"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "fk_payments_collector"
            columns: ["tenant_id", "collector_id"]
            isOneToOne: false
            referencedRelation: "v_collector_reward_summary"
            referencedColumns: ["tenant_id", "collector_id"]
          },
          {
            foreignKeyName: "fk_payments_subscription"
            columns: ["tenant_id", "subscription_id"]
            isOneToOne: false
            referencedRelation: "subscriptions"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "fk_payments_subscription"
            columns: ["tenant_id", "subscription_id"]
            isOneToOne: false
            referencedRelation: "v_price_impact_analysis"
            referencedColumns: ["tenant_id", "subscription_id"]
          },
          {
            foreignKeyName: "fk_payments_subscription"
            columns: ["tenant_id", "subscription_id"]
            isOneToOne: false
            referencedRelation: "v_subscription_overview"
            referencedColumns: ["tenant_id", "subscription_id"]
          },
          {
            foreignKeyName: "fk_payments_target_installment"
            columns: ["tenant_id", "target_installment_id"]
            isOneToOne: false
            referencedRelation: "installments"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "fk_payments_target_installment"
            columns: ["tenant_id", "target_installment_id"]
            isOneToOne: false
            referencedRelation: "v_installment_aging"
            referencedColumns: ["tenant_id", "installment_id"]
          },
          {
            foreignKeyName: "payments_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      product_price_history: {
        Row: {
          changed_at: string
          changed_by: string | null
          id: string
          new_cost_price: number
          new_sell_price: number
          old_cost_price: number | null
          old_sell_price: number | null
          product_id: string
          reason: string | null
          tenant_id: string
        }
        ComputedFields: never
        Insert: {
          changed_at?: string
          changed_by?: string | null
          id?: string
          new_cost_price: number
          new_sell_price: number
          old_cost_price?: number | null
          old_sell_price?: number | null
          product_id: string
          reason?: string | null
          tenant_id: string
        }
        Update: {
          changed_at?: string
          changed_by?: string | null
          id?: string
          new_cost_price?: number
          new_sell_price?: number
          old_cost_price?: number | null
          old_sell_price?: number | null
          product_id?: string
          reason?: string | null
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "fk_price_history_product"
            columns: ["tenant_id", "product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "fk_price_history_product"
            columns: ["tenant_id", "product_id"]
            isOneToOne: false
            referencedRelation: "v_inventory_stock_summary"
            referencedColumns: ["tenant_id", "product_id"]
          },
          {
            foreignKeyName: "product_price_history_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      products: {
        Row: {
          category: Database["public"]["Enums"]["product_category_enum"]
          created_at: string
          current_cost_price: number
          estimated_sell_price: number
          id: string
          image_path: string | null
          is_active: boolean
          name: string
          notes: string | null
          sku: string
          tenant_id: string
          unit: Database["public"]["Enums"]["product_unit_enum"]
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          category: Database["public"]["Enums"]["product_category_enum"]
          created_at?: string
          current_cost_price: number
          estimated_sell_price: number
          id?: string
          image_path?: string | null
          is_active?: boolean
          name: string
          notes?: string | null
          sku: string
          tenant_id: string
          unit: Database["public"]["Enums"]["product_unit_enum"]
          updated_at?: string
        }
        Update: {
          category?: Database["public"]["Enums"]["product_category_enum"]
          created_at?: string
          current_cost_price?: number
          estimated_sell_price?: number
          id?: string
          image_path?: string | null
          is_active?: boolean
          name?: string
          notes?: string | null
          sku?: string
          tenant_id?: string
          unit?: Database["public"]["Enums"]["product_unit_enum"]
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "products_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      profile_invitations: {
        Row: {
          accepted_at: string | null
          collector_id: string | null
          created_at: string
          custom_role_id: string | null
          email: string
          expires_at: string
          full_name: string
          id: string
          invite_token: string
          invited_by: string | null
          menu_permissions: Json | null
          phone: string | null
          role: Database["public"]["Enums"]["user_role_enum"]
          tenant_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          accepted_at?: string | null
          collector_id?: string | null
          created_at?: string
          custom_role_id?: string | null
          email: string
          expires_at?: string
          full_name: string
          id?: string
          invite_token?: string
          invited_by?: string | null
          menu_permissions?: Json | null
          phone?: string | null
          role: Database["public"]["Enums"]["user_role_enum"]
          tenant_id: string
          updated_at?: string
        }
        Update: {
          accepted_at?: string | null
          collector_id?: string | null
          created_at?: string
          custom_role_id?: string | null
          email?: string
          expires_at?: string
          full_name?: string
          id?: string
          invite_token?: string
          invited_by?: string | null
          menu_permissions?: Json | null
          phone?: string | null
          role?: Database["public"]["Enums"]["user_role_enum"]
          tenant_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "fk_profile_invitations_collector"
            columns: ["tenant_id", "collector_id"]
            isOneToOne: false
            referencedRelation: "collectors"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "fk_profile_invitations_collector"
            columns: ["tenant_id", "collector_id"]
            isOneToOne: false
            referencedRelation: "v_collector_reward_summary"
            referencedColumns: ["tenant_id", "collector_id"]
          },
          {
            foreignKeyName: "profile_invitations_custom_role_id_fkey"
            columns: ["custom_role_id"]
            isOneToOne: false
            referencedRelation: "app_roles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "profile_invitations_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      profiles: {
        Row: {
          collector_id: string | null
          created_at: string
          custom_role_id: string | null
          email: string | null
          full_name: string
          id: string
          is_active: boolean
          menu_permissions: Json | null
          phone: string | null
          role: Database["public"]["Enums"]["user_role_enum"]
          tenant_id: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          collector_id?: string | null
          created_at?: string
          custom_role_id?: string | null
          email?: string | null
          full_name: string
          id: string
          is_active?: boolean
          menu_permissions?: Json | null
          phone?: string | null
          role: Database["public"]["Enums"]["user_role_enum"]
          tenant_id?: string | null
          updated_at?: string
        }
        Update: {
          collector_id?: string | null
          created_at?: string
          custom_role_id?: string | null
          email?: string | null
          full_name?: string
          id?: string
          is_active?: boolean
          menu_permissions?: Json | null
          phone?: string | null
          role?: Database["public"]["Enums"]["user_role_enum"]
          tenant_id?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "fk_profiles_collector"
            columns: ["tenant_id", "collector_id"]
            isOneToOne: false
            referencedRelation: "collectors"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "fk_profiles_collector"
            columns: ["tenant_id", "collector_id"]
            isOneToOne: false
            referencedRelation: "v_collector_reward_summary"
            referencedColumns: ["tenant_id", "collector_id"]
          },
          {
            foreignKeyName: "profiles_custom_role_id_fkey"
            columns: ["custom_role_id"]
            isOneToOne: false
            referencedRelation: "app_roles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "profiles_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      purchase_order_items: {
        Row: {
          created_at: string
          expiry_date: string | null
          id: string
          notes: string | null
          product_id: string
          purchase_order_id: string
          qty_ordered: number
          qty_received: number
          tenant_id: string
          unit_cost_actual: number | null
          unit_cost_estimated: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          expiry_date?: string | null
          id?: string
          notes?: string | null
          product_id: string
          purchase_order_id: string
          qty_ordered: number
          qty_received?: number
          tenant_id: string
          unit_cost_actual?: number | null
          unit_cost_estimated: number
          updated_at?: string
        }
        Update: {
          created_at?: string
          expiry_date?: string | null
          id?: string
          notes?: string | null
          product_id?: string
          purchase_order_id?: string
          qty_ordered?: number
          qty_received?: number
          tenant_id?: string
          unit_cost_actual?: number | null
          unit_cost_estimated?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "purchase_order_items_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "purchase_order_items_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "v_inventory_stock_summary"
            referencedColumns: ["product_id"]
          },
          {
            foreignKeyName: "purchase_order_items_purchase_order_id_fkey"
            columns: ["purchase_order_id"]
            isOneToOne: false
            referencedRelation: "purchase_orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "purchase_order_items_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      purchase_orders: {
        Row: {
          created_at: string
          created_by: string | null
          expected_delivery_date: string | null
          id: string
          invoice_proof_path: string | null
          notes: string | null
          order_date: string
          paid_amount: number
          payment_status: string
          period_id: string | null
          po_number: string
          received_amount: number
          status: string
          supplier_id: string
          tenant_id: string
          total_amount: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          expected_delivery_date?: string | null
          id?: string
          invoice_proof_path?: string | null
          notes?: string | null
          order_date?: string
          paid_amount?: number
          payment_status?: string
          period_id?: string | null
          po_number?: string
          received_amount?: number
          status?: string
          supplier_id: string
          tenant_id: string
          total_amount?: number
          updated_at?: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          expected_delivery_date?: string | null
          id?: string
          invoice_proof_path?: string | null
          notes?: string | null
          order_date?: string
          paid_amount?: number
          payment_status?: string
          period_id?: string | null
          po_number?: string
          received_amount?: number
          status?: string
          supplier_id?: string
          tenant_id?: string
          total_amount?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "purchase_orders_period_id_fkey"
            columns: ["period_id"]
            isOneToOne: false
            referencedRelation: "arisan_periods"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "purchase_orders_supplier_id_fkey"
            columns: ["supplier_id"]
            isOneToOne: false
            referencedRelation: "suppliers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "purchase_orders_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      reward_payouts: {
        Row: {
          amount: number
          approved_at: string | null
          approved_by: string | null
          bank_account_name_snapshot: string | null
          bank_account_no_snapshot: string | null
          bank_name_snapshot: string | null
          collector_id: string
          created_at: string
          id: string
          idempotency_key: string | null
          notes: string | null
          paid_at: string | null
          paid_by: string | null
          payout_number: string
          proof_path: string | null
          rejected_at: string | null
          rejected_by: string | null
          rejection_reason: string | null
          requested_at: string
          requested_by: string | null
          status: Database["public"]["Enums"]["payout_status_enum"]
          tenant_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          amount: number
          approved_at?: string | null
          approved_by?: string | null
          bank_account_name_snapshot?: string | null
          bank_account_no_snapshot?: string | null
          bank_name_snapshot?: string | null
          collector_id: string
          created_at?: string
          id?: string
          idempotency_key?: string | null
          notes?: string | null
          paid_at?: string | null
          paid_by?: string | null
          payout_number: string
          proof_path?: string | null
          rejected_at?: string | null
          rejected_by?: string | null
          rejection_reason?: string | null
          requested_at?: string
          requested_by?: string | null
          status?: Database["public"]["Enums"]["payout_status_enum"]
          tenant_id: string
          updated_at?: string
        }
        Update: {
          amount?: number
          approved_at?: string | null
          approved_by?: string | null
          bank_account_name_snapshot?: string | null
          bank_account_no_snapshot?: string | null
          bank_name_snapshot?: string | null
          collector_id?: string
          created_at?: string
          id?: string
          idempotency_key?: string | null
          notes?: string | null
          paid_at?: string | null
          paid_by?: string | null
          payout_number?: string
          proof_path?: string | null
          rejected_at?: string | null
          rejected_by?: string | null
          rejection_reason?: string | null
          requested_at?: string
          requested_by?: string | null
          status?: Database["public"]["Enums"]["payout_status_enum"]
          tenant_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "fk_reward_payouts_collector"
            columns: ["tenant_id", "collector_id"]
            isOneToOne: false
            referencedRelation: "collectors"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "fk_reward_payouts_collector"
            columns: ["tenant_id", "collector_id"]
            isOneToOne: false
            referencedRelation: "v_collector_reward_summary"
            referencedColumns: ["tenant_id", "collector_id"]
          },
          {
            foreignKeyName: "reward_payouts_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      subscription_credit_movements: {
        Row: {
          amount: number
          created_at: string
          created_by: string | null
          id: string
          idempotency_key: string | null
          movement_type: Database["public"]["Enums"]["credit_movement_type_enum"]
          payment_id: string | null
          proof_path: string | null
          reason: string | null
          refund_method:
            | Database["public"]["Enums"]["refund_method_enum"]
            | null
          subscription_id: string
          target_subscription_id: string | null
          tenant_id: string
        }
        ComputedFields: never
        Insert: {
          amount: number
          created_at?: string
          created_by?: string | null
          id?: string
          idempotency_key?: string | null
          movement_type: Database["public"]["Enums"]["credit_movement_type_enum"]
          payment_id?: string | null
          proof_path?: string | null
          reason?: string | null
          refund_method?:
            | Database["public"]["Enums"]["refund_method_enum"]
            | null
          subscription_id: string
          target_subscription_id?: string | null
          tenant_id: string
        }
        Update: {
          amount?: number
          created_at?: string
          created_by?: string | null
          id?: string
          idempotency_key?: string | null
          movement_type?: Database["public"]["Enums"]["credit_movement_type_enum"]
          payment_id?: string | null
          proof_path?: string | null
          reason?: string | null
          refund_method?:
            | Database["public"]["Enums"]["refund_method_enum"]
            | null
          subscription_id?: string
          target_subscription_id?: string | null
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "fk_credit_mov_payment"
            columns: ["tenant_id", "payment_id"]
            isOneToOne: false
            referencedRelation: "payments"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "fk_credit_mov_subscription"
            columns: ["tenant_id", "subscription_id"]
            isOneToOne: false
            referencedRelation: "subscriptions"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "fk_credit_mov_subscription"
            columns: ["tenant_id", "subscription_id"]
            isOneToOne: false
            referencedRelation: "v_price_impact_analysis"
            referencedColumns: ["tenant_id", "subscription_id"]
          },
          {
            foreignKeyName: "fk_credit_mov_subscription"
            columns: ["tenant_id", "subscription_id"]
            isOneToOne: false
            referencedRelation: "v_subscription_overview"
            referencedColumns: ["tenant_id", "subscription_id"]
          },
          {
            foreignKeyName: "subscription_credit_movements_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      subscription_items: {
        Row: {
          created_at: string
          id: string
          locked_subtotal_cost: number | null
          locked_subtotal_sell: number | null
          locked_unit_cost_price: number
          locked_unit_sell_price: number
          product_id: string
          product_name: string
          product_sku: string
          product_unit: Database["public"]["Enums"]["product_unit_enum"]
          qty: number
          subscription_id: string
          tenant_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          locked_subtotal_cost?: never
          locked_subtotal_sell?: never
          locked_unit_cost_price: number
          locked_unit_sell_price: number
          product_id: string
          product_name: string
          product_sku: string
          product_unit: Database["public"]["Enums"]["product_unit_enum"]
          qty: number
          subscription_id: string
          tenant_id: string
        }
        Update: {
          created_at?: string
          id?: string
          locked_subtotal_cost?: never
          locked_subtotal_sell?: never
          locked_unit_cost_price?: number
          locked_unit_sell_price?: number
          product_id?: string
          product_name?: string
          product_sku?: string
          product_unit?: Database["public"]["Enums"]["product_unit_enum"]
          qty?: number
          subscription_id?: string
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "fk_subscription_items_product"
            columns: ["tenant_id", "product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "fk_subscription_items_product"
            columns: ["tenant_id", "product_id"]
            isOneToOne: false
            referencedRelation: "v_inventory_stock_summary"
            referencedColumns: ["tenant_id", "product_id"]
          },
          {
            foreignKeyName: "fk_subscription_items_subscription"
            columns: ["tenant_id", "subscription_id"]
            isOneToOne: false
            referencedRelation: "subscriptions"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "fk_subscription_items_subscription"
            columns: ["tenant_id", "subscription_id"]
            isOneToOne: false
            referencedRelation: "v_price_impact_analysis"
            referencedColumns: ["tenant_id", "subscription_id"]
          },
          {
            foreignKeyName: "fk_subscription_items_subscription"
            columns: ["tenant_id", "subscription_id"]
            isOneToOne: false
            referencedRelation: "v_subscription_overview"
            referencedColumns: ["tenant_id", "subscription_id"]
          },
          {
            foreignKeyName: "subscription_items_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      subscriptions: {
        Row: {
          bundle_discount_snapshot: number
          cancellation_reason: string | null
          cancelled_at: string | null
          collector_id: string
          completed_at: string | null
          consumer_id: string
          contract_number: string
          created_at: string
          created_by: string | null
          credit_balance: number
          delivered_at: string | null
          down_payment_amount: number
          expected_reward_amount: number
          first_due_date: string
          fulfillment_status: Database["public"]["Enums"]["fulfillment_status_enum"]
          id: string
          idempotency_key: string | null
          notes: string | null
          package_id: string
          package_name_snapshot: string
          period_id: string | null
          reward_includes_late_fee: boolean
          reward_rate: number
          start_date: string
          status: Database["public"]["Enums"]["subscription_status_enum"]
          tenant_id: string
          tenor_months: number
          total_package_price: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          bundle_discount_snapshot?: number
          cancellation_reason?: string | null
          cancelled_at?: string | null
          collector_id: string
          completed_at?: string | null
          consumer_id: string
          contract_number: string
          created_at?: string
          created_by?: string | null
          credit_balance?: number
          delivered_at?: string | null
          down_payment_amount?: number
          expected_reward_amount: number
          first_due_date: string
          fulfillment_status?: Database["public"]["Enums"]["fulfillment_status_enum"]
          id?: string
          idempotency_key?: string | null
          notes?: string | null
          package_id: string
          package_name_snapshot: string
          period_id?: string | null
          reward_includes_late_fee?: boolean
          reward_rate: number
          start_date: string
          status?: Database["public"]["Enums"]["subscription_status_enum"]
          tenant_id: string
          tenor_months: number
          total_package_price: number
          updated_at?: string
        }
        Update: {
          bundle_discount_snapshot?: number
          cancellation_reason?: string | null
          cancelled_at?: string | null
          collector_id?: string
          completed_at?: string | null
          consumer_id?: string
          contract_number?: string
          created_at?: string
          created_by?: string | null
          credit_balance?: number
          delivered_at?: string | null
          down_payment_amount?: number
          expected_reward_amount?: number
          first_due_date?: string
          fulfillment_status?: Database["public"]["Enums"]["fulfillment_status_enum"]
          id?: string
          idempotency_key?: string | null
          notes?: string | null
          package_id?: string
          package_name_snapshot?: string
          period_id?: string | null
          reward_includes_late_fee?: boolean
          reward_rate?: number
          start_date?: string
          status?: Database["public"]["Enums"]["subscription_status_enum"]
          tenant_id?: string
          tenor_months?: number
          total_package_price?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "fk_subscriptions_collector"
            columns: ["tenant_id", "collector_id"]
            isOneToOne: false
            referencedRelation: "collectors"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "fk_subscriptions_collector"
            columns: ["tenant_id", "collector_id"]
            isOneToOne: false
            referencedRelation: "v_collector_reward_summary"
            referencedColumns: ["tenant_id", "collector_id"]
          },
          {
            foreignKeyName: "fk_subscriptions_consumer"
            columns: ["tenant_id", "consumer_id"]
            isOneToOne: false
            referencedRelation: "consumers"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "fk_subscriptions_package"
            columns: ["tenant_id", "package_id"]
            isOneToOne: false
            referencedRelation: "packages"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "fk_subscriptions_package"
            columns: ["tenant_id", "package_id"]
            isOneToOne: false
            referencedRelation: "v_package_bom_summary"
            referencedColumns: ["tenant_id", "package_id"]
          },
          {
            foreignKeyName: "fk_subscriptions_period"
            columns: ["tenant_id", "period_id"]
            isOneToOne: false
            referencedRelation: "arisan_periods"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "subscriptions_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      suppliers: {
        Row: {
          address: string | null
          bank_account_name: string | null
          bank_account_no: string | null
          bank_name: string | null
          contact_name: string | null
          created_at: string
          id: string
          is_active: boolean
          name: string
          notes: string | null
          payment_terms: string
          phone: string | null
          supplier_code: string
          tenant_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          address?: string | null
          bank_account_name?: string | null
          bank_account_no?: string | null
          bank_name?: string | null
          contact_name?: string | null
          created_at?: string
          id?: string
          is_active?: boolean
          name: string
          notes?: string | null
          payment_terms?: string
          phone?: string | null
          supplier_code?: string
          tenant_id: string
          updated_at?: string
        }
        Update: {
          address?: string | null
          bank_account_name?: string | null
          bank_account_no?: string | null
          bank_name?: string | null
          contact_name?: string | null
          created_at?: string
          id?: string
          is_active?: boolean
          name?: string
          notes?: string | null
          payment_terms?: string
          phone?: string | null
          supplier_code?: string
          tenant_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "suppliers_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      tenant_sequences: {
        Row: {
          last_value: number
          seq_key: string
          tenant_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          last_value?: number
          seq_key: string
          tenant_id: string
          updated_at?: string
        }
        Update: {
          last_value?: number
          seq_key?: string
          tenant_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "tenant_sequences_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      tenants: {
        Row: {
          address: string | null
          created_at: string
          id: string
          name: string
          owner_contact_name: string | null
          owner_contact_phone: string | null
          slug: string
          status: Database["public"]["Enums"]["tenant_status_enum"]
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          address?: string | null
          created_at?: string
          id?: string
          name: string
          owner_contact_name?: string | null
          owner_contact_phone?: string | null
          slug: string
          status?: Database["public"]["Enums"]["tenant_status_enum"]
          updated_at?: string
        }
        Update: {
          address?: string | null
          created_at?: string
          id?: string
          name?: string
          owner_contact_name?: string | null
          owner_contact_phone?: string | null
          slug?: string
          status?: Database["public"]["Enums"]["tenant_status_enum"]
          updated_at?: string
        }
        Relationships: []
      }
    }
    Views: {
      v_aging_summary_by_tenant: {
        Row: {
          aging_bucket: string | null
          installment_count: number | null
          subscription_count: number | null
          tenant_id: string | null
          total_late_fee_due: number | null
          total_outstanding: number | null
          total_remaining_principal: number | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: "installments_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      v_collector_reward_summary: {
        Row: {
          available_balance: number | null
          collector_code: string | null
          collector_id: string | null
          collector_name: string | null
          collector_phone: string | null
          is_active: boolean | null
          ledger_balance: number | null
          open_payout_request_count: number | null
          paid_out_reward_amount: number | null
          payout_reserved_amount: number | null
          pending_payment_amount: number | null
          pending_payment_count: number | null
          pending_reward_amount: number | null
          tenant_id: string | null
          total_adjustment_reward: number | null
          total_credited_reward: number | null
          total_reversed_reward: number | null
          withdrawable_balance: number | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: "collectors_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      v_installment_aging: {
        Row: {
          aging_bucket: string | null
          amount_due: number | null
          amount_paid: number | null
          collector_code: string | null
          collector_id: string | null
          collector_name: string | null
          consumer_code: string | null
          consumer_id: string | null
          consumer_name: string | null
          consumer_phone: string | null
          contract_number: string | null
          days_overdue: number | null
          due_date: string | null
          fulfillment_status:
            | Database["public"]["Enums"]["fulfillment_status_enum"]
            | null
          gross_late_fee: number | null
          installment_id: string | null
          installment_no: number | null
          installment_status:
            | Database["public"]["Enums"]["installment_status_enum"]
            | null
          is_down_payment: boolean | null
          late_fee_paid: number | null
          late_fee_waived: number | null
          net_late_fee_due: number | null
          package_id: string | null
          package_name: string | null
          paid_at: string | null
          period_id: string | null
          remaining_principal: number | null
          subscription_id: string | null
          subscription_status:
            | Database["public"]["Enums"]["subscription_status_enum"]
            | null
          tenant_id: string | null
          tenor_months: number | null
          total_amount_outstanding: number | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: "fk_installments_subscription"
            columns: ["tenant_id", "subscription_id"]
            isOneToOne: false
            referencedRelation: "subscriptions"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "fk_installments_subscription"
            columns: ["tenant_id", "subscription_id"]
            isOneToOne: false
            referencedRelation: "v_price_impact_analysis"
            referencedColumns: ["tenant_id", "subscription_id"]
          },
          {
            foreignKeyName: "fk_installments_subscription"
            columns: ["tenant_id", "subscription_id"]
            isOneToOne: false
            referencedRelation: "v_subscription_overview"
            referencedColumns: ["tenant_id", "subscription_id"]
          },
          {
            foreignKeyName: "installments_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      v_inventory_stock_summary: {
        Row: {
          avg_unit_cost: number | null
          category: Database["public"]["Enums"]["product_category_enum"] | null
          current_cost_price: number | null
          estimated_sell_price: number | null
          image_path: string | null
          is_active: boolean | null
          last_movement_at: string | null
          name: string | null
          nearest_expiry_date: string | null
          pending_contract_count: number | null
          product_id: string | null
          qty_needed_contracts: number | null
          qty_on_order: number | null
          qty_shortage: number | null
          sku: string | null
          stock_in_total: number | null
          stock_on_hand: number | null
          stock_out_total: number | null
          stock_value: number | null
          tenant_id: string | null
          unit: Database["public"]["Enums"]["product_unit_enum"] | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: "products_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      v_package_bom_summary: {
        Row: {
          bundle_discount_amount: number | null
          default_reward_rate: number | null
          estimated_net_margin: number | null
          estimated_net_margin_pct: number | null
          estimated_reward_allocation: number | null
          is_active: boolean | null
          item_count: number | null
          package_code: string | null
          package_id: string | null
          package_name: string | null
          package_sell_price: number | null
          period_id: string | null
          tenant_id: string | null
          total_gross_sell_price: number | null
          total_live_hpp: number | null
          total_units: number | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: "fk_packages_period"
            columns: ["tenant_id", "period_id"]
            isOneToOne: false
            referencedRelation: "arisan_periods"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "packages_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      v_price_impact_analysis: {
        Row: {
          collector_id: string | null
          consumer_id: string | null
          consumer_name: string | null
          contract_number: string | null
          expected_reward_amount: number | null
          fulfillment_status:
            | Database["public"]["Enums"]["fulfillment_status_enum"]
            | null
          hpp_delta: number | null
          is_margin_negative: boolean | null
          live_hpp_total: number | null
          locked_hpp_total: number | null
          locked_net_margin: number | null
          margin_erosion: number | null
          package_id: string | null
          package_name: string | null
          period_id: string | null
          projected_live_net_margin: number | null
          subscription_id: string | null
          subscription_status:
            | Database["public"]["Enums"]["subscription_status_enum"]
            | null
          tenant_id: string | null
          total_package_price: number | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: "fk_subscriptions_collector"
            columns: ["tenant_id", "collector_id"]
            isOneToOne: false
            referencedRelation: "collectors"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "fk_subscriptions_collector"
            columns: ["tenant_id", "collector_id"]
            isOneToOne: false
            referencedRelation: "v_collector_reward_summary"
            referencedColumns: ["tenant_id", "collector_id"]
          },
          {
            foreignKeyName: "fk_subscriptions_consumer"
            columns: ["tenant_id", "consumer_id"]
            isOneToOne: false
            referencedRelation: "consumers"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "fk_subscriptions_package"
            columns: ["tenant_id", "package_id"]
            isOneToOne: false
            referencedRelation: "packages"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "fk_subscriptions_package"
            columns: ["tenant_id", "package_id"]
            isOneToOne: false
            referencedRelation: "v_package_bom_summary"
            referencedColumns: ["tenant_id", "package_id"]
          },
          {
            foreignKeyName: "fk_subscriptions_period"
            columns: ["tenant_id", "period_id"]
            isOneToOne: false
            referencedRelation: "arisan_periods"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "subscriptions_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      v_price_impact_by_package: {
        Row: {
          negative_margin_contract_count: number | null
          package_id: string | null
          package_name: string | null
          period_id: string | null
          tenant_id: string | null
          total_contract_revenue: number | null
          total_expected_reward: number | null
          total_hpp_delta: number | null
          total_live_hpp: number | null
          total_locked_hpp: number | null
          total_locked_net_margin: number | null
          total_projected_live_net_margin: number | null
          unfulfilled_contract_count: number | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: "fk_subscriptions_package"
            columns: ["tenant_id", "package_id"]
            isOneToOne: false
            referencedRelation: "packages"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "fk_subscriptions_package"
            columns: ["tenant_id", "package_id"]
            isOneToOne: false
            referencedRelation: "v_package_bom_summary"
            referencedColumns: ["tenant_id", "package_id"]
          },
          {
            foreignKeyName: "fk_subscriptions_period"
            columns: ["tenant_id", "period_id"]
            isOneToOne: false
            referencedRelation: "arisan_periods"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "subscriptions_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      v_subscription_overview: {
        Row: {
          collector_code: string | null
          collector_id: string | null
          collector_name: string | null
          consumer_code: string | null
          consumer_id: string | null
          consumer_name: string | null
          consumer_phone: string | null
          contract_aging_status: string | null
          contract_number: string | null
          credit_balance: number | null
          down_payment_amount: number | null
          first_due_date: string | null
          fulfillment_status:
            | Database["public"]["Enums"]["fulfillment_status_enum"]
            | null
          max_days_overdue: number | null
          next_due_date: string | null
          package_id: string | null
          package_name: string | null
          paid_installments: number | null
          period_id: string | null
          start_date: string | null
          subscription_id: string | null
          subscription_status:
            | Database["public"]["Enums"]["subscription_status_enum"]
            | null
          tenant_id: string | null
          tenor_months: number | null
          total_installments: number | null
          total_late_fee_due: number | null
          total_package_price: number | null
          total_principal_paid: number | null
          total_remaining_principal: number | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: "fk_subscriptions_collector"
            columns: ["tenant_id", "collector_id"]
            isOneToOne: false
            referencedRelation: "collectors"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "fk_subscriptions_collector"
            columns: ["tenant_id", "collector_id"]
            isOneToOne: false
            referencedRelation: "v_collector_reward_summary"
            referencedColumns: ["tenant_id", "collector_id"]
          },
          {
            foreignKeyName: "fk_subscriptions_consumer"
            columns: ["tenant_id", "consumer_id"]
            isOneToOne: false
            referencedRelation: "consumers"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "fk_subscriptions_package"
            columns: ["tenant_id", "package_id"]
            isOneToOne: false
            referencedRelation: "packages"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "fk_subscriptions_package"
            columns: ["tenant_id", "package_id"]
            isOneToOne: false
            referencedRelation: "v_package_bom_summary"
            referencedColumns: ["tenant_id", "package_id"]
          },
          {
            foreignKeyName: "fk_subscriptions_period"
            columns: ["tenant_id", "period_id"]
            isOneToOne: false
            referencedRelation: "arisan_periods"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "subscriptions_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Functions: {
      rpc_accrue_daily_late_fees: {
        Args: { p_as_of_date?: string }
        Returns: number
      }
      rpc_activate_invitation_with_token: {
        Args: { p_email: string; p_password: string; p_token: string }
        Returns: Json
      }
      rpc_admin_activate_invitation: {
        Args: { p_invitation_id: string; p_password: string }
        Returns: Json
      }
      rpc_admin_create_user: {
        Args: {
          p_collector_id?: string
          p_custom_role_id?: string
          p_email: string
          p_full_name: string
          p_menu_permissions?: Json
          p_password: string
          p_phone?: string
          p_tenant_id: string
        }
        Returns: Json
      }
      rpc_admin_reset_user_password: {
        Args: { p_new_password: string; p_user_id: string }
        Returns: Json
      }
      rpc_cancel_subscription: {
        Args: {
          p_reason: string
          p_reverse_rewards?: boolean
          p_subscription_id: string
        }
        Returns: Json
      }
      rpc_confirm_package_delivery: {
        Args: {
          p_deduct_stock?: boolean
          p_latitude?: number
          p_longitude?: number
          p_notes?: string
          p_proof_photo_path?: string
          p_recipient_name: string
          p_recipient_relation?: string
          p_subscription_id: string
        }
        Returns: Json
      }
      rpc_create_subscription: {
        Args: {
          p_collector_id?: string
          p_consumer_id: string
          p_down_payment_amount?: number
          p_first_due_date?: string
          p_idempotency_key?: string
          p_notes?: string
          p_package_id: string
          p_period_id?: string
          p_start_date?: string
          p_tenant_id?: string
          p_tenor_months: number
        }
        Returns: string
      }
      rpc_get_subscription_items_safe: {
        Args: { p_subscription_id: string }
        Returns: {
          id: string
          locked_subtotal_sell: number
          locked_unit_sell_price: number
          product_name: string
          product_sku: string
          product_unit: Database["public"]["Enums"]["product_unit_enum"]
          qty: number
          subscription_id: string
        }[]
      }
      rpc_prepare_package_deliveries: {
        Args: {
          p_delivery_mode?: string
          p_notes?: string
          p_subscription_ids: string[]
        }
        Returns: Json
      }
      rpc_preview_invitation: {
        Args: { p_email: string; p_token: string }
        Returns: Json
      }
      rpc_process_reward_payout: {
        Args: {
          p_action: string
          p_payout_id: string
          p_proof_path?: string
          p_reason?: string
        }
        Returns: Json
      }
      rpc_receive_purchase_order: {
        Args: {
          p_invoice_proof_path?: string
          p_items: Json
          p_notes?: string
          p_purchase_order_id: string
          p_update_product_cost?: boolean
        }
        Returns: Json
      }
      rpc_record_product_price: {
        Args: {
          p_new_cost_price: number
          p_new_sell_price?: number
          p_product_id: string
          p_reason?: string
          p_recorded_at?: string
        }
        Returns: {
          changed_at: string
          changed_by: string | null
          id: string
          new_cost_price: number
          new_sell_price: number
          old_cost_price: number | null
          old_sell_price: number | null
          product_id: string
          reason: string | null
          tenant_id: string
        }
        SetofOptions: {
          from: "*"
          to: "product_price_history"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      rpc_record_stock_adjustment: {
        Args: {
          p_expiry_date?: string
          p_movement_type: string
          p_notes?: string
          p_product_id: string
          p_qty: number
          p_unit_cost?: number
        }
        Returns: string
      }
      rpc_refund_credit_balance: {
        Args: {
          p_amount: number
          p_idempotency_key?: string
          p_proof_path?: string
          p_reason?: string
          p_refund_method?: Database["public"]["Enums"]["refund_method_enum"]
          p_subscription_id: string
        }
        Returns: Json
      }
      rpc_reject_payment: {
        Args: { p_payment_id: string; p_reason: string }
        Returns: Json
      }
      rpc_request_reward_payout: {
        Args: {
          p_amount: number
          p_collector_id?: string
          p_idempotency_key?: string
          p_notes?: string
        }
        Returns: string
      }
      rpc_reschedule_installments: {
        Args: {
          p_day_of_month?: number
          p_from_installment_no?: number
          p_installment_id?: string
          p_mode: string
          p_new_due_date?: string
          p_reason: string
          p_subscription_id: string
        }
        Returns: Json
      }
      rpc_reverse_payment: {
        Args: { p_payment_id: string; p_reason: string }
        Returns: Json
      }
      rpc_submit_payment: {
        Args: {
          p_amount: number
          p_idempotency_key?: string
          p_notes?: string
          p_paid_at?: string
          p_payment_method: Database["public"]["Enums"]["payment_method_enum"]
          p_proof_path?: string
          p_subscription_id: string
          p_target_installment_id?: string
        }
        Returns: string
      }
      rpc_sync_my_pending_invitations: {
        Args: Record<PropertyKey, never>
        Returns: boolean
      }
      rpc_verify_payment: {
        Args: {
          p_allow_excess_as_credit?: boolean
          p_payment_id: string
          p_waive_late_fee?: boolean
          p_waive_reason?: string
        }
        Returns: Json
      }
      rpc_waive_installment_late_fee: {
        Args: {
          p_installment_id: string
          p_reason: string
          p_waive_amount: number
        }
        Returns: Json
      }
    }
    Enums: {
      credit_movement_type_enum:
        | "credit_in"
        | "credit_reversed"
        | "refund_out"
        | "apply_out"
        | "adjustment"
      fulfillment_status_enum: "pending" | "procured" | "delivered"
      installment_status_enum: "unpaid" | "partial" | "paid"
      late_fee_type_enum:
        | "fixed_per_installment"
        | "fixed_per_day"
        | "percent_of_installment"
        | "percent_per_day"
      payment_method_enum: "cash" | "transfer" | "qris"
      payment_status_enum: "pending" | "verified" | "rejected" | "reversed"
      payout_status_enum: "requested" | "approved" | "paid" | "rejected"
      product_category_enum: "Sembako" | "Minuman" | "Kue/Snack" | "Lainnya"
      product_unit_enum:
        | "kg"
        | "karung"
        | "botol"
        | "dus"
        | "pouch"
        | "kaleng"
        | "pcs"
      refund_method_enum: "cash" | "transfer" | "qris" | "other"
      reward_entry_type_enum: "credit" | "debit" | "reversal" | "adjustment"
      subscription_status_enum:
        | "active"
        | "completed"
        | "cancelled"
        | "defaulted"
      tenant_status_enum: "active" | "suspended" | "archived"
      user_role_enum: "super_admin" | "owner" | "admin" | "collector"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {
      credit_movement_type_enum: [
        "credit_in",
        "credit_reversed",
        "refund_out",
        "apply_out",
        "adjustment",
      ],
      fulfillment_status_enum: ["pending", "procured", "delivered"],
      installment_status_enum: ["unpaid", "partial", "paid"],
      late_fee_type_enum: [
        "fixed_per_installment",
        "fixed_per_day",
        "percent_of_installment",
        "percent_per_day",
      ],
      payment_method_enum: ["cash", "transfer", "qris"],
      payment_status_enum: ["pending", "verified", "rejected", "reversed"],
      payout_status_enum: ["requested", "approved", "paid", "rejected"],
      product_category_enum: ["Sembako", "Minuman", "Kue/Snack", "Lainnya"],
      product_unit_enum: [
        "kg",
        "karung",
        "botol",
        "dus",
        "pouch",
        "kaleng",
        "pcs",
      ],
      refund_method_enum: ["cash", "transfer", "qris", "other"],
      reward_entry_type_enum: ["credit", "debit", "reversal", "adjustment"],
      subscription_status_enum: [
        "active",
        "completed",
        "cancelled",
        "defaulted",
      ],
      tenant_status_enum: ["active", "suspended", "archived"],
      user_role_enum: ["super_admin", "owner", "admin", "collector"],
    },
  },
} as const
