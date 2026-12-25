<?php

namespace App\Domains\Strava;

use App\Domains\Activities\RunSports;
use App\Support\Workout\WorkoutText;
use Carbon\CarbonImmutable;

/**
 * Which new Strava runs become a run of a training in the history, ported 1-to-1 from planAutoLinks (autoLink.js)
 * with suggestLink and matchActivities (stats.js). Only runs of the last 3 days without a match; the fixed id
 * `auto-<activity>` means the tombstone after unlinking blocks a new link. Pure: no I/O.
 */
final class AutoLinker
{
    /** @var array{programs: array<string, list<string>>, presets: array<string, array{name: string, duration: int}>}|null */
    private static ?array $presets = null;

    private const RECENT_MS = 3 * 86_400_000;

    private const MATCH_MS = 20 * 60 * 1000;

    /**
     * @param  array<string, mixed>  $snapshot  trainings, history, activities, profile (sync shape)
     * @param  array<string, true>  $existingIds  every history id, tombstones included
     * @return list<array<string, mixed>>
     */
    public static function plan(array $snapshot, int $now, string $timeZone, array $existingIds = []): array
    {
        $history = array_values(array_filter(self::records($snapshot['history'] ?? null), static fn (array $h): bool => ($h['deleted'] ?? false) !== true));
        $trainings = self::records($snapshot['trainings'] ?? null);
        $activities = array_values(array_filter(self::records($snapshot['activities'] ?? null), static function (array $a) use ($now): bool {
            $started = $a['startedAt'] ?? null;

            return ($a['deleted'] ?? false) !== true && RunSports::isRun($a) && ($a['source'] ?? null) !== 'health' && is_int($started) && $now - $started <= self::RECENT_MS && $started <= $now;
        }));
        $activeProgram = null;
        foreach (self::records($snapshot['profile'] ?? null) as $profile) {
            if (($profile['id'] ?? null) === 'athlete' && ($profile['deleted'] ?? false) !== true) {
                $activeProgram = is_string($profile['activeProgram'] ?? null) ? $profile['activeProgram'] : null;
                break;
            }
        }

        $matched = [];
        // Only runs are linked here, so a ride or swim around the same time is not the same training.
        $runs = array_values(array_filter($history, static fn (array $h): bool => RunSports::isRun($h) || ($h['activityId'] ?? null) !== null));
        foreach (self::match($runs, $activities) as $activity) {
            $matched[self::s($activity['id'] ?? null)] = true;
        }
        usort($activities, static fn (array $a, array $b): int => $a['startedAt'] <=> $b['startedAt']);

        $out = [];
        foreach ($activities as $activity) {
            $activityId = self::s($activity['id'] ?? null);
            $id = substr('auto-'.$activityId, 0, 64);
            if (isset($matched[$activityId]) || isset($existingIds[$id])) {
                continue;
            }
            $day = self::dayOf(self::i($activity['startedAt'] ?? null), $timeZone);
            $pick = self::suggest($day, $trainings, [...$history, ...$out], $activeProgram, $timeZone);
            if ($pick === null) {
                continue;
            }
            $resolved = self::resolve($pick, $trainings);
            if ($resolved === null) {
                continue;
            }
            $moving = $activity['movingTime'] ?? null;
            $elapsed = $activity['elapsedTime'] ?? null;
            $seconds = is_numeric($moving) && (float) $moving != 0 ? (float) $moving : (is_numeric($elapsed) ? (float) $elapsed : 0.0);
            $distance = $activity['distance'] ?? null;
            $heartRate = $activity['avgHr'] ?? null;
            $out[] = [
                'id' => $id,
                'trainingId' => $resolved['trainingId'],
                'name' => $resolved['name'],
                'startedAt' => self::i($activity['startedAt'] ?? null),
                'elapsed' => min(24 * 3600, (int) round($seconds)),
                'planned' => $resolved['duration'],
                'completed' => true,
                'distance' => is_numeric($distance) && (float) $distance >= 100 ? (int) round((float) $distance) : null,
                'avgHr' => is_numeric($heartRate) && (float) $heartRate >= 60 && (float) $heartRate <= 230 ? (int) round((float) $heartRate) : null,
                'activityId' => $activityId,
            ];
        }

        return $out;
    }

    /**
     * Pairs runs of the app with Strava activities: first the fixed links (`activityId`), then the same run when
     * the start is within 20 minutes. Returns history id => activity.
     *
     * @param  list<array<string, mixed>>  $history  live records
     * @param  list<array<string, mixed>>  $activities  live activities
     * @return array<string, array<string, mixed>>
     */
    public static function match(array $history, array $activities): array
    {
        usort($activities, static fn (array $a, array $b): int => ($a['startedAt'] ?? 0) <=> ($b['startedAt'] ?? 0));
        $byId = [];
        foreach ($activities as $a) {
            if (is_string($a['id'] ?? null)) {
                $byId[$a['id']] = $a;
            }
        }
        $used = [];
        $out = [];
        foreach ($history as $h) {
            $link = $h['activityId'] ?? null;
            if (is_string($link) && $link !== '' && isset($byId[$link]) && ! isset($used[$link]) && is_string($h['id'] ?? null)) {
                $used[$link] = true;
                $out[$h['id']] = $byId[$link];
            }
        }
        $sorted = $history;
        usort($sorted, static fn (array $a, array $b): int => ($a['startedAt'] ?? 0) <=> ($b['startedAt'] ?? 0));
        foreach ($sorted as $h) {
            if (! is_string($h['id'] ?? null) || isset($out[$h['id']]) || ! is_numeric($h['startedAt'] ?? null)) {
                continue;
            }
            $best = null;
            foreach ($activities as $a) {
                if (isset($used[self::s($a['id'] ?? null)]) || ! is_numeric($a['startedAt'] ?? null)) {
                    continue;
                }
                $diff = abs(self::i($a['startedAt']) - self::i($h['startedAt']));
                if ($diff <= self::MATCH_MS && ($best === null || $diff < abs(self::i($best['startedAt']) - self::i($h['startedAt'])))) {
                    $best = $a;
                }
            }
            if ($best !== null) {
                $used[self::s($best['id'] ?? null)] = true;
                $out[$h['id']] = $best;
            }
        }

        return $out;
    }

    /**
     * Which training belongs to a loose run on $day: first a planned copy of the followed schedule, then the next
     * not yet done training of that schedule, then a training planned that day and not done.
     *
     * @param  list<array<string, mixed>>  $trainings
     * @param  list<array<string, mixed>>  $history
     * @return array{presetId?: string, trainingId?: string}|null
     */
    private static function suggest(string $day, array $trainings, array $history, ?string $activeProgram, string $timeZone): ?array
    {
        $live = array_values(array_filter($history, static fn (array $h): bool => ($h['deleted'] ?? false) !== true));
        $done = [];
        $doneThatDay = [];
        foreach ($live as $h) {
            $trainingId = $h['trainingId'] ?? null;
            if (! is_string($trainingId) || $trainingId === '') {
                continue;
            }
            if (($h['completed'] ?? false) === true) {
                $done[$trainingId] = true;
            }
            if (is_numeric($h['startedAt'] ?? null) && self::dayOf(self::i($h['startedAt']), $timeZone) === $day) {
                $doneThatDay[$trainingId] = true;
            }
        }
        $plannedThatDay = array_values(array_filter($trainings, static fn (array $t): bool => ($t['deleted'] ?? false) !== true && RunSports::isRun($t) && is_array($t['plannedDates'] ?? null) && in_array($day, $t['plannedDates'], true)));
        $program = $activeProgram !== null ? (self::presets()['programs'][$activeProgram] ?? null) : null;
        if ($program !== null) {
            foreach ($plannedThatDay as $t) {
                $from = $t['fromPreset'] ?? null;
                if (is_string($from) && $from !== '' && in_array($from, $program, true) && ! isset($done["preset-{$from}"])) {
                    return ['presetId' => $from];
                }
            }
            foreach ($program as $presetId) {
                if (! isset($done["preset-{$presetId}"])) {
                    return ['presetId' => $presetId];
                }
            }
        }
        foreach ($plannedThatDay as $t) {
            $id = $t['id'] ?? null;
            $from = $t['fromPreset'] ?? null;
            if (is_string($id) && ! isset($doneThatDay[$id]) && ! (is_string($from) && $from !== '' && isset($doneThatDay["preset-{$from}"]))) {
                return ['trainingId' => $id];
            }
        }

        return null;
    }

    /**
     * @param  array{presetId?: string, trainingId?: string}  $pick
     * @param  list<array<string, mixed>>  $trainings
     * @return array{trainingId: string, name: string, duration: int}|null
     */
    private static function resolve(array $pick, array $trainings): ?array
    {
        if (isset($pick['presetId'])) {
            $preset = self::presets()['presets'][$pick['presetId']] ?? null;

            return $preset === null ? null : ['trainingId' => 'preset-'.$pick['presetId'], 'name' => $preset['name'], 'duration' => $preset['duration']];
        }
        foreach ($trainings as $t) {
            if (($t['id'] ?? null) === ($pick['trainingId'] ?? null) && ($t['deleted'] ?? false) !== true) {
                $from = $t['fromPreset'] ?? null;
                $items = is_array($t['items'] ?? null) ? array_values($t['items']) : [];

                return [
                    'trainingId' => is_string($from) && $from !== '' ? "preset-{$from}" : self::s($t['id'] ?? null),
                    'name' => is_string($t['name'] ?? null) ? $t['name'] : '',
                    'duration' => WorkoutText::totalDuration($items),
                ];
            }
        }

        return null;
    }

    /**
     * Program order and name/duration of the example trainings, generated from the previous app (presets.json).
     *
     * @return array{programs: array<string, list<string>>, presets: array<string, array{name: string, duration: int}>}
     */
    private static function presets(): array
    {
        if (self::$presets === null) {
            /** @var array{programs: array<string, list<string>>, presets: array<string, array{name: string, duration: int}>} $decoded */
            $decoded = json_decode((string) file_get_contents(__DIR__.'/presets.json'), true, 16, JSON_THROW_ON_ERROR);
            self::$presets = $decoded;
        }

        return self::$presets;
    }

    private static function dayOf(int $ms, string $timeZone): string
    {
        return CarbonImmutable::createFromTimestampMs($ms, $timeZone)->format('Y-m-d');
    }

    /**
     * @return list<array<string, mixed>>
     */
    private static function records(mixed $value): array
    {
        $out = [];
        foreach (is_array($value) ? $value : [] as $item) {
            if (is_array($item)) {
                /** @var array<string, mixed> $item */
                $out[] = $item;
            }
        }

        return $out;
    }

    private static function s(mixed $value): string
    {
        return is_scalar($value) ? (string) $value : '';
    }

    private static function i(mixed $value): int
    {
        return is_numeric($value) ? (int) $value : 0;
    }
}
