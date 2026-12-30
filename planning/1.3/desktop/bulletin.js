import {childView} from './child.js';

export function bulletin(ui) {
  let page = 0;
  const pages = ['Friday / 8 PM   ANSI art jam','Saturday / 7 PM   Open mic'];
  return childView(ui,'Nightline Bulletin',
    ()=>pages[page]+'\n\nEnter   Next listing',()=>{ page = 1-page; });
}
