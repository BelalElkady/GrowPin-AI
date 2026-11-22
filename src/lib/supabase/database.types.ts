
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
                    "country": string | null,"created_at": string,"created_by": string,"id": string,"name": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "country"?: string | null,"created_at"?: string,"created_by": string,"id"?: string,"name": string,"updated_at"?: string
                  }
                  Update: {
                    "country"?: string | null,"created_at"?: string,"created_by"?: string,"id"?: string,"name"?: string,"updated_at"?: string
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
                    "agency_id": string | null,"agent_key": string | null,"client_id": string | null,"cost_usd": number | null,"created_at": string,"created_by": string | null,"id": string,"latency_ms": number,"model": string,"outcome": string,"prompt_version": number | null,"purpose": string,"tokens_in": number,"tokens_out": number
                  }
                  ComputedFields: never
                  Insert: {
                    "agency_id"?: string | null,"agent_key"?: string | null,"client_id"?: string | null,"cost_usd"?: number | null,"created_at"?: string,"created_by"?: string | null,"id"?: string,"latency_ms"?: number,"model": string,"outcome": string,"prompt_version"?: number | null,"purpose": string,"tokens_in"?: number,"tokens_out"?: number
                  }
                  Update: {
                    "agency_id"?: string | null,"agent_key"?: string | null,"client_id"?: string | null,"cost_usd"?: number | null,"created_at"?: string,"created_by"?: string | null,"id"?: string,"latency_ms"?: number,"model"?: string,"outcome"?: string,"prompt_version"?: number | null,"purpose"?: string,"tokens_in"?: number,"tokens_out"?: number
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
                },"clients": {
                  Row: {
                    "agency_id": string,"created_at": string,"created_by": string,"id": string,"name": string,"updated_at": string,"website": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "agency_id": string,"created_at"?: string,"created_by": string,"id"?: string,"name": string,"updated_at"?: string,"website"?: string | null
                  }
                  Update: {
                    "agency_id"?: string,"created_at"?: string,"created_by"?: string,"id"?: string,"name"?: string,"updated_at"?: string,"website"?: string | null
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
                },"support_grants": {
                  Row: {
                    "agency_id": string,"client_id": string,"created_at": string,"expires_at": string,"granted_by": string,"grantee_id": string,"id": string,"revoked_at": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "agency_id": string,"client_id": string,"created_at"?: string,"expires_at": string,"granted_by": string,"grantee_id": string,"id"?: string,"revoked_at"?: string | null
                  }
                  Update: {
                    "agency_id"?: string,"client_id"?: string,"created_at"?: string,"expires_at"?: string,"granted_by"?: string,"grantee_id"?: string,"id"?: string,"revoked_at"?: string | null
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
                }
          }
          Views: {
            [_ in never]: never
          }
          Functions: {
            "accept_invitation":
{ Args: { "_token": string }; Returns: string
                           },
"admin_activate_prompt":
{ Args: { "_key": string,"_version": number }; Returns: undefined
                           },
"admin_record_test_call":
{ Args: { "_agent": string,"_cost": number,"_latency": number,"_model": string,"_outcome": string,"_tokens_in": number,"_tokens_out": number,"_version": number }; Returns: string
                           },
"admin_save_prompt":
{ Args: { "_activate": boolean,"_body": string,"_key": string,"_note": string }; Returns: number
                           },
"admin_update_agent":
{ Args: { "_active": boolean,"_key": string,"_max_tokens": number,"_model": string,"_temperature": number }; Returns: undefined
                           },
"agency_role":
{ Args: { "_agency": string }; Returns: string
                           },
"agency_team":
{ Args: { "_agency": string }; Returns: {
              "email": string,"full_name": string,"joined_at": string,"role": string,"user_id": string
            }[]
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
"change_member_role":
{ Args: { "_agency": string,"_role": string,"_user": string }; Returns: undefined
                           },
"clear_client_fact":
{ Args: { "_client": string,"_field": string }; Returns: undefined
                           },
"client_file_allowed":
{ Args: { "_name": string,"_write": boolean }; Returns: boolean
                           },
"create_agency":
{ Args: { "_country"?: string,"_name": string }; Returns: string
                           },
"create_client":
{ Args: { "_agency": string,"_name": string,"_website"?: string }; Returns: string
                           },
"delete_client_data_file":
{ Args: { "_id": string }; Returns: string
                           },
"delete_client_document":
{ Args: { "_id": string }; Returns: string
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
"record_website_snapshot":
{ Args: { "_client": string,"_error": string,"_pages": Json,"_status": string,"_text": string,"_url": string }; Returns: string
                           },
"register_client_data_file":
{ Args: { "_client": string,"_file_name": string,"_kind": string,"_path": string,"_period_end"?: string,"_period_start"?: string }; Returns: string
                           },
"register_client_document":
{ Args: { "_client": string,"_file_name": string,"_path": string }; Returns: string
                           },
"remove_member":
{ Args: { "_agency": string,"_user": string }; Returns: undefined
                           },
"revoke_invitation":
{ Args: { "_invitation": string }; Returns: undefined
                           },
"set_client_fact":
{ Args: { "_client": string,"_field": string,"_source": Database["public"]['Enums']["fact_source"],"_source_ref"?: Json,"_value": Json }; Returns: undefined
                           },
"set_client_members":
{ Args: { "_client": string,"_user_ids": (string)[] }; Returns: undefined
                           },
"update_agency":
{ Args: { "_agency": string,"_country": string,"_name": string }; Returns: undefined
                           }
          }
          Enums: {
            "agent_kind": "planner"|"specialist"|"consolidator"|"qa"|"digest","fact_source": "verified"|"client_provided"|"from_document"|"from_data_file"|"from_website"|"assumption"|"ai_suggestion"|"missing"|"outdated"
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
            "agent_kind": ["planner", "specialist", "consolidator", "qa", "digest"],"fact_source": ["verified", "client_provided", "from_document", "from_data_file", "from_website", "assumption", "ai_suggestion", "missing", "outdated"]
          }
        }
} as const
