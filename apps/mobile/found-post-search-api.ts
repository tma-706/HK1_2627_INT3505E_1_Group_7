import { isWithinRadius, xuanThuyDemoSearchPoints } from '@lost-found/post-rules/geo';
import { loadPublicPosts, PublicFeedError, type FoundPostSearchQuery } from '@lost-found/public-feed';
import { gatewayFetch, gatewayMode, gatewayOrigin } from './identity-api';

const legacyMinimum = 5;
const publicSearchPoints = Object.values(xuanThuyDemoSearchPoints);

export async function loadFoundPostSearch(query: FoundPostSearchQuery, signal: AbortSignal, cursor?: string) {
  const load = (filters: FoundPostSearchQuery) => loadPublicPosts(gatewayOrigin, signal, cursor, filters, gatewayFetch);
  try {
    return await load(query);
  } catch (error) {
    const { searchLat, searchLng, searchRadiusM } = query;
    if (!(error instanceof PublicFeedError) || error.status !== 400 || signal.aborted || gatewayMode !== 'https'
      || searchLat === undefined || searchLng === undefined || searchRadiusM === undefined
      || searchRadiusM < 1 || searchRadiusM >= legacyMinimum) throw error;

    // Legacy Core only searches the published subarea representatives, which are farther apart than 5 m.
    // Centering a 5 m request on the matching representative preserves the filter and its pagination.
    const center = { latitude: searchLat, longitude: searchLng };
    const point = publicSearchPoints.find(point => isWithinRadius(center, point, searchRadiusM));
    if (!point) {
      if (cursor) throw error;
      return { items: [], nextCursor: null };
    }
    return load({ ...query, searchLat: point.latitude, searchLng: point.longitude, searchRadiusM: legacyMinimum });
  }
}
