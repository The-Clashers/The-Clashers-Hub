// GET /api/stats. Thin adapter: the platform runs this file as the
// function; all logic lives in server/stats.ts. Plain-function default
// export via nodeHandler; see api/search.ts for why the shape is load
// bearing on the platform.

import { createStatsHandler } from '../server/stats';
import { nodeHandler } from '../server/vercel-adapter';

export default nodeHandler(createStatsHandler());
