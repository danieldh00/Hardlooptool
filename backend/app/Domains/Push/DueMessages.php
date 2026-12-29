<?php

namespace App\Domains\Push;

use App\Domains\Activities\RunSports;
use App\Domains\Activities\SummaryRuns;
use App\Support\Workout\DoneDays;
use App\Support\Workout\WorkoutText;
use Carbon\CarbonImmutable;

/**
 * Which notifications are due now, ported 1-to-1 from dueMessages in hardlopen/backend/src/notify.js:
 * a reminder on training days, the Sunday question about next week and a load warning (max once per 7 days per code).
 * New here: a warning 14 and 3 days before the Garmin key expires, because without a new key the trainings stop coming in.
 */
final class DueMessages
{
    /** After this time no reminder for today any more (server was down). */
    private const LATEST = '21:00';

    private const WARN_EVERY_DAYS = 7;

    private const KEY_WARNING_DAYS = [3, 14];

    /**
     * @param  list<array<mixed, mixed>>  $trainings
     * @param  list<array<string, mixed>>  $history
     * @param  array{trainingDay: bool, dayTime: string, weekly: bool, weeklyTime: string, load: bool}  $prefs
     * @param  array<string, mixed>  $sent  markers of what was already sent
     * @param  list<array<string, mixed>>  $activities  Strava/Health activities; they also count as run and for the load
     * @param  string|null  $keyExpiresOn  day (Y-m-d) on which the Garmin key stops working
     * @return array{messages: list<array{title: string, body: string, url: string, tag: string}>, mark: array<string, string|bool>}
     */
    public static function compute(array $trainings, array $history, array $prefs, array $sent, CarbonImmutable $now, string $timeZone, array $activities = [], ?string $keyExpiresOn = null): array
    {
        $activities = RunSports::onlyRuns($activities);
        // A loose walk or ride does not tick off a planned run; a planned training of any sport does.
        $trained = array_values(array_filter($history, static fn (array $h): bool => RunSports::isRun($h) || is_string($h['trainingId'] ?? null)));
        $local = $now->setTimezone($timeZone);
        $day = $local->format('Y-m-d');
        $out = [];
        $mark = [];
        if (self::dayIsDue($prefs, $sent, $local)) {
            $mark["day:{$day}"] = true;
            $left = $keyExpiresOn === null ? -1 : (int) CarbonImmutable::parse($day, 'UTC')->diffInDays(CarbonImmutable::parse($keyExpiresOn, 'UTC'), false);
            foreach ($left < 0 ? [] : self::KEY_WARNING_DAYS as $stage) {
                if ($left > $stage) {
                    continue;
                }
                if (! isset($sent["garmin-key:{$keyExpiresOn}:{$stage}"])) {
                    $mark["garmin-key:{$keyExpiresOn}:{$stage}"] = true;
                    $when = $left === 0 ? 'vandaag' : ($left === 1 ? 'morgen' : "over {$left} dagen");
                    $out[] = ['title' => 'Garmin-sleutel verloopt', 'body' => "De sleutel verloopt {$when}. Maak een nieuwe in Garmin Connect, anders komen je trainingen niet meer binnen.", 'url' => '#/settings/garmin', 'tag' => 'garmin-key'];
                }
                break;
            }
            if ($prefs['trainingDay']) {
                $list = self::plannedOn($trainings, $history, $day, $timeZone);
                if ($list !== []) {
                    $body = implode(', ', array_map(static fn (array $t): string => $t['name'].($t['time'] !== null ? ' om '.$t['time'] : '').' ('.(int) round($t['duration'] / 60).' min)', $list));
                    $out[] = ['title' => 'Vandaag op je planning', 'body' => $body, 'url' => '#/plan', 'tag' => "day-{$day}"];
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
                foreach (LoadWarnings::compute(SummaryRuns::combined($history, $activities), $trainings, $day, $timeZone) as $w) {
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

        // Sunday evening: which days do we train next week (Mon to Sun)?
        if (self::weekIsDue($prefs, $sent, $local)) {
            $mark["week:{$day}"] = true;
            if ($prefs['weekly']) {
                $n = self::countPlanned($trainings, self::addDays($day, 1), self::addDays($day, 7));
                $body = $n > 0
                    ? 'Er '.($n === 1 ? 'staat al 1 training' : "staan al {$n} trainingen").' gepland. Tik om de dagen te kiezen of aan te passen.'
                    : 'Tik om jullie trainingsdagen te kiezen; ze komen ook in de gezamenlijke agenda.';
                $out[] = ['title' => 'Welke dagen trainen jullie deze week?', 'body' => $body, 'url' => '#/week', 'tag' => "week-{$day}"];
            }
        }

        return ['messages' => $out, 'mark' => $mark];
    }

    /**
     * Whether the clock can make anything due now. Cheap: the caller asks this every minute, before it reads all trainings.
     *
     * @param  array{trainingDay: bool, dayTime: string, weekly: bool, weeklyTime: string, load: bool}  $prefs
     * @param  array<string, mixed>  $sent
     */
    public static function mayBeDue(array $prefs, array $sent, CarbonImmutable $now, string $timeZone): bool
    {
        $local = $now->setTimezone($timeZone);

        return self::dayIsDue($prefs, $sent, $local) || self::weekIsDue($prefs, $sent, $local);
    }

    /**
     * @param  array{trainingDay: bool, dayTime: string, weekly: bool, weeklyTime: string, load: bool}  $prefs
     * @param  array<string, mixed>  $sent
     */
    private static function dayIsDue(array $prefs, array $sent, CarbonImmutable $local): bool
    {
        return self::inTime($prefs['dayTime'], $local) && ! isset($sent['day:'.$local->format('Y-m-d')]);
    }

    /**
     * @param  array{trainingDay: bool, dayTime: string, weekly: bool, weeklyTime: string, load: bool}  $prefs
     * @param  array<string, mixed>  $sent
     */
    private static function weekIsDue(array $prefs, array $sent, CarbonImmutable $local): bool
    {
        return $local->dayOfWeek === 0 && self::inTime($prefs['weeklyTime'], $local) && ! isset($sent['week:'.$local->format('Y-m-d')]);
    }

    /** From the chosen time until LATEST; a time chosen after LATEST counts until midnight. */
    private static function inTime(string $chosen, CarbonImmutable $local): bool
    {
        $time = $local->format('H:i');

        return $time >= $chosen && ($time <= self::LATEST || $chosen > self::LATEST);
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
        $done = DoneDays::fromHistory($history, $timeZone);
        $list = [];
        foreach ($trainings as $t) {
            if (($t['deleted'] ?? false) === true || ! is_string($t['id'] ?? null) || ! is_array($t['plannedDates'] ?? null) || ! in_array($day, $t['plannedDates'], true) || $done->has($t, $day)) {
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
