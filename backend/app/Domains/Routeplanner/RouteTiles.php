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
    // v2: tiles cached before the "runtime error" check may be empty by mistake, so the old ones are dropped.
    private const KEY = 'route-tile:v2:';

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
     * The roads of the tiles, each way once (a road over a tile edge is in both tiles), plus when the oldest tile was fetched
     * (epoch ms).
     *
     * Missing tiles are fetched until the time budget is spent (a request must stay under the web server's read timeout); the
     * rest is reported in `missing` so the caller can ask again. What was fetched stays cached, so every retry makes progress.
     *
     * @param  list<array{0: int, 1: int}>  $tiles
     * @return array{ways: list<array<string, mixed>>, cachedAt: int, missing: int, fetched: int}
     *
     * @throws RuntimeException when nothing could be fetched and not every tile was cached
     */
    public function ways(array $tiles): array
    {
        $ways = [];
        $oldest = null;
        $missing = 0;
        $fetched = 0;
        $failures = 0;
        $didFetch = false;
        $deadline = microtime(true) + $this->budget();
        $last = null;
        foreach ($tiles as [$x, $y]) {
            try {
                $tile = $this->tile($x, $y, $failures >= 2 ? 0.0 : $deadline, $didFetch);
            } catch (RuntimeException $error) {
                $last = $error;
                $failures++;
                $missing++;

                continue;
            }
            if ($didFetch) {
                $fetched++;
            }
            $oldest = $oldest === null ? $tile['fetchedAt'] : min($oldest, $tile['fetchedAt']);
            foreach ($tile['ways'] as $way) {
                $ways[$way['id']] = $way;
            }
        }

        if ($missing > 0 && $fetched === 0) {
            throw $last ?? new RuntimeException('Overpass niet bereikbaar');
        }

        return ['ways' => array_values($ways), 'cachedAt' => ($oldest ?? now()->getTimestamp()) * 1000, 'missing' => $missing, 'fetched' => $fetched];
    }

    /**
     * How many of the tiles have no fresh cache entry (what a preload still has to fetch).
     *
     * @param  list<array{0: int, 1: int}>  $tiles
     */
    public function countMissing(array $tiles): int
    {
        $fresh = now()->subDays($this->ttlDays())->getTimestamp();
        $missing = 0;
        foreach ($tiles as [$x, $y]) {
            $stored = $this->read(self::KEY."{$x}:{$y}");
            if ($stored === null || $stored['fetchedAt'] < $fresh) {
                $missing++;
            }
        }

        return $missing;
    }

    /**
     * Fills the cache for the tiles without returning the roads (preload of a large area). Fresh tiles are skipped; missing or
     * stale ones are fetched until the time budget is spent. Safe to repeat until `missing` is 0.
     *
     * @param  list<array{0: int, 1: int}>  $tiles
     * @return array{total: int, missing: int, fetched: int}
     *
     * @throws RuntimeException when nothing could be fetched and tiles are missing
     */
    public function fill(array $tiles): array
    {
        $missing = 0;
        $fetched = 0;
        $failures = 0;
        $didFetch = false;
        $deadline = microtime(true) + $this->budget();
        $last = null;
        foreach ($tiles as [$x, $y]) {
            $key = self::KEY."{$x}:{$y}";
            $stored = $this->read($key);
            if ($stored !== null && $stored['fetchedAt'] >= now()->subDays($this->ttlDays())->getTimestamp()) {
                continue;
            }
            try {
                $this->tile($x, $y, $failures >= 2 ? 0.0 : $deadline, $didFetch);
            } catch (RuntimeException $error) {
                $last = $error;
                $failures++;
                $missing++;

                continue;
            }
            if ($didFetch) {
                $fetched++;
            } elseif ($stored === null) {
                $missing++;
            }
        }
        if ($missing > 0 && $fetched === 0) {
            throw $last ?? new RuntimeException('Overpass niet bereikbaar');
        }

        return ['total' => count($tiles), 'missing' => $missing, 'fetched' => $fetched];
    }

    /**
     * @return array{ways: list<array{id: int, tags: array<string, mixed>, geometry: list<array{lat: float, lon: float}>}>, fetchedAt: int}
     */
    private function tile(int $x, int $y, ?float $deadline, bool &$didFetch = false): array
    {
        $didFetch = false;
        $key = self::KEY."{$x}:{$y}";
        $stored = $this->read($key);
        $fresh = now()->subDays($this->ttlDays())->getTimestamp();
        if ($stored !== null && $stored['fetchedAt'] >= $fresh) {
            return ['ways' => $stored['ways'], 'fetchedAt' => $stored['fetchedAt']];
        }

        $tileLat = $this->size('tile_lat', 0.02);
        $tileLon = $this->size('tile_lon', 0.03);
        if ($deadline !== null && $deadline - microtime(true) < 3) {
            // Out of time: leave this tile for the next request (a stale tile is still fine to use).
            if ($stored !== null) {
                return ['ways' => $stored['ways'], 'fetchedAt' => $stored['fetchedAt']];
            }
            throw new RuntimeException('Tijdbudget op');
        }
        try {
            $ways = $this->overpass->ways($y * $tileLat, $x * $tileLon, ($y + 1) * $tileLat, ($x + 1) * $tileLon, $deadline);
        } catch (RuntimeException $error) {
            if ($stored !== null) {
                return ['ways' => $stored['ways'], 'fetchedAt' => $stored['fetchedAt']];
            }
            throw $error;
        }
        // A tile without any road is suspicious in this area: keep it for a day only, so a bad answer heals itself.
        $fetchedAt = $ways === [] ? now()->subDays(max(0, $this->ttlDays() - 1))->getTimestamp() : now()->getTimestamp();
        $didFetch = true;
        $pause = config('routeplanner.pause_ms');
        if (is_int($pause) && $pause > 0) {
            usleep($pause * 1000); // Overpass is a shared public service: no hammering when a large area is filled
        }
        Cache::put($key, base64_encode((string) gzencode(json_encode(['fetchedAt' => $fetchedAt, 'ways' => $ways], JSON_THROW_ON_ERROR))), now()->addDays(self::KEEP_DAYS));

        return ['ways' => $ways, 'fetchedAt' => $fetchedAt];
    }

    /**
     * @return array{fetchedAt: int, ways: list<array{id: int, tags: array<string, mixed>, geometry: list<array{lat: float, lon: float}>}>}|null
     */
    private function read(string $key): ?array
    {
        $raw = Cache::get($key);
        $json = is_string($raw) ? gzdecode((string) base64_decode($raw, true)) : false;
        $data = $json === false ? null : json_decode($json, true);
        if (! is_array($data) || ! is_int($data['fetchedAt'] ?? null) || ! is_array($data['ways'] ?? null)) {
            return null;
        }

        /** @var array{fetchedAt: int, ways: list<array{id: int, tags: array<string, mixed>, geometry: list<array{lat: float, lon: float}>}>} $data */
        return $data;
    }

    /**
     * The tiles that have a cache entry (fresh or stale), for drawing the loaded area. One cache round trip, no decoding.
     *
     * @param  list<array{0: int, 1: int}>  $tiles
     * @return list<array{0: int, 1: int}>
     */
    public function cached(array $tiles): array
    {
        $keys = [];
        foreach ($tiles as [$x, $y]) {
            $keys[self::KEY."{$x}:{$y}"] = [$x, $y];
        }
        $found = [];
        foreach (Cache::many(array_keys($keys)) as $key => $value) {
            if ($value !== null) {
                $found[] = $keys[$key];
            }
        }

        return $found;
    }

    /** @return array{lat: float, lon: float} tile size in degrees */
    public function tileSize(): array
    {
        return ['lat' => $this->size('tile_lat', 0.02), 'lon' => $this->size('tile_lon', 0.03)];
    }

    private function budget(): float
    {
        $seconds = config('routeplanner.budget_seconds');

        return is_numeric($seconds) && (float) $seconds > 0 ? (float) $seconds : 35.0;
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
