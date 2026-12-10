<?php

namespace App\Domains\Calendar;

/**
 * Duration and outline of a training as text, ported 1-to-1 from totalDuration, formatDuration, formatDistance
 * and outline in hardlopen/frontend/js/workout.js. The items are already validated by TrainingCleaner.
 */
final class WorkoutText
{
    /**
     * @param  list<mixed>  $items
     */
    public static function totalDuration(array $items): int
    {
        $total = 0;
        foreach ($items as $item) {
            if (! is_array($item)) {
                continue;
            }
            if (($item['type'] ?? null) === 'repeat') {
                $steps = is_array($item['steps'] ?? null) ? $item['steps'] : [];
                $sum = 0;
                foreach ($steps as $step) {
                    $sum += is_array($step) ? self::int($step['duration'] ?? 0) : 0;
                }
                $total += self::int($item['times'] ?? 0) * $sum;
            } else {
                $total += self::int($item['duration'] ?? 0);
            }
        }

        return $total;
    }

    /** 75 becomes "1:15", 3725 becomes "1:02:05". */
    public static function duration(int|float $seconds): string
    {
        $s = max(0, (int) round($seconds));
        $h = intdiv($s, 3600);
        $m = intdiv($s % 3600, 60);
        $rest = $s % 60;

        return $h > 0 ? sprintf('%d:%02d:%02d', $h, $m, $rest) : sprintf('%d:%02d', $m, $rest);
    }

    /** "400 m", "1,2 km". */
    public static function distance(int $meters): string
    {
        if ($meters < 1000) {
            return $meters.' m';
        }

        return str_replace('.', ',', (string) (round($meters / 10) / 100)).' km';
    }

    /**
     * Short outline: "10:00 · 8 × (200 m + 1:00) · 5:00".
     *
     * @param  list<mixed>  $items
     */
    public static function outline(array $items): string
    {
        $parts = [];
        foreach ($items as $item) {
            if (! is_array($item)) {
                continue;
            }
            if (($item['type'] ?? null) === 'repeat') {
                $steps = is_array($item['steps'] ?? null) ? $item['steps'] : [];
                $goals = array_map(static fn (mixed $step): string => is_array($step) ? self::goal($step) : '', $steps);
                $parts[] = self::int($item['times'] ?? 0).' × ('.implode(' + ', $goals).')';
            } else {
                $parts[] = self::goal($item);
            }
        }

        return implode(' · ', $parts);
    }

    /**
     * @param  array<mixed, mixed>  $step
     */
    private static function goal(array $step): string
    {
        $distance = self::int($step['distance'] ?? 0);

        return $distance > 0 ? self::distance($distance) : self::duration(self::int($step['duration'] ?? 0));
    }

    private static function int(mixed $value): int
    {
        return is_numeric($value) ? (int) $value : 0;
    }
}
