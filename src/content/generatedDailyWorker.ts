import {generateDailyRecipe} from './generateDaily';

self.onmessage=(event:MessageEvent<string>)=>{
  self.postMessage(generateDailyRecipe(event.data));
};
