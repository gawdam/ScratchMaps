export type ResultPoint = { x: number; y: number; own?: boolean; userId?: string };
export type ResultCluster = { x: number; y: number; count: number; includesOwn: boolean; userId?: string };

export const clusterResults = (points: ResultPoint[], worldWidth: number, radius = 36): ResultCluster[] => {
  const cells = new Map<string, number[]>();
  const clusters: (ResultCluster & { anchorX: number; anchorY: number; sumX: number; sumY: number })[] = [];
  const cellKey = (x: number, y: number) => `${x},${y}`;
  for (const point of points) {
    const x = ((point.x % worldWidth) + worldWidth) % worldWidth;
    const cy = Math.floor(point.y / radius);
    let match: typeof clusters[number] | undefined;
    for (const candidateX of [x, x - worldWidth, x + worldWidth]) {
      const cx = Math.floor(candidateX / radius);
      for (let dx = -1; dx <= 1 && !match; dx += 1) {
        for (let dy = -1; dy <= 1 && !match; dy += 1) {
          for (const index of cells.get(cellKey(cx + dx, cy + dy)) ?? []) {
            const candidate = clusters[index];
            if (candidate && Math.hypot(candidateX - candidate.anchorX, point.y - candidate.anchorY) <= radius) {
              match = candidate;
              break;
            }
          }
        }
      }
      if (match) break;
    }
    if (match) {
      const offset = ((x - match.anchorX + worldWidth * 1.5) % worldWidth) - worldWidth / 2;
      match.sumX += match.anchorX + offset;
      match.sumY += point.y;
      match.count += 1;
      match.includesOwn ||= point.own === true;
      match.x = ((match.sumX / match.count % worldWidth) + worldWidth) % worldWidth;
      match.y = match.sumY / match.count;
    } else {
      const index = clusters.length;
      clusters.push({ x, y: point.y, count: 1, includesOwn: point.own === true, ...(point.userId ? { userId: point.userId } : {}), anchorX: x, anchorY: point.y, sumX: x, sumY: point.y });
      const key = cellKey(Math.floor(x / radius), cy);
      const entries = cells.get(key) ?? [];
      entries.push(index);
      cells.set(key, entries);
    }
  }
  return clusters.map(({ x, y, count, includesOwn, userId }) => ({
    x, y, count, includesOwn, ...(count === 1 && userId ? { userId } : {}),
  }));
};
