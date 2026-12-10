<?php

namespace App\Domains\Routeplanner;

use Illuminate\Support\Facades\Cache;
use RuntimeException;

/**
 * The tile cache: roads per fixed grid tile, stored in the shared cache (PostgreSQL), so every device profits from
 * a tile that one device already needed.
 */
final class RouteTiles
{
    private const KEY = 'route-tile:v1:';

    /** A stored tile is kept far longer than it is fresh, so it can still be served when Overpass is down. */
    private const KEEP_DAYS = 365;

    public function __construct(private readonly OverpassClient $overpass) {}

    /**
     * The tiles (x = longitude index, y = latitude index) that cover a circle.
     *
     * @return list<array{0: int, 1: int}>
     */
    public function covering(float $lat, float $lon, int $radius): array
    {
        $tileLat = $this->size('tile_lat', 0.02);
        $tileLon = $this->size('tile_lon', 0.03);
        $dLat = $radius / 111_320;
        $dLon = $radius / (111_320 * max(0.01, cos(deg2rad($lat))));
        $tiles = [];
        for ($y = (int) floor(($lat - $dLat) / $tileLat); $y <= (int) floor(($lat + $dLat) / $tileLat); $y++) {
            for ($x = (int) floor(($lon - $dLon) / $tileLon); $x <= (int) floor(($lon + $dLon) / $tileLon); $x++) {
                $tiles[] = [$x, $y];
            }
        }

        return $tiles;
    }

    /**
     * The roads of the tiles, each way once (a road over a tile edge is in both tiles), plus how many tiles came from the cache.
     *
     * @param  list<array{0: int, 1: int}>  $tiles
     * @return array{ways: list<array<string, mixed>>, cached: int, stale: int}
     *
     * @throws RuntimeException when a tile is not cached and Overpass does not answer
     */
    public function ways(array $tiles): array
    {
        $ways = [];
        $cached = 0;
        $stale = 0;
        foreach ($tiles as [$x, $y]) {
            $tile = $this->tile($x, $y);
            $cached += $tile['source'] === 'cache' ? 1 : 0;
            $stale += $tile['source'] === 'stale' ? 1 : 0;
            foreach ($tile['ways'] as $way) {
                $ways[$way['id']] = $way;
            }
        }

        return ['ways' => array_values($ways), 'cached' => $cached, 'stale' => $stale];
    }

    /**
     * @return array{ways: list<array{type: string, id: int, tags: array<string, mixed>, geometry: list<array{lat: float, lon: float}>}>, source: 'cache'|'stale'|'overpass'}
     */
    private function tile(int $x, int $y): array
    {
        $key = self::KEY."{$x}:{$y}";
        $stored = $this->read($key);
        $fresh = now()->subDays($this->ttlDays())->getTimestamp();
        if ($stored !== null && $stored['fetchedAt'] >= $fresh) {
            return ['ways' => $stored['ways'], 'source' => 'cache'];
        }

        $tileLat = $this->size('tile_lat', 0.02);
        $tileLon = $this->size('tile_lon', 0.03);
        try {
            $ways = $this->overpass->ways($y * $tileLat, $x * $tileLon, ($y + 1) * $tileLat, ($x + 1) * $tileLon);
        } catch (RuntimeException $error) {
            if ($stored !== null) {
                return ['ways' => $stored['ways'], 'source' => 'stale'];
            }
            throw $error;
        }
        Cache::put($key, base64_encode((string) gzencode(json_encode(['fetchedAt' => now()->getTimestamp(), 'ways' => $ways], JSON_THROW_ON_ERROR))), now()->addDays(self::KEEP_DAYS));

        return ['ways' => $ways, 'source' => 'overpass'];
    }

    /**
     * @return array{fetchedAt: int, ways: list<array{type: string, id: int, tags: array<string, mixed>, geometry: list<array{lat: float, lon: float}>}>}|null
     */
    private function read(string $key): ?array
    {
        $raw = Cache::get($key);
        $json = is_string($raw) ? gzdecode((string) base64_decode($raw, true)) : false;
        $data = $json === false ? null : json_decode($json, true);
        if (! is_array($data) || ! is_int($data['fetchedAt'] ?? null) || ! is_array($data['ways'] ?? null)) {
            return null;
        }

        /** @var array{fetchedAt: int, ways: list<array{type: string, id: int, tags: array<string, mixed>, geometry: list<array{lat: float, lon: float}>}>} $data */
        return $data;
    }

    private function ttlDays(): int
    {
        $days = config('routeplanner.ttl_days');

        return is_int($days) ? $days : 30;
    }

    private function size(string $key, float $default): float
    {
        $value = config("routeplanner.{$key}");

        return is_numeric($value) && (float) $value > 0 ? (float) $value : $default;
    }
}
