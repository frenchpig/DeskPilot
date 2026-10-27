/// <reference lib="webworker" />
import { handleHighlightRequest, type HighlightRequest } from './highlight.ts';

self.addEventListener('message', async (event: MessageEvent<HighlightRequest>) => {
  self.postMessage(await handleHighlightRequest(event.data));
});
