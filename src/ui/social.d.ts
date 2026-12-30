import type {ViewNode,BoxProps,ListProps} from './node.js';
import type {Handler} from './view.js';
import type {ScrollViewProps} from './declarative.js';

export interface FeedMessage {user:string;text:string;time?:string}
export interface MessageHistory {
  append(message:FeedMessage):void;
  readonly size:number;
  readonly unread:number;
  readonly following:boolean;
  latest():void;
  clear():void;
  render(props:ScrollViewPropsWithoutReader):ViewNode;
}
type ScrollViewPropsWithoutReader=Omit<ScrollViewProps,'reader'>;
export function createMessageFeed(options?:{limit?:number;follow?:boolean}):MessageHistory;
export interface MessageFeedProps extends ScrollViewPropsWithoutReader {
  /** Caller-local history. Home pauses following and End resumes it. */
  feed:MessageHistory;
}
export function MessageFeed(props:MessageFeedProps):ViewNode;

interface SocialListProps extends Pick<ListProps,'w'|'h'|'grow'|'x'|'y'|'accessibleLabel'|'focusStyle'|'selectedStyle'|'disabled'|'autoFocus'|'overflow'> {
  id:string;
  emptyText?:string;
}
export interface PresenceEntry {user:string;app:string}
export interface PresenceListProps extends SocialListProps {
  /** Supply a host-filtered snapshot. Only user and app reach display and activation. */
  source:{snapshot():readonly PresenceEntry[]};
  onActivate?:Handler<PresenceEntry>;
}
export function PresenceList(props:PresenceListProps):ViewNode;

export interface SocialNotice extends PresenceEntry {
  text:string;
  level?:'info'|'warning';
  expiresAt:number;
}
export interface NoticeInbox {
  push(notice:SocialNotice,activate?:Handler<number>):number|undefined;
  readonly size:number;
  readonly unread:number;
  dismiss(id:number):boolean;
  clear():void;
  sweep():number;
  render(props:SocialListProps):ViewNode;
}
export function createNotificationCenter(options?:{limit?:number;now?:()=>number}):NoticeInbox;
export interface NotificationCenterProps extends SocialListProps {
  /** Only active notifications can invoke their one-shot host action. */
  center:NoticeInbox;
}
export function NotificationCenter(props:NotificationCenterProps):ViewNode;
export interface SpectatorViewProps extends Pick<BoxProps,'id'|'w'|'h'|'grow'|'center'|'x'|'y'|'kind'|'title'|'fg'|'bg'|'zIndex'> {
  /** A read-only handle from the host. Every render checks the current grant. */
  view?:{read():{readonly mode:'pip'|'full';readonly lines:readonly string[]}|undefined}|undefined;
  footer?:string;
  unavailable?:string;
}
export function SpectatorView(props:SpectatorViewProps):ViewNode;
