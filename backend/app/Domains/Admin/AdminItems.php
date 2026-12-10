<?php

namespace App\Domains\Admin;

use App\Domains\Trainings\TrainingCleaner;

/**
 * Maps a stored record to the item the admin API publishes: an envelope (id, version, updatedAt, changedAt) plus the
 * fields of the contract. A deleted record becomes a tombstone.
 */
final class AdminItems
{
    private const HISTORY_KEYS = ['trainingId', 'rpe', 'note', 'painArea', 'painLevel', 'distance', 'avgHr', 'activityId'];

    private const PROFILE_KEYS = ['raceDistance', 'raceTime', 'raceDate', 'maxHr', 'restHr', 'goalName', 'goalDistance', 'goalDate', 'goalTime', 'daysPerWeek', 'activeProgram'];

    private const ACTIVITY_KEYS = ['name', 'sport', 'startedAt', 'distance', 'movingTime', 'elapsedTime', 'elevation', 'avgHr', 'maxHr', 'gearId', 'bestEfforts'];

    /**
     * @param  array<string, mixed>  $record  a stored record in the client's JSON shape
     * @return array<string, mixed>
     */
    public static function toApi(string $collection, array $record): array
    {
        $updatedAt = self::int($record['updatedAt'] ?? null);
        $envelope = ['id' => $record['id'] ?? null, 'version' => $updatedAt, 'updatedAt' => $updatedAt, 'changedAt' => self::int($record['changedAt'] ?? null) ?: $updatedAt];
        if (($record['deleted'] ?? false) === true) {
            return $envelope + ['deleted' => true];
        }

        return $envelope + match ($collection) {
            'trainings' => self::training($record),
            'history' => self::history($record),
            'profile' => self::profile($record),
            'activities' => self::activity($record),
            default => throw new \InvalidArgumentException("No item mapping for {$collection}"),
        };
    }

    /**
     * @param  array<string, mixed>  $r
     * @return array<string, mixed>
     */
    private static function training(array $r): array
    {
        /** @var list<array<string, mixed>> $items */
        $items = is_array($r['items'] ?? null) ? array_values($r['items']) : [];
        $notes = $r['notes'] ?? '';

        return [
            'name' => $r['name'] ?? null,
            'notes' => is_string($notes) ? $notes : '',
            'items' => $items,
            'totalDuration' => TrainingCleaner::totalDuration($items),
        ];
    }

    /**
     * @param  array<string, mixed>  $r
     * @return array<string, mixed>
     */
    private static function history(array $r): array
    {
        return [
            'name' => $r['name'] ?? null,
            'startedAt' => $r['startedAt'] ?? null,
            'elapsed' => $r['elapsed'] ?? null,
            'planned' => $r['planned'] ?? null,
            'completed' => $r['completed'] ?? null,
        ] + self::pick($r, self::HISTORY_KEYS);
    }

    /**
     * @param  array<string, mixed>  $r
     * @return array<string, mixed>
     */
    private static function profile(array $r): array
    {
        $distance = $r['raceDistance'] ?? null;
        $time = $r['raceTime'] ?? null;

        return self::pick($r, self::PROFILE_KEYS) + [
            'vdot' => is_int($distance) && is_int($time) && $distance > 0 && $time > 0 ? self::vdot($distance, $time) : null,
        ];
    }

    /**
     * @param  array<string, mixed>  $r
     * @return array<string, mixed>
     */
    private static function activity(array $r): array
    {
        $source = $r['source'] ?? null;

        return self::pick($r, self::ACTIVITY_KEYS) + ['source' => is_string($source) && $source !== '' ? $source : 'strava'];
    }

    /**
     * VDOT from a race (Daniels/Gilbert), the same formula as the previous app.
     */
    public static function vdot(int $meters, int $seconds): ?float
    {
        $minutes = $seconds / 60;
        $speed = $meters / $minutes;
        $vo2 = -4.6 + 0.182258 * $speed + 0.000104 * $speed * $speed;
        $fraction = 0.8 + 0.1894393 * exp(-0.012778 * $minutes) + 0.2989558 * exp(-0.1932605 * $minutes);
        $vdot = $vo2 / $fraction;

        return is_finite($vdot) && $vdot > 10 && $vdot < 90 ? floor($vdot * 10 + 0.5) / 10 : null;
    }

    /**
     * @param  array<string, mixed>  $record
     * @param  list<string>  $keys
     * @return array<string, mixed>
     */
    private static function pick(array $record, array $keys): array
    {
        $out = [];
        foreach ($keys as $key) {
            $out[$key] = $record[$key] ?? null;
        }

        return $out;
    }

    private static function int(mixed $value): int
    {
        return is_numeric($value) ? (int) $value : 0;
    }
}
