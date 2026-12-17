// Hand-written from supabase/migrations for the tables the browser app uses. It has the same shape as the file
// the Supabase CLI generates, so you can replace it with the real thing at any time: npm run types
// (the generated file exports the same Tables, TablesInsert, TablesUpdate and Enums helpers).

export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

type VerificationStatus = 'standard' | 'verified';
type CallKind = 'voice' | 'video';
type CallResult = 'completed' | 'missed' | 'declined';
type TipStatus = 'pending' | 'paid' | 'failed';

/** Makes every column optional except the listed ones (columns without a default). */
type Ins<R, Required extends keyof R> = { [P in Required]: R[P] } & { [P in Exclude<keyof R, Required>]?: R[P] };

type ProfileRow = { id: string; username: string; bio: string | null; is_verified: VerificationStatus; follower_count: number; created_at: string };
type FollowRow = { follower_id: string; creator_id: string; created_at: string };
type ConversationRow = { id: string; created_at: string };
type MemberRow = { conversation_id: string; user_id: string };
type MessageRow = { id: string; conversation_id: string; sender_id: string; body: string; created_at: string };
type CallRow = { id: string; caller_id: string; callee_id: string; kind: CallKind; result: CallResult; started_at: string; ended_at: string | null };
type StatusRow = { id: string; user_id: string; media_path: string | null; caption: string | null; created_at: string; expires_at: string };
type StreamRow = {
  id: string; creator_id: string; title: string; category: string; livekit_room: string; is_live: boolean;
  viewer_count: number; started_at: string | null; ended_at: string | null;
};
type TipRow = {
  id: string; from_user: string; to_creator: string; stream_id: string | null; amount_cents: number;
  status: TipStatus; created_at: string; stripe_session_id: string | null;
};
type BlockRow = { blocker_id: string; blocked_id: string; created_at: string };
type ReportRow = {
  id: string; reporter_id: string; target_user: string | null; target_type: string; target_id: string | null; reason: string;
  status: string; created_at: string; snapshot: Json | null; resolution: string | null; resolved_by: string | null;
  resolved_at: string | null; evidence_purged_at: string | null;
};
type NoticeRow = { id: string; user_id: string; kind: string; message: string; created_at: string; read_at: string | null };

type Fk<Name extends string, Col extends string, Ref extends string, RefCol extends string> = {
  foreignKeyName: Name; columns: [Col]; isOneToOne: false; referencedRelation: Ref; referencedColumns: [RefCol];
};

export type Database = {
  public: {
    Tables: {
      profiles: { Row: ProfileRow; Insert: Ins<ProfileRow, 'id' | 'username'>; Update: Partial<ProfileRow>; Relationships: [] };
      follows: { Row: FollowRow; Insert: Ins<FollowRow, 'follower_id' | 'creator_id'>; Update: Partial<FollowRow>; Relationships: [] };
      conversations: { Row: ConversationRow; Insert: Partial<ConversationRow>; Update: Partial<ConversationRow>; Relationships: [] };
      conversation_members: {
        Row: MemberRow; Insert: MemberRow; Update: Partial<MemberRow>;
        Relationships: [Fk<'conversation_members_user_id_fkey', 'user_id', 'profiles', 'id'>];
      };
      messages: { Row: MessageRow; Insert: Ins<MessageRow, 'conversation_id' | 'sender_id' | 'body'>; Update: Partial<MessageRow>; Relationships: [] };
      calls: {
        Row: CallRow; Insert: Ins<CallRow, 'caller_id' | 'callee_id' | 'kind'>; Update: Partial<CallRow>;
        Relationships: [Fk<'calls_caller_id_fkey', 'caller_id', 'profiles', 'id'>, Fk<'calls_callee_id_fkey', 'callee_id', 'profiles', 'id'>];
      };
      status_updates: {
        Row: StatusRow; Insert: Ins<StatusRow, 'user_id'>; Update: Partial<StatusRow>;
        Relationships: [Fk<'status_updates_user_id_fkey', 'user_id', 'profiles', 'id'>];
      };
      streams: { Row: StreamRow; Insert: Ins<StreamRow, 'creator_id' | 'title' | 'category'>; Update: Partial<StreamRow>; Relationships: [] };
      tips: { Row: TipRow; Insert: Ins<TipRow, 'from_user' | 'to_creator' | 'amount_cents'>; Update: Partial<TipRow>; Relationships: [] };
      blocks: {
        Row: BlockRow; Insert: Ins<BlockRow, 'blocker_id' | 'blocked_id'>; Update: Partial<BlockRow>;
        Relationships: [Fk<'blocks_blocked_id_fkey', 'blocked_id', 'profiles', 'id'>];
      };
      reports: { Row: ReportRow; Insert: Ins<ReportRow, 'reporter_id' | 'target_type' | 'reason'>; Update: Partial<ReportRow>; Relationships: [] };
      user_notices: { Row: NoticeRow; Insert: Ins<NoticeRow, 'user_id' | 'kind' | 'message'>; Update: Partial<NoticeRow>; Relationships: [] };
    };
    Views: { [_ in never]: never };
    Functions: { start_direct_chat: { Args: { other: string }; Returns: string } };
    Enums: { verification_status: VerificationStatus; call_kind: CallKind; call_result: CallResult; tip_status: TipStatus };
    CompositeTypes: { [_ in never]: never };
  };
};

type PublicSchema = Database['public'];
export type Tables<T extends keyof PublicSchema['Tables']> = PublicSchema['Tables'][T]['Row'];
export type TablesInsert<T extends keyof PublicSchema['Tables']> = PublicSchema['Tables'][T]['Insert'];
export type TablesUpdate<T extends keyof PublicSchema['Tables']> = PublicSchema['Tables'][T]['Update'];
export type Enums<T extends keyof PublicSchema['Enums']> = PublicSchema['Enums'][T];
