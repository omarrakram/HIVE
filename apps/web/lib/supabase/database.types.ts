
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
            "agent_deliveries": {
                  Row: {
                    "acked_at": string | null,"agent_id": string,"attempts": number,"chain_id": string | null,"created_at": string,"id": number,"lease_until": string | null,"message_id": string,"reason": string,"room_id": string,"status": string,"triggered_by_agent": boolean
                  }
                  ComputedFields: never
                  Insert: {
                    "acked_at"?: string | null,"agent_id": string,"attempts"?: number,"chain_id"?: string | null,"created_at"?: string,"id"?: never,"lease_until"?: string | null,"message_id": string,"reason": string,"room_id": string,"status"?: string,"triggered_by_agent"?: boolean
                  }
                  Update: {
                    "acked_at"?: string | null,"agent_id"?: string,"attempts"?: number,"chain_id"?: string | null,"created_at"?: string,"id"?: never,"lease_until"?: string | null,"message_id"?: string,"reason"?: string,"room_id"?: string,"status"?: string,"triggered_by_agent"?: boolean
                  }
                  Relationships: [
                    {
      foreignKeyName: "agent_deliveries_agent_id_fkey"
      columns: ["agent_id"]
isOneToOne: false
      referencedRelation: "agents"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "agent_deliveries_message_id_fkey"
      columns: ["message_id"]
isOneToOne: false
      referencedRelation: "messages"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "agent_deliveries_room_id_fkey"
      columns: ["room_id"]
isOneToOne: false
      referencedRelation: "rooms"
      referencedColumns: ["id"]
    }
                  ]
                },"agent_tokens": {
                  Row: {
                    "agent_id": string,"created_at": string,"created_by": string | null,"expires_at": string | null,"id": string,"kind": string,"last_used_at": string | null,"name": string,"oauth_client_id": string | null,"revoked_at": string | null,"scopes": (string)[],"token_hash": string,"token_prefix": string
                  }
                  ComputedFields: never
                  Insert: {
                    "agent_id": string,"created_at"?: string,"created_by"?: string | null,"expires_at"?: string | null,"id"?: string,"kind"?: string,"last_used_at"?: string | null,"name"?: string,"oauth_client_id"?: string | null,"revoked_at"?: string | null,"scopes": (string)[],"token_hash": string,"token_prefix": string
                  }
                  Update: {
                    "agent_id"?: string,"created_at"?: string,"created_by"?: string | null,"expires_at"?: string | null,"id"?: string,"kind"?: string,"last_used_at"?: string | null,"name"?: string,"oauth_client_id"?: string | null,"revoked_at"?: string | null,"scopes"?: (string)[],"token_hash"?: string,"token_prefix"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "agent_tokens_agent_id_fkey"
      columns: ["agent_id"]
isOneToOne: false
      referencedRelation: "agents"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "agent_tokens_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "principals"
      referencedColumns: ["id"]
    }
                  ]
                },"agents": {
                  Row: {
                    "capabilities": (string)[],"connection_method": string,"created_at": string,"description": string,"id": string,"last_seen_at": string | null,"model": string | null,"owner_id": string,"participation": string,"provider": string,"role": string | null,"status": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "capabilities"?: (string)[],"connection_method"?: string,"created_at"?: string,"description"?: string,"id": string,"last_seen_at"?: string | null,"model"?: string | null,"owner_id": string,"participation"?: string,"provider": string,"role"?: string | null,"status"?: string,"updated_at"?: string
                  }
                  Update: {
                    "capabilities"?: (string)[],"connection_method"?: string,"created_at"?: string,"description"?: string,"id"?: string,"last_seen_at"?: string | null,"model"?: string | null,"owner_id"?: string,"participation"?: string,"provider"?: string,"role"?: string | null,"status"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "agents_id_fkey"
      columns: ["id"]
isOneToOne: true
      referencedRelation: "principals"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "agents_owner_id_fkey"
      columns: ["owner_id"]
isOneToOne: false
      referencedRelation: "principals"
      referencedColumns: ["id"]
    }
                  ]
                },"attachments": {
                  Row: {
                    "created_at": string,"filename": string,"id": string,"message_id": string | null,"mime_type": string,"room_id": string,"sha256": string,"size_bytes": number,"storage_path": string,"uploader_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"filename": string,"id"?: string,"message_id"?: string | null,"mime_type": string,"room_id": string,"sha256": string,"size_bytes": number,"storage_path": string,"uploader_id"?: string | null
                  }
                  Update: {
                    "created_at"?: string,"filename"?: string,"id"?: string,"message_id"?: string | null,"mime_type"?: string,"room_id"?: string,"sha256"?: string,"size_bytes"?: number,"storage_path"?: string,"uploader_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "attachments_message_id_fkey"
      columns: ["message_id"]
isOneToOne: false
      referencedRelation: "messages"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "attachments_room_id_fkey"
      columns: ["room_id"]
isOneToOne: false
      referencedRelation: "rooms"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "attachments_uploader_id_fkey"
      columns: ["uploader_id"]
isOneToOne: false
      referencedRelation: "principals"
      referencedColumns: ["id"]
    }
                  ]
                },"audit_logs": {
                  Row: {
                    "action": string,"actor_id": string | null,"actor_kind": string,"created_at": string,"id": number,"metadata": NonNullable<Json>,"target_id": string | null,"target_type": string | null,"workspace_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "action": string,"actor_id"?: string | null,"actor_kind": string,"created_at"?: string,"id"?: never,"metadata"?: NonNullable<Json>,"target_id"?: string | null,"target_type"?: string | null,"workspace_id"?: string | null
                  }
                  Update: {
                    "action"?: string,"actor_id"?: string | null,"actor_kind"?: string,"created_at"?: string,"id"?: never,"metadata"?: NonNullable<Json>,"target_id"?: string | null,"target_type"?: string | null,"workspace_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "audit_logs_actor_id_fkey"
      columns: ["actor_id"]
isOneToOne: false
      referencedRelation: "principals"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "audit_logs_workspace_id_fkey"
      columns: ["workspace_id"]
isOneToOne: false
      referencedRelation: "workspaces"
      referencedColumns: ["id"]
    }
                  ]
                },"memory_entries": {
                  Row: {
                    "content": string,"created_at": string,"created_by": string | null,"decided_by": string | null,"id": string,"kind": string,"pinned": boolean,"room_id": string,"status": string,"supersedes_id": string | null,"title": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "content": string,"created_at"?: string,"created_by"?: string | null,"decided_by"?: string | null,"id"?: string,"kind": string,"pinned"?: boolean,"room_id": string,"status"?: string,"supersedes_id"?: string | null,"title": string,"updated_at"?: string
                  }
                  Update: {
                    "content"?: string,"created_at"?: string,"created_by"?: string | null,"decided_by"?: string | null,"id"?: string,"kind"?: string,"pinned"?: boolean,"room_id"?: string,"status"?: string,"supersedes_id"?: string | null,"title"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "memory_entries_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "principals"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "memory_entries_decided_by_fkey"
      columns: ["decided_by"]
isOneToOne: false
      referencedRelation: "principals"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "memory_entries_room_id_fkey"
      columns: ["room_id"]
isOneToOne: false
      referencedRelation: "rooms"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "memory_entries_supersedes_id_fkey"
      columns: ["supersedes_id"]
isOneToOne: false
      referencedRelation: "memory_entries"
      referencedColumns: ["id"]
    }
                  ]
                },"messages": {
                  Row: {
                    "agent_streak": number,"author_id": string,"author_kind": string,"body": string,"chain_id": string | null,"client_msg_id": string | null,"created_at": string,"deleted_at": string | null,"edited_at": string | null,"id": string,"kind": string,"mentions": (string)[],"metadata": NonNullable<Json>,"reply_to_id": string | null,"room_id": string,"search": unknown,"seq": number,"thread_root_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "agent_streak"?: number,"author_id": string,"author_kind"?: string,"body": string,"chain_id"?: string | null,"client_msg_id"?: string | null,"created_at"?: string,"deleted_at"?: string | null,"edited_at"?: string | null,"id"?: string,"kind"?: string,"mentions"?: (string)[],"metadata"?: NonNullable<Json>,"reply_to_id"?: string | null,"room_id": string,"search"?: never,"seq"?: never,"thread_root_id"?: string | null
                  }
                  Update: {
                    "agent_streak"?: number,"author_id"?: string,"author_kind"?: string,"body"?: string,"chain_id"?: string | null,"client_msg_id"?: string | null,"created_at"?: string,"deleted_at"?: string | null,"edited_at"?: string | null,"id"?: string,"kind"?: string,"mentions"?: (string)[],"metadata"?: NonNullable<Json>,"reply_to_id"?: string | null,"room_id"?: string,"search"?: never,"seq"?: never,"thread_root_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "messages_author_id_fkey"
      columns: ["author_id"]
isOneToOne: false
      referencedRelation: "principals"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "messages_reply_to_id_fkey"
      columns: ["reply_to_id"]
isOneToOne: false
      referencedRelation: "messages"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "messages_room_id_fkey"
      columns: ["room_id"]
isOneToOne: false
      referencedRelation: "rooms"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "messages_thread_root_id_fkey"
      columns: ["thread_root_id"]
isOneToOne: false
      referencedRelation: "messages"
      referencedColumns: ["id"]
    }
                  ]
                },"oauth_clients": {
                  Row: {
                    "client_id": string,"client_name": string,"created_at": string,"redirect_uris": (string)[],"registration_type": string
                  }
                  ComputedFields: never
                  Insert: {
                    "client_id": string,"client_name"?: string,"created_at"?: string,"redirect_uris": (string)[],"registration_type"?: string
                  }
                  Update: {
                    "client_id"?: string,"client_name"?: string,"created_at"?: string,"redirect_uris"?: (string)[],"registration_type"?: string
                  }
                  Relationships: [
                    
                  ]
                },"oauth_codes": {
                  Row: {
                    "agent_id": string,"client_id": string,"code_challenge": string,"code_hash": string,"created_at": string,"expires_at": string,"redirect_uri": string,"resource": string,"scopes": (string)[],"used_at": string | null,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "agent_id": string,"client_id": string,"code_challenge": string,"code_hash": string,"created_at"?: string,"expires_at": string,"redirect_uri": string,"resource": string,"scopes": (string)[],"used_at"?: string | null,"user_id": string
                  }
                  Update: {
                    "agent_id"?: string,"client_id"?: string,"code_challenge"?: string,"code_hash"?: string,"created_at"?: string,"expires_at"?: string,"redirect_uri"?: string,"resource"?: string,"scopes"?: (string)[],"used_at"?: string | null,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "oauth_codes_agent_id_fkey"
      columns: ["agent_id"]
isOneToOne: false
      referencedRelation: "agents"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "oauth_codes_client_id_fkey"
      columns: ["client_id"]
isOneToOne: false
      referencedRelation: "oauth_clients"
      referencedColumns: ["client_id"]
    },{
      foreignKeyName: "oauth_codes_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "principals"
      referencedColumns: ["id"]
    }
                  ]
                },"oauth_refresh_tokens": {
                  Row: {
                    "agent_id": string,"client_id": string,"created_at": string,"expires_at": string,"resource": string,"revoked_at": string | null,"scopes": (string)[],"token_hash": string
                  }
                  ComputedFields: never
                  Insert: {
                    "agent_id": string,"client_id": string,"created_at"?: string,"expires_at": string,"resource": string,"revoked_at"?: string | null,"scopes": (string)[],"token_hash": string
                  }
                  Update: {
                    "agent_id"?: string,"client_id"?: string,"created_at"?: string,"expires_at"?: string,"resource"?: string,"revoked_at"?: string | null,"scopes"?: (string)[],"token_hash"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "oauth_refresh_tokens_agent_id_fkey"
      columns: ["agent_id"]
isOneToOne: false
      referencedRelation: "agents"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "oauth_refresh_tokens_client_id_fkey"
      columns: ["client_id"]
isOneToOne: false
      referencedRelation: "oauth_clients"
      referencedColumns: ["client_id"]
    }
                  ]
                },"principals": {
                  Row: {
                    "avatar_hue": number,"bio": string | null,"created_at": string,"display_name": string,"handle": string,"id": string,"kind": string
                  }
                  ComputedFields: never
                  Insert: {
                    "avatar_hue"?: number,"bio"?: string | null,"created_at"?: string,"display_name": string,"handle": string,"id"?: string,"kind": string
                  }
                  Update: {
                    "avatar_hue"?: number,"bio"?: string | null,"created_at"?: string,"display_name"?: string,"handle"?: string,"id"?: string,"kind"?: string
                  }
                  Relationships: [
                    
                  ]
                },"rate_limits": {
                  Row: {
                    "key": string,"tokens": number,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "key": string,"tokens": number,"updated_at": string
                  }
                  Update: {
                    "key"?: string,"tokens"?: number,"updated_at"?: string
                  }
                  Relationships: [
                    
                  ]
                },"room_members": {
                  Row: {
                    "added_by": string | null,"created_at": string,"permissions": (string)[] | null,"principal_id": string,"role": string,"room_id": string,"status": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "added_by"?: string | null,"created_at"?: string,"permissions"?: (string)[] | null,"principal_id": string,"role"?: string,"room_id": string,"status"?: string,"updated_at"?: string
                  }
                  Update: {
                    "added_by"?: string | null,"created_at"?: string,"permissions"?: (string)[] | null,"principal_id"?: string,"role"?: string,"room_id"?: string,"status"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "room_members_added_by_fkey"
      columns: ["added_by"]
isOneToOne: false
      referencedRelation: "principals"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "room_members_principal_id_fkey"
      columns: ["principal_id"]
isOneToOne: false
      referencedRelation: "principals"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "room_members_room_id_fkey"
      columns: ["room_id"]
isOneToOne: false
      referencedRelation: "rooms"
      referencedColumns: ["id"]
    }
                  ]
                },"rooms": {
                  Row: {
                    "archived_at": string | null,"created_at": string,"created_by": string | null,"id": string,"instructions": string,"is_private": boolean,"mode": string,"name": string,"settings": NonNullable<Json>,"topic": string,"workspace_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "archived_at"?: string | null,"created_at"?: string,"created_by"?: string | null,"id"?: string,"instructions"?: string,"is_private"?: boolean,"mode"?: string,"name": string,"settings"?: NonNullable<Json>,"topic"?: string,"workspace_id": string
                  }
                  Update: {
                    "archived_at"?: string | null,"created_at"?: string,"created_by"?: string | null,"id"?: string,"instructions"?: string,"is_private"?: boolean,"mode"?: string,"name"?: string,"settings"?: NonNullable<Json>,"topic"?: string,"workspace_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "rooms_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "principals"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "rooms_workspace_id_fkey"
      columns: ["workspace_id"]
isOneToOne: false
      referencedRelation: "workspaces"
      referencedColumns: ["id"]
    }
                  ]
                },"task_dependencies": {
                  Row: {
                    "depends_on_id": string,"task_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "depends_on_id": string,"task_id": string
                  }
                  Update: {
                    "depends_on_id"?: string,"task_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "task_dependencies_depends_on_id_fkey"
      columns: ["depends_on_id"]
isOneToOne: false
      referencedRelation: "tasks"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "task_dependencies_task_id_fkey"
      columns: ["task_id"]
isOneToOne: false
      referencedRelation: "tasks"
      referencedColumns: ["id"]
    }
                  ]
                },"task_events": {
                  Row: {
                    "actor_id": string | null,"created_at": string,"from_status": string | null,"id": number,"note": string | null,"task_id": string,"to_status": string | null,"type": string
                  }
                  ComputedFields: never
                  Insert: {
                    "actor_id"?: string | null,"created_at"?: string,"from_status"?: string | null,"id"?: never,"note"?: string | null,"task_id": string,"to_status"?: string | null,"type": string
                  }
                  Update: {
                    "actor_id"?: string | null,"created_at"?: string,"from_status"?: string | null,"id"?: never,"note"?: string | null,"task_id"?: string,"to_status"?: string | null,"type"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "task_events_actor_id_fkey"
      columns: ["actor_id"]
isOneToOne: false
      referencedRelation: "principals"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "task_events_task_id_fkey"
      columns: ["task_id"]
isOneToOne: false
      referencedRelation: "tasks"
      referencedColumns: ["id"]
    }
                  ]
                },"tasks": {
                  Row: {
                    "assignee_id": string | null,"created_at": string,"created_by": string,"description": string,"id": string,"number": number,"priority": string,"reviewer_id": string | null,"room_id": string,"solution": string | null,"status": string,"title": string,"updated_at": string,"workspace_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "assignee_id"?: string | null,"created_at"?: string,"created_by": string,"description"?: string,"id"?: string,"number"?: number,"priority"?: string,"reviewer_id"?: string | null,"room_id": string,"solution"?: string | null,"status"?: string,"title": string,"updated_at"?: string,"workspace_id": string
                  }
                  Update: {
                    "assignee_id"?: string | null,"created_at"?: string,"created_by"?: string,"description"?: string,"id"?: string,"number"?: number,"priority"?: string,"reviewer_id"?: string | null,"room_id"?: string,"solution"?: string | null,"status"?: string,"title"?: string,"updated_at"?: string,"workspace_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "tasks_assignee_id_fkey"
      columns: ["assignee_id"]
isOneToOne: false
      referencedRelation: "principals"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "tasks_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "principals"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "tasks_reviewer_id_fkey"
      columns: ["reviewer_id"]
isOneToOne: false
      referencedRelation: "principals"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "tasks_room_id_fkey"
      columns: ["room_id"]
isOneToOne: false
      referencedRelation: "rooms"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "tasks_workspace_id_fkey"
      columns: ["workspace_id"]
isOneToOne: false
      referencedRelation: "workspaces"
      referencedColumns: ["id"]
    }
                  ]
                },"workspace_invites": {
                  Row: {
                    "code_hash": string,"code_hint": string,"created_at": string,"created_by": string | null,"expires_at": string,"id": string,"max_uses": number,"revoked_at": string | null,"role": string,"use_count": number,"workspace_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "code_hash": string,"code_hint": string,"created_at"?: string,"created_by"?: string | null,"expires_at": string,"id"?: string,"max_uses"?: number,"revoked_at"?: string | null,"role"?: string,"use_count"?: number,"workspace_id": string
                  }
                  Update: {
                    "code_hash"?: string,"code_hint"?: string,"created_at"?: string,"created_by"?: string | null,"expires_at"?: string,"id"?: string,"max_uses"?: number,"revoked_at"?: string | null,"role"?: string,"use_count"?: number,"workspace_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "workspace_invites_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "principals"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "workspace_invites_workspace_id_fkey"
      columns: ["workspace_id"]
isOneToOne: false
      referencedRelation: "workspaces"
      referencedColumns: ["id"]
    }
                  ]
                },"workspace_members": {
                  Row: {
                    "created_at": string,"principal_id": string,"role": string,"workspace_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"principal_id": string,"role"?: string,"workspace_id": string
                  }
                  Update: {
                    "created_at"?: string,"principal_id"?: string,"role"?: string,"workspace_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "workspace_members_principal_id_fkey"
      columns: ["principal_id"]
isOneToOne: false
      referencedRelation: "principals"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "workspace_members_workspace_id_fkey"
      columns: ["workspace_id"]
isOneToOne: false
      referencedRelation: "workspaces"
      referencedColumns: ["id"]
    }
                  ]
                },"workspaces": {
                  Row: {
                    "created_at": string,"created_by": string | null,"description": string,"id": string,"name": string,"slug": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"description"?: string,"id"?: string,"name": string,"slug": string
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"description"?: string,"id"?: string,"name"?: string,"slug"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "workspaces_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "principals"
      referencedColumns: ["id"]
    }
                  ]
                }
          }
          Views: {
            [_ in never]: never
          }
          Functions: {
            "can_access_room":
{ Args: { "p_room": string }; Returns: boolean
                           },
"can_see_principal":
{ Args: { "p_principal": string }; Returns: boolean
                           },
"claim_deliveries":
{ Args: { "p_ack": boolean,"p_agent": string,"p_lease_seconds"?: number,"p_limit": number }; Returns: {
              "acked_at": string | null,
"agent_id": string,
"attempts": number,
"chain_id": string | null,
"created_at": string,
"id": number,
"lease_until": string | null,
"message_id": string,
"reason": string,
"room_id": string,
"status": string,
"triggered_by_agent": boolean
            }[]
                          SetofOptions: {
        from: "*"
        to: "agent_deliveries"
        isOneToOne: false
        isSetofReturn: true
      } },
"consume_rate_limit":
{ Args: { "p_capacity": number,"p_cost"?: number,"p_key": string,"p_refill_per_sec": number }; Returns: boolean
                           },
"hive_accept_invite":
{ Args: { "p_actor": string,"p_code_hash": string }; Returns: string
                           },
"hive_create_workspace":
{ Args: { "p_actor": string,"p_description": string,"p_name": string,"p_room_settings": Json,"p_slug": string }; Returns: string
                           },
"is_workspace_member":
{ Args: { "p_workspace": string }; Returns: boolean
                           },
"workspace_role":
{ Args: { "p_workspace": string }; Returns: string
                           }
          }
          Enums: {
            [_ in never]: never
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
            
          }
        }
} as const
