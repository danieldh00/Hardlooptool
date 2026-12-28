<?php

namespace App\Domains\Admin\Summary;

use App\Domains\Activities\SummaryRuns;
use App\Support\Sync\JsCompat;

/**
 * Flat key figures for sensors in Home Assistant or a dashboard tile (GET /api/admin/v1/summary): this week, load, last
 * run and prediction. Numbers only, no notes or pain reports. Ported 1-to-1 from the previous app (admin/summary.js).
 */
final class AdminSummary
{
    /**
     * @param  array{history: list<array<string, mixed>>, activities: list<array<string, mixed>>, trainings: list<array<string, mixed>>, profile: list<array<string, mixed>>}  $snapshot
     * @return array<string, mixed>
     */
    public static function build(array $snapshot, string $timeZone, int $now): array
    {
        $trainings = array_values(array_filter($snapshot['trainings'], static fn (array $t): bool => ! JsCompat::truthy($t['deleted'] ?? null)));
        $profile = [];
        foreach ($snapshot['profile'] as $record) {
            if (! JsCompat::truthy($record['deleted'] ?? null)) {
                $profile = $record;
                break;
            }
        }
        $runs = SummaryRuns::combined(
            array_values(array_filter($snapshot['history'], static fn (array $h): bool => ! JsCompat::truthy($h['deleted'] ?? null))),
            array_values(array_filter($snapshot['activities'], static fn (array $a): bool => ! JsCompat::truthy($a['deleted'] ?? null))),
        );
        $today = SummaryCalendar::dayOf($now, $timeZone);

        $week = self::week($runs, $trainings, $today, $timeZone);
        $load = self::load($runs, $today, $timeZone);
        $last = self::last($runs);
        $lastDistance = $last === null ? null : $last['distance'] ?? null;
        $pace = null;
        if ($last !== null && JsCompat::truthy($lastDistance)) {
            $activity = is_array($last['activity'] ?? null) ? $last['activity'] : [];
            $seconds = JsCompat::truthy($activity['movingTime'] ?? null) ? $activity['movingTime'] : ($last['elapsed'] ?? null);
            $meters = self::number($lastDistance);
            $time = self::number($seconds);
            $pace = $meters > 0 && $time > 0 ? ($time / $meters) * 1000 : null;
        }
        $next = self::nextTraining($trainings, $today);

        return [
            'generatedAt' => $now,
            'weekKm' => $week['km'] ?? 0,
            'weekRuns' => $week['runs'],
            'weekMinutes' => (int) floor($week['seconds'] / 60 + 0.5),
            'weekPlanned' => $week['planned'],
            'weekPlannedDone' => $week['plannedDone'],
            'streakWeeks' => self::streak($runs, $today, $timeZone),
            'acwr' => $load['ratio'],
            'loadStatus' => $load['status'],
            'lastRunAt' => $last['startedAt'] ?? null,
            'lastRunName' => $last['name'] ?? null,
            'lastRunKm' => $last !== null && JsCompat::truthy($lastDistance) ? floor(self::number($lastDistance) / 10 + 0.5) / 100 : null,
            'lastRunPace' => $pace === null ? null : (int) floor($pace + 0.5),
            'lastRunAvgHr' => $last !== null && JsCompat::truthy($last['avgHr'] ?? null) ? $last['avgHr'] : null,
            'predicted5k' => SummaryRuns::prediction($runs, $profile, $now),
            'nextTrainingDate' => $next['date'] ?? null,
            'nextTrainingName' => $next['name'] ?? null,
        ];
    }

    /**
     * The running week (Monday to Sunday) with planned and done trainings.
     *
     * @param  list<array<string, mixed>>  $runs
     * @param  list<array<string, mixed>>  $trainings
     * @return array{km: float|null, runs: int, seconds: float, planned: int, plannedDone: int}
     */
    private static function week(array $runs, array $trainings, string $today, string $timeZone): array
    {
        $start = SummaryCalendar::weekStart($today);
        $end = SummaryCalendar::addDays($start, 7);
        $inWeek = static fn (string $day): bool => $day >= $start && $day < $end;

        $done = [];
        $weekRuns = [];
        foreach ($runs as $run) {
            $day = SummaryCalendar::dayOf(self::number($run['startedAt'] ?? null), $timeZone);
            $done[self::key($run['trainingId'] ?? null, $day)] = true;
            if ($inWeek($day)) {
                $weekRuns[] = $run;
            }
        }
        $planned = 0;
        $plannedDone = 0;
        foreach ($trainings as $training) {
            $dates = is_array($training['plannedDates'] ?? null) ? $training['plannedDates'] : [];
            foreach ($dates as $day) {
                if (! is_string($day) || ! $inWeek($day)) {
                    continue;
                }
                $planned++;
                $preset = $training['fromPreset'] ?? null;
                if (isset($done[self::key($training['id'] ?? null, $day)]) || (JsCompat::truthy($preset) && isset($done[self::key('preset-'.self::text($preset), $day)]))) {
                    $plannedDone++;
                }
            }
        }
        $meters = 0.0;
        $seconds = 0.0;
        foreach ($weekRuns as $run) {
            $meters += self::number($run['distance'] ?? null);
            $seconds += self::number($run['elapsed'] ?? null);
        }

        return [
            'km' => $meters != 0.0 ? floor($meters / 100 + 0.5) / 10 : null,
            'runs' => count($weekRuns),
            'seconds' => $seconds,
            'planned' => $planned,
            'plannedDone' => $plannedDone,
        ];
    }

    /**
     * Load of the last 7 days against the weekly average of 28 days (acute : chronic, Gabbett); only with 3 weeks of history.
     *
     * @param  list<array<string, mixed>>  $runs
     * @return array{ratio: float|null, status: string|null}
     */
    private static function load(array $runs, string $today, string $timeZone): array
    {
        $from7 = SummaryCalendar::addDays($today, -6);
        $from28 = SummaryCalendar::addDays($today, -27);
        $acute = 0.0;
        $chronic = 0.0;
        $first = $today;
        foreach ($runs as $run) {
            $day = SummaryCalendar::dayOf(self::number($run['startedAt'] ?? null), $timeZone);
            $first = $day < $first ? $day : $first;
            if ($day > $today) {
                continue;
            }
            if ($day >= $from7) {
                $acute += SummaryRuns::load($run);
            }
            if ($day >= $from28) {
                $chronic += SummaryRuns::load($run);
            }
        }
        $chronic /= 4;
        $enough = $first <= SummaryCalendar::addDays($today, -21);
        $ratio = $enough && $chronic > 0 ? floor($acute / $chronic * 100 + 0.5) / 100 : null;
        $status = match (true) {
            $ratio === null => null,
            $ratio < 0.8 => 'laag',
            $ratio <= 1.3 => 'goed',
            $ratio <= 1.5 => 'opletten',
            default => 'hoog',
        };

        return ['ratio' => $ratio, 'status' => $status];
    }

    /**
     * Number of weeks in a row with at least one run, up to and including this week (an unfinished empty week does not break it).
     *
     * @param  list<array<string, mixed>>  $runs
     */
    private static function streak(array $runs, string $today, string $timeZone): int
    {
        $weeks = [];
        foreach ($runs as $run) {
            $weeks[SummaryCalendar::weekStart(SummaryCalendar::dayOf(self::number($run['startedAt'] ?? null), $timeZone))] = true;
        }
        $week = SummaryCalendar::weekStart($today);
        if (! isset($weeks[$week])) {
            $week = SummaryCalendar::addDays($week, -7);
        }
        $streak = 0;
        while (isset($weeks[$week])) {
            $streak++;
            $week = SummaryCalendar::addDays($week, -7);
        }

        return $streak;
    }

    /**
     * The most recent run (the first one on a tie).
     *
     * @param  list<array<string, mixed>>  $runs
     * @return array<string, mixed>|null
     */
    private static function last(array $runs): ?array
    {
        usort($runs, static fn (array $a, array $b): int => self::number($b['startedAt'] ?? null) <=> self::number($a['startedAt'] ?? null));

        return $runs[0] ?? null;
    }

    /**
     * @param  list<array<string, mixed>>  $trainings
     * @return array{date: string, name: mixed}|null
     */
    private static function nextTraining(array $trainings, string $today): ?array
    {
        $upcoming = [];
        foreach ($trainings as $training) {
            $dates = is_array($training['plannedDates'] ?? null) ? $training['plannedDates'] : [];
            foreach ($dates as $day) {
                if (is_string($day) && $day >= $today) {
                    $upcoming[] = ['date' => $day, 'name' => $training['name'] ?? null];
                }
            }
        }
        usort($upcoming, static fn (array $a, array $b): int => strcmp($a['date'], $b['date']));

        return $upcoming[0] ?? null;
    }

    private static function key(mixed $trainingId, string $day): string
    {
        return self::text($trainingId).'|'.$day;
    }

    private static function text(mixed $value): string
    {
        return is_string($value) || is_int($value) ? (string) $value : '';
    }

    private static function number(mixed $value): float
    {
        return is_numeric($value) ? (float) $value : 0.0;
    }
}
