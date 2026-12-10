import { getCache } from "@vercel/functions";

// AI requests per person per clock hour, kept in Vercel's Runtime Cache so every function instance in the region
// sees the same count (an in-memory counter resets per instance). The cache has no atomic increment, so two
// requests at the same moment can both pass; that's fine for a spend guard, and the Gateway budget is the hard cap.
export async function overHourlyLimit(feature: string, userId: string, perHour: number) {
  const cache = getCache({ namespace: `${feature}-rate` });
  const key = `${userId}:${Math.floor(Date.now() / 3_600_000)}`;
  const used = Number(await cache.get(key) ?? 0);
  if (used >= perHour) return true;
  await cache.set(key, used + 1, { ttl: 3600, tags: [`${feature}-rate`] });
  return false;
}
