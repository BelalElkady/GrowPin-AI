
export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]

export type Database = {
  
  "graphql_public": {
          Tables: {
            [_ in never]: never
          }
          Views: {
            [_ in never]: never
          }
          Functions: {
            "graphql":
{ Args: { "extensions"?: Json,"operationName"?: string,"query"?: string,"variables"?: Json }; Returns: Json
                           }
          }
          Enums: {
            [_ in never]: never
          }
          CompositeTypes: {
            [_ in never]: never
          }
        },"public": {
          Tables: {
            "agencies": {
                  Row: {
                    "country": string | null,"created_at": string,"created_by": string,"id": string,"name": string,"time_zone": string | null,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "country"?: string | null,"created_at"?: string,"created_by": string,"id"?: string,"name": string,"time_zone"?: string | null,"updated_at"?: string
                  }
                  Update: {
                    "country"?: string | null,"created_at"?: string,"created_by"?: string,"id"?: string,"name"?: string,"time_zone"?: string | null,"updated_at"?: string
                  }
                  Relationships: [
                    
                  ]
                },"agency_members": {
                  Row: {
                    "agency_id": string,"joined_at": string,"role": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "agency_id": string,"joined_at"?: string,"role": string,"user_id": string
                  }
                  Update: {
                    "agency_id"?: string,"joined_at"?: string,"role"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "agency_members_agency_id_fkey"
      columns: ["agency_id"]
isOneToOne: false
      referencedRelation: "agencies"
      referencedColumns: ["id"]
    }
                  ]
                },"agency_plan_grants": {
                  Row: {
                    "agency_id": string,"created_at": string,"ends_at": string | null,"granted_by": string | null,"id": string,"plan_key": string,"reason": string,"revoked_at": string | null,"starts_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "agency_id": string,"created_at"?: string,"ends_at"?: string | null,"granted_by"?: string | null,"id"?: string,"plan_key": string,"reason": string,"revoked_at"?: string | null,"starts_at"?: string
                  }
                  Update: {
                    "agency_id"?: string,"created_at"?: string,"ends_at"?: string | null,"granted_by"?: string | null,"id"?: string,"plan_key"?: string,"reason"?: string,"revoked_at"?: string | null,"starts_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "agency_plan_grants_agency_id_fkey"
      columns: ["agency_id"]
isOneToOne: false
      referencedRelation: "agencies"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "agency_plan_grants_plan_key_fkey"
      columns: ["plan_key"]
isOneToOne: false
      referencedRelation: "plans"
      referencedColumns: ["key"]
    }
                  ]
                },"agents": {
                  Row: {
                    "active": boolean,"active_version": number | null,"description_ar": string,"description_en": string,"key": string,"kind": Database["public"]['Enums']["agent_kind"],"max_tokens": number,"model": string,"name_ar": string,"name_en": string,"sort_order": number,"temperature": number,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "active"?: boolean,"active_version"?: number | null,"description_ar": string,"description_en": string,"key": string,"kind": Database["public"]['Enums']["agent_kind"],"max_tokens": number,"model": string,"name_ar": string,"name_en": string,"sort_order"?: number,"temperature": number,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "active"?: boolean,"active_version"?: number | null,"description_ar"?: string,"description_en"?: string,"key"?: string,"kind"?: Database["public"]['Enums']["agent_kind"],"max_tokens"?: number,"model"?: string,"name_ar"?: string,"name_en"?: string,"sort_order"?: number,"temperature"?: number,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    
                  ]
                },"ai_calls": {
                  Row: {
                    "agency_id": string | null,"agent_key": string | null,"client_id": string | null,"cost_usd": number | null,"created_at": string,"created_by": string | null,"id": string,"latency_ms": number,"model": string,"outcome": string,"prompt_version": number | null,"purpose": string,"run_id": string | null,"step_id": string | null,"tokens_in": number,"tokens_out": number
                  }
                  ComputedFields: never
                  Insert: {
                    "agency_id"?: string | null,"agent_key"?: string | null,"client_id"?: string | null,"cost_usd"?: number | null,"created_at"?: string,"created_by"?: string | null,"id"?: string,"latency_ms"?: number,"model": string,"outcome": string,"prompt_version"?: number | null,"purpose": string,"run_id"?: string | null,"step_id"?: string | null,"tokens_in"?: number,"tokens_out"?: number
                  }
                  Update: {
                    "agency_id"?: string | null,"agent_key"?: string | null,"client_id"?: string | null,"cost_usd"?: number | null,"created_at"?: string,"created_by"?: string | null,"id"?: string,"latency_ms"?: number,"model"?: string,"outcome"?: string,"prompt_version"?: number | null,"purpose"?: string,"run_id"?: string | null,"step_id"?: string | null,"tokens_in"?: number,"tokens_out"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "ai_calls_agency_id_fkey"
      columns: ["agency_id"]
isOneToOne: false
      referencedRelation: "agencies"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "ai_calls_client_id_fkey"
      columns: ["client_id"]
isOneToOne: false
      referencedRelation: "clients"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "ai_calls_run_id_fkey"
      columns: ["run_id"]
isOneToOne: false
      referencedRelation: "runs"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "ai_calls_step_id_fkey"
      columns: ["step_id"]
isOneToOne: false
      referencedRelation: "run_steps"
      referencedColumns: ["id"]
    }
                  ]
                },"approval_items": {
                  Row: {
                    "agency_id": string,"client_id": string,"closed_at": string | null,"decided_at": string | null,"decided_via": string | null,"decision": string | null,"id": string,"link_id": string | null,"note": string | null,"position": number,"post_id": string,"recorded_by": string | null,"revision_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "agency_id": string,"client_id": string,"closed_at"?: string | null,"decided_at"?: string | null,"decided_via"?: string | null,"decision"?: string | null,"id"?: string,"link_id"?: string | null,"note"?: string | null,"position": number,"post_id": string,"recorded_by"?: string | null,"revision_id": string
                  }
                  Update: {
                    "agency_id"?: string,"client_id"?: string,"closed_at"?: string | null,"decided_at"?: string | null,"decided_via"?: string | null,"decision"?: string | null,"id"?: string,"link_id"?: string | null,"note"?: string | null,"position"?: number,"post_id"?: string,"recorded_by"?: string | null,"revision_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "approval_items_agency_id_fkey"
      columns: ["agency_id"]
isOneToOne: false
      referencedRelation: "agencies"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "approval_items_client_id_fkey"
      columns: ["client_id"]
isOneToOne: false
      referencedRelation: "clients"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "approval_items_link_id_fkey"
      columns: ["link_id"]
isOneToOne: false
      referencedRelation: "approval_links"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "approval_items_post_id_fkey"
      columns: ["post_id"]
isOneToOne: false
      referencedRelation: "posts"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "approval_items_revision_id_fkey"
      columns: ["revision_id"]
isOneToOne: true
      referencedRelation: "post_revisions"
      referencedColumns: ["id"]
    }
                  ]
                },"approval_links": {
                  Row: {
                    "agency_id": string,"attempts": number,"client_id": string,"contact_id": string | null,"contact_name": string,"created_at": string,"created_by": string | null,"expired_at": string | null,"expires_at": string,"expiring_notified_at": string | null,"id": string,"language": string,"lease_token": string | null,"lease_until": string | null,"preview_status": string,"previews_deleted_at": string | null,"token": string,"withdrawn_at": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "agency_id": string,"attempts"?: number,"client_id": string,"contact_id"?: string | null,"contact_name": string,"created_at"?: string,"created_by"?: string | null,"expired_at"?: string | null,"expires_at": string,"expiring_notified_at"?: string | null,"id"?: string,"language": string,"lease_token"?: string | null,"lease_until"?: string | null,"preview_status": string,"previews_deleted_at"?: string | null,"token": string,"withdrawn_at"?: string | null
                  }
                  Update: {
                    "agency_id"?: string,"attempts"?: number,"client_id"?: string,"contact_id"?: string | null,"contact_name"?: string,"created_at"?: string,"created_by"?: string | null,"expired_at"?: string | null,"expires_at"?: string,"expiring_notified_at"?: string | null,"id"?: string,"language"?: string,"lease_token"?: string | null,"lease_until"?: string | null,"preview_status"?: string,"previews_deleted_at"?: string | null,"token"?: string,"withdrawn_at"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "approval_links_agency_id_fkey"
      columns: ["agency_id"]
isOneToOne: false
      referencedRelation: "agencies"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "approval_links_client_id_fkey"
      columns: ["client_id"]
isOneToOne: false
      referencedRelation: "clients"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "approval_links_contact_id_fkey"
      columns: ["contact_id"]
isOneToOne: false
      referencedRelation: "client_contacts"
      referencedColumns: ["id"]
    }
                  ]
                },"approval_previews": {
                  Row: {
                    "agency_id": string,"client_id": string,"file_id": string,"link_id": string,"path": string,"signed_path": string
                  }
                  ComputedFields: never
                  Insert: {
                    "agency_id": string,"client_id": string,"file_id": string,"link_id": string,"path": string,"signed_path": string
                  }
                  Update: {
                    "agency_id"?: string,"client_id"?: string,"file_id"?: string,"link_id"?: string,"path"?: string,"signed_path"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "approval_previews_agency_id_fkey"
      columns: ["agency_id"]
isOneToOne: false
      referencedRelation: "agencies"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "approval_previews_client_id_fkey"
      columns: ["client_id"]
isOneToOne: false
      referencedRelation: "clients"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "approval_previews_link_id_fkey"
      columns: ["link_id"]
isOneToOne: false
      referencedRelation: "approval_links"
      referencedColumns: ["id"]
    }
                  ]
                },"audit_events": {
                  Row: {
                    "action": string,"actor_id": string | null,"agency_id": string | null,"created_at": string,"id": number,"metadata": NonNullable<Json>,"outcome": string,"target_id": string | null,"target_type": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "action": string,"actor_id"?: string | null,"agency_id"?: string | null,"created_at"?: string,"id"?: never,"metadata"?: NonNullable<Json>,"outcome"?: string,"target_id"?: string | null,"target_type"?: string | null
                  }
                  Update: {
                    "action"?: string,"actor_id"?: string | null,"agency_id"?: string | null,"created_at"?: string,"id"?: never,"metadata"?: NonNullable<Json>,"outcome"?: string,"target_id"?: string | null,"target_type"?: string | null
                  }
                  Relationships: [
                    
                  ]
                },"billing_events": {
                  Row: {
                    "agency_id": string | null,"event_id": string,"event_type": string,"id": string,"payload": NonNullable<Json>,"provider": string,"received_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "agency_id"?: string | null,"event_id": string,"event_type": string,"id"?: string,"payload": NonNullable<Json>,"provider": string,"received_at"?: string
                  }
                  Update: {
                    "agency_id"?: string | null,"event_id"?: string,"event_type"?: string,"id"?: string,"payload"?: NonNullable<Json>,"provider"?: string,"received_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "billing_events_agency_id_fkey"
      columns: ["agency_id"]
isOneToOne: false
      referencedRelation: "agencies"
      referencedColumns: ["id"]
    }
                  ]
                },"brand_kits": {
                  Row: {
                    "accent_color": string,"agency_id": string,"contact_line": string,"display_name": string,"footer_text": string,"logo_dark": string | null,"logo_light": string | null,"primary_color": string,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "accent_color": string,"agency_id": string,"contact_line"?: string,"display_name": string,"footer_text"?: string,"logo_dark"?: string | null,"logo_light"?: string | null,"primary_color": string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "accent_color"?: string,"agency_id"?: string,"contact_line"?: string,"display_name"?: string,"footer_text"?: string,"logo_dark"?: string | null,"logo_light"?: string | null,"primary_color"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "brand_kits_agency_id_fkey"
      columns: ["agency_id"]
isOneToOne: true
      referencedRelation: "agencies"
      referencedColumns: ["id"]
    }
                  ]
                },"client_accounts": {
                  Row: {
                    "agency_id": string,"client_id": string,"connected_at": string,"connected_by": string | null,"display_name": string | null,"external_id": string,"handle": string,"id": string,"meta_user_id": string,"platform": string,"secret_id": string,"status": string,"token_expires_at": string | null,"token_refreshed_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "agency_id": string,"client_id": string,"connected_at"?: string,"connected_by"?: string | null,"display_name"?: string | null,"external_id": string,"handle": string,"id"?: string,"meta_user_id": string,"platform": string,"secret_id": string,"status"?: string,"token_expires_at"?: string | null,"token_refreshed_at"?: string
                  }
                  Update: {
                    "agency_id"?: string,"client_id"?: string,"connected_at"?: string,"connected_by"?: string | null,"display_name"?: string | null,"external_id"?: string,"handle"?: string,"id"?: string,"meta_user_id"?: string,"platform"?: string,"secret_id"?: string,"status"?: string,"token_expires_at"?: string | null,"token_refreshed_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "client_accounts_agency_id_fkey"
      columns: ["agency_id"]
isOneToOne: false
      referencedRelation: "agencies"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "client_accounts_client_id_fkey"
      columns: ["client_id"]
isOneToOne: false
      referencedRelation: "clients"
      referencedColumns: ["id"]
    }
                  ]
                },"client_brand_kits": {
                  Row: {
                    "accent_color": string,"agency_id": string,"client_id": string,"contact_line": string,"display_name": string,"footer_text": string,"logo_dark": string | null,"logo_light": string | null,"primary_color": string,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "accent_color": string,"agency_id": string,"client_id": string,"contact_line"?: string,"display_name": string,"footer_text"?: string,"logo_dark"?: string | null,"logo_light"?: string | null,"primary_color": string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "accent_color"?: string,"agency_id"?: string,"client_id"?: string,"contact_line"?: string,"display_name"?: string,"footer_text"?: string,"logo_dark"?: string | null,"logo_light"?: string | null,"primary_color"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "client_brand_kits_agency_id_fkey"
      columns: ["agency_id"]
isOneToOne: false
      referencedRelation: "agencies"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "client_brand_kits_client_id_fkey"
      columns: ["client_id"]
isOneToOne: true
      referencedRelation: "clients"
      referencedColumns: ["id"]
    }
                  ]
                },"client_contact_details": {
                  Row: {
                    "agency_id": string,"client_id": string,"contact_id": string,"email": string | null,"phone": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "agency_id": string,"client_id": string,"contact_id": string,"email"?: string | null,"phone"?: string | null
                  }
                  Update: {
                    "agency_id"?: string,"client_id"?: string,"contact_id"?: string,"email"?: string | null,"phone"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "client_contact_details_agency_id_fkey"
      columns: ["agency_id"]
isOneToOne: false
      referencedRelation: "agencies"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "client_contact_details_client_id_fkey"
      columns: ["client_id"]
isOneToOne: false
      referencedRelation: "clients"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "client_contact_details_contact_id_fkey"
      columns: ["contact_id"]
isOneToOne: true
      referencedRelation: "client_contacts"
      referencedColumns: ["id"]
    }
                  ]
                },"client_contacts": {
                  Row: {
                    "agency_id": string,"client_id": string,"created_at": string,"id": string,"language": string,"name": string,"role": string
                  }
                  ComputedFields: never
                  Insert: {
                    "agency_id": string,"client_id": string,"created_at"?: string,"id"?: string,"language": string,"name": string,"role"?: string
                  }
                  Update: {
                    "agency_id"?: string,"client_id"?: string,"created_at"?: string,"id"?: string,"language"?: string,"name"?: string,"role"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "client_contacts_agency_id_fkey"
      columns: ["agency_id"]
isOneToOne: false
      referencedRelation: "agencies"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "client_contacts_client_id_fkey"
      columns: ["client_id"]
isOneToOne: false
      referencedRelation: "clients"
      referencedColumns: ["id"]
    }
                  ]
                },"client_data_files": {
                  Row: {
                    "agency_id": string,"client_id": string,"created_at": string,"file_name": string,"id": string,"kind": string,"masked_columns": (string)[] | null,"mime": string | null,"parse_error": string | null,"parse_status": string,"parsed_preview": Json | null,"period_end": string | null,"period_start": string | null,"size_bytes": number | null,"storage_path": string,"summary": Json | null,"uploaded_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "agency_id": string,"client_id": string,"created_at"?: string,"file_name": string,"id"?: string,"kind": string,"masked_columns"?: (string)[] | null,"mime"?: string | null,"parse_error"?: string | null,"parse_status"?: string,"parsed_preview"?: Json | null,"period_end"?: string | null,"period_start"?: string | null,"size_bytes"?: number | null,"storage_path": string,"summary"?: Json | null,"uploaded_by"?: string | null
                  }
                  Update: {
                    "agency_id"?: string,"client_id"?: string,"created_at"?: string,"file_name"?: string,"id"?: string,"kind"?: string,"masked_columns"?: (string)[] | null,"mime"?: string | null,"parse_error"?: string | null,"parse_status"?: string,"parsed_preview"?: Json | null,"period_end"?: string | null,"period_start"?: string | null,"size_bytes"?: number | null,"storage_path"?: string,"summary"?: Json | null,"uploaded_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "client_data_files_agency_id_fkey"
      columns: ["agency_id"]
isOneToOne: false
      referencedRelation: "agencies"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "client_data_files_client_id_fkey"
      columns: ["client_id"]
isOneToOne: false
      referencedRelation: "clients"
      referencedColumns: ["id"]
    }
                  ]
                },"client_documents": {
                  Row: {
                    "agency_id": string,"client_id": string,"created_at": string,"file_name": string,"id": string,"mime": string | null,"page_count": number | null,"parse_error": string | null,"parse_status": string,"size_bytes": number | null,"storage_path": string,"text_content": string | null,"uploaded_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "agency_id": string,"client_id": string,"created_at"?: string,"file_name": string,"id"?: string,"mime"?: string | null,"page_count"?: number | null,"parse_error"?: string | null,"parse_status"?: string,"size_bytes"?: number | null,"storage_path": string,"text_content"?: string | null,"uploaded_by"?: string | null
                  }
                  Update: {
                    "agency_id"?: string,"client_id"?: string,"created_at"?: string,"file_name"?: string,"id"?: string,"mime"?: string | null,"page_count"?: number | null,"parse_error"?: string | null,"parse_status"?: string,"size_bytes"?: number | null,"storage_path"?: string,"text_content"?: string | null,"uploaded_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "client_documents_agency_id_fkey"
      columns: ["agency_id"]
isOneToOne: false
      referencedRelation: "agencies"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "client_documents_client_id_fkey"
      columns: ["client_id"]
isOneToOne: false
      referencedRelation: "clients"
      referencedColumns: ["id"]
    }
                  ]
                },"client_facts": {
                  Row: {
                    "agency_id": string,"client_id": string,"contributed_by": string,"field": string,"id": string,"source": Database["public"]['Enums']["fact_source"],"source_ref": Json | null,"updated_at": string,"value": Json | null
                  }
                  ComputedFields: never
                  Insert: {
                    "agency_id": string,"client_id": string,"contributed_by": string,"field": string,"id"?: string,"source": Database["public"]['Enums']["fact_source"],"source_ref"?: Json | null,"updated_at"?: string,"value"?: Json | null
                  }
                  Update: {
                    "agency_id"?: string,"client_id"?: string,"contributed_by"?: string,"field"?: string,"id"?: string,"source"?: Database["public"]['Enums']["fact_source"],"source_ref"?: Json | null,"updated_at"?: string,"value"?: Json | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "client_facts_agency_id_fkey"
      columns: ["agency_id"]
isOneToOne: false
      referencedRelation: "agencies"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "client_facts_client_id_fkey"
      columns: ["client_id"]
isOneToOne: false
      referencedRelation: "clients"
      referencedColumns: ["id"]
    }
                  ]
                },"client_members": {
                  Row: {
                    "agency_id": string,"client_id": string,"created_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "agency_id": string,"client_id": string,"created_at"?: string,"user_id": string
                  }
                  Update: {
                    "agency_id"?: string,"client_id"?: string,"created_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "client_members_agency_id_fkey"
      columns: ["agency_id"]
isOneToOne: false
      referencedRelation: "agencies"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "client_members_client_id_fkey"
      columns: ["client_id"]
isOneToOne: false
      referencedRelation: "clients"
      referencedColumns: ["id"]
    }
                  ]
                },"client_systems": {
                  Row: {
                    "address": string | null,"agency_id": string,"client_id": string,"connected_at": string,"connected_by": string | null,"database": string | null,"error_code": string | null,"failing_since": string | null,"figures": Json | null,"figures_at": string | null,"id": string,"key_expires_on": string | null,"last_reminder": number | null,"lease_token": string | null,"lease_until": string | null,"next_read_at": string | null,"provider": string,"read_requested_at": string | null,"secret_id": string,"status": string
                  }
                  ComputedFields: never
                  Insert: {
                    "address"?: string | null,"agency_id": string,"client_id": string,"connected_at"?: string,"connected_by"?: string | null,"database"?: string | null,"error_code"?: string | null,"failing_since"?: string | null,"figures"?: Json | null,"figures_at"?: string | null,"id"?: string,"key_expires_on"?: string | null,"last_reminder"?: number | null,"lease_token"?: string | null,"lease_until"?: string | null,"next_read_at"?: string | null,"provider": string,"read_requested_at"?: string | null,"secret_id": string,"status"?: string
                  }
                  Update: {
                    "address"?: string | null,"agency_id"?: string,"client_id"?: string,"connected_at"?: string,"connected_by"?: string | null,"database"?: string | null,"error_code"?: string | null,"failing_since"?: string | null,"figures"?: Json | null,"figures_at"?: string | null,"id"?: string,"key_expires_on"?: string | null,"last_reminder"?: number | null,"lease_token"?: string | null,"lease_until"?: string | null,"next_read_at"?: string | null,"provider"?: string,"read_requested_at"?: string | null,"secret_id"?: string,"status"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "client_systems_agency_id_fkey"
      columns: ["agency_id"]
isOneToOne: false
      referencedRelation: "agencies"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "client_systems_client_id_fkey"
      columns: ["client_id"]
isOneToOne: false
      referencedRelation: "clients"
      referencedColumns: ["id"]
    }
                  ]
                },"clients": {
                  Row: {
                    "agency_id": string,"created_at": string,"created_by": string,"id": string,"internal_review": boolean,"name": string,"setup_completed_at": string | null,"setup_step": number,"team": (string)[] | null,"updated_at": string,"website": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "agency_id": string,"created_at"?: string,"created_by": string,"id"?: string,"internal_review"?: boolean,"name": string,"setup_completed_at"?: string | null,"setup_step"?: number,"team"?: (string)[] | null,"updated_at"?: string,"website"?: string | null
                  }
                  Update: {
                    "agency_id"?: string,"created_at"?: string,"created_by"?: string,"id"?: string,"internal_review"?: boolean,"name"?: string,"setup_completed_at"?: string | null,"setup_step"?: number,"team"?: (string)[] | null,"updated_at"?: string,"website"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "clients_agency_id_fkey"
      columns: ["agency_id"]
isOneToOne: false
      referencedRelation: "agencies"
      referencedColumns: ["id"]
    }
                  ]
                },"deliverable_types": {
                  Row: {
                    "active": boolean,"core_agents": (string)[],"expected_parts": (string)[],"key": string,"layout_key": string,"managers": (string)[],"name_ar": string,"name_en": string,"optional_agents": (string)[],"required_inputs": (string)[],"sort_order": number,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "active"?: boolean,"core_agents"?: (string)[],"expected_parts"?: (string)[],"key": string,"layout_key": string,"managers"?: (string)[],"name_ar": string,"name_en": string,"optional_agents"?: (string)[],"required_inputs"?: (string)[],"sort_order"?: number,"updated_at"?: string
                  }
                  Update: {
                    "active"?: boolean,"core_agents"?: (string)[],"expected_parts"?: (string)[],"key"?: string,"layout_key"?: string,"managers"?: (string)[],"name_ar"?: string,"name_en"?: string,"optional_agents"?: (string)[],"required_inputs"?: (string)[],"sort_order"?: number,"updated_at"?: string
                  }
                  Relationships: [
                    
                  ]
                },"digests": {
                  Row: {
                    "agency_id": string,"attempts": number,"client_id": string,"data_file_id": string | null,"document_id": string | null,"error_code": string | null,"facts": Json | null,"id": string,"language": string | null,"lease_token": string | null,"lease_until": string | null,"model": string | null,"snapshot_id": string | null,"status": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "agency_id": string,"attempts"?: number,"client_id": string,"data_file_id"?: string | null,"document_id"?: string | null,"error_code"?: string | null,"facts"?: Json | null,"id"?: string,"language"?: string | null,"lease_token"?: string | null,"lease_until"?: string | null,"model"?: string | null,"snapshot_id"?: string | null,"status"?: string,"updated_at"?: string
                  }
                  Update: {
                    "agency_id"?: string,"attempts"?: number,"client_id"?: string,"data_file_id"?: string | null,"document_id"?: string | null,"error_code"?: string | null,"facts"?: Json | null,"id"?: string,"language"?: string | null,"lease_token"?: string | null,"lease_until"?: string | null,"model"?: string | null,"snapshot_id"?: string | null,"status"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "digests_agency_id_fkey"
      columns: ["agency_id"]
isOneToOne: false
      referencedRelation: "agencies"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "digests_client_id_fkey"
      columns: ["client_id"]
isOneToOne: false
      referencedRelation: "clients"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "digests_data_file_id_fkey"
      columns: ["data_file_id"]
isOneToOne: true
      referencedRelation: "client_data_files"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "digests_document_id_fkey"
      columns: ["document_id"]
isOneToOne: true
      referencedRelation: "client_documents"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "digests_snapshot_id_fkey"
      columns: ["snapshot_id"]
isOneToOne: true
      referencedRelation: "website_snapshots"
      referencedColumns: ["id"]
    }
                  ]
                },"invitations": {
                  Row: {
                    "accepted_at": string | null,"accepted_by": string | null,"agency_id": string,"created_at": string,"created_by": string,"email": string,"expires_at": string,"id": string,"revoked_at": string | null,"role": string,"token": string
                  }
                  ComputedFields: never
                  Insert: {
                    "accepted_at"?: string | null,"accepted_by"?: string | null,"agency_id": string,"created_at"?: string,"created_by": string,"email": string,"expires_at"?: string,"id"?: string,"revoked_at"?: string | null,"role": string,"token"?: string
                  }
                  Update: {
                    "accepted_at"?: string | null,"accepted_by"?: string | null,"agency_id"?: string,"created_at"?: string,"created_by"?: string,"email"?: string,"expires_at"?: string,"id"?: string,"revoked_at"?: string | null,"role"?: string,"token"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "invitations_agency_id_fkey"
      columns: ["agency_id"]
isOneToOne: false
      referencedRelation: "agencies"
      referencedColumns: ["id"]
    }
                  ]
                },"notifications": {
                  Row: {
                    "agency_id": string,"client_id": string | null,"created_at": string,"email_after": string,"email_attempts": number,"email_last_attempt_at": string | null,"email_sent_at": string | null,"id": string,"kind": string,"link_id": string | null,"read_at": string | null,"run_id": string | null,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "agency_id": string,"client_id"?: string | null,"created_at"?: string,"email_after"?: string,"email_attempts"?: number,"email_last_attempt_at"?: string | null,"email_sent_at"?: string | null,"id"?: string,"kind": string,"link_id"?: string | null,"read_at"?: string | null,"run_id"?: string | null,"user_id": string
                  }
                  Update: {
                    "agency_id"?: string,"client_id"?: string | null,"created_at"?: string,"email_after"?: string,"email_attempts"?: number,"email_last_attempt_at"?: string | null,"email_sent_at"?: string | null,"id"?: string,"kind"?: string,"link_id"?: string | null,"read_at"?: string | null,"run_id"?: string | null,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "notifications_agency_id_fkey"
      columns: ["agency_id"]
isOneToOne: false
      referencedRelation: "agencies"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "notifications_client_id_fkey"
      columns: ["client_id"]
isOneToOne: false
      referencedRelation: "clients"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "notifications_link_id_fkey"
      columns: ["link_id"]
isOneToOne: false
      referencedRelation: "approval_links"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "notifications_run_id_fkey"
      columns: ["run_id"]
isOneToOne: false
      referencedRelation: "runs"
      referencedColumns: ["id"]
    }
                  ]
                },"pdf_exports": {
                  Row: {
                    "agency_id": string,"attempts": number,"client_id": string,"created_at": string,"error": string | null,"finished_at": string | null,"id": string,"include_appendices": boolean,"lease_token": string | null,"lease_until": string | null,"link_id": string | null,"qa_override": boolean,"requested_by": string | null,"run_id": string,"size_bytes": number | null,"status": string,"storage_path": string | null,"version": number
                  }
                  ComputedFields: never
                  Insert: {
                    "agency_id": string,"attempts"?: number,"client_id": string,"created_at"?: string,"error"?: string | null,"finished_at"?: string | null,"id"?: string,"include_appendices"?: boolean,"lease_token"?: string | null,"lease_until"?: string | null,"link_id"?: string | null,"qa_override"?: boolean,"requested_by"?: string | null,"run_id": string,"size_bytes"?: number | null,"status"?: string,"storage_path"?: string | null,"version": number
                  }
                  Update: {
                    "agency_id"?: string,"attempts"?: number,"client_id"?: string,"created_at"?: string,"error"?: string | null,"finished_at"?: string | null,"id"?: string,"include_appendices"?: boolean,"lease_token"?: string | null,"lease_until"?: string | null,"link_id"?: string | null,"qa_override"?: boolean,"requested_by"?: string | null,"run_id"?: string,"size_bytes"?: number | null,"status"?: string,"storage_path"?: string | null,"version"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "pdf_exports_agency_id_fkey"
      columns: ["agency_id"]
isOneToOne: false
      referencedRelation: "agencies"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "pdf_exports_client_id_fkey"
      columns: ["client_id"]
isOneToOne: false
      referencedRelation: "clients"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "pdf_exports_link_id_fkey"
      columns: ["link_id"]
isOneToOne: false
      referencedRelation: "share_links"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "pdf_exports_run_id_fkey"
      columns: ["run_id"]
isOneToOne: false
      referencedRelation: "runs"
      referencedColumns: ["id"]
    }
                  ]
                },"plans": {
                  Row: {
                    "active": boolean,"active_clients": number,"concurrent_runs": number,"key": string,"name_ar": string,"name_en": string,"price_egp": number | null,"price_usd": number | null,"runs_per_month": number,"seats": number,"sort_order": number,"storage_gb": number,"trial_days": number | null,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "active"?: boolean,"active_clients": number,"concurrent_runs": number,"key": string,"name_ar": string,"name_en": string,"price_egp"?: number | null,"price_usd"?: number | null,"runs_per_month": number,"seats": number,"sort_order"?: number,"storage_gb"?: number,"trial_days"?: number | null,"updated_at"?: string
                  }
                  Update: {
                    "active"?: boolean,"active_clients"?: number,"concurrent_runs"?: number,"key"?: string,"name_ar"?: string,"name_en"?: string,"price_egp"?: number | null,"price_usd"?: number | null,"runs_per_month"?: number,"seats"?: number,"sort_order"?: number,"storage_gb"?: number,"trial_days"?: number | null,"updated_at"?: string
                  }
                  Relationships: [
                    
                  ]
                },"platform_admins": {
                  Row: {
                    "created_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"user_id": string
                  }
                  Update: {
                    "created_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    
                  ]
                },"post_revisions": {
                  Row: {
                    "agency_id": string,"client_id": string,"content": NonNullable<Json>,"created_at": string,"created_by": string | null,"files": NonNullable<Json>,"id": string,"number": number,"post_id": string,"scheduled_on": string | null,"scheduled_time": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "agency_id": string,"client_id": string,"content": NonNullable<Json>,"created_at"?: string,"created_by"?: string | null,"files"?: NonNullable<Json>,"id"?: string,"number": number,"post_id": string,"scheduled_on"?: string | null,"scheduled_time"?: string | null
                  }
                  Update: {
                    "agency_id"?: string,"client_id"?: string,"content"?: NonNullable<Json>,"created_at"?: string,"created_by"?: string | null,"files"?: NonNullable<Json>,"id"?: string,"number"?: number,"post_id"?: string,"scheduled_on"?: string | null,"scheduled_time"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "post_revisions_agency_id_fkey"
      columns: ["agency_id"]
isOneToOne: false
      referencedRelation: "agencies"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "post_revisions_client_id_fkey"
      columns: ["client_id"]
isOneToOne: false
      referencedRelation: "clients"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "post_revisions_post_id_fkey"
      columns: ["post_id"]
isOneToOne: false
      referencedRelation: "posts"
      referencedColumns: ["id"]
    }
                  ]
                },"posts": {
                  Row: {
                    "agency_id": string,"channel": string,"client_id": string,"content": NonNullable<Json>,"created_at": string,"created_by": string | null,"edit_version": number,"id": string,"language": string,"posted_at": string | null,"revision": number,"scheduled_on": string | null,"scheduled_time": string | null,"source_calendar_version": number | null,"source_position": number | null,"source_run_id": string | null,"status": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "agency_id": string,"channel": string,"client_id": string,"content": NonNullable<Json>,"created_at"?: string,"created_by"?: string | null,"edit_version"?: number,"id"?: string,"language": string,"posted_at"?: string | null,"revision"?: number,"scheduled_on"?: string | null,"scheduled_time"?: string | null,"source_calendar_version"?: number | null,"source_position"?: number | null,"source_run_id"?: string | null,"status"?: string,"updated_at"?: string
                  }
                  Update: {
                    "agency_id"?: string,"channel"?: string,"client_id"?: string,"content"?: NonNullable<Json>,"created_at"?: string,"created_by"?: string | null,"edit_version"?: number,"id"?: string,"language"?: string,"posted_at"?: string | null,"revision"?: number,"scheduled_on"?: string | null,"scheduled_time"?: string | null,"source_calendar_version"?: number | null,"source_position"?: number | null,"source_run_id"?: string | null,"status"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "posts_agency_id_fkey"
      columns: ["agency_id"]
isOneToOne: false
      referencedRelation: "agencies"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "posts_client_id_fkey"
      columns: ["client_id"]
isOneToOne: false
      referencedRelation: "clients"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "posts_source_run_id_fkey"
      columns: ["source_run_id"]
isOneToOne: false
      referencedRelation: "runs"
      referencedColumns: ["id"]
    }
                  ]
                },"profiles": {
                  Row: {
                    "created_at": string,"full_name": string | null,"id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"full_name"?: string | null,"id": string
                  }
                  Update: {
                    "created_at"?: string,"full_name"?: string | null,"id"?: string
                  }
                  Relationships: [
                    
                  ]
                },"prompt_versions": {
                  Row: {
                    "agent_key": string,"body": string,"created_at": string,"created_by": string | null,"note": string | null,"version": number
                  }
                  ComputedFields: never
                  Insert: {
                    "agent_key": string,"body": string,"created_at"?: string,"created_by"?: string | null,"note"?: string | null,"version": number
                  }
                  Update: {
                    "agent_key"?: string,"body"?: string,"created_at"?: string,"created_by"?: string | null,"note"?: string | null,"version"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "prompt_versions_agent_key_fkey"
      columns: ["agent_key"]
isOneToOne: false
      referencedRelation: "agents"
      referencedColumns: ["key"]
    }
                  ]
                },"report_versions": {
                  Row: {
                    "agency_id": string,"client_id": string,"created_at": string,"data": NonNullable<Json>,"edited_by": string | null,"id": string,"narrative": string,"run_id": string,"version": number
                  }
                  ComputedFields: never
                  Insert: {
                    "agency_id": string,"client_id": string,"created_at"?: string,"data": NonNullable<Json>,"edited_by"?: string | null,"id"?: string,"narrative": string,"run_id": string,"version": number
                  }
                  Update: {
                    "agency_id"?: string,"client_id"?: string,"created_at"?: string,"data"?: NonNullable<Json>,"edited_by"?: string | null,"id"?: string,"narrative"?: string,"run_id"?: string,"version"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "report_versions_agency_id_fkey"
      columns: ["agency_id"]
isOneToOne: false
      referencedRelation: "agencies"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "report_versions_client_id_fkey"
      columns: ["client_id"]
isOneToOne: false
      referencedRelation: "clients"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "report_versions_run_id_fkey"
      columns: ["run_id"]
isOneToOne: false
      referencedRelation: "runs"
      referencedColumns: ["id"]
    }
                  ]
                },"run_steps": {
                  Row: {
                    "agency_id": string,"agent_key": string | null,"attempt": number,"client_id": string,"cost_usd": number,"data": Json | null,"depends_on": (string)[],"error_code": string | null,"finished_at": string | null,"id": string,"model": string | null,"narrative": string | null,"prompt_version": number | null,"run_id": string,"skip_reason": string | null,"started_at": string | null,"status": Database["public"]['Enums']["step_status"],"step_key": string,"task": string | null,"tokens_in": number,"tokens_out": number
                  }
                  ComputedFields: never
                  Insert: {
                    "agency_id": string,"agent_key"?: string | null,"attempt"?: number,"client_id": string,"cost_usd"?: number,"data"?: Json | null,"depends_on"?: (string)[],"error_code"?: string | null,"finished_at"?: string | null,"id"?: string,"model"?: string | null,"narrative"?: string | null,"prompt_version"?: number | null,"run_id": string,"skip_reason"?: string | null,"started_at"?: string | null,"status"?: Database["public"]['Enums']["step_status"],"step_key": string,"task"?: string | null,"tokens_in"?: number,"tokens_out"?: number
                  }
                  Update: {
                    "agency_id"?: string,"agent_key"?: string | null,"attempt"?: number,"client_id"?: string,"cost_usd"?: number,"data"?: Json | null,"depends_on"?: (string)[],"error_code"?: string | null,"finished_at"?: string | null,"id"?: string,"model"?: string | null,"narrative"?: string | null,"prompt_version"?: number | null,"run_id"?: string,"skip_reason"?: string | null,"started_at"?: string | null,"status"?: Database["public"]['Enums']["step_status"],"step_key"?: string,"task"?: string | null,"tokens_in"?: number,"tokens_out"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "run_steps_agency_id_fkey"
      columns: ["agency_id"]
isOneToOne: false
      referencedRelation: "agencies"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "run_steps_client_id_fkey"
      columns: ["client_id"]
isOneToOne: false
      referencedRelation: "clients"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "run_steps_run_id_fkey"
      columns: ["run_id"]
isOneToOne: false
      referencedRelation: "runs"
      referencedColumns: ["id"]
    }
                  ]
                },"runs": {
                  Row: {
                    "account_check_visible": boolean,"agency_id": string,"answers": Json | null,"brief": string,"calendar_sent_version": number | null,"calendar_version": number,"client_id": string,"context_snapshot": Json | null,"cost_ceiling_usd": number,"counts_toward_usage": boolean,"crashes": number,"created_at": string,"created_by": string | null,"error_code": string | null,"finished_at": string | null,"flow": number,"id": string,"language": string,"lease_token": string | null,"lease_until": string | null,"not_before": string | null,"options": Json | null,"pauses": number,"plan": Json | null,"qa_verdict": Database["public"]['Enums']["qa_verdict"] | null,"questions": Json | null,"requested_agents": (string)[],"result": Json | null,"revision_count": number,"started_at": string | null,"status": Database["public"]['Enums']["run_status"],"team": (string)[] | null,"type_key": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "account_check_visible"?: boolean,"agency_id": string,"answers"?: Json | null,"brief"?: string,"calendar_sent_version"?: number | null,"calendar_version"?: number,"client_id": string,"context_snapshot"?: Json | null,"cost_ceiling_usd": number,"counts_toward_usage"?: boolean,"crashes"?: number,"created_at"?: string,"created_by"?: string | null,"error_code"?: string | null,"finished_at"?: string | null,"flow"?: number,"id"?: string,"language": string,"lease_token"?: string | null,"lease_until"?: string | null,"not_before"?: string | null,"options"?: Json | null,"pauses"?: number,"plan"?: Json | null,"qa_verdict"?: Database["public"]['Enums']["qa_verdict"] | null,"questions"?: Json | null,"requested_agents"?: (string)[],"result"?: Json | null,"revision_count"?: number,"started_at"?: string | null,"status"?: Database["public"]['Enums']["run_status"],"team"?: (string)[] | null,"type_key": string,"updated_at"?: string
                  }
                  Update: {
                    "account_check_visible"?: boolean,"agency_id"?: string,"answers"?: Json | null,"brief"?: string,"calendar_sent_version"?: number | null,"calendar_version"?: number,"client_id"?: string,"context_snapshot"?: Json | null,"cost_ceiling_usd"?: number,"counts_toward_usage"?: boolean,"crashes"?: number,"created_at"?: string,"created_by"?: string | null,"error_code"?: string | null,"finished_at"?: string | null,"flow"?: number,"id"?: string,"language"?: string,"lease_token"?: string | null,"lease_until"?: string | null,"not_before"?: string | null,"options"?: Json | null,"pauses"?: number,"plan"?: Json | null,"qa_verdict"?: Database["public"]['Enums']["qa_verdict"] | null,"questions"?: Json | null,"requested_agents"?: (string)[],"result"?: Json | null,"revision_count"?: number,"started_at"?: string | null,"status"?: Database["public"]['Enums']["run_status"],"team"?: (string)[] | null,"type_key"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "runs_agency_id_fkey"
      columns: ["agency_id"]
isOneToOne: false
      referencedRelation: "agencies"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "runs_client_id_fkey"
      columns: ["client_id"]
isOneToOne: false
      referencedRelation: "clients"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "runs_type_key_fkey"
      columns: ["type_key"]
isOneToOne: false
      referencedRelation: "deliverable_types"
      referencedColumns: ["key"]
    }
                  ]
                },"share_links": {
                  Row: {
                    "agency_id": string,"client_id": string,"created_at": string,"created_by": string | null,"expires_at": string | null,"id": string,"include_appendices": boolean,"last_opened_at": string | null,"open_count": number,"purpose": string,"qa_override": boolean,"revoked_at": string | null,"run_id": string,"token": string,"version": number
                  }
                  ComputedFields: never
                  Insert: {
                    "agency_id": string,"client_id": string,"created_at"?: string,"created_by"?: string | null,"expires_at"?: string | null,"id"?: string,"include_appendices"?: boolean,"last_opened_at"?: string | null,"open_count"?: number,"purpose"?: string,"qa_override"?: boolean,"revoked_at"?: string | null,"run_id": string,"token": string,"version": number
                  }
                  Update: {
                    "agency_id"?: string,"client_id"?: string,"created_at"?: string,"created_by"?: string | null,"expires_at"?: string | null,"id"?: string,"include_appendices"?: boolean,"last_opened_at"?: string | null,"open_count"?: number,"purpose"?: string,"qa_override"?: boolean,"revoked_at"?: string | null,"run_id"?: string,"token"?: string,"version"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "share_links_agency_id_fkey"
      columns: ["agency_id"]
isOneToOne: false
      referencedRelation: "agencies"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "share_links_client_id_fkey"
      columns: ["client_id"]
isOneToOne: false
      referencedRelation: "clients"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "share_links_run_id_fkey"
      columns: ["run_id"]
isOneToOne: false
      referencedRelation: "runs"
      referencedColumns: ["id"]
    }
                  ]
                },"subscriptions": {
                  Row: {
                    "agency_id": string,"cancel_at_period_end": boolean,"created_at": string,"current_period_end": string,"current_period_start": string | null,"grace_ends_at": string | null,"grant_id": string | null,"id": string,"plan_key": string,"provider": string,"provider_ref": string,"status": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "agency_id": string,"cancel_at_period_end"?: boolean,"created_at"?: string,"current_period_end": string,"current_period_start"?: string | null,"grace_ends_at"?: string | null,"grant_id"?: string | null,"id"?: string,"plan_key": string,"provider": string,"provider_ref": string,"status": string,"updated_at"?: string
                  }
                  Update: {
                    "agency_id"?: string,"cancel_at_period_end"?: boolean,"created_at"?: string,"current_period_end"?: string,"current_period_start"?: string | null,"grace_ends_at"?: string | null,"grant_id"?: string | null,"id"?: string,"plan_key"?: string,"provider"?: string,"provider_ref"?: string,"status"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "subscriptions_agency_id_fkey"
      columns: ["agency_id"]
isOneToOne: false
      referencedRelation: "agencies"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "subscriptions_grant_id_fkey"
      columns: ["grant_id"]
isOneToOne: false
      referencedRelation: "agency_plan_grants"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "subscriptions_plan_key_fkey"
      columns: ["plan_key"]
isOneToOne: false
      referencedRelation: "plans"
      referencedColumns: ["key"]
    }
                  ]
                },"support_grants": {
                  Row: {
                    "agency_id": string,"client_id": string,"created_at": string,"expires_at": string,"granted_by": string,"grantee_id": string | null,"id": string,"revoked_at": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "agency_id": string,"client_id": string,"created_at"?: string,"expires_at": string,"granted_by": string,"grantee_id"?: string | null,"id"?: string,"revoked_at"?: string | null
                  }
                  Update: {
                    "agency_id"?: string,"client_id"?: string,"created_at"?: string,"expires_at"?: string,"granted_by"?: string,"grantee_id"?: string | null,"id"?: string,"revoked_at"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "support_grants_agency_id_fkey"
      columns: ["agency_id"]
isOneToOne: false
      referencedRelation: "agencies"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "support_grants_client_id_fkey"
      columns: ["client_id"]
isOneToOne: false
      referencedRelation: "clients"
      referencedColumns: ["id"]
    }
                  ]
                },"user_preferences": {
                  Row: {
                    "last_agency_id": string | null,"locale": string,"theme": string,"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "last_agency_id"?: string | null,"locale"?: string,"theme"?: string,"updated_at"?: string,"user_id": string
                  }
                  Update: {
                    "last_agency_id"?: string | null,"locale"?: string,"theme"?: string,"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "user_preferences_last_agency_id_fkey"
      columns: ["last_agency_id"]
isOneToOne: false
      referencedRelation: "agencies"
      referencedColumns: ["id"]
    }
                  ]
                },"website_reads": {
                  Row: {
                    "agency_id": string,"client_id": string,"started_at": string,"url": string
                  }
                  ComputedFields: never
                  Insert: {
                    "agency_id": string,"client_id": string,"started_at"?: string,"url": string
                  }
                  Update: {
                    "agency_id"?: string,"client_id"?: string,"started_at"?: string,"url"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "website_reads_agency_id_fkey"
      columns: ["agency_id"]
isOneToOne: false
      referencedRelation: "agencies"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "website_reads_client_id_fkey"
      columns: ["client_id"]
isOneToOne: true
      referencedRelation: "clients"
      referencedColumns: ["id"]
    }
                  ]
                },"website_snapshots": {
                  Row: {
                    "agency_id": string,"client_id": string,"created_by": string | null,"error": string | null,"fetched_at": string,"id": string,"pages": NonNullable<Json>,"status": string,"text_content": string | null,"url": string
                  }
                  ComputedFields: never
                  Insert: {
                    "agency_id": string,"client_id": string,"created_by"?: string | null,"error"?: string | null,"fetched_at"?: string,"id"?: string,"pages"?: NonNullable<Json>,"status": string,"text_content"?: string | null,"url": string
                  }
                  Update: {
                    "agency_id"?: string,"client_id"?: string,"created_by"?: string | null,"error"?: string | null,"fetched_at"?: string,"id"?: string,"pages"?: NonNullable<Json>,"status"?: string,"text_content"?: string | null,"url"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "website_snapshots_agency_id_fkey"
      columns: ["agency_id"]
isOneToOne: false
      referencedRelation: "agencies"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "website_snapshots_client_id_fkey"
      columns: ["client_id"]
isOneToOne: false
      referencedRelation: "clients"
      referencedColumns: ["id"]
    }
                  ]
                },"work_comments": {
                  Row: {
                    "agency_id": string,"author_id": string | null,"body": string,"client_id": string,"created_at": string,"id": string,"post_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "agency_id": string,"author_id"?: string | null,"body": string,"client_id": string,"created_at"?: string,"id"?: string,"post_id": string
                  }
                  Update: {
                    "agency_id"?: string,"author_id"?: string | null,"body"?: string,"client_id"?: string,"created_at"?: string,"id"?: string,"post_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "work_comments_agency_id_fkey"
      columns: ["agency_id"]
isOneToOne: false
      referencedRelation: "agencies"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "work_comments_client_id_fkey"
      columns: ["client_id"]
isOneToOne: false
      referencedRelation: "clients"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "work_comments_post_id_fkey"
      columns: ["post_id"]
isOneToOne: false
      referencedRelation: "posts"
      referencedColumns: ["id"]
    }
                  ]
                },"work_files": {
                  Row: {
                    "agency_id": string,"client_id": string,"created_at": string,"id": string,"kind": string,"mime": string | null,"name": string,"position": number,"post_id": string,"removed_at": string | null,"size_bytes": number | null,"storage_path": string | null,"uploaded_by": string | null,"url": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "agency_id": string,"client_id": string,"created_at"?: string,"id"?: string,"kind": string,"mime"?: string | null,"name": string,"position": number,"post_id": string,"removed_at"?: string | null,"size_bytes"?: number | null,"storage_path"?: string | null,"uploaded_by"?: string | null,"url"?: string | null
                  }
                  Update: {
                    "agency_id"?: string,"client_id"?: string,"created_at"?: string,"id"?: string,"kind"?: string,"mime"?: string | null,"name"?: string,"position"?: number,"post_id"?: string,"removed_at"?: string | null,"size_bytes"?: number | null,"storage_path"?: string | null,"uploaded_by"?: string | null,"url"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "work_files_agency_id_fkey"
      columns: ["agency_id"]
isOneToOne: false
      referencedRelation: "agencies"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "work_files_client_id_fkey"
      columns: ["client_id"]
isOneToOne: false
      referencedRelation: "clients"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "work_files_post_id_fkey"
      columns: ["post_id"]
isOneToOne: false
      referencedRelation: "posts"
      referencedColumns: ["id"]
    }
                  ]
                },"worker_heartbeats": {
                  Row: {
                    "name": string,"seen_at": string,"started_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "name": string,"seen_at"?: string,"started_at"?: string
                  }
                  Update: {
                    "name"?: string,"seen_at"?: string,"started_at"?: string
                  }
                  Relationships: [
                    
                  ]
                }
          }
          Views: {
            [_ in never]: never
          }
          Functions: {
            "accept_invitation":
{ Args: { "_token": string }; Returns: string
                           },
"active_specialists":
{ Args: Record<PropertyKey, never>; Returns: string[]
                           },
"add_calendar_posts":
{ Args: { "_override": boolean,"_positions": (number)[],"_run": string,"_version": number }; Returns: number
                           },
"add_post_comment":
{ Args: { "_body": string,"_post": string }; Returns: string
                           },
"add_work_link":
{ Args: { "_name": string,"_post": string,"_url": string }; Returns: string
                           },
"admin_activate_prompt":
{ Args: { "_key": string,"_version": number }; Returns: undefined
                           },
"admin_grant_plan":
{ Args: { "_agency": string,"_ends_at": string,"_plan": string,"_reason": string }; Returns: string
                           },
"admin_list_agencies":
{ Args: Record<PropertyKey, never>; Returns: {
              "agency_id": string,"clients_used": number,"created_at": string,"grant_id": string,"name": string,"plan_key": string,"runs_limit": number,"runs_used": number,"seats_used": number,"source": string
            }[]
                           },
"admin_list_support_grants":
{ Args: Record<PropertyKey, never>; Returns: {
              "agency_id": string,"agency_name": string,"client_id": string,"client_name": string,"expires_at": string,"grant_id": string
            }[]
                           },
"admin_margin_report":
{ Args: { "_days": number }; Returns: Json
                           },
"admin_record_test_call":
{ Args: { "_agent": string,"_cost": number,"_latency": number,"_model": string,"_outcome": string,"_tokens_in": number,"_tokens_out": number,"_version": number }; Returns: string
                           },
"admin_revoke_grant":
{ Args: { "_grant": string }; Returns: undefined
                           },
"admin_run_stats":
{ Args: { "_days": number }; Returns: Json
                           },
"admin_save_plan":
{ Args: { "_active": boolean,"_clients": number,"_concurrent": number,"_key": string,"_name_ar": string,"_name_en": string,"_runs": number,"_seats": number }; Returns: undefined
                           },
"admin_save_prompt":
{ Args: { "_activate": boolean,"_body": string,"_key": string,"_note": string }; Returns: number
                           },
"admin_set_plan_prices":
{ Args: { "_egp": number,"_key": string,"_usd": number }; Returns: undefined
                           },
"admin_set_plan_storage":
{ Args: { "_gb": number,"_key": string }; Returns: undefined
                           },
"admin_update_agent":
{ Args: { "_active": boolean,"_key": string,"_max_tokens": number,"_model": string,"_temperature": number }; Returns: undefined
                           },
"admin_update_deliverable_type":
{ Args: { "_active": boolean,"_core_agents": (string)[],"_key": string,"_optional_agents"?: (string)[] }; Returns: undefined
                           },
"admin_worker_status":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"agency_entitlements":
{ Args: { "_agency": string }; Returns: {
              "clients_limit": number,"clients_used": number,"concurrent_limit": number,"period_end": string,"period_start": string,"plan_key": string,"runs_limit": number,"runs_used": number,"seats_limit": number,"seats_used": number,"source": string,"trial_ends_at": string
            }[]
                           },
"agency_role":
{ Args: { "_agency": string }; Returns: string
                           },
"agency_storage":
{ Args: { "_agency": string }; Returns: {
              "limit_bytes": number,"used_bytes": number
            }[]
                           },
"agency_team":
{ Args: { "_agency": string }; Returns: {
              "email": string,"full_name": string,"joined_at": string,"role": string,"user_id": string
            }[]
                           },
"answer_run":
{ Args: { "_answers": Json,"_run": string }; Returns: undefined
                           },
"approval_link_token":
{ Args: { "_link": string }; Returns: string
                           },
"approve_internal":
{ Args: { "_base": number,"_post": string }; Returns: undefined
                           },
"authorize_report_download":
{ Args: { "_appendices": boolean,"_format": string,"_override": boolean,"_run": string,"_version": number }; Returns: undefined
                           },
"brand_logo_allowed":
{ Args: { "_name": string }; Returns: boolean
                           },
"can_access_client":
{ Args: { "_client": string }; Returns: boolean
                           },
"can_edit_client":
{ Args: { "_client": string }; Returns: boolean
                           },
"can_write_in_agency":
{ Args: { "_agency": string }; Returns: boolean
                           },
"cancel_run":
{ Args: { "_run": string }; Returns: undefined
                           },
"change_member_role":
{ Args: { "_agency": string,"_role": string,"_user": string }; Returns: undefined
                           },
"choose_page":
{ Args: { "_id": string,"_page_id": string }; Returns: string
                           },
"clear_client_fact":
{ Args: { "_client": string,"_field": string }; Returns: undefined
                           },
"client_file_allowed":
{ Args: { "_name": string,"_write": boolean }; Returns: boolean
                           },
"complete_project_setup":
{ Args: { "_client": string }; Returns: undefined
                           },
"connect_client_account":
{ Args: { "_client": string,"_display_name": string,"_expires_at": string,"_external_id": string,"_handle": string,"_meta_user_id": string,"_platform": string,"_token": string }; Returns: string
                           },
"connect_client_page":
{ Args: { "_client": string,"_meta_user_id": string,"_page": Json }; Returns: string
                           },
"connect_client_system":
{ Args: { "_address": string,"_client": string,"_database": string,"_expires_on": string,"_key": string,"_login": string,"_provider": string }; Returns: string
                           },
"create_agency":
{ Args: { "_country"?: string,"_name": string }; Returns: string
                           },
"create_approval_link":
{ Args: { "_bases": (number)[],"_contact": string,"_posts": (string)[] }; Returns: string
                           },
"create_client":
{ Args: { "_agency": string,"_name": string,"_website"?: string }; Returns: string
                           },
"create_post":
{ Args: { "_channel": string,"_client": string,"_content": Json,"_language": string,"_on": string,"_time": string }; Returns: string
                           },
"create_project":
{ Args: { "_agency": string,"_name": string,"_website"?: string }; Returns: string
                           },
"create_share_link":
{ Args: { "_appendices": boolean,"_expires": string,"_override": boolean,"_run": string,"_version": number }; Returns: string
                           },
"decide_approval":
{ Args: { "_decision": string,"_items": (string)[],"_note": string,"_token": string }; Returns: undefined
                           },
"delete_client_contact":
{ Args: { "_id": string }; Returns: undefined
                           },
"delete_client_data_file":
{ Args: { "_id": string }; Returns: string
                           },
"delete_client_document":
{ Args: { "_id": string }; Returns: string
                           },
"delete_post":
{ Args: { "_post": string }; Returns: undefined
                           },
"delete_project":
{ Args: { "_client": string,"_name": string }; Returns: undefined
                           },
"disconnect_client_account":
{ Args: { "_id": string }; Returns: undefined
                           },
"disconnect_client_system":
{ Args: { "_id": string }; Returns: undefined
                           },
"fail_client_data_file":
{ Args: { "_error": string,"_id": string }; Returns: undefined
                           },
"fail_client_document":
{ Args: { "_error": string,"_id": string }; Returns: undefined
                           },
"finish_client_data_file":
{ Args: { "_id": string,"_masked": (string)[],"_preview": Json,"_summary": Json }; Returns: undefined
                           },
"finish_client_document":
{ Args: { "_id": string,"_pages": number,"_text": string }; Returns: undefined
                           },
"get_approval_page":
{ Args: { "_token": string }; Returns: Json
                           },
"get_shared_report":
{ Args: { "_token": string }; Returns: Json
                           },
"grant_support_access":
{ Args: { "_client": string,"_hours": number }; Returns: string
                           },
"invitation_preview":
{ Args: { "_token": string }; Returns: {
              "agency_name": string,"role": string,"status": string
            }[]
                           },
"invite_member":
{ Args: { "_agency": string,"_email": string,"_role": string }; Returns: {
              "invitation_id": string,"token": string
            }[]
                           },
"is_agency_manager":
{ Args: { "_agency": string }; Returns: boolean
                           },
"is_agency_member":
{ Args: { "_agency": string }; Returns: boolean
                           },
"is_platform_admin":
{ Args: Record<PropertyKey, never>; Returns: boolean
                           },
"mark_notifications_read":
{ Args: { "_ids": (string)[] }; Returns: undefined
                           },
"mark_posted":
{ Args: { "_post": string }; Returns: undefined
                           },
"meta_deletion_status":
{ Args: { "_code": string }; Returns: string
                           },
"page_choice":
{ Args: { "_id": string }; Returns: {
              "client_id": string,"pages": Json
            }[]
                           },
"project_contents":
{ Args: { "_client": string }; Returns: {
              "accounts": number,"approvals": number,"busy": boolean,"contacts": number,"files": number,"posts": number,"reports": number
            }[]
                           },
"record_approval":
{ Args: { "_base": number,"_contact": string,"_note": string,"_post": string }; Returns: undefined
                           },
"record_support_view":
{ Args: { "_agency": string }; Returns: undefined
                           },
"record_website_snapshot":
{ Args: { "_client": string,"_error": string,"_pages": Json,"_status": string,"_text": string,"_url": string }; Returns: string
                           },
"register_client_data_file":
{ Args: { "_client": string,"_file_name": string,"_kind": string,"_path": string,"_period_end"?: string,"_period_start"?: string }; Returns: string
                           },
"register_client_document":
{ Args: { "_client": string,"_file_name": string,"_path": string }; Returns: string
                           },
"register_work_file":
{ Args: { "_mime": string,"_name": string,"_path": string,"_post": string }; Returns: string
                           },
"remove_member":
{ Args: { "_agency": string,"_user": string }; Returns: undefined
                           },
"remove_work_file":
{ Args: { "_id": string }; Returns: undefined
                           },
"report_pdf_allowed":
{ Args: { "_name": string }; Returns: boolean
                           },
"request_digest":
{ Args: { "_id": string,"_kind": string }; Returns: string
                           },
"request_meta_deletion":
{ Args: { "_signed_request": string }; Returns: string
                           },
"request_pdf_export":
{ Args: { "_appendices": boolean,"_override": boolean,"_run": string,"_version": number }; Returns: string
                           },
"request_system_refresh":
{ Args: { "_id": string }; Returns: undefined
                           },
"request_website_answers":
{ Args: { "_language": string,"_snapshot": string }; Returns: string
                           },
"rerun_run_from":
{ Args: { "_run": string,"_step_key": string }; Returns: undefined
                           },
"retry_approval_previews":
{ Args: { "_link": string }; Returns: undefined
                           },
"retry_run":
{ Args: { "_run": string }; Returns: undefined
                           },
"return_to_draft":
{ Args: { "_post": string }; Returns: undefined
                           },
"revoke_invitation":
{ Args: { "_invitation": string }; Returns: undefined
                           },
"revoke_share_link":
{ Args: { "_id": string }; Returns: undefined
                           },
"revoke_support_access":
{ Args: { "_grant": string }; Returns: undefined
                           },
"reset_project_brand_kit":
{ Args: { "_client": string }; Returns: undefined
                           },
"save_brand_kit":
{ Args: { "_accent": string,"_agency": string,"_contact": string,"_display_name": string,"_footer": string,"_logo_dark": string,"_logo_light": string,"_primary": string }; Returns: undefined
                           },
"save_client_contact":
{ Args: { "_client": string,"_email": string,"_id": string,"_language": string,"_name": string,"_phone": string,"_role": string }; Returns: string
                           },
"save_post":
{ Args: { "_base": number,"_content": Json,"_post": string }; Returns: number
                           },
"save_report_version":
{ Args: { "_base": number,"_data": Json,"_narrative": string,"_run": string }; Returns: number
                           },
"save_project_brand_kit":
{ Args: { "_accent": string,"_client": string,"_contact": string,"_display_name": string,"_footer": string,"_logo_dark": string,"_logo_light": string,"_primary": string }; Returns: undefined
                           },
"save_setup_step":
{ Args: { "_client": string,"_step": number }; Returns: undefined
                           },
"schedule_post":
{ Args: { "_on": string,"_post": string,"_time": string }; Returns: undefined
                           },
"set_account_check_visibility":
{ Args: { "_run": string,"_visible": boolean }; Returns: undefined
                           },
"set_agency_time_zone":
{ Args: { "_agency": string,"_zone": string }; Returns: undefined
                           },
"set_client_fact":
{ Args: { "_client": string,"_field": string,"_source": Database["public"]['Enums']["fact_source"],"_source_ref"?: Json,"_value": Json }; Returns: undefined
                           },
"set_client_internal_review":
{ Args: { "_client": string,"_on": boolean }; Returns: undefined
                           },
"set_client_members":
{ Args: { "_client": string,"_user_ids": (string)[] }; Returns: undefined
                           },
"set_project_team":
{ Args: { "_client": string,"_team": (string)[] }; Returns: undefined
                           },
"stage_page_choice":
{ Args: { "_client": string,"_meta_user_id": string,"_pages": Json }; Returns: string
                           },
"start_run":
{ Args: { "_brief": string,"_client": string,"_language": string,"_options"?: Json,"_requested": (string)[],"_type": string }; Returns: string
                           },
"start_website_read":
{ Args: { "_client": string }; Returns: boolean
                           },
"submit_for_review":
{ Args: { "_post": string }; Returns: undefined
                           },
"support_agency_access":
{ Args: { "_agency": string }; Returns: {
              "agency_country": string,"agency_name": string,"client_id": string,"client_name": string,"expires_at": string,"grant_id": string
            }[]
                           },
"unmark_posted":
{ Args: { "_post": string }; Returns: undefined
                           },
"update_agency":
{ Args: { "_agency": string,"_country": string,"_name": string }; Returns: undefined
                           },
"withdraw_approval_link":
{ Args: { "_link": string }; Returns: undefined
                           },
"work_file_allowed":
{ Args: { "_name": string,"_write": boolean }; Returns: boolean
                           },
"worker_account_token":
{ Args: { "_client": string,"_platform": string }; Returns: {
              "account_id": string,"external_id": string,"handle": string,"status": string,"token": string
            }[]
                           },
"worker_accounts_to_refresh":
{ Args: Record<PropertyKey, never>; Returns: {
              "account_id": string,"token": string
            }[]
                           },
"worker_apply_subscription":
{ Args: { "_agency": string,"_cancel_at_period_end": boolean,"_grace_ends_at": string,"_period_end": string,"_period_start": string,"_plan": string,"_provider": string,"_ref": string,"_status": string }; Returns: string
                           },
"worker_claim_digest":
{ Args: { "_lease_seconds": number }; Returns: {
              "attempt": number,"digest_id": string,"lease_token": string
            }[]
                           },
"worker_claim_meta_deletions":
{ Args: { "_limit": number }; Returns: {
              "id": string,"signed_request": string
            }[]
                           },
"worker_claim_notification_emails":
{ Args: { "_limit": number }; Returns: {
              "agency_id": string,"approved": number,"changes": number,"client_id": string,"client_name": string,"contact_name": string,"id": string,"kind": string,"link_id": string,"locale": string,"month": string,"preview_status": string,"run_id": string,"run_status": string,"to_email": string,"type_name_ar": string,"type_name_en": string,"unanswered": number,"waiting": number
            }[]
                           },
"worker_claim_pdf":
{ Args: { "_lease_seconds": number }; Returns: {
              "agency_id": string,"attempt": number,"client_id": string,"export_id": string,"language": string,"lease_token": string,"token": string
            }[]
                           },
"worker_claim_preview_cleanup":
{ Args: { "_limit": number }; Returns: {
              "link_id": string
            }[]
                           },
"worker_claim_previews":
{ Args: { "_lease_seconds": number }; Returns: {
              "attempt": number,"expires_at": string,"files": Json,"lease_token": string,"link_id": string
            }[]
                           },
"worker_claim_run":
{ Args: { "_lease_seconds": number }; Returns: {
              "lease_token": string,"run_id": string
            }[]
                           },
"worker_claim_step":
{ Args: { "_agent": string,"_depends": (string)[],"_run": string,"_step_key": string,"_task": string }; Returns: {
              "attempt": number,"claimed": boolean,"status": Database["public"]['Enums']["step_status"],"step_id": string
            }[]
                           },
"worker_claim_system":
{ Args: { "_id": string,"_lease_seconds": number }; Returns: {
              "address": string,"client_id": string,"database": string,"id": string,"provider": string,"secret": string,"token": string
            }[]
                           },
"worker_clear_expired_choices":
{ Args: Record<PropertyKey, never>; Returns: number
                           },
"worker_expire_approvals":
{ Args: Record<PropertyKey, never>; Returns: number
                           },
"worker_fail_pdf":
{ Args: { "_error": string,"_id": string,"_retry": boolean,"_token": string }; Returns: boolean
                           },
"worker_fail_previews":
{ Args: { "_link": string,"_retry": boolean,"_stopped"?: boolean,"_token": string }; Returns: boolean
                           },
"worker_finish_meta_deletion":
{ Args: { "_id": string,"_meta_user_id": string }; Returns: number
                           },
"worker_finish_pdf":
{ Args: { "_id": string,"_path": string,"_size": number,"_token": string }; Returns: boolean
                           },
"worker_finish_preview_cleanup":
{ Args: { "_link": string }; Returns: undefined
                           },
"worker_finish_previews":
{ Args: { "_files": Json,"_link": string,"_token": string }; Returns: boolean
                           },
"worker_finish_step":
{ Args: { "_agent": string,"_cost": number,"_data": Json,"_error": string,"_latency": number,"_model": string,"_narrative": string,"_outcome": string,"_status": Database["public"]['Enums']["step_status"],"_step": string,"_tokens_in": number,"_tokens_out": number,"_version": number }; Returns: undefined
                           },
"worker_finish_system":
{ Args: { "_error": string,"_figures": Json,"_id": string,"_token": string }; Returns: boolean
                           },
"worker_heartbeat":
{ Args: { "_name": string,"_started_at": string }; Returns: undefined
                           },
"worker_housekeeping":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"worker_mark_account_expired":
{ Args: { "_id": string }; Returns: undefined
                           },
"worker_mark_notification_emailed":
{ Args: { "_id": string }; Returns: undefined
                           },
"worker_orphan_objects":
{ Args: { "_limit": number }; Returns: {
              "bucket": string,"path": string
            }[]
                           },
"worker_record_billing_event":
{ Args: { "_agency": string,"_event_id": string,"_payload": Json,"_provider": string,"_type": string }; Returns: boolean
                           },
"worker_record_digest":
{ Args: { "_cost": number,"_digest": string,"_error": string,"_facts": Json,"_language": string,"_latency": number,"_model": string,"_status": string,"_tokens_in": number,"_tokens_out": number }; Returns: undefined
                           },
"worker_release_digest":
{ Args: { "_delay_seconds": number,"_digest": string,"_token": string }; Returns: undefined
                           },
"worker_release_run":
{ Args: { "_crashed": boolean,"_delay_seconds": number,"_run": string,"_token": string }; Returns: string
                           },
"worker_renew_digest":
{ Args: { "_digest": string,"_lease_seconds": number,"_token": string }; Returns: boolean
                           },
"worker_renew_previews":
{ Args: { "_lease_seconds": number,"_link": string,"_token": string }; Returns: boolean
                           },
"worker_renew_run":
{ Args: { "_lease_seconds": number,"_run": string,"_token": string }; Returns: boolean
                           },
"worker_send_calendar":
{ Args: { "_run": string }; Returns: number
                           },
"worker_set_meta_secret":
{ Args: { "_secret": string }; Returns: undefined
                           },
"worker_system_reminders":
{ Args: Record<PropertyKey, never>; Returns: number
                           },
"worker_update_account_token":
{ Args: { "_expires_at": string,"_id": string,"_token": string }; Returns: undefined
                           },
"worker_update_run":
{ Args: { "_patch": Json,"_run": string }; Returns: undefined
                           }
          }
          Enums: {
            "agent_kind": "planner"|"specialist"|"consolidator"|"qa"|"digest"|"calendar"|"analyst"|"website","fact_source": "verified"|"client_provided"|"from_document"|"from_data_file"|"from_website"|"assumption"|"ai_suggestion"|"missing"|"outdated","qa_verdict": "pass"|"needs_revision"|"blocked"|"not_checked","run_status": "draft"|"queued"|"running"|"waiting_for_input"|"needs_revision"|"blocked"|"failed"|"cancelled"|"completed","step_status": "queued"|"running"|"completed"|"failed"|"incomplete"|"skipped"|"blocked"|"cancelled"
          }
          CompositeTypes: {
            [_ in never]: never
          }
        }
}

type DatabaseWithoutInternals = Omit<Database, '__InternalSupabase'>

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
  ? (DefaultSchema["Tables"] & DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
      Row: infer R
    }
    ? R
    : never
  : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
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
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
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
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never
> = DefaultSchemaEnumNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
  ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
  : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never
> = PublicCompositeTypeNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
  ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
  : never

export const Constants = {
  "graphql_public": {
          Enums: {
            
          }
        },"public": {
          Enums: {
            "agent_kind": ["planner", "specialist", "consolidator", "qa", "digest", "calendar", "analyst", "website"],"fact_source": ["verified", "client_provided", "from_document", "from_data_file", "from_website", "assumption", "ai_suggestion", "missing", "outdated"],"qa_verdict": ["pass", "needs_revision", "blocked", "not_checked"],"run_status": ["draft", "queued", "running", "waiting_for_input", "needs_revision", "blocked", "failed", "cancelled", "completed"],"step_status": ["queued", "running", "completed", "failed", "incomplete", "skipped", "blocked", "cancelled"]
          }
        }
} as const
