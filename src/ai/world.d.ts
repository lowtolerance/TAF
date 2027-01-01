import type {Identity} from '../services/host.js';
import type {SettingsAdapter} from '../services/settings.js';
import type {Provider} from './index.js';

export type StoryMode = 'offline'|'generated'|'fallback';
export interface CharacterProfile {
  id:string;
  name:string;
  personality:string;
  goal:string;
  greeting:string;
}
export interface QuestTemplate {
  id:string;
  title:string;
  objective:string;
  required:number;
  reward:number;
  minTrust?:number;
}
export interface EventTemplate {
  id:string;
  title:string;
  description:string;
  quest:string;
  bonus:number;
}
export interface StoryEvent extends EventTemplate {
  day:number;
  mode:StoryMode;
}
export interface StoryCharacter extends CharacterProfile {
  trust:number;
  completed:number;
  lastLine:string;
  lastTalkDay:number;
  lastOutcome:'new'|'declined'|'abandoned'|'completed';
}
export interface StoryQuest {
  id:string;
  template:string;
  npc:string;
  title:string;
  objective:string;
  issued:number;
  required:number;
  progress:number;
  reward:number;
  status:'offered'|'active'|'ready';
}
export interface StorySnapshot {
  day:number;
  event:StoryEvent;
  recent:StoryEvent[];
  characters:StoryCharacter[];
  quest:StoryQuest|null;
  credits:number;
  completed:number;
  mode:StoryMode;
  revision:number;
}
export interface StorySession {
  readonly signal:AbortSignal;
  read():StorySnapshot;
  talk(npcId:string,text?:string,options?:{signal?:AbortSignal}):Promise<StorySnapshot>;
  offer(npcId:string,options?:{signal?:AbortSignal}):Promise<StorySnapshot>;
  accept(questId:string):StorySnapshot;
  decline(questId:string):StorySnapshot;
  abandon(questId:string):StorySnapshot;
  turnIn(questId:string):StorySnapshot;
}
export interface StoryDirector {
  advance(options?:{signal?:AbortSignal;expectedDay?:number}):Promise<StorySnapshot>;
  progress(questId:string,templateId:string,proofId:string):StorySnapshot;
  forget():void;
}
export interface StoryWorld {
  open(identity:Identity,options?:{ai?:boolean}):StorySession;
  director(identity:Identity,options?:{ai?:boolean}):StoryDirector;
}
export interface StoryOptions {
  id:string;
  seed:number;
  characters:readonly CharacterProfile[];
  quests:readonly QuestTemplate[];
  events:readonly EventTemplate[];
  adapter?:SettingsAdapter;
  enabled?:boolean;
  provider?:Provider;
  timeoutMs?:number;
}
export function createStoryWorld(options:StoryOptions):StoryWorld;
