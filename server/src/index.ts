import { serve } from '@hono/node-server';

import { createApp } from './app.js';
import { assertProductionConfig, config } from './config.js';
import { aiConfigured } from './engine/gemini.js';

assertProductionConfig();
serve({ fetch: createApp().fetch, port: config.port }, (info) => {
  console.log(`Tracery server on :${info.port} (AI ${aiConfigured() ? 'on' : 'off – tracer only'}${config.devPurchases ? ', DEV_PURCHASES on' : ''})`);
});
