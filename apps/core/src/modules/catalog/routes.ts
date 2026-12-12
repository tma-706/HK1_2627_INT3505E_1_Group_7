import type { FastifyInstance } from 'fastify';
import { itemCategories } from '@lost-found/post-rules/categories';
export function registerCatalogRoutes(app: FastifyInstance) {
  app.get('/api/v1/item-categories', async () => ({ items: itemCategories.map(item => ({ ...item,
    matchingEnabled: item.strategy === 'document_fuzzy' && Boolean(process.env.LF_MATCHING_SERVICE_URL) })) }));
}
