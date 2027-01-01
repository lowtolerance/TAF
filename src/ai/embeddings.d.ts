import type {EmbeddingProvider} from './search.js';
export function ollamaEmbeddings(options:{model:string;port?:number}):EmbeddingProvider;
export function llamaCppEmbeddings(options:{model:string;port?:number}):EmbeddingProvider;
export function corpusEmbeddings(options:{id:string;passages:readonly string[]}):EmbeddingProvider;
