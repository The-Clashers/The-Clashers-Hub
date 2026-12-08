import { createBindCocHandler } from '../../server/bind-coc';
import { nodeHandler } from '../../server/vercel-adapter';

export default nodeHandler(createBindCocHandler());
