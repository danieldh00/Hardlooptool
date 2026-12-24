<?php

namespace App\Domains\Push;

use App\Domains\Activities\RunSports;
use App\Support\Workout\WorkoutText;
use Carbon\CarbonImmutable;

/**
 * Which notifications are due now, ported 1-to-1 from dueMessages in hardlopen/backend/src/notify.js:
 * a reminder on training days, the Sunday question about next week and a load warning (max once per 7 days per code).
 */
final class DueMessages
{
    /** After this time no reminder for today any more (server was down). */
    private const LATEST = '21:00';

    private const WARN_EVERY_DAYS = 7;

    /**
     * @param  list<array<mixed, mixed>>  $trainings
     * @param  list<array<mixed, mixed>>  $history
     * @param  array{trainingDay: bool, dayTime: string, weekly: bool, weeklyTime: string, load: bool}  $prefs
     * @param  array<string, mixed>  $sent  markers of what was already sent
     * @param  list<array<mixed, mixed>>  $activities  Strava/Health activities; their days also count as run
     * @return array{messages: list<array{title: string, body: string, url: string, tag: string}>, mark: array<string, string|bool>}
     */
    public static function compute(array $trainings, array $history, array $prefs, array $sent, CarbonImmutable $now, string $timeZone, array $activities = []): array
    {
        $activities = RunSports::onlyRuns($activities);
        // A loose walk or ride does not tick off a planned run; a planned training of any sport does.
        $trained = array_values(array_filter($history, static fn (array $h): bool => RunSports::isRun($h) || is_string($h['trainingId'] ?? null)));
        $local = $now->setTimezone($timeZone);
        $day = $local->format('Y-m-d');
        $time = $local->format('H:i');
        $out = [];
        $mark = [];
        if ($time > self::LATEST) {
            return ['messages' => $out, 'mark' => $mark];
        }

        if ($time >= $prefs['dayTime'] && ! isset($sent["day:{$day}"])) {
            $mark["day:{$day}"] = true;
            if ($prefs['trainingDay']) {
                $list = self::plannedOn($trainings, $history, $day, $timeZone);
                if ($list !== []) {
                    $body = implode(', ', array_map(static fn (array $t): string => $t['name'].($t['time'] !== null ? ' om '.$t['time'] : '').' ('.(int) round($t['duration'] / 60).' min)', $list));
                    $out[] = ['title' => 'Vandaag hardlopen 🏃', 'body' => $body, 'url' => '#/plan', 'tag' => "day-{$day}"];
                }
            }
            if ($prefs['trainingDay']) {
                $missed = self::missedSince($trainings, [...$trained, ...$activities], $day, $timeZone);
                if ($missed !== []) {
                    $last = max(array_column($missed, 'day'));
                    if (! isset($sent["missed:{$last}"])) {
                        $mark["missed:{$last}"] = true;
                        $names = implode(', ', array_unique(array_column($missed, 'name')));
                        $out[] = ['title' => 'Training gemist', 'body' => "{$names}: moet de training worden overgeslagen of doorgepland naar volgende week? Tik om te kiezen.", 'url' => '#/plan', 'tag' => "missed-{$last}"];
                    }
                }
            }
            if ($prefs['load']) {
                foreach (LoadWarnings::compute(RunSports::onlyRuns($history), $trainings, $day, $timeZone) as $w) {
                    if (! in_array($w['code'], ['load', 'planned'], true)) {
                        continue;
                    }
                    $last = $sent["warn:{$w['code']}"] ?? null;
                    if (is_string($last) && $last > self::addDays($day, -self::WARN_EVERY_DAYS)) {
                        continue;
                    }
                    $mark["warn:{$w['code']}"] = $day;
                    $out[] = ['title' => $w['level'] === 'hoog' ? 'Let op je belasting ⚠️' : 'Rustig opbouwen', 'body' => $w['text'], 'url' => '#/coach', 'tag' => "warn-{$w['code']}"];
                }
            }
        }

        // Sunday evening: which days do we run next week (Mon to Sun)?
        if ($local->dayOfWeek === 0 && $time >= $prefs['weeklyTime'] && ! isset($sent["week:{$day}"])) {
            $mark["week:{$day}"] = true;
            if ($prefs['weekly']) {
                $n = self::countPlanned($trainings, self::addDays($day, 1), self::addDays($day, 7));
                $body = $n > 0
                    ? 'Er '.($n === 1 ? 'staat al 1 training' : "staan al {$n} trainingen").' gepland. Tik om de dagen te kiezen of aan te passen.'
                    : 'Tik om jullie trainingsdagen te kiezen; ze komen ook in de gezamenlijke agenda.';
                $out[] = ['title' => 'Welke dagen rennen jullie deze week?', 'body' => $body, 'url' => '#/week', 'tag' => "week-{$day}"];
            }
        }

        return ['messages' => $out, 'mark' => $mark];
    }

    /**
     * Planned, not yet run trainings on $day, sorted by time.
     *
     * @param  list<array<mixed, mixed>>  $trainings
     * @param  list<array<mixed, mixed>>  $history
     * @return list<array{name: string, time: string|null, duration: int}>
     */
    private static function plannedOn(array $trainings, array $history, string $day, string $timeZone): array
    {
        $done = [];
        foreach ($history as $h) {
            if (($h['deleted'] ?? false) !== true && is_numeric($h['startedAt'] ?? null) && is_string($h['trainingId'] ?? null)) {
                $done[$h['trainingId'].'|'.CarbonImmutable::createFromTimestampMs((int) $h['startedAt'], $timeZone)->format('Y-m-d')] = true;
            }
        }
        $list = [];
        foreach ($trainings as $t) {
            $id = $t['id'] ?? null;
            if (($t['deleted'] ?? false) === true || ! is_string($id) || ! is_array($t['plannedDates'] ?? null) || ! in_array($day, $t['plannedDates'], true) || isset($done["{$id}|{$day}"])) {
                continue;
            }
            $times = is_array($t['plannedTimes'] ?? null) ? $t['plannedTimes'] : [];
            $time = $times[$day] ?? null;
            $list[] = [
                'name' => is_string($t['name'] ?? null) ? $t['name'] : '',
                'time' => is_string($time) && $time !== '' ? $time : null,
                'duration' => is_array($t['items'] ?? null) ? WorkoutText::totalDuration(array_values($t['items'])) : 0,
            ];
        }
        usort($list, static fn (array $a, array $b): int => strcmp($a['time'] ?? '', $b['time'] ?? ''));

        return $list;
    }

    /**
     * Planned days in the last 7 days before $day without any run on that day (history and activities, same rule as the planning screen).
     *
     * @param  list<array<mixed, mixed>>  $trainings
     * @param  list<array<mixed, mixed>>  $history
     * @return list<array{name: string, day: string}>
     */
    private static function missedSince(array $trainings, array $history, string $day, string $timeZone): array
    {
        $ran = [];
        foreach ($history as $h) {
            if (($h['deleted'] ?? false) !== true && is_numeric($h['startedAt'] ?? null)) {
                $ran[CarbonImmutable::createFromTimestampMs((int) $h['startedAt'], $timeZone)->format('Y-m-d')] = true;
            }
        }
        $from = self::addDays($day, -7);
        $list = [];
        foreach ($trainings as $t) {
            if (($t['deleted'] ?? false) === true || ! is_array($t['plannedDates'] ?? null)) {
                continue;
            }
            foreach ($t['plannedDates'] as $d) {
                if (is_string($d) && $d >= $from && $d < $day && ! isset($ran[$d])) {
                    $list[] = ['name' => is_string($t['name'] ?? null) ? $t['name'] : '', 'day' => $d];
                }
            }
        }

        return $list;
    }

    /**
     * @param  list<array<mixed, mixed>>  $trainings
     */
    private static function countPlanned(array $trainings, string $from, string $to): int
    {
        $n = 0;
        foreach ($trainings as $t) {
            if (($t['deleted'] ?? false) === true || ! is_array($t['plannedDates'] ?? null)) {
                continue;
            }
            foreach ($t['plannedDates'] as $d) {
                if (is_string($d) && $d >= $from && $d <= $to) {
                    $n++;
                }
            }
        }

        return $n;
    }

    private static function addDays(string $day, int $n): string
    {
        return CarbonImmutable::parse($day, 'UTC')->addDays($n)->format('Y-m-d');
    }
}
