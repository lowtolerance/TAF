import {createReviewed} from './reviewed.js';

const prompt='Compare only the supplied board entries and explain when each is useful.';

export function createGuide(options) {
  return createReviewed(options,{name:'GUIDE',prompt});
}
