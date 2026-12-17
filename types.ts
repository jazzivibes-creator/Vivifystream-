export type VerificationStatus = 'standard' | 'verified';

export interface UserProfile {
  id: string;
  username: string;
  isVerified: VerificationStatus;
  followerCount: number;
  bio?: string;
}

export interface LiveStream {
  id: string;
  creatorId: string;
  streamUrl: string;
  viewerCount: number;
  title: string;
  category: string;
}

export interface StatusUpdate {
  id: string;
  userId: string;
  mediaUrl: string;      // short-lived signed URL, empty for text-only status
  caption: string;
  timestamp: number;
  author?: UserProfile;
}

export interface Message {
  id: string;
  fromMe: boolean;
  text: string;
  timestamp: number;
}

export interface ChatPreview {
  id: string;
  other: UserProfile;
  last?: Message;
}

export interface CallRecord {
  id: string;
  other: UserProfile;
  direction: 'incoming' | 'outgoing' | 'missed';
  kind: 'voice' | 'video';
  timestamp: number;
}

export enum AppRoute {
  CHATS = 'chats',
  CALLS = 'calls',
  PROFILES = 'profiles',
  STATUS = 'status',
  PUBLIC_TV = 'public_tv',
}
