import { createAccountHistoryHandler } from '../../server/account-data';
import { nodeHandler } from '../../server/vercel-adapter';

export default nodeHandler(createAccountHistoryHandler());
