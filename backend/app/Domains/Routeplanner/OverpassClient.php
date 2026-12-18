<?php

namespace App\Domains\Routeplanner;

use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Http;
use RuntimeException;
use Throwable;

/**
 * Fetches the walkable roads in a bounding box from Overpass, trying the mirrors in turn.
 */
final class OverpassClient
{
    private const GOOD = 'route-overpass:good-mirror';

    /**
     * @param  float|null  $deadline  microtime(true) after which no new mirror is tried
     * @return list<array{id: int, tags: array<string, mixed>, geometry: list<array{lat: float, lon: float}>}>
     *
     * @throws RuntimeException when no mirror answers
     */
    public function ways(float $south, float $west, float $north, float $east, ?float $deadline = null): array
    {
        $query = $this->query($south, $west, $north, $east);
        $timeout = config('routeplanner.timeout_seconds');
        $urls = config('routeplanner.overpass_urls');
        $last = new RuntimeException('Overpass niet bereikbaar');

        $urls = array_values(array_filter(is_array($urls) ? $urls : [], is_string(...)));
        // Start with the mirror that answered last, so a dead mirror is not paid for again on every tile.
        $good = Cache::get(self::GOOD);
        if (is_string($good) && in_array($good, $urls, true)) {
            $urls = [$good, ...array_values(array_diff($urls, [$good]))];
        }

        foreach ($urls as $url) {
            $limit = is_int($timeout) ? $timeout : 25;
            if ($deadline !== null) {
                $remaining = (int) floor($deadline - microtime(true));
                if ($remaining < 3) {
                    break;
                }
                // A tile query needs real time: never squeeze an attempt below 12 s because earlier tiles used up the budget.
                $limit = max(min($limit, $remaining), 12);
            }
            try {
                $json = Http::asForm()
                    ->withHeaders(['User-Agent' => 'Hardlooptool-routeplanner'])
                    ->timeout($limit)
                    ->post($url, ['data' => $query])
                    ->throw()
                    ->json();

                $ways = $this->parse($json);
                Cache::put(self::GOOD, $url, now()->addHour());

                return $ways;
            } catch (Throwable $error) {
                $last = new RuntimeException('Overpass niet bereikbaar: '.$error->getMessage(), 0, $error);
            }
        }

        throw $last;
    }

    private function query(float $south, float $west, float $north, float $east): string
    {
        $highways = config('routeplanner.highways');
        $filter = '^('.implode('|', is_array($highways) ? array_map(static fn (mixed $h): string => is_string($h) ? $h : '', $highways) : []).')$';

        return sprintf('[out:json][timeout:40];way(%.6F,%.6F,%.6F,%.6F)["highway"~"%s"];out tags geom;', $south, $west, $north, $east, $filter);
    }

    /**
     * @return list<array{id: int, tags: array<string, mixed>, geometry: list<array{lat: float, lon: float}>}>
     */
    private function parse(mixed $json): array
    {
        // Overpass answers 200 with an empty list and a "remark" when a query times out or runs out of memory: that is no result.
        if (! is_array($json) || ! is_array($json['elements'] ?? null)) {
            throw new RuntimeException('Overpass-antwoord zonder elementen');
        }
        if (is_string($json['remark'] ?? null) && str_contains(strtolower($json['remark']), 'runtime error')) {
            throw new RuntimeException('Overpass-fout: '.mb_substr($json['remark'], 0, 120));
        }
        $elements = $json['elements'];
        $ways = [];
        foreach ($elements as $element) {
            if (! is_array($element) || ($element['type'] ?? null) !== 'way' || ! is_int($element['id'] ?? null) || ! is_array($element['geometry'] ?? null) || count($element['geometry']) < 2) {
                continue;
            }
            $geometry = [];
            foreach ($element['geometry'] as $point) {
                if (is_array($point) && is_numeric($point['lat'] ?? null) && is_numeric($point['lon'] ?? null)) {
                    $geometry[] = ['lat' => (float) $point['lat'], 'lon' => (float) $point['lon']];
                }
            }
            if (count($geometry) < 2) {
                continue;
            }
            /** @var array<string, mixed> $tags */
            $tags = is_array($element['tags'] ?? null) ? $element['tags'] : [];
            $ways[] = ['id' => $element['id'], 'tags' => $tags, 'geometry' => $geometry];
        }

        return $ways;
    }
}
