import type {ViewNode} from '@lowtolerance/taf/ui';
import type {SearchSession, SearchHit} from './search.js';

export function SearchBox(props:{
  search:SearchSession;
  onSelect?:(hit:SearchHit)=>void;
}):ViewNode;
