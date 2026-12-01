
export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]

export type Database = {
  
  "public": {
          Tables: {
            "account": {
                  Row: {
                    "avatar_path": string | null,"avatar_source_id": string | null,"bio": string | null,"category": string | null,"company_id": string,"created_at": string,"created_by": string | null,"creator_id": string | null,"display_name": string | null,"external_id": string | null,"external_url": string | null,"handle": string,"id": string,"is_business": boolean,"is_verified": boolean,"kind": Database["public"]['Enums']["account_kind"],"last_synced_at": string | null,"origin": Database["public"]['Enums']["origin"],"origin_detail": string | null,"platform": Database["public"]['Enums']["platform"],"platform_data": NonNullable<Json>,"social_profile_id": string | null,"status": Database["public"]['Enums']["account_status"]
                  }
                  ComputedFields: never
                  Insert: {
                    "avatar_path"?: string | null,"avatar_source_id"?: string | null,"bio"?: string | null,"category"?: string | null,"company_id": string,"created_at"?: string,"created_by"?: string | null,"creator_id"?: string | null,"display_name"?: string | null,"external_id"?: string | null,"external_url"?: string | null,"handle": string,"id"?: string,"is_business"?: boolean,"is_verified"?: boolean,"kind": Database["public"]['Enums']["account_kind"],"last_synced_at"?: string | null,"origin": Database["public"]['Enums']["origin"],"origin_detail"?: string | null,"platform"?: Database["public"]['Enums']["platform"],"platform_data"?: NonNullable<Json>,"social_profile_id"?: string | null,"status"?: Database["public"]['Enums']["account_status"]
                  }
                  Update: {
                    "avatar_path"?: string | null,"avatar_source_id"?: string | null,"bio"?: string | null,"category"?: string | null,"company_id"?: string,"created_at"?: string,"created_by"?: string | null,"creator_id"?: string | null,"display_name"?: string | null,"external_id"?: string | null,"external_url"?: string | null,"handle"?: string,"id"?: string,"is_business"?: boolean,"is_verified"?: boolean,"kind"?: Database["public"]['Enums']["account_kind"],"last_synced_at"?: string | null,"origin"?: Database["public"]['Enums']["origin"],"origin_detail"?: string | null,"platform"?: Database["public"]['Enums']["platform"],"platform_data"?: NonNullable<Json>,"social_profile_id"?: string | null,"status"?: Database["public"]['Enums']["account_status"]
                  }
                  Relationships: [
                    {
      foreignKeyName: "account_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "company"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "account_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profile"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "account_creator_fk"
      columns: ["company_id","creator_id"]
isOneToOne: false
      referencedRelation: "creator"
      referencedColumns: ["company_id","id"]
    },{
      foreignKeyName: "account_social_profile_id_fkey"
      columns: ["social_profile_id"]
isOneToOne: false
      referencedRelation: "social_profile"
      referencedColumns: ["id"]
    }
                  ]
                },"account_snapshot": {
                  Row: {
                    "account_id": string,"avatar_path": string | null,"bio": string | null,"captured_at": string,"category": string | null,"company_id": string,"created_at": string,"display_name": string | null,"external_url": string | null,"followers": number | null,"following": number | null,"id": string,"is_business": boolean | null,"is_verified": boolean | null,"platform_data": NonNullable<Json>,"post_count": number | null,"source": string
                  }
                  ComputedFields: never
                  Insert: {
                    "account_id": string,"avatar_path"?: string | null,"bio"?: string | null,"captured_at": string,"category"?: string | null,"company_id": string,"created_at"?: string,"display_name"?: string | null,"external_url"?: string | null,"followers"?: number | null,"following"?: number | null,"id"?: string,"is_business"?: boolean | null,"is_verified"?: boolean | null,"platform_data"?: NonNullable<Json>,"post_count"?: number | null,"source"?: string
                  }
                  Update: {
                    "account_id"?: string,"avatar_path"?: string | null,"bio"?: string | null,"captured_at"?: string,"category"?: string | null,"company_id"?: string,"created_at"?: string,"display_name"?: string | null,"external_url"?: string | null,"followers"?: number | null,"following"?: number | null,"id"?: string,"is_business"?: boolean | null,"is_verified"?: boolean | null,"platform_data"?: NonNullable<Json>,"post_count"?: number | null,"source"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "account_snapshot_company_id_account_id_fkey"
      columns: ["company_id","account_id"]
isOneToOne: false
      referencedRelation: "account"
      referencedColumns: ["company_id","id"]
    },{
      foreignKeyName: "account_snapshot_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "company"
      referencedColumns: ["id"]
    }
                  ]
                },"admin_access_log": {
                  Row: {
                    "action": string,"admin_profile_id": string | null,"company_id": string,"created_at": string,"id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "action": string,"admin_profile_id"?: string | null,"company_id": string,"created_at"?: string,"id"?: string
                  }
                  Update: {
                    "action"?: string,"admin_profile_id"?: string | null,"company_id"?: string,"created_at"?: string,"id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "admin_access_log_admin_profile_id_fkey"
      columns: ["admin_profile_id"]
isOneToOne: false
      referencedRelation: "profile"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "admin_access_log_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "company"
      referencedColumns: ["id"]
    }
                  ]
                },"audience_comment": {
                  Row: {
                    "account_id": string,"author_hash": string,"clustered_at": string | null,"collected_at": string,"commented_at": string,"company_id": string,"external_id": string,"id": string,"like_count": number,"media_id": string,"parent_external_id": string | null,"platform": Database["public"]['Enums']["platform"],"post_id": string | null,"question_id": string | null,"text": string
                  }
                  ComputedFields: never
                  Insert: {
                    "account_id": string,"author_hash": string,"clustered_at"?: string | null,"collected_at"?: string,"commented_at": string,"company_id": string,"external_id": string,"id"?: string,"like_count"?: number,"media_id": string,"parent_external_id"?: string | null,"platform": Database["public"]['Enums']["platform"],"post_id"?: string | null,"question_id"?: string | null,"text": string
                  }
                  Update: {
                    "account_id"?: string,"author_hash"?: string,"clustered_at"?: string | null,"collected_at"?: string,"commented_at"?: string,"company_id"?: string,"external_id"?: string,"id"?: string,"like_count"?: number,"media_id"?: string,"parent_external_id"?: string | null,"platform"?: Database["public"]['Enums']["platform"],"post_id"?: string | null,"question_id"?: string | null,"text"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "audience_comment_account_fkey"
      columns: ["company_id","account_id"]
isOneToOne: false
      referencedRelation: "account"
      referencedColumns: ["company_id","id"]
    },{
      foreignKeyName: "audience_comment_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "company"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "audience_comment_post_fkey"
      columns: ["company_id","post_id"]
isOneToOne: false
      referencedRelation: "post"
      referencedColumns: ["company_id","id"]
    },{
      foreignKeyName: "audience_comment_post_fkey"
      columns: ["company_id","post_id"]
isOneToOne: false
      referencedRelation: "post_with_score"
      referencedColumns: ["company_id","id"]
    },{
      foreignKeyName: "audience_comment_question_id_fkey"
      columns: ["question_id"]
isOneToOne: false
      referencedRelation: "audience_question"
      referencedColumns: ["id"]
    }
                  ]
                },"audience_question": {
                  Row: {
                    "company_id": string,"created_at": string,"examples": NonNullable<Json>,"first_seen": string,"id": string,"kind": string,"last_seen": string,"likes": number,"mentions": number,"platform": Database["public"]['Enums']["platform"],"post_ids": (string)[],"status": string,"status_changed_at": string | null,"status_changed_by": string | null,"text": string,"updated_at": string,"used_card_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "company_id": string,"created_at"?: string,"examples"?: NonNullable<Json>,"first_seen": string,"id"?: string,"kind": string,"last_seen": string,"likes"?: number,"mentions"?: number,"platform": Database["public"]['Enums']["platform"],"post_ids"?: (string)[],"status"?: string,"status_changed_at"?: string | null,"status_changed_by"?: string | null,"text": string,"updated_at"?: string,"used_card_id"?: string | null
                  }
                  Update: {
                    "company_id"?: string,"created_at"?: string,"examples"?: NonNullable<Json>,"first_seen"?: string,"id"?: string,"kind"?: string,"last_seen"?: string,"likes"?: number,"mentions"?: number,"platform"?: Database["public"]['Enums']["platform"],"post_ids"?: (string)[],"status"?: string,"status_changed_at"?: string | null,"status_changed_by"?: string | null,"text"?: string,"updated_at"?: string,"used_card_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "audience_question_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "company"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "audience_question_status_changed_by_fkey"
      columns: ["status_changed_by"]
isOneToOne: false
      referencedRelation: "profile"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "audience_question_used_card_fkey"
      columns: ["company_id","used_card_id"]
isOneToOne: false
      referencedRelation: "pipeline_card"
      referencedColumns: ["company_id","id"]
    }
                  ]
                },"business_profile": {
                  Row: {
                    "always_do": (string)[],"audience": string | null,"company_id": string,"cta_detail": string | null,"cta_kind": string | null,"current_situation": string | null,"desires": (string)[],"goals": (string)[],"market": string | null,"never_do": (string)[],"offers": (string)[],"pains": (string)[],"pillars": (string)[],"publish_platforms": (string)[],"stage": string | null,"story": string | null,"tones": (string)[],"tools": (string)[],"updated_at": string,"updated_by": string | null,"voice_guide": string | null,"voice_guide_post_count": number,"voice_guide_source": string | null,"voice_guide_updated_at": string | null,"weekly_videos": string | null,"what_you_do": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "always_do"?: (string)[],"audience"?: string | null,"company_id": string,"cta_detail"?: string | null,"cta_kind"?: string | null,"current_situation"?: string | null,"desires"?: (string)[],"goals"?: (string)[],"market"?: string | null,"never_do"?: (string)[],"offers"?: (string)[],"pains"?: (string)[],"pillars"?: (string)[],"publish_platforms"?: (string)[],"stage"?: string | null,"story"?: string | null,"tones"?: (string)[],"tools"?: (string)[],"updated_at"?: string,"updated_by"?: string | null,"voice_guide"?: string | null,"voice_guide_post_count"?: number,"voice_guide_source"?: string | null,"voice_guide_updated_at"?: string | null,"weekly_videos"?: string | null,"what_you_do"?: string | null
                  }
                  Update: {
                    "always_do"?: (string)[],"audience"?: string | null,"company_id"?: string,"cta_detail"?: string | null,"cta_kind"?: string | null,"current_situation"?: string | null,"desires"?: (string)[],"goals"?: (string)[],"market"?: string | null,"never_do"?: (string)[],"offers"?: (string)[],"pains"?: (string)[],"pillars"?: (string)[],"publish_platforms"?: (string)[],"stage"?: string | null,"story"?: string | null,"tones"?: (string)[],"tools"?: (string)[],"updated_at"?: string,"updated_by"?: string | null,"voice_guide"?: string | null,"voice_guide_post_count"?: number,"voice_guide_source"?: string | null,"voice_guide_updated_at"?: string | null,"weekly_videos"?: string | null,"what_you_do"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "business_profile_company_id_fkey"
      columns: ["company_id"]
isOneToOne: true
      referencedRelation: "company"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "business_profile_updated_by_fkey"
      columns: ["updated_by"]
isOneToOne: false
      referencedRelation: "profile"
      referencedColumns: ["id"]
    }
                  ]
                },"canvas_style": {
                  Row: {
                    "company_id": string,"created_at": string,"created_by": string | null,"doc": NonNullable<Json>,"id": string,"name": string,"origin": Database["public"]['Enums']["origin"],"origin_detail": string | null,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "company_id": string,"created_at"?: string,"created_by"?: string | null,"doc": NonNullable<Json>,"id"?: string,"name": string,"origin": Database["public"]['Enums']["origin"],"origin_detail"?: string | null,"updated_at"?: string
                  }
                  Update: {
                    "company_id"?: string,"created_at"?: string,"created_by"?: string | null,"doc"?: NonNullable<Json>,"id"?: string,"name"?: string,"origin"?: Database["public"]['Enums']["origin"],"origin_detail"?: string | null,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "canvas_style_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "company"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "canvas_style_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profile"
      referencedColumns: ["id"]
    }
                  ]
                },"card_activity": {
                  Row: {
                    "action": string,"card_id": string,"company_id": string,"created_at": string,"created_by": string | null,"fields": (string)[],"id": number,"origin": Database["public"]['Enums']["origin"],"origin_detail": string | null,"slide_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "action": string,"card_id": string,"company_id": string,"created_at"?: string,"created_by"?: string | null,"fields"?: (string)[],"id"?: never,"origin": Database["public"]['Enums']["origin"],"origin_detail"?: string | null,"slide_id"?: string | null
                  }
                  Update: {
                    "action"?: string,"card_id"?: string,"company_id"?: string,"created_at"?: string,"created_by"?: string | null,"fields"?: (string)[],"id"?: never,"origin"?: Database["public"]['Enums']["origin"],"origin_detail"?: string | null,"slide_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "card_activity_card_fkey"
      columns: ["company_id","card_id"]
isOneToOne: false
      referencedRelation: "pipeline_card"
      referencedColumns: ["company_id","id"]
    },{
      foreignKeyName: "card_activity_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "company"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "card_activity_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profile"
      referencedColumns: ["id"]
    }
                  ]
                },"card_media": {
                  Row: {
                    "bytes": number,"card_id": string,"company_id": string,"created_at": string,"created_by": string | null,"duration_seconds": number | null,"height": number | null,"id": string,"kind": Database["public"]['Enums']["card_media_kind"],"mime": string,"origin": Database["public"]['Enums']["origin"],"origin_detail": string | null,"path": string,"position": number,"render_id": string | null,"status": string,"width": number | null
                  }
                  ComputedFields: never
                  Insert: {
                    "bytes": number,"card_id": string,"company_id": string,"created_at"?: string,"created_by"?: string | null,"duration_seconds"?: number | null,"height"?: number | null,"id"?: string,"kind": Database["public"]['Enums']["card_media_kind"],"mime": string,"origin": Database["public"]['Enums']["origin"],"origin_detail"?: string | null,"path": string,"position"?: number,"render_id"?: string | null,"status"?: string,"width"?: number | null
                  }
                  Update: {
                    "bytes"?: number,"card_id"?: string,"company_id"?: string,"created_at"?: string,"created_by"?: string | null,"duration_seconds"?: number | null,"height"?: number | null,"id"?: string,"kind"?: Database["public"]['Enums']["card_media_kind"],"mime"?: string,"origin"?: Database["public"]['Enums']["origin"],"origin_detail"?: string | null,"path"?: string,"position"?: number,"render_id"?: string | null,"status"?: string,"width"?: number | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "card_media_card_fkey"
      columns: ["company_id","card_id"]
isOneToOne: false
      referencedRelation: "pipeline_card"
      referencedColumns: ["company_id","id"]
    },{
      foreignKeyName: "card_media_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "company"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "card_media_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profile"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "card_media_render_id_fkey"
      columns: ["render_id"]
isOneToOne: false
      referencedRelation: "carousel_render"
      referencedColumns: ["id"]
    }
                  ]
                },"card_media_trash": {
                  Row: {
                    "deleted_at": string,"path": string,"purge_after": string
                  }
                  ComputedFields: never
                  Insert: {
                    "deleted_at"?: string,"path": string,"purge_after"?: string
                  }
                  Update: {
                    "deleted_at"?: string,"path"?: string,"purge_after"?: string
                  }
                  Relationships: [
                    
                  ]
                },"carousel_look": {
                  Row: {
                    "company_id": string,"design": NonNullable<Json>,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "company_id": string,"design"?: NonNullable<Json>,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "company_id"?: string,"design"?: NonNullable<Json>,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "carousel_look_company_id_fkey"
      columns: ["company_id"]
isOneToOne: true
      referencedRelation: "company"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "carousel_look_updated_by_fkey"
      columns: ["updated_by"]
isOneToOne: false
      referencedRelation: "profile"
      referencedColumns: ["id"]
    }
                  ]
                },"carousel_photo": {
                  Row: {
                    "bytes": number,"company_id": string,"created_at": string,"created_by": string | null,"height": number,"id": string,"origin": Database["public"]['Enums']["origin"],"origin_detail": string | null,"path": string,"ready": boolean,"width": number
                  }
                  ComputedFields: never
                  Insert: {
                    "bytes": number,"company_id": string,"created_at"?: string,"created_by"?: string | null,"height": number,"id"?: string,"origin": Database["public"]['Enums']["origin"],"origin_detail"?: string | null,"path": string,"ready"?: boolean,"width": number
                  }
                  Update: {
                    "bytes"?: number,"company_id"?: string,"created_at"?: string,"created_by"?: string | null,"height"?: number,"id"?: string,"origin"?: Database["public"]['Enums']["origin"],"origin_detail"?: string | null,"path"?: string,"ready"?: boolean,"width"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "carousel_photo_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "company"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "carousel_photo_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profile"
      referencedColumns: ["id"]
    }
                  ]
                },"carousel_render": {
                  Row: {
                    "card_id": string,"company_id": string,"content_hash": string,"created_at": string,"created_by": string | null,"design": Json | null,"id": string,"job_id": string | null,"origin": Database["public"]['Enums']["origin"],"origin_detail": string | null,"slide_count": number,"slide_paths": (string)[],"style": NonNullable<Json>,"template": string,"template_id": string | null,"warnings": NonNullable<Json>
                  }
                  ComputedFields: never
                  Insert: {
                    "card_id": string,"company_id": string,"content_hash": string,"created_at"?: string,"created_by"?: string | null,"design"?: Json | null,"id"?: string,"job_id"?: string | null,"origin": Database["public"]['Enums']["origin"],"origin_detail"?: string | null,"slide_count": number,"slide_paths"?: (string)[],"style": NonNullable<Json>,"template": string,"template_id"?: string | null,"warnings"?: NonNullable<Json>
                  }
                  Update: {
                    "card_id"?: string,"company_id"?: string,"content_hash"?: string,"created_at"?: string,"created_by"?: string | null,"design"?: Json | null,"id"?: string,"job_id"?: string | null,"origin"?: Database["public"]['Enums']["origin"],"origin_detail"?: string | null,"slide_count"?: number,"slide_paths"?: (string)[],"style"?: NonNullable<Json>,"template"?: string,"template_id"?: string | null,"warnings"?: NonNullable<Json>
                  }
                  Relationships: [
                    {
      foreignKeyName: "carousel_render_card_fkey"
      columns: ["company_id","card_id"]
isOneToOne: false
      referencedRelation: "pipeline_card"
      referencedColumns: ["company_id","id"]
    },{
      foreignKeyName: "carousel_render_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "company"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "carousel_render_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profile"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "carousel_render_job_id_fkey"
      columns: ["job_id"]
isOneToOne: false
      referencedRelation: "job"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "carousel_render_template_id_fkey"
      columns: ["template_id"]
isOneToOne: false
      referencedRelation: "carousel_template"
      referencedColumns: ["id"]
    }
                  ]
                },"carousel_style": {
                  Row: {
                    "accent": string,"background": string,"company_id": string,"default_template": string,"font": string,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "accent"?: string,"background"?: string,"company_id": string,"default_template"?: string,"font"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "accent"?: string,"background"?: string,"company_id"?: string,"default_template"?: string,"font"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "carousel_style_company_id_fkey"
      columns: ["company_id"]
isOneToOne: true
      referencedRelation: "company"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "carousel_style_updated_by_fkey"
      columns: ["updated_by"]
isOneToOne: false
      referencedRelation: "profile"
      referencedColumns: ["id"]
    }
                  ]
                },"carousel_template": {
                  Row: {
                    "base": string,"company_id": string | null,"created_at": string,"created_by": string | null,"id": string,"is_default": boolean,"name": string,"options": NonNullable<Json>,"style": NonNullable<Json>,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "base": string,"company_id"?: string | null,"created_at"?: string,"created_by"?: string | null,"id"?: string,"is_default"?: boolean,"name": string,"options"?: NonNullable<Json>,"style": NonNullable<Json>,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "base"?: string,"company_id"?: string | null,"created_at"?: string,"created_by"?: string | null,"id"?: string,"is_default"?: boolean,"name"?: string,"options"?: NonNullable<Json>,"style"?: NonNullable<Json>,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "carousel_template_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "company"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "carousel_template_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profile"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "carousel_template_updated_by_fkey"
      columns: ["updated_by"]
isOneToOne: false
      referencedRelation: "profile"
      referencedColumns: ["id"]
    }
                  ]
                },"comment_media_state": {
                  Row: {
                    "account_id": string,"collected_at": string,"comments_count": number | null,"company_id": string,"media_id": string,"post_id": string | null,"shortcode": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "account_id": string,"collected_at"?: string,"comments_count"?: number | null,"company_id": string,"media_id": string,"post_id"?: string | null,"shortcode"?: string | null
                  }
                  Update: {
                    "account_id"?: string,"collected_at"?: string,"comments_count"?: number | null,"company_id"?: string,"media_id"?: string,"post_id"?: string | null,"shortcode"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "comment_media_state_account_fkey"
      columns: ["company_id","account_id"]
isOneToOne: false
      referencedRelation: "account"
      referencedColumns: ["company_id","id"]
    },{
      foreignKeyName: "comment_media_state_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "company"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "comment_media_state_post_fkey"
      columns: ["company_id","post_id"]
isOneToOne: false
      referencedRelation: "post"
      referencedColumns: ["company_id","id"]
    },{
      foreignKeyName: "comment_media_state_post_fkey"
      columns: ["company_id","post_id"]
isOneToOne: false
      referencedRelation: "post_with_score"
      referencedColumns: ["company_id","id"]
    }
                  ]
                },"company": {
                  Row: {
                    "canvas_enabled": boolean,"created_at": string,"id": string,"name": string,"niche": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "canvas_enabled"?: boolean,"created_at"?: string,"id"?: string,"name": string,"niche"?: string | null
                  }
                  Update: {
                    "canvas_enabled"?: boolean,"created_at"?: string,"id"?: string,"name"?: string,"niche"?: string | null
                  }
                  Relationships: [
                    
                  ]
                },"company_user": {
                  Row: {
                    "company_id": string,"created_at": string,"profile_id": string,"role": Database["public"]['Enums']["company_role"]
                  }
                  ComputedFields: never
                  Insert: {
                    "company_id": string,"created_at"?: string,"profile_id": string,"role": Database["public"]['Enums']["company_role"]
                  }
                  Update: {
                    "company_id"?: string,"created_at"?: string,"profile_id"?: string,"role"?: Database["public"]['Enums']["company_role"]
                  }
                  Relationships: [
                    {
      foreignKeyName: "company_user_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "company"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "company_user_profile_id_fkey"
      columns: ["profile_id"]
isOneToOne: false
      referencedRelation: "profile"
      referencedColumns: ["id"]
    }
                  ]
                },"content_brief": {
                  Row: {
                    "body": string,"company_id": string,"created_at": string,"created_by": string | null,"id": string,"input_fingerprint": string | null,"origin": Database["public"]['Enums']["origin"],"origin_detail": string | null,"period_days": number | null,"platform": Database["public"]['Enums']["platform"]
                  }
                  ComputedFields: never
                  Insert: {
                    "body": string,"company_id": string,"created_at"?: string,"created_by"?: string | null,"id"?: string,"input_fingerprint"?: string | null,"origin": Database["public"]['Enums']["origin"],"origin_detail"?: string | null,"period_days"?: number | null,"platform": Database["public"]['Enums']["platform"]
                  }
                  Update: {
                    "body"?: string,"company_id"?: string,"created_at"?: string,"created_by"?: string | null,"id"?: string,"input_fingerprint"?: string | null,"origin"?: Database["public"]['Enums']["origin"],"origin_detail"?: string | null,"period_days"?: number | null,"platform"?: Database["public"]['Enums']["platform"]
                  }
                  Relationships: [
                    {
      foreignKeyName: "content_brief_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "company"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "content_brief_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profile"
      referencedColumns: ["id"]
    }
                  ]
                },"creator": {
                  Row: {
                    "company_id": string,"created_at": string,"created_by": string | null,"display_name": string,"id": string,"kind": Database["public"]['Enums']["creator_kind"],"notes": string | null,"origin": Database["public"]['Enums']["origin"],"origin_detail": string | null,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "company_id": string,"created_at"?: string,"created_by"?: string | null,"display_name": string,"id"?: string,"kind": Database["public"]['Enums']["creator_kind"],"notes"?: string | null,"origin": Database["public"]['Enums']["origin"],"origin_detail"?: string | null,"updated_at"?: string
                  }
                  Update: {
                    "company_id"?: string,"created_at"?: string,"created_by"?: string | null,"display_name"?: string,"id"?: string,"kind"?: Database["public"]['Enums']["creator_kind"],"notes"?: string | null,"origin"?: Database["public"]['Enums']["origin"],"origin_detail"?: string | null,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "creator_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "company"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "creator_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profile"
      referencedColumns: ["id"]
    }
                  ]
                },"data_deletion_request": {
                  Row: {
                    "completed_at": string | null,"confirmation_code": string,"connections": number,"platform": Database["public"]['Enums']["platform"],"requested_at": string,"status": string
                  }
                  ComputedFields: never
                  Insert: {
                    "completed_at"?: string | null,"confirmation_code": string,"connections"?: number,"platform": Database["public"]['Enums']["platform"],"requested_at"?: string,"status"?: string
                  }
                  Update: {
                    "completed_at"?: string | null,"confirmation_code"?: string,"connections"?: number,"platform"?: Database["public"]['Enums']["platform"],"requested_at"?: string,"status"?: string
                  }
                  Relationships: [
                    
                  ]
                },"hook_library": {
                  Row: {
                    "audio_hook_structure": string | null,"content_structure": string | null,"content_type": string | null,"created_at": string,"duration_seconds": number | null,"embedding": string | null,"framework": string | null,"hook_structure": string,"id": string,"niche": string | null,"performance_rank": number | null,"raw_structure": string | null,"source": string,"spoken_hook": string,"text_hook": string | null,"topic": string | null,"topic_summary": string | null,"url": string | null,"views": number | null,"visual_format": string | null,"visual_hook_graphic": string | null,"visual_hook_layout": string | null,"visual_hook_movement": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "audio_hook_structure"?: string | null,"content_structure"?: string | null,"content_type"?: string | null,"created_at"?: string,"duration_seconds"?: number | null,"embedding"?: string | null,"framework"?: string | null,"hook_structure": string,"id"?: string,"niche"?: string | null,"performance_rank"?: number | null,"raw_structure"?: string | null,"source": string,"spoken_hook": string,"text_hook"?: string | null,"topic"?: string | null,"topic_summary"?: string | null,"url"?: string | null,"views"?: number | null,"visual_format"?: string | null,"visual_hook_graphic"?: string | null,"visual_hook_layout"?: string | null,"visual_hook_movement"?: string | null
                  }
                  Update: {
                    "audio_hook_structure"?: string | null,"content_structure"?: string | null,"content_type"?: string | null,"created_at"?: string,"duration_seconds"?: number | null,"embedding"?: string | null,"framework"?: string | null,"hook_structure"?: string,"id"?: string,"niche"?: string | null,"performance_rank"?: number | null,"raw_structure"?: string | null,"source"?: string,"spoken_hook"?: string,"text_hook"?: string | null,"topic"?: string | null,"topic_summary"?: string | null,"url"?: string | null,"views"?: number | null,"visual_format"?: string | null,"visual_hook_graphic"?: string | null,"visual_hook_layout"?: string | null,"visual_hook_movement"?: string | null
                  }
                  Relationships: [
                    
                  ]
                },"job": {
                  Row: {
                    "account_id": string | null,"canceled_at": string | null,"canceled_by": string | null,"card_id": string | null,"company_id": string,"created_at": string,"created_by": string | null,"error": string | null,"finished_at": string | null,"id": string,"kind": string,"origin": Database["public"]['Enums']["origin"],"origin_detail": string | null,"progress": number,"started_at": string | null,"status": Database["public"]['Enums']["job_status"],"total": number | null
                  }
                  ComputedFields: never
                  Insert: {
                    "account_id"?: string | null,"canceled_at"?: string | null,"canceled_by"?: string | null,"card_id"?: string | null,"company_id": string,"created_at"?: string,"created_by"?: string | null,"error"?: string | null,"finished_at"?: string | null,"id"?: string,"kind": string,"origin": Database["public"]['Enums']["origin"],"origin_detail"?: string | null,"progress"?: number,"started_at"?: string | null,"status"?: Database["public"]['Enums']["job_status"],"total"?: number | null
                  }
                  Update: {
                    "account_id"?: string | null,"canceled_at"?: string | null,"canceled_by"?: string | null,"card_id"?: string | null,"company_id"?: string,"created_at"?: string,"created_by"?: string | null,"error"?: string | null,"finished_at"?: string | null,"id"?: string,"kind"?: string,"origin"?: Database["public"]['Enums']["origin"],"origin_detail"?: string | null,"progress"?: number,"started_at"?: string | null,"status"?: Database["public"]['Enums']["job_status"],"total"?: number | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "job_canceled_by_fkey"
      columns: ["canceled_by"]
isOneToOne: false
      referencedRelation: "profile"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "job_card_fkey"
      columns: ["company_id","card_id"]
isOneToOne: false
      referencedRelation: "pipeline_card"
      referencedColumns: ["company_id","id"]
    },{
      foreignKeyName: "job_company_id_account_id_fkey"
      columns: ["company_id","account_id"]
isOneToOne: false
      referencedRelation: "account"
      referencedColumns: ["company_id","id"]
    },{
      foreignKeyName: "job_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "company"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "job_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profile"
      referencedColumns: ["id"]
    }
                  ]
                },"job_item": {
                  Row: {
                    "company_id": string,"created_at": string,"external_id": string | null,"fate": string,"id": string,"job_id": string,"position": number,"post_id": string | null,"raw": NonNullable<Json>,"source": string
                  }
                  ComputedFields: never
                  Insert: {
                    "company_id": string,"created_at"?: string,"external_id"?: string | null,"fate": string,"id"?: string,"job_id": string,"position": number,"post_id"?: string | null,"raw": NonNullable<Json>,"source": string
                  }
                  Update: {
                    "company_id"?: string,"created_at"?: string,"external_id"?: string | null,"fate"?: string,"id"?: string,"job_id"?: string,"position"?: number,"post_id"?: string | null,"raw"?: NonNullable<Json>,"source"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "job_item_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "company"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "job_item_job_fkey"
      columns: ["company_id","job_id"]
isOneToOne: false
      referencedRelation: "job"
      referencedColumns: ["company_id","id"]
    },{
      foreignKeyName: "job_item_post_fkey"
      columns: ["company_id","post_id"]
isOneToOne: false
      referencedRelation: "post"
      referencedColumns: ["company_id","id"]
    },{
      foreignKeyName: "job_item_post_fkey"
      columns: ["company_id","post_id"]
isOneToOne: false
      referencedRelation: "post_with_score"
      referencedColumns: ["company_id","id"]
    }
                  ]
                },"knowledge_file_trash": {
                  Row: {
                    "path": string,"purge_after": string
                  }
                  ComputedFields: never
                  Insert: {
                    "path": string,"purge_after"?: string
                  }
                  Update: {
                    "path"?: string,"purge_after"?: string
                  }
                  Relationships: [
                    
                  ]
                },"knowledge_item": {
                  Row: {
                    "abstract": string | null,"authors": (string)[],"company_id": string,"content": string | null,"content_chars": number | null,"content_sha256": string | null,"content_truncated": boolean,"created_at": string,"created_by": string | null,"doi": string | null,"duplicate_of_id": string | null,"embedding": string | null,"error": string | null,"file_bytes": number | null,"file_path": string | null,"id": string,"input": string,"job_id": string | null,"kind": string | null,"no_text": boolean,"origin": Database["public"]['Enums']["origin"],"origin_detail": string | null,"processed_at": string | null,"status": string,"title": string | null,"url": string | null,"venue": string | null,"year": number | null
                  }
                  ComputedFields: never
                  Insert: {
                    "abstract"?: string | null,"authors"?: (string)[],"company_id": string,"content"?: string | null,"content_chars"?: number | null,"content_sha256"?: string | null,"content_truncated"?: boolean,"created_at"?: string,"created_by"?: string | null,"doi"?: string | null,"duplicate_of_id"?: string | null,"embedding"?: string | null,"error"?: string | null,"file_bytes"?: number | null,"file_path"?: string | null,"id"?: string,"input": string,"job_id"?: string | null,"kind"?: string | null,"no_text"?: boolean,"origin": Database["public"]['Enums']["origin"],"origin_detail"?: string | null,"processed_at"?: string | null,"status"?: string,"title"?: string | null,"url"?: string | null,"venue"?: string | null,"year"?: number | null
                  }
                  Update: {
                    "abstract"?: string | null,"authors"?: (string)[],"company_id"?: string,"content"?: string | null,"content_chars"?: number | null,"content_sha256"?: string | null,"content_truncated"?: boolean,"created_at"?: string,"created_by"?: string | null,"doi"?: string | null,"duplicate_of_id"?: string | null,"embedding"?: string | null,"error"?: string | null,"file_bytes"?: number | null,"file_path"?: string | null,"id"?: string,"input"?: string,"job_id"?: string | null,"kind"?: string | null,"no_text"?: boolean,"origin"?: Database["public"]['Enums']["origin"],"origin_detail"?: string | null,"processed_at"?: string | null,"status"?: string,"title"?: string | null,"url"?: string | null,"venue"?: string | null,"year"?: number | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "knowledge_item_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "company"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "knowledge_item_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profile"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "knowledge_item_duplicate_of_id_fkey"
      columns: ["duplicate_of_id"]
isOneToOne: false
      referencedRelation: "knowledge_item"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "knowledge_item_job_id_fkey"
      columns: ["job_id"]
isOneToOne: false
      referencedRelation: "job"
      referencedColumns: ["id"]
    }
                  ]
                },"mcp_audit_log": {
                  Row: {
                    "client_id": string | null,"client_name": string | null,"company_id": string,"created_at": string,"duration_ms": number | null,"error_code": string | null,"id": string,"profile_id": string | null,"tool": string
                  }
                  ComputedFields: never
                  Insert: {
                    "client_id"?: string | null,"client_name"?: string | null,"company_id": string,"created_at"?: string,"duration_ms"?: number | null,"error_code"?: string | null,"id"?: string,"profile_id"?: string | null,"tool": string
                  }
                  Update: {
                    "client_id"?: string | null,"client_name"?: string | null,"company_id"?: string,"created_at"?: string,"duration_ms"?: number | null,"error_code"?: string | null,"id"?: string,"profile_id"?: string | null,"tool"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "mcp_audit_log_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "company"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "mcp_audit_log_profile_id_fkey"
      columns: ["profile_id"]
isOneToOne: false
      referencedRelation: "profile"
      referencedColumns: ["id"]
    }
                  ]
                },"pipeline_card": {
                  Row: {
                    "auto_publish": boolean,"canvas": Json | null,"canvas_export": Json | null,"carousel_design": Json | null,"carousel_template_id": string | null,"company_id": string,"content": NonNullable<Json>,"created_at": string,"created_by": string | null,"external_container_id": string | null,"format": Database["public"]['Enums']["card_format"],"id": string,"origin": Database["public"]['Enums']["origin"],"origin_detail": string | null,"parent_card_id": string | null,"planned_for": string | null,"platform": Database["public"]['Enums']["platform"],"position": number,"publish_error": string | null,"publish_error_code": string | null,"publish_job_id": string | null,"publish_lease_until": string | null,"publish_requested_at": string | null,"publish_requested_by": string | null,"publish_state": NonNullable<Json>,"publish_status": Database["public"]['Enums']["card_publish_status"],"published_at": string | null,"published_external_id": string | null,"published_post_id": string | null,"published_url": string | null,"research": string,"sibling_group_id": string | null,"source_post_id": string | null,"source_reddit_post_id": string | null,"source_research_idea_id": string | null,"source_type": Database["public"]['Enums']["card_source"],"status": Database["public"]['Enums']["card_status"],"title": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "auto_publish"?: boolean,"canvas"?: Json | null,"canvas_export"?: Json | null,"carousel_design"?: Json | null,"carousel_template_id"?: string | null,"company_id": string,"content"?: NonNullable<Json>,"created_at"?: string,"created_by"?: string | null,"external_container_id"?: string | null,"format"?: Database["public"]['Enums']["card_format"],"id"?: string,"origin": Database["public"]['Enums']["origin"],"origin_detail"?: string | null,"parent_card_id"?: string | null,"planned_for"?: string | null,"platform"?: Database["public"]['Enums']["platform"],"position"?: number,"publish_error"?: string | null,"publish_error_code"?: string | null,"publish_job_id"?: string | null,"publish_lease_until"?: string | null,"publish_requested_at"?: string | null,"publish_requested_by"?: string | null,"publish_state"?: NonNullable<Json>,"publish_status"?: Database["public"]['Enums']["card_publish_status"],"published_at"?: string | null,"published_external_id"?: string | null,"published_post_id"?: string | null,"published_url"?: string | null,"research"?: string,"sibling_group_id"?: string | null,"source_post_id"?: string | null,"source_reddit_post_id"?: string | null,"source_research_idea_id"?: string | null,"source_type"?: Database["public"]['Enums']["card_source"],"status"?: Database["public"]['Enums']["card_status"],"title": string,"updated_at"?: string
                  }
                  Update: {
                    "auto_publish"?: boolean,"canvas"?: Json | null,"canvas_export"?: Json | null,"carousel_design"?: Json | null,"carousel_template_id"?: string | null,"company_id"?: string,"content"?: NonNullable<Json>,"created_at"?: string,"created_by"?: string | null,"external_container_id"?: string | null,"format"?: Database["public"]['Enums']["card_format"],"id"?: string,"origin"?: Database["public"]['Enums']["origin"],"origin_detail"?: string | null,"parent_card_id"?: string | null,"planned_for"?: string | null,"platform"?: Database["public"]['Enums']["platform"],"position"?: number,"publish_error"?: string | null,"publish_error_code"?: string | null,"publish_job_id"?: string | null,"publish_lease_until"?: string | null,"publish_requested_at"?: string | null,"publish_requested_by"?: string | null,"publish_state"?: NonNullable<Json>,"publish_status"?: Database["public"]['Enums']["card_publish_status"],"published_at"?: string | null,"published_external_id"?: string | null,"published_post_id"?: string | null,"published_url"?: string | null,"research"?: string,"sibling_group_id"?: string | null,"source_post_id"?: string | null,"source_reddit_post_id"?: string | null,"source_research_idea_id"?: string | null,"source_type"?: Database["public"]['Enums']["card_source"],"status"?: Database["public"]['Enums']["card_status"],"title"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "pipeline_card_carousel_template_id_fkey"
      columns: ["carousel_template_id"]
isOneToOne: false
      referencedRelation: "carousel_template"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "pipeline_card_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "company"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "pipeline_card_company_id_parent_card_id_fkey"
      columns: ["company_id","parent_card_id"]
isOneToOne: false
      referencedRelation: "pipeline_card"
      referencedColumns: ["company_id","id"]
    },{
      foreignKeyName: "pipeline_card_company_id_published_post_id_fkey"
      columns: ["company_id","published_post_id"]
isOneToOne: false
      referencedRelation: "post"
      referencedColumns: ["company_id","id"]
    },{
      foreignKeyName: "pipeline_card_company_id_published_post_id_fkey"
      columns: ["company_id","published_post_id"]
isOneToOne: false
      referencedRelation: "post_with_score"
      referencedColumns: ["company_id","id"]
    },{
      foreignKeyName: "pipeline_card_company_id_source_post_id_fkey"
      columns: ["company_id","source_post_id"]
isOneToOne: false
      referencedRelation: "post"
      referencedColumns: ["company_id","id"]
    },{
      foreignKeyName: "pipeline_card_company_id_source_post_id_fkey"
      columns: ["company_id","source_post_id"]
isOneToOne: false
      referencedRelation: "post_with_score"
      referencedColumns: ["company_id","id"]
    },{
      foreignKeyName: "pipeline_card_company_id_source_reddit_post_id_fkey"
      columns: ["company_id","source_reddit_post_id"]
isOneToOne: false
      referencedRelation: "reddit_post"
      referencedColumns: ["company_id","id"]
    },{
      foreignKeyName: "pipeline_card_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profile"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "pipeline_card_publish_job_fkey"
      columns: ["company_id","publish_job_id"]
isOneToOne: false
      referencedRelation: "job"
      referencedColumns: ["company_id","id"]
    },{
      foreignKeyName: "pipeline_card_publish_requested_by_fkey"
      columns: ["publish_requested_by"]
isOneToOne: false
      referencedRelation: "profile"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "pipeline_card_source_research_idea_fk"
      columns: ["company_id","source_research_idea_id"]
isOneToOne: false
      referencedRelation: "research_idea"
      referencedColumns: ["company_id","id"]
    }
                  ]
                },"platform_connection": {
                  Row: {
                    "account_id": string | null,"app_scoped_user_id": string | null,"company_id": string,"connected_at": string,"connected_by": string | null,"created_at": string,"created_by": string | null,"display_name": string | null,"expires_at": string | null,"external_user_id": string,"id": string,"last_error": string | null,"last_error_at": string | null,"last_refreshed_at": string | null,"origin": Database["public"]['Enums']["origin"],"origin_detail": string | null,"picture_url": string | null,"platform": Database["public"]['Enums']["platform"],"profile_candidates": Json | null,"profile_status": string | null,"refresh_expires_at": string | null,"refresh_token_ciphertext": string | null,"revoked_at": string | null,"revoked_reason": string | null,"scopes": (string)[],"status": string,"token_ciphertext": string | null,"token_key_id": string | null,"updated_at": string,"username": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "account_id"?: string | null,"app_scoped_user_id"?: string | null,"company_id": string,"connected_at"?: string,"connected_by"?: string | null,"created_at"?: string,"created_by"?: string | null,"display_name"?: string | null,"expires_at"?: string | null,"external_user_id": string,"id"?: string,"last_error"?: string | null,"last_error_at"?: string | null,"last_refreshed_at"?: string | null,"origin": Database["public"]['Enums']["origin"],"origin_detail"?: string | null,"picture_url"?: string | null,"platform": Database["public"]['Enums']["platform"],"profile_candidates"?: Json | null,"profile_status"?: string | null,"refresh_expires_at"?: string | null,"refresh_token_ciphertext"?: string | null,"revoked_at"?: string | null,"revoked_reason"?: string | null,"scopes"?: (string)[],"status"?: string,"token_ciphertext"?: string | null,"token_key_id"?: string | null,"updated_at"?: string,"username"?: string | null
                  }
                  Update: {
                    "account_id"?: string | null,"app_scoped_user_id"?: string | null,"company_id"?: string,"connected_at"?: string,"connected_by"?: string | null,"created_at"?: string,"created_by"?: string | null,"display_name"?: string | null,"expires_at"?: string | null,"external_user_id"?: string,"id"?: string,"last_error"?: string | null,"last_error_at"?: string | null,"last_refreshed_at"?: string | null,"origin"?: Database["public"]['Enums']["origin"],"origin_detail"?: string | null,"picture_url"?: string | null,"platform"?: Database["public"]['Enums']["platform"],"profile_candidates"?: Json | null,"profile_status"?: string | null,"refresh_expires_at"?: string | null,"refresh_token_ciphertext"?: string | null,"revoked_at"?: string | null,"revoked_reason"?: string | null,"scopes"?: (string)[],"status"?: string,"token_ciphertext"?: string | null,"token_key_id"?: string | null,"updated_at"?: string,"username"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "platform_connection_account_fkey"
      columns: ["company_id","account_id"]
isOneToOne: false
      referencedRelation: "account"
      referencedColumns: ["company_id","id"]
    },{
      foreignKeyName: "platform_connection_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "company"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "platform_connection_connected_by_fkey"
      columns: ["connected_by"]
isOneToOne: false
      referencedRelation: "profile"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "platform_connection_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profile"
      referencedColumns: ["id"]
    }
                  ]
                },"post": {
                  Row: {
                    "account_id": string,"analysis_error": string | null,"analysis_status": Database["public"]['Enums']["analysis_status"],"caption": string | null,"comments": number | null,"company_id": string,"created_at": string,"duration_seconds": number | null,"external_id": string,"first_job_id": string | null,"format": Database["public"]['Enums']["post_format"],"id": string,"is_pinned": boolean,"likes": number | null,"metrics_updated_at": string | null,"official_metrics_at": string | null,"platform": Database["public"]['Enums']["platform"],"platform_data": NonNullable<Json>,"posted_at": string | null,"shares": number | null,"thumbnail_url": string | null,"url": string | null,"views": number | null
                  }
                  ComputedFields: never
                  Insert: {
                    "account_id": string,"analysis_error"?: string | null,"analysis_status"?: Database["public"]['Enums']["analysis_status"],"caption"?: string | null,"comments"?: number | null,"company_id": string,"created_at"?: string,"duration_seconds"?: number | null,"external_id": string,"first_job_id"?: string | null,"format": Database["public"]['Enums']["post_format"],"id"?: string,"is_pinned"?: boolean,"likes"?: number | null,"metrics_updated_at"?: string | null,"official_metrics_at"?: string | null,"platform"?: Database["public"]['Enums']["platform"],"platform_data"?: NonNullable<Json>,"posted_at"?: string | null,"shares"?: number | null,"thumbnail_url"?: string | null,"url"?: string | null,"views"?: number | null
                  }
                  Update: {
                    "account_id"?: string,"analysis_error"?: string | null,"analysis_status"?: Database["public"]['Enums']["analysis_status"],"caption"?: string | null,"comments"?: number | null,"company_id"?: string,"created_at"?: string,"duration_seconds"?: number | null,"external_id"?: string,"first_job_id"?: string | null,"format"?: Database["public"]['Enums']["post_format"],"id"?: string,"is_pinned"?: boolean,"likes"?: number | null,"metrics_updated_at"?: string | null,"official_metrics_at"?: string | null,"platform"?: Database["public"]['Enums']["platform"],"platform_data"?: NonNullable<Json>,"posted_at"?: string | null,"shares"?: number | null,"thumbnail_url"?: string | null,"url"?: string | null,"views"?: number | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "post_company_id_account_id_fkey"
      columns: ["company_id","account_id"]
isOneToOne: false
      referencedRelation: "account"
      referencedColumns: ["company_id","id"]
    },{
      foreignKeyName: "post_company_id_first_job_id_fkey"
      columns: ["company_id","first_job_id"]
isOneToOne: false
      referencedRelation: "job"
      referencedColumns: ["company_id","id"]
    },{
      foreignKeyName: "post_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "company"
      referencedColumns: ["id"]
    }
                  ]
                },"post_analysis": {
                  Row: {
                    "audio_hook_specifics": string | null,"audio_hook_structure": string | null,"company_id": string,"content_structure": string | null,"content_type": string | null,"created_at": string,"cta": string | null,"cuts_first_10s": number | null,"embedding": string | null,"energy": string | null,"hook_framework": string | null,"hook_score": number | null,"hook_structure": string | null,"id": string,"model": string,"post_id": string,"slides": Json | null,"spoken_hook": string | null,"strengths": (string)[] | null,"text_hook": string | null,"topic": string | null,"topic_summary": string | null,"transcript": string | null,"visual_format": string | null,"visual_hook_graphic": string | null,"visual_hook_layout": string | null,"visual_hook_movement": string | null,"weaknesses": (string)[] | null,"words_per_minute": number | null
                  }
                  ComputedFields: never
                  Insert: {
                    "audio_hook_specifics"?: string | null,"audio_hook_structure"?: string | null,"company_id": string,"content_structure"?: string | null,"content_type"?: string | null,"created_at"?: string,"cta"?: string | null,"cuts_first_10s"?: number | null,"embedding"?: string | null,"energy"?: string | null,"hook_framework"?: string | null,"hook_score"?: number | null,"hook_structure"?: string | null,"id"?: string,"model": string,"post_id": string,"slides"?: Json | null,"spoken_hook"?: string | null,"strengths"?: (string)[] | null,"text_hook"?: string | null,"topic"?: string | null,"topic_summary"?: string | null,"transcript"?: string | null,"visual_format"?: string | null,"visual_hook_graphic"?: string | null,"visual_hook_layout"?: string | null,"visual_hook_movement"?: string | null,"weaknesses"?: (string)[] | null,"words_per_minute"?: number | null
                  }
                  Update: {
                    "audio_hook_specifics"?: string | null,"audio_hook_structure"?: string | null,"company_id"?: string,"content_structure"?: string | null,"content_type"?: string | null,"created_at"?: string,"cta"?: string | null,"cuts_first_10s"?: number | null,"embedding"?: string | null,"energy"?: string | null,"hook_framework"?: string | null,"hook_score"?: number | null,"hook_structure"?: string | null,"id"?: string,"model"?: string,"post_id"?: string,"slides"?: Json | null,"spoken_hook"?: string | null,"strengths"?: (string)[] | null,"text_hook"?: string | null,"topic"?: string | null,"topic_summary"?: string | null,"transcript"?: string | null,"visual_format"?: string | null,"visual_hook_graphic"?: string | null,"visual_hook_layout"?: string | null,"visual_hook_movement"?: string | null,"weaknesses"?: (string)[] | null,"words_per_minute"?: number | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "post_analysis_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "company"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "post_analysis_company_id_post_id_fkey"
      columns: ["company_id","post_id"]
isOneToOne: false
      referencedRelation: "post"
      referencedColumns: ["company_id","id"]
    },{
      foreignKeyName: "post_analysis_company_id_post_id_fkey"
      columns: ["company_id","post_id"]
isOneToOne: false
      referencedRelation: "post_with_score"
      referencedColumns: ["company_id","id"]
    }
                  ]
                },"post_snapshot": {
                  Row: {
                    "avg_watch_ms": number | null,"captured_at": string,"comments": number | null,"company_id": string,"created_at": string,"follows": number | null,"id": string,"likes": number | null,"post_id": string,"profile_visits": number | null,"reach": number | null,"reposts": number | null,"saves": number | null,"shares": number | null,"skip_rate": number | null,"source": string,"total_watch_ms": number | null,"views": number | null
                  }
                  ComputedFields: never
                  Insert: {
                    "avg_watch_ms"?: number | null,"captured_at": string,"comments"?: number | null,"company_id": string,"created_at"?: string,"follows"?: number | null,"id"?: string,"likes"?: number | null,"post_id": string,"profile_visits"?: number | null,"reach"?: number | null,"reposts"?: number | null,"saves"?: number | null,"shares"?: number | null,"skip_rate"?: number | null,"source"?: string,"total_watch_ms"?: number | null,"views"?: number | null
                  }
                  Update: {
                    "avg_watch_ms"?: number | null,"captured_at"?: string,"comments"?: number | null,"company_id"?: string,"created_at"?: string,"follows"?: number | null,"id"?: string,"likes"?: number | null,"post_id"?: string,"profile_visits"?: number | null,"reach"?: number | null,"reposts"?: number | null,"saves"?: number | null,"shares"?: number | null,"skip_rate"?: number | null,"source"?: string,"total_watch_ms"?: number | null,"views"?: number | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "post_snapshot_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "company"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "post_snapshot_company_id_post_id_fkey"
      columns: ["company_id","post_id"]
isOneToOne: false
      referencedRelation: "post"
      referencedColumns: ["company_id","id"]
    },{
      foreignKeyName: "post_snapshot_company_id_post_id_fkey"
      columns: ["company_id","post_id"]
isOneToOne: false
      referencedRelation: "post_with_score"
      referencedColumns: ["company_id","id"]
    }
                  ]
                },"profile": {
                  Row: {
                    "created_at": string,"email": string | null,"id": string,"is_platform_admin": boolean,"name": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"email"?: string | null,"id": string,"is_platform_admin"?: boolean,"name"?: string | null
                  }
                  Update: {
                    "created_at"?: string,"email"?: string | null,"id"?: string,"is_platform_admin"?: boolean,"name"?: string | null
                  }
                  Relationships: [
                    
                  ]
                },"reddit_post": {
                  Row: {
                    "body": string | null,"company_id": string,"created_at": string,"external_id": string,"id": string,"num_comments": number | null,"posted_at": string | null,"score": number | null,"subreddit_id": string,"title": string,"url": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "body"?: string | null,"company_id": string,"created_at"?: string,"external_id": string,"id"?: string,"num_comments"?: number | null,"posted_at"?: string | null,"score"?: number | null,"subreddit_id": string,"title": string,"url"?: string | null
                  }
                  Update: {
                    "body"?: string | null,"company_id"?: string,"created_at"?: string,"external_id"?: string,"id"?: string,"num_comments"?: number | null,"posted_at"?: string | null,"score"?: number | null,"subreddit_id"?: string,"title"?: string,"url"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "reddit_post_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "company"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "reddit_post_company_id_subreddit_id_fkey"
      columns: ["company_id","subreddit_id"]
isOneToOne: false
      referencedRelation: "subreddit"
      referencedColumns: ["company_id","id"]
    }
                  ]
                },"research_idea": {
                  Row: {
                    "angle": string,"archetypes": (number)[],"company_id": string,"created_at": string,"decision": string,"id": string,"item_ids": (string)[],"rank": number,"run_id": string,"title": string,"why": string
                  }
                  ComputedFields: never
                  Insert: {
                    "angle": string,"archetypes": (number)[],"company_id": string,"created_at"?: string,"decision": string,"id"?: string,"item_ids": (string)[],"rank": number,"run_id": string,"title": string,"why": string
                  }
                  Update: {
                    "angle"?: string,"archetypes"?: (number)[],"company_id"?: string,"created_at"?: string,"decision"?: string,"id"?: string,"item_ids"?: (string)[],"rank"?: number,"run_id"?: string,"title"?: string,"why"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "research_idea_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "company"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "research_idea_company_id_run_id_fkey"
      columns: ["company_id","run_id"]
isOneToOne: false
      referencedRelation: "research_run"
      referencedColumns: ["company_id","id"]
    }
                  ]
                },"research_item": {
                  Row: {
                    "author": string | null,"body": string | null,"company_id": string,"created_at": string,"id": string,"metrics": NonNullable<Json>,"published_at": string | null,"run_id": string,"source": Database["public"]['Enums']["research_source"],"title": string | null,"url": string
                  }
                  ComputedFields: never
                  Insert: {
                    "author"?: string | null,"body"?: string | null,"company_id": string,"created_at"?: string,"id"?: string,"metrics"?: NonNullable<Json>,"published_at"?: string | null,"run_id": string,"source": Database["public"]['Enums']["research_source"],"title"?: string | null,"url": string
                  }
                  Update: {
                    "author"?: string | null,"body"?: string | null,"company_id"?: string,"created_at"?: string,"id"?: string,"metrics"?: NonNullable<Json>,"published_at"?: string | null,"run_id"?: string,"source"?: Database["public"]['Enums']["research_source"],"title"?: string | null,"url"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "research_item_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "company"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "research_item_company_id_run_id_fkey"
      columns: ["company_id","run_id"]
isOneToOne: false
      referencedRelation: "research_run"
      referencedColumns: ["company_id","id"]
    }
                  ]
                },"research_run": {
                  Row: {
                    "also_noted": NonNullable<Json>,"company_id": string,"created_at": string,"created_by": string | null,"evaluated_count": number,"id": string,"job_id": string | null,"model": string,"origin": Database["public"]['Enums']["origin"],"origin_detail": string | null,"plan": NonNullable<Json>,"run_date": string,"skipped_repeats": number,"source_stats": NonNullable<Json>
                  }
                  ComputedFields: never
                  Insert: {
                    "also_noted"?: NonNullable<Json>,"company_id": string,"created_at"?: string,"created_by"?: string | null,"evaluated_count": number,"id"?: string,"job_id"?: string | null,"model": string,"origin": Database["public"]['Enums']["origin"],"origin_detail"?: string | null,"plan": NonNullable<Json>,"run_date": string,"skipped_repeats"?: number,"source_stats": NonNullable<Json>
                  }
                  Update: {
                    "also_noted"?: NonNullable<Json>,"company_id"?: string,"created_at"?: string,"created_by"?: string | null,"evaluated_count"?: number,"id"?: string,"job_id"?: string | null,"model"?: string,"origin"?: Database["public"]['Enums']["origin"],"origin_detail"?: string | null,"plan"?: NonNullable<Json>,"run_date"?: string,"skipped_repeats"?: number,"source_stats"?: NonNullable<Json>
                  }
                  Relationships: [
                    {
      foreignKeyName: "research_run_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "company"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "research_run_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profile"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "research_run_job_id_fkey"
      columns: ["job_id"]
isOneToOne: false
      referencedRelation: "job"
      referencedColumns: ["id"]
    }
                  ]
                },"social_profile": {
                  Row: {
                    "avatar_path": string | null,"display_name": string | null,"external_id": string | null,"first_seen_at": string,"followers": number | null,"handle": string,"id": string,"last_seen_at": string,"platform": Database["public"]['Enums']["platform"]
                  }
                  ComputedFields: never
                  Insert: {
                    "avatar_path"?: string | null,"display_name"?: string | null,"external_id"?: string | null,"first_seen_at"?: string,"followers"?: number | null,"handle": string,"id"?: string,"last_seen_at"?: string,"platform": Database["public"]['Enums']["platform"]
                  }
                  Update: {
                    "avatar_path"?: string | null,"display_name"?: string | null,"external_id"?: string | null,"first_seen_at"?: string,"followers"?: number | null,"handle"?: string,"id"?: string,"last_seen_at"?: string,"platform"?: Database["public"]['Enums']["platform"]
                  }
                  Relationships: [
                    
                  ]
                },"subreddit": {
                  Row: {
                    "company_id": string,"created_at": string,"created_by": string | null,"id": string,"is_active": boolean,"name": string,"origin": Database["public"]['Enums']["origin"],"origin_detail": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "company_id": string,"created_at"?: string,"created_by"?: string | null,"id"?: string,"is_active"?: boolean,"name": string,"origin": Database["public"]['Enums']["origin"],"origin_detail"?: string | null
                  }
                  Update: {
                    "company_id"?: string,"created_at"?: string,"created_by"?: string | null,"id"?: string,"is_active"?: boolean,"name"?: string,"origin"?: Database["public"]['Enums']["origin"],"origin_detail"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "subreddit_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "company"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "subreddit_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profile"
      referencedColumns: ["id"]
    }
                  ]
                },"usage_event": {
                  Row: {
                    "account_id": string | null,"boss_job_id": string | null,"cached_tokens": number,"company_id": string | null,"content_kind": string | null,"cost_usd": number | null,"created_at": string,"external_id": string | null,"id": string,"input_tokens": number,"job_id": string | null,"operation": string,"output_tokens": number,"post_id": string | null,"provider": string,"queue": string | null,"search_queries": number,"sku": string
                  }
                  ComputedFields: never
                  Insert: {
                    "account_id"?: string | null,"boss_job_id"?: string | null,"cached_tokens"?: number,"company_id"?: string | null,"content_kind"?: string | null,"cost_usd"?: number | null,"created_at"?: string,"external_id"?: string | null,"id"?: string,"input_tokens"?: number,"job_id"?: string | null,"operation": string,"output_tokens"?: number,"post_id"?: string | null,"provider": string,"queue"?: string | null,"search_queries"?: number,"sku": string
                  }
                  Update: {
                    "account_id"?: string | null,"boss_job_id"?: string | null,"cached_tokens"?: number,"company_id"?: string | null,"content_kind"?: string | null,"cost_usd"?: number | null,"created_at"?: string,"external_id"?: string | null,"id"?: string,"input_tokens"?: number,"job_id"?: string | null,"operation"?: string,"output_tokens"?: number,"post_id"?: string | null,"provider"?: string,"queue"?: string | null,"search_queries"?: number,"sku"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "usage_event_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "company"
      referencedColumns: ["id"]
    }
                  ]
                },"usage_price": {
                  Row: {
                    "kind": string,"provider": string,"sku": string,"usd_per_unit": number,"valid_from": string
                  }
                  ComputedFields: never
                  Insert: {
                    "kind": string,"provider": string,"sku": string,"usd_per_unit": number,"valid_from": string
                  }
                  Update: {
                    "kind"?: string,"provider"?: string,"sku"?: string,"usd_per_unit"?: number,"valid_from"?: string
                  }
                  Relationships: [
                    
                  ]
                }
          }
          Views: {
            "platform_connection_public": {
                  Row: {
                    "account_id": string | null,"can_manage_comments": boolean | null,"can_publish": boolean | null,"can_read_insights": boolean | null,"company_id": string | null,"connected_at": string | null,"connected_by": string | null,"connected_by_name": string | null,"display_name": string | null,"expires_at": string | null,"expiring_soon": boolean | null,"external_user_id": string | null,"id": string | null,"last_error": string | null,"last_error_at": string | null,"last_refreshed_at": string | null,"picture_url": string | null,"platform": Database["public"]['Enums']["platform"] | null,"profile_candidates": Json | null,"profile_status": string | null,"scopes": (string)[] | null,"status": string | null,"updated_at": string | null,"username": string | null
                  }
                  ComputedFields: never
                  Relationships: [
                    {
      foreignKeyName: "platform_connection_account_fkey"
      columns: ["company_id","account_id"]
isOneToOne: false
      referencedRelation: "account"
      referencedColumns: ["company_id","id"]
    },{
      foreignKeyName: "platform_connection_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "company"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "platform_connection_connected_by_fkey"
      columns: ["connected_by"]
isOneToOne: false
      referencedRelation: "profile"
      referencedColumns: ["id"]
    }
                  ]
                },"post_latest_official": {
                  Row: {
                    "avg_watch_ms": number | null,"captured_at": string | null,"comments": number | null,"company_id": string | null,"follows": number | null,"likes": number | null,"post_id": string | null,"profile_visits": number | null,"reach": number | null,"reposts": number | null,"saves": number | null,"shares": number | null,"skip_rate": number | null,"total_watch_ms": number | null,"views": number | null
                  }
                  ComputedFields: never
                  Relationships: [
                    {
      foreignKeyName: "post_snapshot_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "company"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "post_snapshot_company_id_post_id_fkey"
      columns: ["company_id","post_id"]
isOneToOne: false
      referencedRelation: "post"
      referencedColumns: ["company_id","id"]
    },{
      foreignKeyName: "post_snapshot_company_id_post_id_fkey"
      columns: ["company_id","post_id"]
isOneToOne: false
      referencedRelation: "post_with_score"
      referencedColumns: ["company_id","id"]
    }
                  ]
                },"post_with_score": {
                  Row: {
                    "account_id": string | null,"analysis_error": string | null,"analysis_status": Database["public"]['Enums']["analysis_status"] | null,"baseline_median": number | null,"caption": string | null,"comments": number | null,"company_id": string | null,"created_at": string | null,"duration_seconds": number | null,"external_id": string | null,"first_job_id": string | null,"format": Database["public"]['Enums']["post_format"] | null,"id": string | null,"is_pinned": boolean | null,"likes": number | null,"metrics_updated_at": string | null,"outlier_score": number | null,"outlier_tier": string | null,"platform": Database["public"]['Enums']["platform"] | null,"platform_data": Json | null,"posted_at": string | null,"score_metric": string | null,"shares": number | null,"thumbnail_url": string | null,"url": string | null,"views": number | null
                  }
                  ComputedFields: never
                  Relationships: [
                    {
      foreignKeyName: "post_company_id_account_id_fkey"
      columns: ["company_id","account_id"]
isOneToOne: false
      referencedRelation: "account"
      referencedColumns: ["company_id","id"]
    },{
      foreignKeyName: "post_company_id_first_job_id_fkey"
      columns: ["company_id","first_job_id"]
isOneToOne: false
      referencedRelation: "job"
      referencedColumns: ["company_id","id"]
    },{
      foreignKeyName: "post_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "company"
      referencedColumns: ["id"]
    }
                  ]
                },"usage_cost": {
                  Row: {
                    "category": string | null,"company_id": string | null,"cost_usd": number | null,"created_at": string | null,"day": string | null,"id": string | null,"month": string | null,"provider": string | null,"unit_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                           "category"?: never,"company_id"?: string | null,"cost_usd"?: never,"created_at"?: string | null,"day"?: never,"id"?: string | null,"month"?: never,"provider"?: string | null,"unit_id"?: never
                         }
                        Update: {
                           "category"?: never,"company_id"?: string | null,"cost_usd"?: never,"created_at"?: string | null,"day"?: never,"id"?: string | null,"month"?: never,"provider"?: string | null,"unit_id"?: never
                         }
                        Relationships: [
                    {
      foreignKeyName: "usage_event_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "company"
      referencedColumns: ["id"]
    }
                  ]
                }
          }
          Functions: {
            "_backfill_creators":
{ Args: Record<PropertyKey, never>; Returns: undefined
                           },
"admin_companies":
{ Args: Record<PropertyKey, never>; Returns: {
              "company_id": string,"created_at": string,"last_job_at": string,"name": string,"own_followers": number,"own_handle": string,"own_status": Database["public"]['Enums']["account_status"],"owner_email": string,"owner_last_sign_in_at": string,"posts": number,"rivals": number
            }[]
                           },
"admin_usage_breakdown":
{ Args: { "p_company"?: string,"p_month"?: string }; Returns: {
              "ai_usd": number,"apify_usd": number,"avg_usd": number,"category": string,"total_usd": number,"units": number,"unpriced_events": number
            }[]
                           },
"admin_usage_companies":
{ Args: { "p_month"?: string }; Returns: {
              "ai_usd": number,"apify_usd": number,"company_id": string,"name": string,"total_usd": number
            }[]
                           },
"admin_usage_months":
{ Args: { "p_company"?: string }; Returns: {
              "ai_usd": number,"apify_usd": number,"month": string,"total_usd": number,"unpriced_events": number
            }[]
                           },
"backfill_slide_ids":
{ Args: Record<PropertyKey, never>; Returns: undefined
                           },
"cancel_job":
{ Args: { "p_job_id": string,"p_profile": string }; Returns: {
              "account_id": string | null,
"canceled_at": string | null,
"canceled_by": string | null,
"card_id": string | null,
"company_id": string,
"created_at": string,
"created_by": string | null,
"error": string | null,
"finished_at": string | null,
"id": string,
"kind": string,
"origin": Database["public"]['Enums']["origin"],
"origin_detail": string | null,
"progress": number,
"started_at": string | null,
"status": Database["public"]['Enums']["job_status"],
"total": number | null
            }
                          SetofOptions: {
        from: "*"
        to: "job"
        isOneToOne: true
        isSetofReturn: false
      } },
"carousel_style_valid":
{ Args: { "s": Json }; Returns: boolean
                           },
"current_company_ids":
{ Args: Record<PropertyKey, never>; Returns: string[]
                           },
"current_profile_id":
{ Args: Record<PropertyKey, never>; Returns: string
                           },
"dashboard_summary":
{ Args: { "p_account_id": string,"p_from": string,"p_platform"?: Database["public"]['Enums']["platform"],"p_to": string }; Returns: {
              "comments": number,"followers_now": number,"followers_start": number,"likes": number,"posts": number,"prev_comments": number,"prev_likes": number,"prev_shares": number,"prev_views": number,"shares": number,"views": number
            }[]
                           },
"delete_company":
{ Args: { "p_company_id": string }; Returns: string
                           },
"followers_daily":
{ Args: { "p_account_id": string,"p_from": string,"p_platform"?: Database["public"]['Enums']["platform"],"p_to": string }; Returns: {
              "day": string,"days_since_previous": number,"followers": number,"net": number,"platform": Database["public"]['Enums']["platform"]
            }[]
                           },
"followers_series":
{ Args: { "p_account_id": string,"p_from": string,"p_platform"?: Database["public"]['Enums']["platform"],"p_to": string }; Returns: {
              "day": string,"followers": number,"platform": Database["public"]['Enums']["platform"]
            }[]
                           },
"increment_job_progress":
{ Args: { "p_job_id": string }; Returns: {
              "account_id": string | null,
"canceled_at": string | null,
"canceled_by": string | null,
"card_id": string | null,
"company_id": string,
"created_at": string,
"created_by": string | null,
"error": string | null,
"finished_at": string | null,
"id": string,
"kind": string,
"origin": Database["public"]['Enums']["origin"],
"origin_detail": string | null,
"progress": number,
"started_at": string | null,
"status": Database["public"]['Enums']["job_status"],
"total": number | null
            }
                          SetofOptions: {
        from: "*"
        to: "job"
        isOneToOne: true
        isSetofReturn: false
      } },
"is_platform_admin":
{ Args: Record<PropertyKey, never>; Returns: boolean
                           },
"log_admin_access":
{ Args: { "p_action": string,"p_company_id": string }; Returns: undefined
                           },
"official_summary":
{ Args: { "p_account_id": string,"p_from": string,"p_to": string }; Returns: {
              "follows": number,"last_captured_at": string,"median_avg_watch_ms": number,"median_reach": number,"posts_with_data": number,"profile_visits": number,"reach": number,"saves": number,"shares": number
            }[]
                           },
"post_growth":
{ Args: { "p_post_ids": (string)[] }; Returns: {
              "captured_at": string,"comments": number,"day": number,"likes": number,"post_id": string,"reached": boolean,"shares": number,"source": string,"value": number,"views": number
            }[]
                           },
"post_growth_baseline":
{ Args: { "p_post_id": string }; Returns: {
              "baseline_median": number,"day": number,"posts": number
            }[]
                           },
"post_growth_tolerance":
{ Args: { "p_day": number }; Returns: string
                           },
"post_media_kind":
{ Args: { "p_format": Database["public"]['Enums']["post_format"],"p_platform": Database["public"]['Enums']["platform"] }; Returns: string
                           },
"post_score_metric":
{ Args: { "p_comments": number,"p_likes": number,"p_platform": Database["public"]['Enums']["platform"],"p_shares": number,"p_views": number }; Returns: number
                           },
"post_value_at_day":
{ Args: { "p_day": number,"p_post_id": string }; Returns: number
                           },
"posting_heatmap":
{ Args: { "p_account_id": string,"p_from": string,"p_platform"?: Database["public"]['Enums']["platform"],"p_to": string }; Returns: {
              "bucket": number,"dow": number,"median_score": number,"posts": number
            }[]
                           },
"rivals_summary":
{ Args: { "p_company_id": string,"p_from": string,"p_platform"?: Database["public"]['Enums']["platform"],"p_to": string }; Returns: {
              "account_id": string,"avatar_path": string,"display_name": string,"followers": number,"followers_growth": number,"handle": string,"median_score_metric": number,"median_views": number,"platform": Database["public"]['Enums']["platform"],"posts": number,"score_metric": string
            }[]
                           },
"search_hooks":
{ Args: { "p_embedding": string,"p_limit": number,"p_source": string,"p_structure": string }; Returns: {
              "hook_id": string,"similarity": number
            }[]
                           },
"search_knowledge":
{ Args: { "p_company_id": string,"p_embedding": string,"p_limit": number }; Returns: {
              "item_id": string,"similarity": number
            }[]
                           },
"search_posts":
{ Args: { "p_company_id": string,"p_embedding": string,"p_kind": Database["public"]['Enums']["account_kind"],"p_limit": number,"p_platform"?: Database["public"]['Enums']["platform"] }; Returns: {
              "post_id": string,"similarity": number
            }[]
                           },
"suggest_social_profiles":
{ Args: { "p_company_id": string,"p_limit"?: number,"p_platform": Database["public"]['Enums']["platform"] }; Returns: {
              "company_count": number,"display_name": string,"handle": string,"platform": Database["public"]['Enums']["platform"],"score": number,"social_profile_id": string
            }[]
                           },
"usage_unit_price":
{ Args: { "p_at": string,"p_kind": string,"p_provider": string,"p_sku": string }; Returns: number
                           },
"week_quota":
{ Args: { "p_company": string }; Returns: {
              "planned": number,"published": number,"target": number,"week_end": string,"week_start": string
            }[]
                           }
          }
          Enums: {
            "account_kind": "own"|"rival"|"reference","account_status": "active"|"not_found"|"paused","analysis_status": "pending"|"done"|"failed","card_format": "reel"|"carousel"|"text"|"image"|"document"|"video","card_media_kind": "video"|"image"|"document","card_publish_status": "none"|"scheduled"|"publishing"|"published"|"failed","card_source": "own"|"rival"|"reference"|"reddit"|"free"|"research","card_status": "idea"|"script"|"ready"|"published","company_role": "owner"|"admin"|"member","creator_kind": "own"|"rival","job_status": "queued"|"running"|"succeeded"|"failed"|"canceled","origin": "web"|"mcp"|"automation"|"api","platform": "instagram"|"linkedin","post_format": "reel"|"carousel"|"image"|"text"|"document"|"video","research_source": "x"|"reddit"|"web"|"github"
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
  "public": {
          Enums: {
            "account_kind": ["own", "rival", "reference"],"account_status": ["active", "not_found", "paused"],"analysis_status": ["pending", "done", "failed"],"card_format": ["reel", "carousel", "text", "image", "document", "video"],"card_media_kind": ["video", "image", "document"],"card_publish_status": ["none", "scheduled", "publishing", "published", "failed"],"card_source": ["own", "rival", "reference", "reddit", "free", "research"],"card_status": ["idea", "script", "ready", "published"],"company_role": ["owner", "admin", "member"],"creator_kind": ["own", "rival"],"job_status": ["queued", "running", "succeeded", "failed", "canceled"],"origin": ["web", "mcp", "automation", "api"],"platform": ["instagram", "linkedin"],"post_format": ["reel", "carousel", "image", "text", "document", "video"],"research_source": ["x", "reddit", "web", "github"]
          }
        }
} as const
