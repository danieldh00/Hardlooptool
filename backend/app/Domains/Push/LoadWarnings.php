<?php

namespace App\Domains\Push;

use App\Support\Sport;
use App\Support\Workout\WorkoutText;
use Carbon\CarbonImmutable;

/**
 * Signals to ease off, ported 1-to-1 from loadSummary and warnings in hardlopen/frontend/js/coach.js (only the
 * codes the notifications use: load and planned). Training load = RPE x minutes (session-RPE), ACWR = acute / chronic.
 */
final class LoadWarnings
{
    private const DEFAULT_RPE = 5;

    /**
     * @param  list<array<mixed, mixed>>  $history
     * @param  list<array<mixed, mixed>>  $trainings
     * @return list<array{code: string, level: string, text: string}>
     */
    public static function compute(array $history, array $trainings, string $today, string $timeZone): array
    {
        $out = [];
        $runs = [];
        foreach ($history as $h) {
            if (($h['deleted'] ?? false) === true || ! is_numeric($h['startedAt'] ?? null)) {
                continue;
            }
            $runs[] = ['day' => CarbonImmutable::createFromTimestampMs((int) $h['startedAt'], $timeZone)->format('Y-m-d'), 'load' => self::runLoad($h), 'elapsed' => is_numeric($h['elapsed'] ?? null) ? (float) $h['elapsed'] : 0.0];
        }

        $since = static fn (int $n): string => self::addDays($today, -($n - 1));
        $sum = static function (int $n) use ($runs, $since, $today): float {
            $total = 0.0;
            foreach ($runs as $run) {
                if ($run['day'] >= $since($n) && $run['day'] <= $today) {
                    $total += $run['load'];
                }
            }

            return $total;
        };
        $acute = $sum(7);
        $chronic = $sum(28) / 4;
        $first = $today;
        foreach ($runs as $run) {
            $first = min($first, $run['day']);
        }
        $ratio = $first <= self::addDays($today, -21) && $chronic > 0 ? round($acute / $chronic, 2) : null;
        $status = null;
        if ($ratio !== null) {
            $status = $ratio < 0.8 ? 'laag' : ($ratio <= 1.3 ? 'goed' : ($ratio <= 1.5 ? 'opletten' : 'hoog'));
        }
        $shown = $ratio === null ? '' : str_replace('.', ',', (string) $ratio);
        if ($status === 'hoog') {
            $out[] = ['code' => 'load', 'level' => 'hoog', 'text' => "Je belasting van de afgelopen week is {$shown}× je gemiddelde: een grote sprong vergroot de kans op blessures. Plan een paar rustige dagen."];
        } elseif ($status === 'opletten') {
            $out[] = ['code' => 'load', 'level' => 'opletten', 'text' => "Je bouwt snel op (belasting {$shown}× je gemiddelde). Houd de komende dagen rustig."];
        }

        // Planned running time per week against the average of the previous 3 weeks.
        $past = 0.0;
        foreach ($runs as $run) {
            if ($run['day'] >= self::addDays($today, -21) && $run['day'] < $today) {
                $past += $run['elapsed'];
            }
        }
        $past /= 3;
        $weeks = [0, 0];
        foreach ($trainings as $t) {
            // The history holds runs only, so other sports in the planning say nothing about more running.
            if (($t['deleted'] ?? false) === true || Sport::of($t) !== Sport::Run || ! is_array($t['plannedDates'] ?? null) || ! is_array($t['items'] ?? null)) {
                continue;
            }
            $duration = WorkoutText::totalDuration(array_values($t['items']));
            foreach ($t['plannedDates'] as $d) {
                if (is_string($d) && $d >= $today && $d <= self::addDays($today, 13)) {
                    $weeks[$d <= self::addDays($today, 6) ? 0 : 1] += $duration;
                }
            }
        }
        // Schedules alternate a light and a heavy week, so with both planned their average counts.
        $ahead = $weeks[1] > 0 ? array_sum($weeks) / 2 : $weeks[0];
        if ($past >= 30 * 60 && $ahead > $past * 1.3) {
            $minutes = (int) round($ahead / 60);
            $more = (int) round(($ahead / $past - 1) * 100);
            $out[] = ['code' => 'planned', 'level' => 'opletten', 'text' => ($weeks[1] > 0 ? "De komende twee weken staat gemiddeld {$minutes} min per week gepland" : "De komende 7 dagen staat {$minutes} min gepland").", {$more}% meer dan je gemiddelde week. Meer dan 10-30% erbij per week is riskant."];
        }

        return $out;
    }

    /**
     * @param  array<mixed, mixed>  $h
     */
    private static function runLoad(array $h): float
    {
        $rpe = $h['rpe'] ?? null;

        return (is_int($rpe) ? $rpe : self::DEFAULT_RPE) * ((is_numeric($h['elapsed'] ?? null) ? (float) $h['elapsed'] : 0.0) / 60);
    }

    private static function addDays(string $day, int $n): string
    {
        return CarbonImmutable::parse($day, 'UTC')->addDays($n)->format('Y-m-d');
    }
}
