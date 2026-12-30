<?php

namespace App\Domains\Strava;

use App\Domains\Activities\RunSports;
use App\Support\Workout\WorkoutText;
use Carbon\CarbonImmutable;

/**
 * Which new Strava runs become a run of a training in the history, ported 1-to-1 from planAutoLinks (autoLink.js)
 * with suggestLink and matchActivities (stats.js). Only runs of the last 3 days without a match; the fixed id
 * `auto-<activity>` means the tombstone after unlinking blocks a new link. Different from the original: a false start
 * is not linked, a second run on a day does not take the next training of the schedule, a run next to the second
 * runner of a duo training is that same training, and what was planned that day goes before the next of the schedule.
 * Pure: no I/O.
 */
final class AutoLinker
{
    /** @var array{programs: array<string, list<string>>, presets: array<string, array{name: string, duration: int}>}|null */
    private static ?array $presets = null;

    private const RECENT_MS = 3 * 86_400_000;

    private const MATCH_MS = 20 * 60 * 1000;

    /** Anything shorter is a false start or a stroll, not a training of the schedule. */
    private const MIN_SECONDS = 600;

    private const MIN_METERS = 1000;

    private const PREFIX = 'auto-';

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
            $id = substr(self::PREFIX.$activityId, 0, 64);
            if (isset($matched[$activityId]) || isset($existingIds[$id])) {
                continue;
            }
            $moving = $activity['movingTime'] ?? null;
            $elapsed = $activity['elapsedTime'] ?? null;
            $seconds = is_numeric($moving) && (float) $moving != 0 ? (float) $moving : (is_numeric($elapsed) ? (float) $elapsed : 0.0);
            $distance = $activity['distance'] ?? null;
            // No distance (a treadmill) says nothing, so then only the time counts.
            if ($seconds < self::MIN_SECONDS || (is_numeric($distance) && (float) $distance > 0 && (float) $distance < self::MIN_METERS)) {
                continue;
            }
            $resolved = self::companion(self::i($activity['startedAt'] ?? null), $history);
            if ($resolved === null) {
                $day = self::dayOf(self::i($activity['startedAt'] ?? null), $timeZone);
                $pick = self::suggest($day, $trainings, [...$history, ...$out], $activeProgram, $timeZone);
                $resolved = $pick === null ? null : self::resolve($pick, $trainings);
            }
            if ($resolved === null) {
                continue;
            }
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
     * The phone can deliver its own run after the watch did. Then the automatic record is that run once more: it goes,
     * and what was filled in on it moves to the own run. A try-out of a minute does not replace the real run. Returns
     * only the changed records. They are just one step newer, so an edit that is still offline on a phone wins.
     *
     * @param  list<array<string, mixed>>  $history  live records
     * @return list<array<string, mixed>>
     */
    public static function replaced(array $history): array
    {
        $isAuto = static fn (array $h): bool => str_starts_with(self::s($h['id'] ?? null), self::PREFIX);
        $own = [];
        foreach ($history as $h) {
            if (! $isAuto($h) && RunSports::isRun($h) && ($h['activityId'] ?? null) === null && is_numeric($h['startedAt'] ?? null)) {
                $own[self::s($h['id'] ?? null)] = $h;
            }
        }
        $out = [];
        foreach ($history as $auto) {
            if (! $isAuto($auto) || ! is_numeric($auto['startedAt'] ?? null)) {
                continue;
            }
            $elapsed = self::i($auto['elapsed'] ?? null);
            $id = self::nearest(self::i($auto['startedAt']), array_filter($own, static fn (array $h): bool => self::i($h['elapsed'] ?? null) * 2 >= $elapsed));
            if ($id === null) {
                continue;
            }
            $run = $own[$id];
            unset($own[$id]);
            $carried = [];
            foreach (['trainingId', 'rpe', 'note', 'painArea', 'distance', 'avgHr'] as $field) {
                if (($run[$field] ?? null) === null && ($auto[$field] ?? null) !== null) {
                    $carried[$field] = $auto[$field];
                }
            }
            if (isset($carried['painArea'])) {
                $carried['painLevel'] = $auto['painLevel'] ?? null;
            }
            if ($carried !== []) {
                $out[] = [...$run, ...$carried, 'updatedAt' => self::i($run['updatedAt'] ?? null) + 1];
            }
            $out[] = ['id' => $auto['id'], 'updatedAt' => self::i($auto['updatedAt'] ?? null) + 1, 'deleted' => true];
        }

        return $out;
    }

    /**
     * An automatic record points at a training that was not planned that day, while one that was planned is still open:
     * the run was the planned one. Only the server writes these records (linking by hand makes another one), so this
     * never undoes a choice of the user. A training that was planned or changed after the start is left out: that can
     * be a second one for the evening. Returns only the changed records, one step newer like in replaced().
     *
     * @param  array<string, mixed>  $snapshot  trainings and history (sync shape)
     * @return list<array<string, mixed>>
     */
    public static function corrected(array $snapshot, int $now, string $timeZone): array
    {
        $trainings = self::records($snapshot['trainings'] ?? null);
        $history = [];
        foreach (self::records($snapshot['history'] ?? null) as $h) {
            if (($h['deleted'] ?? false) !== true) {
                $history[self::s($h['id'] ?? null)] = $h;
            }
        }
        $out = [];
        foreach ($history as $id => $record) {
            $start = self::i($record['startedAt'] ?? null);
            if (! str_starts_with((string) $id, self::PREFIX) || ! RunSports::isRun($record) || $now - $start > self::RECENT_MS || self::companion($start, $history) !== null) {
                continue;
            }
            $day = self::dayOf($start, $timeZone);
            $planned = array_values(array_filter($trainings, static fn (array $t): bool => self::isPlannedRun($t, $day)));
            foreach ($planned as $t) {
                if (in_array($record['trainingId'] ?? null, self::trainingIds($t), true)) {
                    continue 2;
                }
            }
            $before = array_values(array_filter($planned, static fn (array $t): bool => self::i($t['updatedAt'] ?? null) < $start));
            $others = array_values(array_filter($history, static fn (array $h): bool => ($h['id'] ?? null) !== ($record['id'] ?? null)));
            $pick = $before === [] ? null : self::suggest($day, $before, $others, null, $timeZone);
            $training = $pick === null ? null : self::resolve($pick, $before);
            if ($training === null) {
                continue;
            }
            $history[$id] = [...$record, 'trainingId' => $training['trainingId'], 'name' => $training['name'], 'planned' => $training['duration'], 'updatedAt' => self::i($record['updatedAt'] ?? null) + 1];
            $out[] = $history[$id];
        }

        return $out;
    }

    /**
     * @param  array<string, mixed>  $training
     */
    private static function isPlannedRun(array $training, string $day): bool
    {
        return ($training['deleted'] ?? false) !== true && RunSports::isRun($training) && is_array($training['plannedDates'] ?? null) && in_array($day, $training['plannedDates'], true);
    }

    /**
     * The ids under which a training is stored in the history: a copy of an example counts as the example.
     *
     * @param  array<string, mixed>  $training
     * @return list<string>
     */
    private static function trainingIds(array $training): array
    {
        $from = self::s($training['fromPreset'] ?? null);

        return [self::s($training['id'] ?? null), ...($from === '' ? [] : ['preset-'.$from])];
    }

    /**
     * The training of the second runner when both ran together and only that phone recorded it.
     *
     * @param  array<array<string, mixed>>  $history  live records
     * @return array{trainingId: string, name: string, duration: int}|null
     */
    private static function companion(int $startedAt, array $history): ?array
    {
        $partners = [];
        foreach ($history as $h) {
            if (($h['duo'] ?? null) === 'steady' && self::s($h['trainingId'] ?? null) !== '' && is_numeric($h['startedAt'] ?? null)) {
                $partners[self::s($h['id'] ?? null)] = $h;
            }
        }
        $id = self::nearest($startedAt, $partners);

        return $id === null ? null : ['trainingId' => self::s($partners[$id]['trainingId'] ?? null), 'name' => self::s($partners[$id]['name'] ?? null), 'duration' => self::i($partners[$id]['planned'] ?? null)];
    }

    /**
     * Id of the record that started closest to this moment, within the 20 minutes that make it the same run.
     *
     * @param  array<string, array<string, mixed>>  $records  by id
     */
    private static function nearest(int $startedAt, array $records): ?string
    {
        $best = null;
        $gap = self::MATCH_MS;
        foreach ($records as $id => $record) {
            $diff = abs(self::i($record['startedAt'] ?? null) - $startedAt);
            if ($diff <= $gap) {
                $best = (string) $id;
                $gap = $diff;
            }
        }

        return $best;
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
     * Which training belongs to a loose run on $day: first a planned copy of the followed schedule, then another
     * training planned that day and not done, then the next not yet done training of the schedule (unless one of the
     * schedule or of the planning was done that day).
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
        $plannedThatDay = array_values(array_filter($trainings, static fn (array $t): bool => self::isPlannedRun($t, $day)));
        $program = $activeProgram !== null ? (self::presets()['programs'][$activeProgram] ?? []) : [];
        foreach ($plannedThatDay as $t) {
            $from = $t['fromPreset'] ?? null;
            if (is_string($from) && in_array($from, $program, true) && ! isset($done["preset-{$from}"])) {
                return ['presetId' => $from];
            }
        }
        foreach ($plannedThatDay as $t) {
            if (is_string($t['id'] ?? null) && array_intersect(self::trainingIds($t), array_keys($doneThatDay)) === []) {
                return ['trainingId' => $t['id']];
            }
        }
        if ($plannedThatDay !== []) {
            return null;
        }
        $doneFromProgram = array_filter($program, static fn (string $presetId): bool => isset($doneThatDay["preset-{$presetId}"], $done["preset-{$presetId}"]));
        foreach ($doneFromProgram === [] ? $program : [] as $presetId) {
            if (! isset($done["preset-{$presetId}"])) {
                return ['presetId' => $presetId];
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
