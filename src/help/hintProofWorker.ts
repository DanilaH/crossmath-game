import {prepareExplanation} from './logic';
import type {Attempt,Puzzle} from '../core/types';

// Only the visible puzzle and attempt enter the proof worker, never authored answers.
self.onmessage=(event:MessageEvent<{puzzle:Puzzle;attempt:Attempt}>)=>{
  self.postMessage(prepareExplanation(event.data.puzzle,event.data.attempt));
};
