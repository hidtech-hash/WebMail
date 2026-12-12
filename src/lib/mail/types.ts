// Shared between API routes and client components (type-only imports).
export interface Address {
  name: string;
  address: string;
}

export interface FolderInfo {
  path: string;
  name: string;
  delimiter: string;
  specialUse: string | null;
  messages: number;
  unseen: number;
}

export interface Limits {
  sendsUsed: number;
  sendsLimit: number;
  maxRecipients: number;
  maxAttachmentBytes: number;
  maxTotalBytes: number;
}

export interface FoldersResponse {
  folders: FolderInfo[];
  quota: { used: number; limit: number } | null;
  limits: Limits;
}

export interface MessageSummary {
  uid: number;
  from: Address | null;
  to: Address[];
  subject: string;
  date: string | null;
  seen: boolean;
  flagged: boolean;
  answered: boolean;
  hasAttachment: boolean;
  size: number;
}

export interface MessagesResponse {
  folder: string;
  total: number;
  page: number;
  pageSize: number;
  messages: MessageSummary[];
}

export interface AttachmentInfo {
  index: number;
  filename: string;
  contentType: string;
  size: number;
}

export interface MessageDetail {
  uid: number;
  folder: string;
  subject: string;
  from: Address | null;
  to: Address[];
  cc: Address[];
  replyTo: Address[];
  date: string | null;
  messageId: string | null;
  inReplyTo: string | null;
  references: string[];
  text: string;
  attachments: AttachmentInfo[]; // downloadable files only (embedded images are not listed)
  remoteImages: number; // images blocked until the reader opts in
}

export type MailAction = "read" | "unread" | "star" | "unstar" | "delete";

export interface SendResult {
  ok: true;
  messageId: string;
  savedToSent: boolean;
  sendsUsed: number;
  sendsLimit: number;
}
