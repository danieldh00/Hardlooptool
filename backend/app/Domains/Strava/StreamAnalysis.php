<?php

namespace App\Domains\Strava;

/**
 * Per-second activity data in compact form, ported 1-to-1 from compactStreams, bestEfforts and lapsFromStrava
 * in hardlopen/frontend/js/analysis.js. Pure functions, no I/O.
 */
final class StreamAnalysis
{
    public const EFFORT_DISTANCES = [400, 1000, 3000, 5000, 10000, 21098, 42195];

    private const MAX_SAMPLES = 30000;

    /**
     * Strava streams (key_by_type=true) to the compact form {t, d, hr, alt, cad, ll}; null when unusable. `ll` = [lat, lon] pairs
     * (null key present = fetched, no GPS). `pw` = power in watts, only there for a source that was asked for it.
     *
     * @param  array<mixed, mixed>  $raw
     * @return array{t: list<int>, d: list<float>, hr: list<int|null>|null, alt: list<float|null>|null, cad: list<int|null>|null, ll: list<array{float, float}>|null, pw?: list<int|null>|null}|null
     */
    public static function compact(array $raw): ?array
    {
        $t = self::pick($raw, 'time');
        $d = self::pick($raw, 'distance');
        if ($t === null || $d === null || count($t) !== count($d) || count($t) < 2) {
            return null;
        }
        $n = min(count($t), self::MAX_SAMPLES);
        $same = static fn (?array $arr): ?array => $arr !== null && count($arr) === count($t) ? array_slice($arr, 0, $n) : null;
        $hr = $same(self::pick($raw, 'heartrate'));
        $alt = $same(self::pick($raw, 'altitude'));
        $cad = $same(self::pick($raw, 'cadence'));
        $ll = $same(self::pick($raw, 'latlng'));
        $pw = $same(self::pick($raw, 'power'));

        return [
            't' => array_map(static fn (mixed $x): int => (int) round(self::num($x)), array_slice($t, 0, $n)),
            'd' => array_map(static fn (mixed $x): float => round(self::num($x), 1), array_slice($d, 0, $n)),
            'hr' => $hr === null ? null : array_values(array_map(static fn (mixed $x): ?int => is_numeric($x) && $x > 0 ? (int) round((float) $x) : null, $hr)),
            'alt' => $alt === null ? null : array_values(array_map(static fn (mixed $x): ?float => is_numeric($x) ? round((float) $x, 1) : null, $alt)),
            'cad' => $cad === null ? null : array_values(array_map(static fn (mixed $x): ?int => is_numeric($x) ? (int) round((float) $x) : null, $cad)),
            'll' => $ll === null ? null : self::latLng($ll),
        ] + (array_key_exists('power', $raw) ? ['pw' => $pw === null ? null : array_values(array_map(static fn (mixed $x): ?int => is_numeric($x) ? (int) round((float) $x) : null, $pw))] : []);
    }

    /**
     * Valid [lat, lon] pairs rounded to 5 decimals (about 1 m); null when fewer than 2 valid points remain.
     * Invalid samples repeat the previous point so the array stays aligned with the time axis.
     *
     * @param  array<mixed>  $points
     * @return list<array{float, float}>|null
     */
    private static function latLng(array $points): ?array
    {
        $out = [];
        $leading = 0;
        $last = null;
        foreach ($points as $p) {
            if (is_array($p) && is_numeric($p[0] ?? null) && is_numeric($p[1] ?? null) && abs((float) $p[0]) <= 90 && abs((float) $p[1]) <= 180) {
                $last = [round((float) $p[0], 5), round((float) $p[1], 5)];
            }
            if ($last === null) {
                $leading++;
            } else {
                $out[] = $last;
            }
        }

        return count($out) < 2 ? null : [...array_fill(0, $leading, $out[0]), ...$out];
    }

    /**
     * Fastest time in seconds per distance (sliding window, interpolated on the exact distance).
     * A pace faster than 2:00 per km counts as a GPS jump and is skipped.
     *
     * @param  array{t: list<int>, d: list<float>}  $s
     * @return array<int, int>
     */
    public static function bestEfforts(array $s): array
    {
        $t = $s['t'];
        $d = $s['d'];
        $count = count($d);
        $out = [];
        if ($count < 2) {
            return $out;
        }
        $total = $d[$count - 1] - $d[0];
        foreach (self::EFFORT_DISTANCES as $target) {
            if ($total < $target) {
                continue;
            }
            $best = INF;
            $j = 0;
            for ($i = 0; $i < $count; $i++) {
                if ($j <= $i) {
                    $j = $i + 1;
                }
                while ($j < $count && $target > $d[$j] - $d[$i]) {
                    $j++;
                }
                if ($j >= $count) {
                    break;
                }
                $span = $d[$j] - $d[$j - 1];
                $tj = $span > 0 ? $t[$j - 1] + ($t[$j] - $t[$j - 1]) * ($d[$i] + $target - $d[$j - 1]) / $span : $t[$j];
                $dur = $tj - $t[$i];
                if ($dur > 0 && $dur < $best) {
                    $best = $dur;
                }
            }
            if ($best < INF && ($best / $target) * 1000 >= 120) {
                $out[$target] = (int) round($best);
            }
        }

        return $out;
    }

    /**
     * Strava laps to [{start, end, distance, name}] in seconds since the start.
     *
     * @param  list<mixed>  $laps
     * @param  array{t: list<int>}|null  $streams
     * @return list<array{start: int, end: int, distance: int, name: string|null}>|null
     */
    public static function laps(array $laps, ?array $streams): ?array
    {
        if ($laps === []) {
            return null;
        }
        $cursor = 0;
        $out = [];
        foreach (array_slice($laps, 0, 300) as $lap) {
            if (! is_array($lap)) {
                continue;
            }
            $startIndex = $lap['start_index'] ?? null;
            $endIndex = $lap['end_index'] ?? null;
            if ($streams !== null && is_numeric($startIndex) && is_numeric($endIndex) && isset($streams['t'][(int) $startIndex])) {
                $start = $streams['t'][(int) $startIndex];
                $end = $streams['t'][min((int) $endIndex, count($streams['t']) - 1)];
            } else {
                $start = $cursor;
                $end = $cursor + (int) self::num($lap['elapsed_time'] ?? 0);
            }
            $cursor = $end;
            $name = $lap['name'] ?? null;
            $out[] = [
                'start' => (int) round($start),
                'end' => (int) round($end),
                'distance' => (int) round(self::num($lap['distance'] ?? 0)),
                'name' => is_string($name) && $name !== '' ? mb_substr($name, 0, 40) : null,
            ];
        }

        return $out;
    }

    /**
     * @param  array<mixed, mixed>  $raw
     * @return list<mixed>|null
     */
    private static function pick(array $raw, string $key): ?array
    {
        $value = $raw[$key] ?? null;
        if (is_array($value) && isset($value['data']) && is_array($value['data'])) {
            return array_values($value['data']);
        }

        return is_array($value) && array_is_list($value) ? $value : null;
    }

    private static function num(mixed $value): float
    {
        return is_numeric($value) ? (float) $value : 0.0;
    }
}
