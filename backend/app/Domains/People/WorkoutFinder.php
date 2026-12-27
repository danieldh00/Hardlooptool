<?php

namespace App\Domains\People;

use App\Support\Sport;

/**
 * Finds the workouts in the heart rates of an Apple Watch. During a workout the watch measures every few seconds, outside it only
 * once in several minutes, so a workout is a long dense series. Pure functions, no I/O.
 *
 * @phpstan-import-type Sample from WatchSamples
 *
 * @phpstan-type Found array{start: int, end: int, sport: string, distance: int|null, avgHr: int, maxHr: int, streams: array{t: list<int>, d: list<float>, hr: list<int|null>, alt?: list<float|null>, ll?: list<array{float, float}>}}
 */
final class WorkoutFinder
{
    /** Apps that write the workouts of the owner of the iPhone into the same Apple Health. */
    private const FOREIGN_SOURCES = ['garmin', 'connect', 'strava'];

    /** A longer silence ends the workout. The watch can miss some beats, but outside a workout it is silent for longer. */
    private const MAX_GAP = 120;

    private const MIN_SECONDS = 600;

    /** At least one heart rate per this many seconds, on average. */
    private const DENSITY = 20;

    /** The watch keeps measuring the recovery for a few minutes after a workout. */
    private const RECOVERY = 240;

    /** Slower than this over the whole workout (metres per second) is a walk; walking intervals in between are fine. */
    private const RUN_SPEED = 1.75;

    /**
     * @param  list<Sample>  $heart
     * @param  list<Sample>  $distance  in kilometres
     * @return list<Found>
     */
    public static function find(array $heart, array $distance): array
    {
        $found = [];
        foreach (self::bySource($heart) as $source => $samples) {
            // Distance only from the same watch: the iPhone in someone else's pocket counts their steps.
            $moved = self::bySource($distance)[$source] ?? [];
            foreach (self::series($samples) as $series) {
                $workout = self::workout($series, $moved);
                if ($workout !== null) {
                    $found[] = $workout;
                }
            }
        }

        return $found;
    }

    /**
     * @param  list<Sample>  $samples
     * @return array<string, list<Sample>>
     */
    private static function bySource(array $samples): array
    {
        $out = [];
        foreach ($samples as $sample) {
            $name = mb_strtolower($sample['source']);
            foreach (self::FOREIGN_SOURCES as $word) {
                if (str_contains($name, $word)) {
                    continue 2;
                }
            }
            $out[$name][] = $sample;
        }

        return $out;
    }

    /**
     * Splits the heart rates where the watch was silent.
     *
     * @param  list<Sample>  $samples
     * @return list<array<int, int>> beats per minute by epoch second
     */
    private static function series(array $samples): array
    {
        $out = [];
        $current = [];
        $last = null;
        foreach ($samples as $sample) {
            if ($sample['value'] < 30 || $sample['value'] > 240) {
                continue;
            }
            if ($last !== null && $sample['at'] - $last > self::MAX_GAP) {
                $out[] = $current;
                $current = [];
            }
            $current[$sample['at']] = (int) round($sample['value']);
            $last = $sample['at'];
        }
        $out[] = $current;

        return $out;
    }

    /**
     * @param  array<int, int>  $heart
     * @param  list<Sample>  $moved
     * @return Found|null
     */
    private static function workout(array $heart, array $moved): ?array
    {
        if ($heart === []) {
            return null;
        }
        $start = array_key_first($heart);
        $end = array_key_last($heart);
        $moved = array_values(array_filter($moved, static fn (array $s): bool => $s['at'] >= $start && $s['at'] <= $end));
        $end = self::withoutRecovery($end, $moved);
        $heart = array_filter($heart, static fn (int $at): bool => $at <= $end, ARRAY_FILTER_USE_KEY);
        $end = array_key_last($heart) ?? $start;
        $seconds = $end - $start;
        if ($heart === [] || $seconds < self::MIN_SECONDS || $seconds / count($heart) > self::DENSITY) {
            return null;
        }

        $times = [];
        $covered = [];
        $meters = 0.0;
        $next = 0;
        foreach (array_keys($heart) as $at) {
            while ($next < count($moved) && $moved[$next]['at'] <= $at) {
                $meters += $moved[$next]['value'] * 1000;
                $next++;
            }
            $times[] = $at - $start;
            $covered[] = round($meters, 1);
        }

        return [
            'start' => $start,
            'end' => $end,
            'sport' => (match (true) {
                $meters < 200 => Sport::Other,
                $meters / $seconds < self::RUN_SPEED => Sport::Walk,
                default => Sport::Run,
            })->value,
            'distance' => $meters < 200 ? null : (int) round($meters),
            'avgHr' => (int) round(array_sum($heart) / count($heart)),
            'maxHr' => max($heart),
            'streams' => ['t' => $times, 'd' => $covered, 'hr' => array_values($heart)],
        ];
    }

    /**
     * The end of the workout itself. The distances also come every few seconds until the workout stops, so the last of those is the
     * end, when it lies within the recovery measurement.
     *
     * @param  list<Sample>  $moved
     */
    private static function withoutRecovery(int $end, array $moved): int
    {
        for ($i = count($moved) - 1; $i > 0; $i--) {
            if ($end - $moved[$i]['at'] > self::RECOVERY) {
                break;
            }
            if ($moved[$i]['at'] - $moved[$i - 1]['at'] <= self::DENSITY) {
                return $moved[$i]['at'];
            }
        }

        return $end;
    }
}
