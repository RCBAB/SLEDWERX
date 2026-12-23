export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]

export type Database = {
  
  "public": {
          Tables: {
            "audit_log": {
                  Row: {
                    "action": string,"actor_id": string | null,"category": string,"changed_fields": (string)[] | null,"garage_id": string | null,"id": number,"library_owner_id": string | null,"new_data": Json | null,"occurred_at": string,"old_data": Json | null,"record_created_by": string | null,"record_id": string,"sled_id": string | null,"table_name": string
                  }
                  ComputedFields: never
                  Insert: {
                    "action": string,"actor_id"?: string | null,"category": string,"changed_fields"?: (string)[] | null,"garage_id"?: string | null,"id"?: never,"library_owner_id"?: string | null,"new_data"?: Json | null,"occurred_at"?: string,"old_data"?: Json | null,"record_created_by"?: string | null,"record_id": string,"sled_id"?: string | null,"table_name": string
                  }
                  Update: {
                    "action"?: string,"actor_id"?: string | null,"category"?: string,"changed_fields"?: (string)[] | null,"garage_id"?: string | null,"id"?: never,"library_owner_id"?: string | null,"new_data"?: Json | null,"occurred_at"?: string,"old_data"?: Json | null,"record_created_by"?: string | null,"record_id"?: string,"sled_id"?: string | null,"table_name"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "audit_log_garage_id_fkey"
      columns: ["garage_id"]
isOneToOne: false
      referencedRelation: "garages"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "audit_log_sled_id_fkey"
      columns: ["sled_id"]
isOneToOne: false
      referencedRelation: "sleds"
      referencedColumns: ["id"]
    }
                  ]
                },"checklist_categories": {
                  Row: {
                    "checklist_id": string,"created_at": string,"created_by": string | null,"id": string,"name": string,"owner_id": string,"position": number,"updated_at": string,"updated_by": string | null,"version": number
                  }
                  ComputedFields: never
                  Insert: {
                    "checklist_id": string,"created_at"?: string,"created_by"?: string | null,"id"?: string,"name": string,"owner_id"?: string,"position": number,"updated_at"?: string,"updated_by"?: string | null,"version"?: number
                  }
                  Update: {
                    "checklist_id"?: string,"created_at"?: string,"created_by"?: string | null,"id"?: string,"name"?: string,"owner_id"?: string,"position"?: number,"updated_at"?: string,"updated_by"?: string | null,"version"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "checklist_categories_checklist_id_fkey"
      columns: ["checklist_id"]
isOneToOne: false
      referencedRelation: "checklists"
      referencedColumns: ["id"]
    }
                  ]
                },"checklist_items": {
                  Row: {
                    "category_id": string | null,"checked": boolean,"checked_at": string | null,"checklist_id": string,"created_at": string,"created_by": string | null,"id": string,"label": string,"notes": string | null,"owner_id": string,"position": number,"updated_at": string,"updated_by": string | null,"version": number
                  }
                  ComputedFields: never
                  Insert: {
                    "category_id"?: string | null,"checked"?: boolean,"checked_at"?: string | null,"checklist_id": string,"created_at"?: string,"created_by"?: string | null,"id"?: string,"label": string,"notes"?: string | null,"owner_id"?: string,"position": number,"updated_at"?: string,"updated_by"?: string | null,"version"?: number
                  }
                  Update: {
                    "category_id"?: string | null,"checked"?: boolean,"checked_at"?: string | null,"checklist_id"?: string,"created_at"?: string,"created_by"?: string | null,"id"?: string,"label"?: string,"notes"?: string | null,"owner_id"?: string,"position"?: number,"updated_at"?: string,"updated_by"?: string | null,"version"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "checklist_items_category_fk"
      columns: ["checklist_id","category_id"]
isOneToOne: false
      referencedRelation: "checklist_categories"
      referencedColumns: ["checklist_id","id"]
    },{
      foreignKeyName: "checklist_items_checklist_id_fkey"
      columns: ["checklist_id"]
isOneToOne: false
      referencedRelation: "checklists"
      referencedColumns: ["id"]
    }
                  ]
                },"checklists": {
                  Row: {
                    "created_at": string,"created_by": string | null,"departs_on": string | null,"destination": string | null,"finished_at": string | null,"hide_completed": boolean,"id": string,"kind": string,"name": string | null,"owner_id": string,"source_template_id": string | null,"updated_at": string,"updated_by": string | null,"version": number
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"departs_on"?: string | null,"destination"?: string | null,"finished_at"?: string | null,"hide_completed"?: boolean,"id"?: string,"kind": string,"name"?: string | null,"owner_id"?: string,"source_template_id"?: string | null,"updated_at"?: string,"updated_by"?: string | null,"version"?: number
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"departs_on"?: string | null,"destination"?: string | null,"finished_at"?: string | null,"hide_completed"?: boolean,"id"?: string,"kind"?: string,"name"?: string | null,"owner_id"?: string,"source_template_id"?: string | null,"updated_at"?: string,"updated_by"?: string | null,"version"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "checklists_source_template_id_fkey"
      columns: ["source_template_id"]
isOneToOne: false
      referencedRelation: "checklists"
      referencedColumns: ["id"]
    }
                  ]
                },"garages": {
                  Row: {
                    "created_at": string,"created_by": string | null,"deleted_at": string | null,"deleted_by": string | null,"id": string,"is_default": boolean,"name": string,"owner_id": string,"updated_at": string,"updated_by": string | null,"version": number
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"deleted_at"?: string | null,"deleted_by"?: string | null,"id"?: string,"is_default"?: boolean,"name": string,"owner_id"?: string,"updated_at"?: string,"updated_by"?: string | null,"version"?: number
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"deleted_at"?: string | null,"deleted_by"?: string | null,"id"?: string,"is_default"?: boolean,"name"?: string,"owner_id"?: string,"updated_at"?: string,"updated_by"?: string | null,"version"?: number
                  }
                  Relationships: [
                    
                  ]
                },"inventory_photos": {
                  Row: {
                    "created_at": string,"created_by": string | null,"deleted_at": string | null,"deleted_by": string | null,"id": string,"location_id": string | null,"owner_id": string,"part_id": string | null,"path": string,"position": number,"updated_at": string,"updated_by": string | null,"version": number
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"deleted_at"?: string | null,"deleted_by"?: string | null,"id"?: string,"location_id"?: string | null,"owner_id"?: string,"part_id"?: string | null,"path": string,"position"?: number,"updated_at"?: string,"updated_by"?: string | null,"version"?: number
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"deleted_at"?: string | null,"deleted_by"?: string | null,"id"?: string,"location_id"?: string | null,"owner_id"?: string,"part_id"?: string | null,"path"?: string,"position"?: number,"updated_at"?: string,"updated_by"?: string | null,"version"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "inventory_photos_location_id_fkey"
      columns: ["location_id"]
isOneToOne: false
      referencedRelation: "part_locations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "inventory_photos_part_id_fkey"
      columns: ["part_id"]
isOneToOne: false
      referencedRelation: "part_inventory"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "inventory_photos_part_id_fkey"
      columns: ["part_id"]
isOneToOne: false
      referencedRelation: "parts"
      referencedColumns: ["id"]
    }
                  ]
                },"issue_parts_needed": {
                  Row: {
                    "created_at": string,"created_by": string | null,"deleted_at": string | null,"deleted_by": string | null,"id": string,"issue_id": string,"name": string,"normalized_number": string | null,"note": string | null,"part_id": string | null,"part_number": string | null,"position": number,"quantity": number,"sled_id": string,"updated_at": string,"updated_by": string | null,"version": number
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"deleted_at"?: string | null,"deleted_by"?: string | null,"id"?: string,"issue_id": string,"name": string,"normalized_number"?: never,"note"?: string | null,"part_id"?: string | null,"part_number"?: string | null,"position"?: number,"quantity"?: number,"sled_id": string,"updated_at"?: string,"updated_by"?: string | null,"version"?: number
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"deleted_at"?: string | null,"deleted_by"?: string | null,"id"?: string,"issue_id"?: string,"name"?: string,"normalized_number"?: never,"note"?: string | null,"part_id"?: string | null,"part_number"?: string | null,"position"?: number,"quantity"?: number,"sled_id"?: string,"updated_at"?: string,"updated_by"?: string | null,"version"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "issue_parts_needed_issue_id_fkey"
      columns: ["issue_id"]
isOneToOne: false
      referencedRelation: "sled_issues"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "issue_parts_needed_part_id_fkey"
      columns: ["part_id"]
isOneToOne: false
      referencedRelation: "part_inventory"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "issue_parts_needed_part_id_fkey"
      columns: ["part_id"]
isOneToOne: false
      referencedRelation: "parts"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "issue_parts_needed_sled_id_fkey"
      columns: ["sled_id"]
isOneToOne: false
      referencedRelation: "sleds"
      referencedColumns: ["id"]
    }
                  ]
                },"maintenance_entries": {
                  Row: {
                    "category": string | null,"client_request_id": string | null,"completed": boolean,"created_at": string,"created_by": string | null,"deleted_at": string | null,"deleted_by": string | null,"done_by": string | null,"edited_at": string | null,"id": string,"labor_cost": number | null,"notes": string | null,"other_cost": number | null,"performed_on": string,"reading_id": string | null,"sled_id": string,"title": string,"updated_at": string,"updated_by": string | null,"version": number
                  }
                  ComputedFields: never
                  Insert: {
                    "category"?: string | null,"client_request_id"?: string | null,"completed"?: boolean,"created_at"?: string,"created_by"?: string | null,"deleted_at"?: string | null,"deleted_by"?: string | null,"done_by"?: string | null,"edited_at"?: string | null,"id"?: string,"labor_cost"?: number | null,"notes"?: string | null,"other_cost"?: number | null,"performed_on": string,"reading_id"?: string | null,"sled_id": string,"title": string,"updated_at"?: string,"updated_by"?: string | null,"version"?: number
                  }
                  Update: {
                    "category"?: string | null,"client_request_id"?: string | null,"completed"?: boolean,"created_at"?: string,"created_by"?: string | null,"deleted_at"?: string | null,"deleted_by"?: string | null,"done_by"?: string | null,"edited_at"?: string | null,"id"?: string,"labor_cost"?: number | null,"notes"?: string | null,"other_cost"?: number | null,"performed_on"?: string,"reading_id"?: string | null,"sled_id"?: string,"title"?: string,"updated_at"?: string,"updated_by"?: string | null,"version"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "maintenance_entries_reading_id_fkey"
      columns: ["reading_id"]
isOneToOne: false
      referencedRelation: "sled_reading_history"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "maintenance_entries_reading_id_fkey"
      columns: ["reading_id"]
isOneToOne: false
      referencedRelation: "sled_readings"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "maintenance_entries_sled_id_fkey"
      columns: ["sled_id"]
isOneToOne: false
      referencedRelation: "sleds"
      referencedColumns: ["id"]
    }
                  ]
                },"maintenance_entry_parts": {
                  Row: {
                    "brand": string | null,"created_at": string,"created_by": string | null,"deleted_at": string | null,"deleted_by": string | null,"entry_id": string,"id": string,"name": string,"note": string | null,"part_id": string | null,"part_number": string | null,"quantity": number,"sled_id": string,"supplier": string | null,"unit_cost": number | null,"updated_at": string,"updated_by": string | null,"version": number
                  }
                  ComputedFields: never
                  Insert: {
                    "brand"?: string | null,"created_at"?: string,"created_by"?: string | null,"deleted_at"?: string | null,"deleted_by"?: string | null,"entry_id": string,"id"?: string,"name": string,"note"?: string | null,"part_id"?: string | null,"part_number"?: string | null,"quantity"?: number,"sled_id": string,"supplier"?: string | null,"unit_cost"?: number | null,"updated_at"?: string,"updated_by"?: string | null,"version"?: number
                  }
                  Update: {
                    "brand"?: string | null,"created_at"?: string,"created_by"?: string | null,"deleted_at"?: string | null,"deleted_by"?: string | null,"entry_id"?: string,"id"?: string,"name"?: string,"note"?: string | null,"part_id"?: string | null,"part_number"?: string | null,"quantity"?: number,"sled_id"?: string,"supplier"?: string | null,"unit_cost"?: number | null,"updated_at"?: string,"updated_by"?: string | null,"version"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "maintenance_entry_parts_entry_id_fkey"
      columns: ["entry_id"]
isOneToOne: false
      referencedRelation: "maintenance_board"
      referencedColumns: ["last_check_entry_id"]
    },{
      foreignKeyName: "maintenance_entry_parts_entry_id_fkey"
      columns: ["entry_id"]
isOneToOne: false
      referencedRelation: "maintenance_entries"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "maintenance_entry_parts_entry_id_fkey"
      columns: ["entry_id"]
isOneToOne: false
      referencedRelation: "maintenance_entry_costs"
      referencedColumns: ["entry_id"]
    },{
      foreignKeyName: "maintenance_entry_parts_part_id_fkey"
      columns: ["part_id"]
isOneToOne: false
      referencedRelation: "part_inventory"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "maintenance_entry_parts_part_id_fkey"
      columns: ["part_id"]
isOneToOne: false
      referencedRelation: "parts"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "maintenance_entry_parts_sled_id_fkey"
      columns: ["sled_id"]
isOneToOne: false
      referencedRelation: "sleds"
      referencedColumns: ["id"]
    }
                  ]
                },"maintenance_entry_tasks": {
                  Row: {
                    "created_at": string,"created_by": string | null,"deleted_at": string | null,"deleted_by": string | null,"done": boolean,"entry_id": string,"id": string,"note": string | null,"outcome": string | null,"position": number,"sled_id": string,"task_id": string | null,"task_name": string,"updated_at": string,"updated_by": string | null,"version": number
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"deleted_at"?: string | null,"deleted_by"?: string | null,"done"?: boolean,"entry_id": string,"id"?: string,"note"?: string | null,"outcome"?: string | null,"position"?: number,"sled_id": string,"task_id"?: string | null,"task_name": string,"updated_at"?: string,"updated_by"?: string | null,"version"?: number
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"deleted_at"?: string | null,"deleted_by"?: string | null,"done"?: boolean,"entry_id"?: string,"id"?: string,"note"?: string | null,"outcome"?: string | null,"position"?: number,"sled_id"?: string,"task_id"?: string | null,"task_name"?: string,"updated_at"?: string,"updated_by"?: string | null,"version"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "maintenance_entry_tasks_entry_id_fkey"
      columns: ["entry_id"]
isOneToOne: false
      referencedRelation: "maintenance_board"
      referencedColumns: ["last_check_entry_id"]
    },{
      foreignKeyName: "maintenance_entry_tasks_entry_id_fkey"
      columns: ["entry_id"]
isOneToOne: false
      referencedRelation: "maintenance_entries"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "maintenance_entry_tasks_entry_id_fkey"
      columns: ["entry_id"]
isOneToOne: false
      referencedRelation: "maintenance_entry_costs"
      referencedColumns: ["entry_id"]
    },{
      foreignKeyName: "maintenance_entry_tasks_sled_id_fkey"
      columns: ["sled_id"]
isOneToOne: false
      referencedRelation: "sleds"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "maintenance_entry_tasks_task_id_fkey"
      columns: ["task_id"]
isOneToOne: false
      referencedRelation: "maintenance_tasks"
      referencedColumns: ["id"]
    }
                  ]
                },"maintenance_package_tasks": {
                  Row: {
                    "created_at": string,"created_by": string | null,"deleted_at": string | null,"deleted_by": string | null,"id": string,"inspect_each_reading": boolean,"inspect_interval_days": number | null,"inspect_interval_hours": number | null,"inspect_interval_mi": number | null,"inspect_season_day": number | null,"inspect_season_kind": string | null,"inspect_season_month": number | null,"interval_days": number | null,"interval_hours": number | null,"interval_mi": number | null,"owner_id": string,"package_id": string,"position": number,"replace_as_needed": boolean,"season_due_day": number | null,"season_due_month": number | null,"season_kind": string | null,"settings_updated_at": string | null,"task_id": string,"tracks": string,"updated_at": string,"updated_by": string | null,"version": number
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"deleted_at"?: string | null,"deleted_by"?: string | null,"id"?: string,"inspect_each_reading"?: boolean,"inspect_interval_days"?: number | null,"inspect_interval_hours"?: number | null,"inspect_interval_mi"?: number | null,"inspect_season_day"?: number | null,"inspect_season_kind"?: string | null,"inspect_season_month"?: number | null,"interval_days"?: number | null,"interval_hours"?: number | null,"interval_mi"?: number | null,"owner_id": string,"package_id": string,"position"?: number,"replace_as_needed"?: boolean,"season_due_day"?: number | null,"season_due_month"?: number | null,"season_kind"?: string | null,"settings_updated_at"?: string | null,"task_id": string,"tracks"?: string,"updated_at"?: string,"updated_by"?: string | null,"version"?: number
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"deleted_at"?: string | null,"deleted_by"?: string | null,"id"?: string,"inspect_each_reading"?: boolean,"inspect_interval_days"?: number | null,"inspect_interval_hours"?: number | null,"inspect_interval_mi"?: number | null,"inspect_season_day"?: number | null,"inspect_season_kind"?: string | null,"inspect_season_month"?: number | null,"interval_days"?: number | null,"interval_hours"?: number | null,"interval_mi"?: number | null,"owner_id"?: string,"package_id"?: string,"position"?: number,"replace_as_needed"?: boolean,"season_due_day"?: number | null,"season_due_month"?: number | null,"season_kind"?: string | null,"settings_updated_at"?: string | null,"task_id"?: string,"tracks"?: string,"updated_at"?: string,"updated_by"?: string | null,"version"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "maintenance_package_tasks_package_id_fkey"
      columns: ["package_id"]
isOneToOne: false
      referencedRelation: "maintenance_packages"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "maintenance_package_tasks_task_id_fkey"
      columns: ["task_id"]
isOneToOne: false
      referencedRelation: "maintenance_tasks"
      referencedColumns: ["id"]
    }
                  ]
                },"maintenance_packages": {
                  Row: {
                    "created_at": string,"created_by": string | null,"deleted_at": string | null,"deleted_by": string | null,"id": string,"is_library": boolean,"name": string,"notes": string | null,"owner_id": string,"updated_at": string,"updated_by": string | null,"version": number
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"deleted_at"?: string | null,"deleted_by"?: string | null,"id"?: string,"is_library"?: boolean,"name": string,"notes"?: string | null,"owner_id"?: string,"updated_at"?: string,"updated_by"?: string | null,"version"?: number
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"deleted_at"?: string | null,"deleted_by"?: string | null,"id"?: string,"is_library"?: boolean,"name"?: string,"notes"?: string | null,"owner_id"?: string,"updated_at"?: string,"updated_by"?: string | null,"version"?: number
                  }
                  Relationships: [
                    
                  ]
                },"maintenance_plans": {
                  Row: {
                    "created_at": string,"created_by": string | null,"deleted_at": string | null,"deleted_by": string | null,"id": string,"inspect_baseline_at": string | null,"inspect_baseline_hours": number | null,"inspect_baseline_kind": string | null,"inspect_baseline_mi": number | null,"inspect_baseline_on": string | null,"inspect_each_reading": boolean,"inspect_interval_days": number | null,"inspect_interval_hours": number | null,"inspect_interval_mi": number | null,"inspect_season_day": number | null,"inspect_season_kind": string | null,"inspect_season_month": number | null,"interval_days": number | null,"interval_hours": number | null,"interval_mi": number | null,"last_done_hours": number | null,"last_done_mi": number | null,"last_done_on": string | null,"notes": string | null,"paused": boolean,"replace_as_needed": boolean,"replace_baseline_kind": string | null,"season_due_day": number | null,"season_due_month": number | null,"season_kind": string | null,"sled_id": string,"source_package_id": string | null,"source_package_task_id": string | null,"source_settings": Json | null,"source_synced_at": string | null,"task_id": string,"tracks": string,"updated_at": string,"updated_by": string | null,"version": number
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"deleted_at"?: string | null,"deleted_by"?: string | null,"id"?: string,"inspect_baseline_at"?: string | null,"inspect_baseline_hours"?: number | null,"inspect_baseline_kind"?: string | null,"inspect_baseline_mi"?: number | null,"inspect_baseline_on"?: string | null,"inspect_each_reading"?: boolean,"inspect_interval_days"?: number | null,"inspect_interval_hours"?: number | null,"inspect_interval_mi"?: number | null,"inspect_season_day"?: number | null,"inspect_season_kind"?: string | null,"inspect_season_month"?: number | null,"interval_days"?: number | null,"interval_hours"?: number | null,"interval_mi"?: number | null,"last_done_hours"?: number | null,"last_done_mi"?: number | null,"last_done_on"?: string | null,"notes"?: string | null,"paused"?: boolean,"replace_as_needed"?: boolean,"replace_baseline_kind"?: string | null,"season_due_day"?: number | null,"season_due_month"?: number | null,"season_kind"?: string | null,"sled_id": string,"source_package_id"?: string | null,"source_package_task_id"?: string | null,"source_settings"?: Json | null,"source_synced_at"?: string | null,"task_id": string,"tracks"?: string,"updated_at"?: string,"updated_by"?: string | null,"version"?: number
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"deleted_at"?: string | null,"deleted_by"?: string | null,"id"?: string,"inspect_baseline_at"?: string | null,"inspect_baseline_hours"?: number | null,"inspect_baseline_kind"?: string | null,"inspect_baseline_mi"?: number | null,"inspect_baseline_on"?: string | null,"inspect_each_reading"?: boolean,"inspect_interval_days"?: number | null,"inspect_interval_hours"?: number | null,"inspect_interval_mi"?: number | null,"inspect_season_day"?: number | null,"inspect_season_kind"?: string | null,"inspect_season_month"?: number | null,"interval_days"?: number | null,"interval_hours"?: number | null,"interval_mi"?: number | null,"last_done_hours"?: number | null,"last_done_mi"?: number | null,"last_done_on"?: string | null,"notes"?: string | null,"paused"?: boolean,"replace_as_needed"?: boolean,"replace_baseline_kind"?: string | null,"season_due_day"?: number | null,"season_due_month"?: number | null,"season_kind"?: string | null,"sled_id"?: string,"source_package_id"?: string | null,"source_package_task_id"?: string | null,"source_settings"?: Json | null,"source_synced_at"?: string | null,"task_id"?: string,"tracks"?: string,"updated_at"?: string,"updated_by"?: string | null,"version"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "maintenance_plans_sled_id_fkey"
      columns: ["sled_id"]
isOneToOne: false
      referencedRelation: "sleds"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "maintenance_plans_task_id_fkey"
      columns: ["task_id"]
isOneToOne: false
      referencedRelation: "maintenance_tasks"
      referencedColumns: ["id"]
    }
                  ]
                },"maintenance_tasks": {
                  Row: {
                    "created_at": string,"created_by": string | null,"deleted_at": string | null,"deleted_by": string | null,"id": string,"name": string,"notes": string | null,"owner_id": string | null,"sled_id": string | null,"updated_at": string,"updated_by": string | null,"version": number
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"deleted_at"?: string | null,"deleted_by"?: string | null,"id"?: string,"name": string,"notes"?: string | null,"owner_id"?: string | null,"sled_id"?: string | null,"updated_at"?: string,"updated_by"?: string | null,"version"?: number
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"deleted_at"?: string | null,"deleted_by"?: string | null,"id"?: string,"name"?: string,"notes"?: string | null,"owner_id"?: string | null,"sled_id"?: string | null,"updated_at"?: string,"updated_by"?: string | null,"version"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "maintenance_tasks_sled_id_fkey"
      columns: ["sled_id"]
isOneToOne: false
      referencedRelation: "sleds"
      referencedColumns: ["id"]
    }
                  ]
                },"part_locations": {
                  Row: {
                    "created_at": string,"created_by": string | null,"deleted_at": string | null,"deleted_by": string | null,"description": string | null,"id": string,"name": string,"notes": string | null,"owner_id": string,"updated_at": string,"updated_by": string | null,"version": number
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"deleted_at"?: string | null,"deleted_by"?: string | null,"description"?: string | null,"id"?: string,"name": string,"notes"?: string | null,"owner_id"?: string,"updated_at"?: string,"updated_by"?: string | null,"version"?: number
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"deleted_at"?: string | null,"deleted_by"?: string | null,"description"?: string | null,"id"?: string,"name"?: string,"notes"?: string | null,"owner_id"?: string,"updated_at"?: string,"updated_by"?: string | null,"version"?: number
                  }
                  Relationships: [
                    
                  ]
                },"part_numbers": {
                  Row: {
                    "created_at": string,"created_by": string | null,"deleted_at": string | null,"deleted_by": string | null,"id": string,"kind": string,"normalized": string | null,"note": string | null,"number": string,"owner_id": string,"part_id": string,"updated_at": string,"updated_by": string | null,"version": number
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"deleted_at"?: string | null,"deleted_by"?: string | null,"id"?: string,"kind"?: string,"normalized"?: never,"note"?: string | null,"number": string,"owner_id"?: string,"part_id": string,"updated_at"?: string,"updated_by"?: string | null,"version"?: number
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"deleted_at"?: string | null,"deleted_by"?: string | null,"id"?: string,"kind"?: string,"normalized"?: never,"note"?: string | null,"number"?: string,"owner_id"?: string,"part_id"?: string,"updated_at"?: string,"updated_by"?: string | null,"version"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "part_numbers_part_id_fkey"
      columns: ["part_id"]
isOneToOne: false
      referencedRelation: "part_inventory"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "part_numbers_part_id_fkey"
      columns: ["part_id"]
isOneToOne: false
      referencedRelation: "parts"
      referencedColumns: ["id"]
    }
                  ]
                },"part_sled_fits": {
                  Row: {
                    "created_at": string,"created_by": string | null,"deleted_at": string | null,"deleted_by": string | null,"fit_sled_id": string,"id": string,"owner_id": string,"part_id": string,"updated_at": string,"updated_by": string | null,"version": number
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"deleted_at"?: string | null,"deleted_by"?: string | null,"fit_sled_id": string,"id"?: string,"owner_id"?: string,"part_id": string,"updated_at"?: string,"updated_by"?: string | null,"version"?: number
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"deleted_at"?: string | null,"deleted_by"?: string | null,"fit_sled_id"?: string,"id"?: string,"owner_id"?: string,"part_id"?: string,"updated_at"?: string,"updated_by"?: string | null,"version"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "part_sled_fits_fit_sled_id_fkey"
      columns: ["fit_sled_id"]
isOneToOne: false
      referencedRelation: "sleds"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "part_sled_fits_part_id_fkey"
      columns: ["part_id"]
isOneToOne: false
      referencedRelation: "part_inventory"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "part_sled_fits_part_id_fkey"
      columns: ["part_id"]
isOneToOne: false
      referencedRelation: "parts"
      referencedColumns: ["id"]
    }
                  ]
                },"part_stock": {
                  Row: {
                    "id": string,"location_id": string | null,"owner_id": string,"part_id": string,"quantity": number,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "id"?: string,"location_id"?: string | null,"owner_id": string,"part_id": string,"quantity": number,"updated_at"?: string
                  }
                  Update: {
                    "id"?: string,"location_id"?: string | null,"owner_id"?: string,"part_id"?: string,"quantity"?: number,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "part_stock_location_id_fkey"
      columns: ["location_id"]
isOneToOne: false
      referencedRelation: "part_locations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "part_stock_part_id_fkey"
      columns: ["part_id"]
isOneToOne: false
      referencedRelation: "part_inventory"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "part_stock_part_id_fkey"
      columns: ["part_id"]
isOneToOne: false
      referencedRelation: "parts"
      referencedColumns: ["id"]
    }
                  ]
                },"part_transactions": {
                  Row: {
                    "client_request_id": string | null,"created_at": string,"created_by": string | null,"entry_id": string | null,"entry_part_id": string | null,"from_location_id": string | null,"id": string,"issue_id": string | null,"kind": string,"notes": string | null,"occurred_on": string,"owner_id": string,"part_id": string,"quantity": number,"reason": string | null,"request_line": number,"reverses_id": string | null,"shopping_item_id": string | null,"to_location_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "client_request_id"?: string | null,"created_at"?: string,"created_by"?: string | null,"entry_id"?: string | null,"entry_part_id"?: string | null,"from_location_id"?: string | null,"id"?: string,"issue_id"?: string | null,"kind": string,"notes"?: string | null,"occurred_on"?: string,"owner_id": string,"part_id": string,"quantity": number,"reason"?: string | null,"request_line"?: number,"reverses_id"?: string | null,"shopping_item_id"?: string | null,"to_location_id"?: string | null
                  }
                  Update: {
                    "client_request_id"?: string | null,"created_at"?: string,"created_by"?: string | null,"entry_id"?: string | null,"entry_part_id"?: string | null,"from_location_id"?: string | null,"id"?: string,"issue_id"?: string | null,"kind"?: string,"notes"?: string | null,"occurred_on"?: string,"owner_id"?: string,"part_id"?: string,"quantity"?: number,"reason"?: string | null,"request_line"?: number,"reverses_id"?: string | null,"shopping_item_id"?: string | null,"to_location_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "part_transactions_entry_id_fkey"
      columns: ["entry_id"]
isOneToOne: false
      referencedRelation: "maintenance_board"
      referencedColumns: ["last_check_entry_id"]
    },{
      foreignKeyName: "part_transactions_entry_id_fkey"
      columns: ["entry_id"]
isOneToOne: false
      referencedRelation: "maintenance_entries"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "part_transactions_entry_id_fkey"
      columns: ["entry_id"]
isOneToOne: false
      referencedRelation: "maintenance_entry_costs"
      referencedColumns: ["entry_id"]
    },{
      foreignKeyName: "part_transactions_entry_part_id_fkey"
      columns: ["entry_part_id"]
isOneToOne: false
      referencedRelation: "maintenance_entry_parts"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "part_transactions_from_location_id_fkey"
      columns: ["from_location_id"]
isOneToOne: false
      referencedRelation: "part_locations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "part_transactions_issue_id_fkey"
      columns: ["issue_id"]
isOneToOne: false
      referencedRelation: "sled_issues"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "part_transactions_part_id_fkey"
      columns: ["part_id"]
isOneToOne: false
      referencedRelation: "part_inventory"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "part_transactions_part_id_fkey"
      columns: ["part_id"]
isOneToOne: false
      referencedRelation: "parts"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "part_transactions_reverses_id_fkey"
      columns: ["reverses_id"]
isOneToOne: true
      referencedRelation: "part_transactions"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "part_transactions_shopping_item_id_fkey"
      columns: ["shopping_item_id"]
isOneToOne: false
      referencedRelation: "shopping_items"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "part_transactions_to_location_id_fkey"
      columns: ["to_location_id"]
isOneToOne: false
      referencedRelation: "part_locations"
      referencedColumns: ["id"]
    }
                  ]
                },"part_vehicle_fits": {
                  Row: {
                    "created_at": string,"created_by": string | null,"deleted_at": string | null,"deleted_by": string | null,"id": string,"make": string,"model": string | null,"owner_id": string,"part_id": string,"updated_at": string,"updated_by": string | null,"version": number,"year_from": number | null,"year_to": number | null
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"deleted_at"?: string | null,"deleted_by"?: string | null,"id"?: string,"make": string,"model"?: string | null,"owner_id"?: string,"part_id": string,"updated_at"?: string,"updated_by"?: string | null,"version"?: number,"year_from"?: number | null,"year_to"?: number | null
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"deleted_at"?: string | null,"deleted_by"?: string | null,"id"?: string,"make"?: string,"model"?: string | null,"owner_id"?: string,"part_id"?: string,"updated_at"?: string,"updated_by"?: string | null,"version"?: number,"year_from"?: number | null,"year_to"?: number | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "part_vehicle_fits_part_id_fkey"
      columns: ["part_id"]
isOneToOne: false
      referencedRelation: "part_inventory"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "part_vehicle_fits_part_id_fkey"
      columns: ["part_id"]
isOneToOne: false
      referencedRelation: "parts"
      referencedColumns: ["id"]
    }
                  ]
                },"parts": {
                  Row: {
                    "category": string | null,"client_request_id": string | null,"condition": string | null,"created_at": string,"created_by": string | null,"deleted_at": string | null,"deleted_by": string | null,"id": string,"is_universal": boolean,"manufacturer": string | null,"min_quantity": number | null,"name": string,"notes": string | null,"owner_id": string,"request_line": number,"unit_price": number | null,"updated_at": string,"updated_by": string | null,"variant_of": string | null,"version": number
                  }
                  ComputedFields: never
                  Insert: {
                    "category"?: string | null,"client_request_id"?: string | null,"condition"?: string | null,"created_at"?: string,"created_by"?: string | null,"deleted_at"?: string | null,"deleted_by"?: string | null,"id"?: string,"is_universal"?: boolean,"manufacturer"?: string | null,"min_quantity"?: number | null,"name": string,"notes"?: string | null,"owner_id"?: string,"request_line"?: number,"unit_price"?: number | null,"updated_at"?: string,"updated_by"?: string | null,"variant_of"?: string | null,"version"?: number
                  }
                  Update: {
                    "category"?: string | null,"client_request_id"?: string | null,"condition"?: string | null,"created_at"?: string,"created_by"?: string | null,"deleted_at"?: string | null,"deleted_by"?: string | null,"id"?: string,"is_universal"?: boolean,"manufacturer"?: string | null,"min_quantity"?: number | null,"name"?: string,"notes"?: string | null,"owner_id"?: string,"request_line"?: number,"unit_price"?: number | null,"updated_at"?: string,"updated_by"?: string | null,"variant_of"?: string | null,"version"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "parts_variant_of_fkey"
      columns: ["variant_of"]
isOneToOne: false
      referencedRelation: "part_inventory"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "parts_variant_of_fkey"
      columns: ["variant_of"]
isOneToOne: false
      referencedRelation: "parts"
      referencedColumns: ["id"]
    }
                  ]
                },"profiles": {
                  Row: {
                    "created_at": string,"created_by": string | null,"display_name": string | null,"id": string,"updated_at": string,"updated_by": string | null,"version": number
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"display_name"?: string | null,"id": string,"updated_at"?: string,"updated_by"?: string | null,"version"?: number
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"display_name"?: string | null,"id"?: string,"updated_at"?: string,"updated_by"?: string | null,"version"?: number
                  }
                  Relationships: [
                    
                  ]
                },"shopping_items": {
                  Row: {
                    "created_at": string,"created_by": string | null,"deleted_at": string | null,"deleted_by": string | null,"id": string,"installed_on": string | null,"issue_id": string | null,"name": string,"normalized_number": string | null,"notes": string | null,"ordered_on": string | null,"owner_id": string,"part_id": string | null,"part_number": string | null,"plan_id": string | null,"quantity": number,"quantity_received": number,"receive_keys": (string)[],"received_on": string | null,"sled_id": string | null,"status": string,"updated_at": string,"updated_by": string | null,"version": number
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"deleted_at"?: string | null,"deleted_by"?: string | null,"id"?: string,"installed_on"?: string | null,"issue_id"?: string | null,"name": string,"normalized_number"?: never,"notes"?: string | null,"ordered_on"?: string | null,"owner_id"?: string,"part_id"?: string | null,"part_number"?: string | null,"plan_id"?: string | null,"quantity": number,"quantity_received"?: number,"receive_keys"?: (string)[],"received_on"?: string | null,"sled_id"?: string | null,"status"?: string,"updated_at"?: string,"updated_by"?: string | null,"version"?: number
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"deleted_at"?: string | null,"deleted_by"?: string | null,"id"?: string,"installed_on"?: string | null,"issue_id"?: string | null,"name"?: string,"normalized_number"?: never,"notes"?: string | null,"ordered_on"?: string | null,"owner_id"?: string,"part_id"?: string | null,"part_number"?: string | null,"plan_id"?: string | null,"quantity"?: number,"quantity_received"?: number,"receive_keys"?: (string)[],"received_on"?: string | null,"sled_id"?: string | null,"status"?: string,"updated_at"?: string,"updated_by"?: string | null,"version"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "shopping_items_issue_id_fkey"
      columns: ["issue_id"]
isOneToOne: false
      referencedRelation: "sled_issues"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "shopping_items_part_id_fkey"
      columns: ["part_id"]
isOneToOne: false
      referencedRelation: "part_inventory"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "shopping_items_part_id_fkey"
      columns: ["part_id"]
isOneToOne: false
      referencedRelation: "parts"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "shopping_items_plan_id_fkey"
      columns: ["plan_id"]
isOneToOne: false
      referencedRelation: "maintenance_board"
      referencedColumns: ["plan_id"]
    },{
      foreignKeyName: "shopping_items_plan_id_fkey"
      columns: ["plan_id"]
isOneToOne: false
      referencedRelation: "maintenance_plans"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "shopping_items_sled_id_fkey"
      columns: ["sled_id"]
isOneToOne: false
      referencedRelation: "sleds"
      referencedColumns: ["id"]
    }
                  ]
                },"sled_invitations": {
                  Row: {
                    "accepted_at": string | null,"accepted_by": string | null,"created_at": string,"created_by": string | null,"email": string,"expires_at": string,"id": string,"revoked_at": string | null,"revoked_by": string | null,"role": Database["public"]['Enums']["sled_share_role"],"sled_id": string,"token_hash": string,"updated_at": string,"updated_by": string | null,"version": number
                  }
                  ComputedFields: never
                  Insert: {
                    "accepted_at"?: string | null,"accepted_by"?: string | null,"created_at"?: string,"created_by"?: string | null,"email": string,"expires_at": string,"id"?: string,"revoked_at"?: string | null,"revoked_by"?: string | null,"role": Database["public"]['Enums']["sled_share_role"],"sled_id": string,"token_hash": string,"updated_at"?: string,"updated_by"?: string | null,"version"?: number
                  }
                  Update: {
                    "accepted_at"?: string | null,"accepted_by"?: string | null,"created_at"?: string,"created_by"?: string | null,"email"?: string,"expires_at"?: string,"id"?: string,"revoked_at"?: string | null,"revoked_by"?: string | null,"role"?: Database["public"]['Enums']["sled_share_role"],"sled_id"?: string,"token_hash"?: string,"updated_at"?: string,"updated_by"?: string | null,"version"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "sled_invitations_sled_id_fkey"
      columns: ["sled_id"]
isOneToOne: false
      referencedRelation: "sleds"
      referencedColumns: ["id"]
    }
                  ]
                },"sled_issue_photos": {
                  Row: {
                    "created_at": string,"created_by": string | null,"deleted_at": string | null,"deleted_by": string | null,"id": string,"issue_id": string,"path": string,"position": number,"sled_id": string,"updated_at": string,"updated_by": string | null,"version": number
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"deleted_at"?: string | null,"deleted_by"?: string | null,"id"?: string,"issue_id": string,"path": string,"position"?: number,"sled_id": string,"updated_at"?: string,"updated_by"?: string | null,"version"?: number
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"deleted_at"?: string | null,"deleted_by"?: string | null,"id"?: string,"issue_id"?: string,"path"?: string,"position"?: number,"sled_id"?: string,"updated_at"?: string,"updated_by"?: string | null,"version"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "sled_issue_photos_issue_id_fkey"
      columns: ["issue_id"]
isOneToOne: false
      referencedRelation: "sled_issues"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "sled_issue_photos_sled_id_fkey"
      columns: ["sled_id"]
isOneToOne: false
      referencedRelation: "sleds"
      referencedColumns: ["id"]
    }
                  ]
                },"sled_issues": {
                  Row: {
                    "created_at": string,"created_by": string | null,"deleted_at": string | null,"deleted_by": string | null,"description": string | null,"id": string,"odometer_mi": number | null,"priority": string,"reported_on": string,"resolution_notes": string | null,"resolved_by": string | null,"resolved_entry_id": string | null,"resolved_on": string | null,"sled_id": string,"status": string,"title": string,"updated_at": string,"updated_by": string | null,"version": number
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"deleted_at"?: string | null,"deleted_by"?: string | null,"description"?: string | null,"id"?: string,"odometer_mi"?: number | null,"priority"?: string,"reported_on"?: string,"resolution_notes"?: string | null,"resolved_by"?: string | null,"resolved_entry_id"?: string | null,"resolved_on"?: string | null,"sled_id": string,"status"?: string,"title": string,"updated_at"?: string,"updated_by"?: string | null,"version"?: number
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"deleted_at"?: string | null,"deleted_by"?: string | null,"description"?: string | null,"id"?: string,"odometer_mi"?: number | null,"priority"?: string,"reported_on"?: string,"resolution_notes"?: string | null,"resolved_by"?: string | null,"resolved_entry_id"?: string | null,"resolved_on"?: string | null,"sled_id"?: string,"status"?: string,"title"?: string,"updated_at"?: string,"updated_by"?: string | null,"version"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "sled_issues_resolved_entry_id_fkey"
      columns: ["resolved_entry_id"]
isOneToOne: false
      referencedRelation: "maintenance_board"
      referencedColumns: ["last_check_entry_id"]
    },{
      foreignKeyName: "sled_issues_resolved_entry_id_fkey"
      columns: ["resolved_entry_id"]
isOneToOne: false
      referencedRelation: "maintenance_entries"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "sled_issues_resolved_entry_id_fkey"
      columns: ["resolved_entry_id"]
isOneToOne: false
      referencedRelation: "maintenance_entry_costs"
      referencedColumns: ["entry_id"]
    },{
      foreignKeyName: "sled_issues_sled_id_fkey"
      columns: ["sled_id"]
isOneToOne: false
      referencedRelation: "sleds"
      referencedColumns: ["id"]
    }
                  ]
                },"sled_measurement_photos": {
                  Row: {
                    "carried_from_id": string | null,"created_at": string,"created_by": string | null,"deleted_at": string | null,"deleted_by": string | null,"id": string,"outdated": boolean,"path": string,"revision_id": string,"setting_id": string,"sled_id": string,"slot": number,"updated_at": string,"updated_by": string | null,"version": number
                  }
                  ComputedFields: never
                  Insert: {
                    "carried_from_id"?: string | null,"created_at"?: string,"created_by"?: string | null,"deleted_at"?: string | null,"deleted_by"?: string | null,"id"?: string,"outdated"?: boolean,"path": string,"revision_id": string,"setting_id": string,"sled_id": string,"slot": number,"updated_at"?: string,"updated_by"?: string | null,"version"?: number
                  }
                  Update: {
                    "carried_from_id"?: string | null,"created_at"?: string,"created_by"?: string | null,"deleted_at"?: string | null,"deleted_by"?: string | null,"id"?: string,"outdated"?: boolean,"path"?: string,"revision_id"?: string,"setting_id"?: string,"sled_id"?: string,"slot"?: number,"updated_at"?: string,"updated_by"?: string | null,"version"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "sled_measurement_photos_revision_id_fkey"
      columns: ["revision_id"]
isOneToOne: false
      referencedRelation: "suspension_revisions"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "sled_measurement_photos_setting_id_fkey"
      columns: ["setting_id"]
isOneToOne: false
      referencedRelation: "suspension_settings"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "sled_measurement_photos_sled_id_fkey"
      columns: ["sled_id"]
isOneToOne: false
      referencedRelation: "sleds"
      referencedColumns: ["id"]
    }
                  ]
                },"sled_measurement_records": {
                  Row: {
                    "created_at": string,"created_by": string | null,"cumulative_turns": number | null,"id": string,"revision_id": string,"setting_id": string,"sled_id": string,"value": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"cumulative_turns"?: number | null,"id"?: string,"revision_id": string,"setting_id": string,"sled_id": string,"value": string
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"cumulative_turns"?: number | null,"id"?: string,"revision_id"?: string,"setting_id"?: string,"sled_id"?: string,"value"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "sled_measurement_records_revision_id_fkey"
      columns: ["revision_id"]
isOneToOne: false
      referencedRelation: "suspension_revisions"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "sled_measurement_records_setting_id_fkey"
      columns: ["setting_id"]
isOneToOne: false
      referencedRelation: "suspension_settings"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "sled_measurement_records_sled_id_fkey"
      columns: ["sled_id"]
isOneToOne: false
      referencedRelation: "sleds"
      referencedColumns: ["id"]
    }
                  ]
                },"sled_readings": {
                  Row: {
                    "created_at": string,"created_by": string | null,"deleted_at": string | null,"deleted_by": string | null,"engine_event": Database["public"]['Enums']["engine_event"] | null,"engine_hours": number | null,"hour_meter_reset": boolean,"id": string,"note": string | null,"odometer_mi": number | null,"odometer_reset": boolean,"read_on": string,"sled_id": string,"updated_at": string,"updated_by": string | null,"version": number
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"deleted_at"?: string | null,"deleted_by"?: string | null,"engine_event"?: Database["public"]['Enums']["engine_event"] | null,"engine_hours"?: number | null,"hour_meter_reset"?: boolean,"id"?: string,"note"?: string | null,"odometer_mi"?: number | null,"odometer_reset"?: boolean,"read_on": string,"sled_id": string,"updated_at"?: string,"updated_by"?: string | null,"version"?: number
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"deleted_at"?: string | null,"deleted_by"?: string | null,"engine_event"?: Database["public"]['Enums']["engine_event"] | null,"engine_hours"?: number | null,"hour_meter_reset"?: boolean,"id"?: string,"note"?: string | null,"odometer_mi"?: number | null,"odometer_reset"?: boolean,"read_on"?: string,"sled_id"?: string,"updated_at"?: string,"updated_by"?: string | null,"version"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "sled_readings_sled_id_fkey"
      columns: ["sled_id"]
isOneToOne: false
      referencedRelation: "sleds"
      referencedColumns: ["id"]
    }
                  ]
                },"sled_shares": {
                  Row: {
                    "created_at": string,"created_by": string | null,"id": string,"invitation_id": string | null,"revoked_at": string | null,"revoked_by": string | null,"role": Database["public"]['Enums']["sled_share_role"],"sled_id": string,"suspended_at": string | null,"updated_at": string,"updated_by": string | null,"user_id": string,"version": number
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"id"?: string,"invitation_id"?: string | null,"revoked_at"?: string | null,"revoked_by"?: string | null,"role": Database["public"]['Enums']["sled_share_role"],"sled_id": string,"suspended_at"?: string | null,"updated_at"?: string,"updated_by"?: string | null,"user_id": string,"version"?: number
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"id"?: string,"invitation_id"?: string | null,"revoked_at"?: string | null,"revoked_by"?: string | null,"role"?: Database["public"]['Enums']["sled_share_role"],"sled_id"?: string,"suspended_at"?: string | null,"updated_at"?: string,"updated_by"?: string | null,"user_id"?: string,"version"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "sled_shares_sled_id_fkey"
      columns: ["sled_id"]
isOneToOne: false
      referencedRelation: "sleds"
      referencedColumns: ["id"]
    }
                  ]
                },"sled_suspension_state": {
                  Row: {
                    "active_revision_id": string | null,"carbide_length": string | null,"created_at": string,"created_by": string | null,"id": string,"ski_model": string | null,"sled_id": string,"updated_at": string,"updated_by": string | null,"version": number
                  }
                  ComputedFields: never
                  Insert: {
                    "active_revision_id"?: string | null,"carbide_length"?: string | null,"created_at"?: string,"created_by"?: string | null,"id"?: string,"ski_model"?: string | null,"sled_id": string,"updated_at"?: string,"updated_by"?: string | null,"version"?: number
                  }
                  Update: {
                    "active_revision_id"?: string | null,"carbide_length"?: string | null,"created_at"?: string,"created_by"?: string | null,"id"?: string,"ski_model"?: string | null,"sled_id"?: string,"updated_at"?: string,"updated_by"?: string | null,"version"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "sled_suspension_state_active_revision_id_fkey"
      columns: ["active_revision_id"]
isOneToOne: false
      referencedRelation: "suspension_revisions"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "sled_suspension_state_sled_id_fkey"
      columns: ["sled_id"]
isOneToOne: true
      referencedRelation: "sleds"
      referencedColumns: ["id"]
    }
                  ]
                },"sled_trail_settings": {
                  Row: {
                    "cumulative_turns": number | null,"measured_at": string | null,"measured_by": string | null,"measurement": string | null,"measurement_needed": boolean,"photo_required": boolean,"revision_id": string,"setting_id": string,"sled_id": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "cumulative_turns"?: number | null,"measured_at"?: string | null,"measured_by"?: string | null,"measurement"?: string | null,"measurement_needed"?: boolean,"photo_required"?: boolean,"revision_id": string,"setting_id": string,"sled_id": string,"updated_at"?: string
                  }
                  Update: {
                    "cumulative_turns"?: number | null,"measured_at"?: string | null,"measured_by"?: string | null,"measurement"?: string | null,"measurement_needed"?: boolean,"photo_required"?: boolean,"revision_id"?: string,"setting_id"?: string,"sled_id"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "sled_trail_settings_revision_id_fkey"
      columns: ["revision_id"]
isOneToOne: false
      referencedRelation: "suspension_revisions"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "sled_trail_settings_setting_id_fkey"
      columns: ["setting_id"]
isOneToOne: false
      referencedRelation: "suspension_settings"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "sled_trail_settings_sled_id_fkey"
      columns: ["sled_id"]
isOneToOne: false
      referencedRelation: "sleds"
      referencedColumns: ["id"]
    }
                  ]
                },"sled_turn_adjustments": {
                  Row: {
                    "amount": number,"created_at": string,"created_by": string | null,"id": string,"revision_id": string,"setting_id": string,"sled_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "amount": number,"created_at"?: string,"created_by"?: string | null,"id"?: string,"revision_id": string,"setting_id": string,"sled_id": string
                  }
                  Update: {
                    "amount"?: number,"created_at"?: string,"created_by"?: string | null,"id"?: string,"revision_id"?: string,"setting_id"?: string,"sled_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "sled_turn_adjustments_revision_id_fkey"
      columns: ["revision_id"]
isOneToOne: false
      referencedRelation: "suspension_revisions"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "sled_turn_adjustments_setting_id_fkey"
      columns: ["setting_id"]
isOneToOne: false
      referencedRelation: "suspension_settings"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "sled_turn_adjustments_sled_id_fkey"
      columns: ["sled_id"]
isOneToOne: false
      referencedRelation: "sleds"
      referencedColumns: ["id"]
    }
                  ]
                },"sleds": {
                  Row: {
                    "created_at": string,"created_by": string | null,"deleted_at": string | null,"deleted_by": string | null,"engine_description": string | null,"engine_displacement_cc": number | null,"garage_id": string,"id": string,"make": string,"model": string,"model_year": number,"nickname": string | null,"notes": string | null,"owner_id": string,"photo_fit": string,"photo_focus_x": number,"photo_focus_y": number,"photo_path": string | null,"photo_zoom": number,"purchase_date": string | null,"status": Database["public"]['Enums']["sled_status"],"updated_at": string,"updated_by": string | null,"version": number,"vin": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"deleted_at"?: string | null,"deleted_by"?: string | null,"engine_description"?: string | null,"engine_displacement_cc"?: number | null,"garage_id": string,"id"?: string,"make": string,"model": string,"model_year": number,"nickname"?: string | null,"notes"?: string | null,"owner_id"?: string,"photo_fit"?: string,"photo_focus_x"?: number,"photo_focus_y"?: number,"photo_path"?: string | null,"photo_zoom"?: number,"purchase_date"?: string | null,"status"?: Database["public"]['Enums']["sled_status"],"updated_at"?: string,"updated_by"?: string | null,"version"?: number,"vin"?: string | null
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"deleted_at"?: string | null,"deleted_by"?: string | null,"engine_description"?: string | null,"engine_displacement_cc"?: number | null,"garage_id"?: string,"id"?: string,"make"?: string,"model"?: string,"model_year"?: number,"nickname"?: string | null,"notes"?: string | null,"owner_id"?: string,"photo_fit"?: string,"photo_focus_x"?: number,"photo_focus_y"?: number,"photo_path"?: string | null,"photo_zoom"?: number,"purchase_date"?: string | null,"status"?: Database["public"]['Enums']["sled_status"],"updated_at"?: string,"updated_by"?: string | null,"version"?: number,"vin"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "sleds_garage_id_fkey"
      columns: ["garage_id"]
isOneToOne: false
      referencedRelation: "garages"
      referencedColumns: ["id"]
    }
                  ]
                },"suspension_feedback": {
                  Row: {
                    "conditions": (string)[],"created_at": string,"created_by": string | null,"deleted_at": string | null,"deleted_by": string | null,"high_temp_f": number | null,"id": string,"note": string | null,"rating": string,"revision_id": string,"ridden_on": string,"sled_id": string,"updated_at": string,"updated_by": string | null,"version": number
                  }
                  ComputedFields: never
                  Insert: {
                    "conditions"?: (string)[],"created_at"?: string,"created_by"?: string | null,"deleted_at"?: string | null,"deleted_by"?: string | null,"high_temp_f"?: number | null,"id"?: string,"note"?: string | null,"rating": string,"revision_id": string,"ridden_on"?: string,"sled_id": string,"updated_at"?: string,"updated_by"?: string | null,"version"?: number
                  }
                  Update: {
                    "conditions"?: (string)[],"created_at"?: string,"created_by"?: string | null,"deleted_at"?: string | null,"deleted_by"?: string | null,"high_temp_f"?: number | null,"id"?: string,"note"?: string | null,"rating"?: string,"revision_id"?: string,"ridden_on"?: string,"sled_id"?: string,"updated_at"?: string,"updated_by"?: string | null,"version"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "suspension_feedback_revision_id_fkey"
      columns: ["revision_id"]
isOneToOne: false
      referencedRelation: "suspension_revisions"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "suspension_feedback_sled_id_fkey"
      columns: ["sled_id"]
isOneToOne: false
      referencedRelation: "sleds"
      referencedColumns: ["id"]
    }
                  ]
                },"suspension_photos": {
                  Row: {
                    "created_at": string,"created_by": string | null,"deleted_at": string | null,"deleted_by": string | null,"id": string,"path": string,"position": number,"revision_id": string | null,"setting_id": string | null,"sled_id": string,"updated_at": string,"updated_by": string | null,"version": number
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"deleted_at"?: string | null,"deleted_by"?: string | null,"id"?: string,"path": string,"position"?: number,"revision_id"?: string | null,"setting_id"?: string | null,"sled_id": string,"updated_at"?: string,"updated_by"?: string | null,"version"?: number
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"deleted_at"?: string | null,"deleted_by"?: string | null,"id"?: string,"path"?: string,"position"?: number,"revision_id"?: string | null,"setting_id"?: string | null,"sled_id"?: string,"updated_at"?: string,"updated_by"?: string | null,"version"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "suspension_photos_revision_id_fkey"
      columns: ["revision_id"]
isOneToOne: false
      referencedRelation: "suspension_revisions"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "suspension_photos_setting_id_fkey"
      columns: ["setting_id"]
isOneToOne: false
      referencedRelation: "suspension_settings"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "suspension_photos_sled_id_fkey"
      columns: ["sled_id"]
isOneToOne: false
      referencedRelation: "sleds"
      referencedColumns: ["id"]
    }
                  ]
                },"suspension_revisions": {
                  Row: {
                    "based_on_revision_id": string | null,"carbide_length": string | null,"client_request_id": string | null,"config_number": number | null,"created_at": string,"created_by": string | null,"deleted_at": string | null,"deleted_by": string | null,"engine_hours": number | null,"id": string,"is_draft": boolean,"note": string | null,"odometer_mi": number | null,"restored_from_revision_id": string | null,"revision_number": number,"setting_values": NonNullable<Json>,"setup_id": string,"ski_model": string | null,"sled_id": string,"updated_at": string,"updated_by": string | null,"version": number
                  }
                  ComputedFields: never
                  Insert: {
                    "based_on_revision_id"?: string | null,"carbide_length"?: string | null,"client_request_id"?: string | null,"config_number"?: number | null,"created_at"?: string,"created_by"?: string | null,"deleted_at"?: string | null,"deleted_by"?: string | null,"engine_hours"?: number | null,"id"?: string,"is_draft"?: boolean,"note"?: string | null,"odometer_mi"?: number | null,"restored_from_revision_id"?: string | null,"revision_number": number,"setting_values"?: NonNullable<Json>,"setup_id": string,"ski_model"?: string | null,"sled_id": string,"updated_at"?: string,"updated_by"?: string | null,"version"?: number
                  }
                  Update: {
                    "based_on_revision_id"?: string | null,"carbide_length"?: string | null,"client_request_id"?: string | null,"config_number"?: number | null,"created_at"?: string,"created_by"?: string | null,"deleted_at"?: string | null,"deleted_by"?: string | null,"engine_hours"?: number | null,"id"?: string,"is_draft"?: boolean,"note"?: string | null,"odometer_mi"?: number | null,"restored_from_revision_id"?: string | null,"revision_number"?: number,"setting_values"?: NonNullable<Json>,"setup_id"?: string,"ski_model"?: string | null,"sled_id"?: string,"updated_at"?: string,"updated_by"?: string | null,"version"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "suspension_revisions_setup_id_fkey"
      columns: ["setup_id"]
isOneToOne: false
      referencedRelation: "suspension_setups"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "suspension_revisions_sled_id_fkey"
      columns: ["sled_id"]
isOneToOne: false
      referencedRelation: "sleds"
      referencedColumns: ["id"]
    }
                  ]
                },"suspension_settings": {
                  Row: {
                    "created_at": string,"created_by": string | null,"deleted_at": string | null,"deleted_by": string | null,"id": string,"input_methods": string,"name": string,"notes": string | null,"position": number,"sled_id": string,"unit": string | null,"updated_at": string,"updated_by": string | null,"value_type": string,"version": number,"zone": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"deleted_at"?: string | null,"deleted_by"?: string | null,"id"?: string,"input_methods"?: string,"name": string,"notes"?: string | null,"position"?: number,"sled_id": string,"unit"?: string | null,"updated_at"?: string,"updated_by"?: string | null,"value_type"?: string,"version"?: number,"zone": string
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"deleted_at"?: string | null,"deleted_by"?: string | null,"id"?: string,"input_methods"?: string,"name"?: string,"notes"?: string | null,"position"?: number,"sled_id"?: string,"unit"?: string | null,"updated_at"?: string,"updated_by"?: string | null,"value_type"?: string,"version"?: number,"zone"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "suspension_settings_sled_id_fkey"
      columns: ["sled_id"]
isOneToOne: false
      referencedRelation: "sleds"
      referencedColumns: ["id"]
    }
                  ]
                },"suspension_setups": {
                  Row: {
                    "created_at": string,"created_by": string | null,"deleted_at": string | null,"deleted_by": string | null,"id": string,"is_active": boolean,"name": string,"notes": string | null,"sled_id": string,"updated_at": string,"updated_by": string | null,"version": number
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"deleted_at"?: string | null,"deleted_by"?: string | null,"id"?: string,"is_active"?: boolean,"name": string,"notes"?: string | null,"sled_id": string,"updated_at"?: string,"updated_by"?: string | null,"version"?: number
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"deleted_at"?: string | null,"deleted_by"?: string | null,"id"?: string,"is_active"?: boolean,"name"?: string,"notes"?: string | null,"sled_id"?: string,"updated_at"?: string,"updated_by"?: string | null,"version"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "suspension_setups_sled_id_fkey"
      columns: ["sled_id"]
isOneToOne: false
      referencedRelation: "sleds"
      referencedColumns: ["id"]
    }
                  ]
                },"user_preferences": {
                  Row: {
                    "created_at": string,"created_by": string | null,"dashboard": NonNullable<Json>,"garage_mode": NonNullable<Json>,"id": string,"theme": Database["public"]['Enums']["theme_preference"],"updated_at": string,"updated_by": string | null,"version": number
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"dashboard"?: NonNullable<Json>,"garage_mode"?: NonNullable<Json>,"id": string,"theme"?: Database["public"]['Enums']["theme_preference"],"updated_at"?: string,"updated_by"?: string | null,"version"?: number
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"dashboard"?: NonNullable<Json>,"garage_mode"?: NonNullable<Json>,"id"?: string,"theme"?: Database["public"]['Enums']["theme_preference"],"updated_at"?: string,"updated_by"?: string | null,"version"?: number
                  }
                  Relationships: [
                    
                  ]
                }
          }
          Views: {
            "maintenance_board": {
                  Row: {
                    "baseline_hours": number | null,"baseline_mi": number | null,"baseline_on": string | null,"component_mi": number | null,"component_since": string | null,"created_by": string | null,"current_hours": number | null,"current_mi": number | null,"due_hours": number | null,"due_mi": number | null,"due_on": string | null,"hours_unknown": boolean | null,"inspect_baseline_hours": number | null,"inspect_baseline_kind": string | null,"inspect_baseline_mi": number | null,"inspect_baseline_on": string | null,"inspect_due_hours": number | null,"inspect_due_mi": number | null,"inspect_due_on": string | null,"inspect_due_on_reading": boolean | null,"inspect_each_reading": boolean,"inspect_interval_days": number | null,"inspect_interval_hours": number | null,"inspect_interval_mi": number | null,"inspect_remaining_days": number | null,"inspect_remaining_hours": number | null,"inspect_remaining_mi": number | null,"inspect_season_day": number | null,"inspect_season_kind": string | null,"inspect_season_month": number | null,"inspect_status": string | null,"inspect_status_rank": number | null,"interval_days": number | null,"interval_hours": number | null,"interval_mi": number | null,"item_rank": number | null,"last_check_entry_id": string | null,"last_check_outcome": string | null,"last_checked_hours": number | null,"last_checked_mi": number | null,"last_checked_on": string | null,"last_checked_source": string | null,"last_done_entry_id": string | null,"last_done_hours": number | null,"last_done_mi": number | null,"last_done_on": string | null,"last_done_source": string | null,"mileage_unknown": boolean | null,"needs_replacement": boolean | null,"notes": string | null,"paused": boolean,"plan_id": string,"remaining_days": number | null,"remaining_hours": number | null,"remaining_mi": number | null,"replace_as_needed": boolean,"replace_baseline_kind": string | null,"replace_status": string | null,"season_due_day": number | null,"season_due_month": number | null,"season_kind": string | null,"sled_id": string,"status": string | null,"status_rank": number | null,"task_id": string,"task_name": string,"tracks": string,"urgency": number | null,"version": number,"warn_days": number | null,"warn_hours": number | null,"warn_mi": number | null,"warn_season_days": number | null
                  }
                  ComputedFields: never
                  Relationships: [
                    {
      foreignKeyName: "maintenance_plans_sled_id_fkey"
      columns: ["sled_id"]
isOneToOne: false
      referencedRelation: "sleds"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "maintenance_plans_task_id_fkey"
      columns: ["task_id"]
isOneToOne: false
      referencedRelation: "maintenance_tasks"
      referencedColumns: ["id"]
    }
                  ]
                },"maintenance_entry_costs": {
                  Row: {
                    "entry_id": string,"labor_cost": number | null,"other_cost": number | null,"parts_cost": number | null,"sled_id": string,"total_cost": number | null
                  }
                  ComputedFields: never
                  Insert: {
                           "entry_id"?: string | null,"labor_cost"?: never,"other_cost"?: never,"parts_cost"?: never,"sled_id"?: string | null,"total_cost"?: never
                         }
                        Update: {
                           "entry_id"?: string | null,"labor_cost"?: never,"other_cost"?: never,"parts_cost"?: never,"sled_id"?: string | null,"total_cost"?: never
                         }
                        Relationships: [
                    {
      foreignKeyName: "maintenance_entries_sled_id_fkey"
      columns: ["sled_id"]
isOneToOne: false
      referencedRelation: "sleds"
      referencedColumns: ["id"]
    }
                  ]
                },"part_inventory": {
                  Row: {
                    "category": string | null,"condition": string | null,"created_at": string,"deleted_at": string | null,"id": string,"is_universal": boolean,"manufacturer": string | null,"min_quantity": number | null,"name": string,"notes": string | null,"on_hand": number | null,"owner_id": string,"primary_number": string | null,"stock_status": string | null,"unit_price": number | null,"updated_at": string,"version": number
                  }
                  ComputedFields: never
                  Relationships: [
                    
                  ]
                },"sled_reading_history": {
                  Row: {
                    "created_at": string,"created_by": string | null,"engine_event": Database["public"]['Enums']["engine_event"] | null,"engine_hours": number | null,"hour_meter_reset": boolean,"id": string,"note": string | null,"odometer_mi": number | null,"odometer_reset": boolean,"read_on": string,"sled_id": string,"total_engine_hours": number | null,"total_mi": number | null,"version": number
                  }
                  ComputedFields: never
                  Relationships: [
                    {
      foreignKeyName: "sled_readings_sled_id_fkey"
      columns: ["sled_id"]
isOneToOne: false
      referencedRelation: "sleds"
      referencedColumns: ["id"]
    }
                  ]
                }
          }
          Functions: {
            "accept_sled_invitation":
{ Args: { "p_token": string }; Returns: string
                           },
"activate_suspension_configuration":
{ Args: { "p_equipment_installed"?: boolean,"p_revision_id": string }; Returns: Json
                           },
"activate_suspension_setup":
{ Args: { "p_setup_id": string }; Returns: undefined
                           },
"add_suspension_measurement_photo":
{ Args: { "p_path": string,"p_revision_id": string,"p_setting_id": string }; Returns: Json
                           },
"adjust_part_stock":
{ Args: { "p_change": string,"p_key": string,"p_location_id"?: string,"p_notes"?: string,"p_occurred_on"?: string,"p_part_id": string,"p_quantity": number,"p_reason"?: string }; Returns: Json
                           },
"apply_maintenance_package":
{ Args: { "p_choices": Json,"p_package_id": string }; Returns: {
              "added": number,"restored": number,"skipped": number,"sled_id": string,"updated": number
            }[]
                           },
"cleanup_begin_run":
{ Args: { "p_mode": string }; Returns: number
                           },
"cleanup_claim_file":
{ Args: { "p_bucket_id": string,"p_object_path": string,"p_run_id": number }; Returns: Json
                           },
"cleanup_dashboard":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"cleanup_eligible_files":
{ Args: { "p_run_id": number }; Returns: {
              "bucket_id": string,"object_path": string
            }[]
                           },
"cleanup_finish_run":
{ Args: { "p_error"?: string,"p_run_id": number }; Returns: Json
                           },
"cleanup_process_records":
{ Args: { "p_run_id": number }; Returns: Json
                           },
"cleanup_record_file_result":
{ Args: { "p_bucket_id": string,"p_deleted_object"?: Json,"p_error"?: string,"p_object_path": string,"p_removed": boolean,"p_run_id": number }; Returns: Json
                           },
"cleanup_report_files":
{ Args: { "p_run_id": number }; Returns: Json
                           },
"cleanup_retention":
{ Args: { "p_run_id": number }; Returns: Json
                           },
"cleanup_verify_claim":
{ Args: { "p_bucket_id": string,"p_object_path": string,"p_run_id": number }; Returns: Json
                           },
"copy_board_to_package":
{ Args: { "p_package_id": string,"p_plan_ids": (string)[],"p_sled_id": string }; Returns: {
              "added": number,"skipped": number,"unchanged": number,"updated": number
            }[]
                           },
"copy_checklist":
{ Args: { "p_departs_on"?: string,"p_destination"?: string,"p_kind": string,"p_name"?: string,"p_new_id": string,"p_source_id": string }; Returns: string
                           },
"copy_package_to_library":
{ Args: { "p_package_id": string,"p_package_task_ids": (string)[] }; Returns: {
              "unchanged": number,"updated": number
            }[]
                           },
"create_sled":
{ Args: { "p_engine_hours"?: number,"p_garage_id"?: string,"p_make": string,"p_model": string,"p_model_year": number,"p_nickname"?: string,"p_odometer_mi": number,"p_read_on"?: string,"p_vin"?: string }; Returns: string
                           },
"create_sled_invitation":
{ Args: { "p_email": string,"p_expires_in_days"?: number,"p_role": Database["public"]['Enums']["sled_share_role"],"p_sled_id": string }; Returns: {
              "expires_at": string,"invitation_id": string,"token": string
            }[]
                           },
"create_suspension_setup":
{ Args: { "p_copy_from_revision_id"?: string,"p_name": string,"p_notes"?: string,"p_sled_id": string }; Returns: Json
                           },
"delete_checklist":
{ Args: { "p_checklist_id": string }; Returns: boolean
                           },
"delete_checklist_category":
{ Args: { "p_category_id": string,"p_delete_items"?: boolean }; Returns: boolean
                           },
"delete_checklist_item":
{ Args: { "p_item_id": string }; Returns: boolean
                           },
"delete_service_record":
{ Args: { "p_entry_id": string,"p_return_parts"?: boolean,"p_version": number }; Returns: Json
                           },
"delete_suspension_setup":
{ Args: { "p_confirm"?: boolean,"p_sled_id": string }; Returns: Json
                           },
"delete_suspension_trail":
{ Args: { "p_equipment_installed"?: boolean,"p_next_active_revision_id"?: string,"p_revision_id": string,"p_version": number }; Returns: Json
                           },
"duplicate_maintenance_package":
{ Args: { "p_name": string,"p_package_id": string }; Returns: string
                           },
"finalize_suspension_draft":
{ Args: { "p_confirm"?: boolean,"p_revision_id": string,"p_version": number }; Returns: Json
                           },
"find_part_matches":
{ Args: { "p_numbers": (string)[] }; Returns: {
              "matched_kind": string,"matched_number": string,"on_hand": number,"part_id": string,"part_name": string,"query": string
            }[]
                           },
"import_parts":
{ Args: { "p_key": string,"p_rows": Json }; Returns: Json
                           },
"issue_parts_availability":
{ Args: { "p_issue_id": string }; Returns: {
              "matches": Json,"needed_id": string,"on_hand": number,"quantity": number,"status": string
            }[]
                           },
"library_package_id":
{ Args: Record<PropertyKey, never>; Returns: string
                           },
"link_board_item_to_library":
{ Args: { "p_plan_id": string }; Returns: boolean
                           },
"package_link_status":
{ Args: { "p_sled_id": string }; Returns: {
              "customized": boolean,"link_status": string,"out_of_date": boolean,"package_id": string,"package_name": string,"package_task_id": string,"plan_id": string,"synced_at": string
            }[]
                           },
"permanently_delete_sled":
{ Args: { "p_sled_id": string }; Returns: undefined
                           },
"preview_package_application":
{ Args: { "p_package_id": string,"p_package_task_ids"?: (string)[],"p_sled_ids": (string)[] }; Returns: {
              "deleted_at": string,"deleted_plan_id": string,"deleted_plan_settings": Json,"deleted_plan_version": number,"item_added_at": string,"item_position": number,"item_version": number,"outcome": string,"package_task_id": string,"plan_customized": boolean,"plan_id": string,"plan_settings": Json,"plan_source_package_id": string,"plan_version": number,"proposed_settings": Json,"same_name_plan_id": string,"same_name_task_name": string,"sled_id": string,"task_id": string,"task_name": string
            }[]
                           },
"preview_package_sync":
{ Args: { "p_package_id": string,"p_sled_ids"?: (string)[] }; Returns: {
              "applied_settings": Json,"current_settings": Json,"customized": boolean,"deleted_plan_id": string,"deleted_plan_settings": Json,"deleted_plan_version": number,"item_position": number,"item_version": number,"kind": string,"newly_added": boolean,"outcome": string,"package_task_id": string,"plan_id": string,"plan_version": number,"proposed_settings": Json,"same_name_plan_id": string,"same_name_task_name": string,"sled_id": string,"status": string,"synced_at": string,"task_id": string,"task_name": string
            }[]
                           },
"reactivate_sled_share":
{ Args: { "p_share_id": string }; Returns: undefined
                           },
"receive_shopping_item":
{ Args: { "p_item_id": string,"p_key": string,"p_location_id"?: string,"p_mode": string,"p_occurred_on"?: string,"p_part_id"?: string,"p_quantity": number,"p_version": number }; Returns: Json
                           },
"record_suspension_measurement":
{ Args: { "p_revision_id": string,"p_setting_id": string,"p_value": string }; Returns: Json
                           },
"replace_suspension_measurement_photo":
{ Args: { "p_path": string,"p_photo_id": string,"p_version": number }; Returns: Json
                           },
"resolve_issue_with_parts":
{ Args: { "p_issue_id": string,"p_key": string,"p_lines"?: Json,"p_resolution_notes"?: string,"p_resolved_entry_id"?: string,"p_resolved_on": string,"p_version": number }; Returns: Json
                           },
"restore_record_version":
{ Args: { "p_audit_id": number }; Returns: undefined
                           },
"restore_service_record":
{ Args: { "p_deduct_again"?: boolean,"p_entry_id": string }; Returns: Json
                           },
"restore_suspension_revision":
{ Args: { "p_engine_hours"?: number,"p_idempotency_key"?: string,"p_note"?: string,"p_odometer_mi"?: number,"p_revision_id": string }; Returns: Json
                           },
"revoke_sled_invitation":
{ Args: { "p_invitation_id": string }; Returns: undefined
                           },
"revoke_sled_share":
{ Args: { "p_share_id": string }; Returns: undefined
                           },
"save_maintenance_entry":
{ Args: { "p_category"?: string,"p_completed"?: boolean,"p_done_by"?: string,"p_idempotency_key": string,"p_labor_cost"?: number,"p_notes"?: string,"p_other_cost"?: number,"p_parts"?: Json,"p_performed_on": string,"p_reading"?: Json,"p_sled_id": string,"p_tasks"?: Json,"p_title": string }; Returns: Json
                           },
"save_maintenance_inspection":
{ Args: { "p_checks": Json,"p_done_by"?: string,"p_idempotency_key": string,"p_notes"?: string,"p_performed_on": string,"p_reading"?: Json,"p_sled_id": string }; Returns: Json
                           },
"save_part":
{ Args: { "p_initial"?: Json,"p_key": string,"p_numbers"?: Json,"p_part": Json,"p_sled_ids"?: (string)[],"p_vehicle_fits"?: Json }; Returns: Json
                           },
"save_suspension_configuration":
{ Args: { "p_base_revision_id"?: string,"p_carbide_length"?: string,"p_changes"?: Json,"p_engine_hours"?: number,"p_idempotency_key"?: string,"p_note"?: string,"p_odometer_mi"?: number,"p_ski_model"?: string,"p_sled_id": string }; Returns: Json
                           } |
{ Args: { "p_base_revision_id": string,"p_carbide_length": string,"p_changes": Json,"p_engine_hours": number,"p_idempotency_key": string,"p_note": string,"p_odometer_mi": number,"p_ski_model": string,"p_sled_id": string,"p_turns": Json }; Returns: Json
                           },
"save_suspension_draft":
{ Args: { "p_carbide_length"?: string,"p_changes"?: Json,"p_engine_hours"?: number,"p_note"?: string,"p_odometer_mi"?: number,"p_ski_model"?: string,"p_sled_id": string,"p_version"?: number }; Returns: Json
                           },
"save_suspension_revision":
{ Args: { "p_base_revision_id": string,"p_changes": Json,"p_engine_hours"?: number,"p_idempotency_key"?: string,"p_note"?: string,"p_odometer_mi"?: number,"p_setup_id": string }; Returns: Json
                           },
"set_checklist_order":
{ Args: { "p_category_ids": (string)[],"p_checklist_id": string,"p_item_ids": (string)[] }; Returns: undefined
                           },
"suspension_trail_status":
{ Args: { "p_revision_ids": (string)[] }; Returns: {
              "cumulative_turns": number,"measured_at": string,"measurement": string,"measurement_needed": boolean,"photo_needed": boolean,"revision_id": string,"setting_id": string
            }[]
                           },
"sync_maintenance_package":
{ Args: { "p_choices": Json,"p_package_id": string }; Returns: {
              "added": number,"restored": number,"skipped": number,"sled_id": string,"updated": number
            }[]
                           },
"transfer_part_stock":
{ Args: { "p_from_location_id": string,"p_key": string,"p_notes"?: string,"p_occurred_on"?: string,"p_part_id": string,"p_quantity": number,"p_to_location_id": string }; Returns: Json
                           },
"update_maintenance_entry":
{ Args: { "p_category"?: string,"p_done_by"?: string,"p_entry_id": string,"p_labor_cost"?: number,"p_notes"?: string,"p_other_cost"?: number,"p_parts"?: Json,"p_performed_on": string,"p_reading"?: Json,"p_tasks"?: Json,"p_title": string,"p_version": number }; Returns: Json
                           },
"update_sled_share_role":
{ Args: { "p_role": Database["public"]['Enums']["sled_share_role"],"p_share_id": string }; Returns: undefined
                           }
          }
          Enums: {
            "engine_event": "engine_replaced"|"engine_rebuilt","sled_share_role": "editor"|"mechanic"|"viewer","sled_status": "ready"|"needs_attention"|"out_of_service"|"stored","theme_preference": "dark"|"light"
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
            "engine_event": ["engine_replaced", "engine_rebuilt"],"sled_share_role": ["editor", "mechanic", "viewer"],"sled_status": ["ready", "needs_attention", "out_of_service", "stored"],"theme_preference": ["dark", "light"]
          }
        }
} as const
