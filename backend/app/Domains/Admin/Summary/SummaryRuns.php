<?php

namespace App\Domains\Admin\Summary;

use App\Domains\Activities\RunSports;
use App\Support\Sync\JsCompat;

/**
 * The runs the summary counts: runs from the app joined with Strava or Health activities (Stats.combinedRuns), the
 * load of a run and the predicted race time (Progress.prediction), ported 1-to-1 from the previous app.
 */
final class SummaryRuns
{
    private const MATCH_MS = 20 * 60 * 1000;

    private const PREDICTION_WEEKS = 12;

    /**
     * Runs from the app (with the activity data added) plus the activities that did not go through the app.
     *
     * @param  list<array<string, mixed>>  $history
     * @param  list<array<string, mixed>>  $activities
     * @return list<array<string, mixed>>
     */
    public static function combined(array $history, array $activities): array
    {
        $history = RunSports::onlyRuns($history);
        $activities = RunSports::onlyRuns($activities);
        $matches = self::match($history, $activities);
        $used = [];
        foreach ($matches as $activity) {
            $used[self::string($activity['id'] ?? null)] = true;
        }

        $runs = [];
        foreach ($history as $run) {
            if (JsCompat::truthy($run['deleted'] ?? null)) {
                continue;
            }
            $activity = $matches[self::string($run['id'] ?? null)] ?? null;
            // A distance or heart rate filled in by hand wins: it was set on purpose.
            $runs[] = $activity === null ? $run : [
                ...$run,
                'distance' => JsCompat::truthy($run['distance'] ?? null) ? $run['distance'] : ($activity['distance'] ?? null),
                'avgHr' => JsCompat::truthy($run['avgHr'] ?? null) ? $run['avgHr'] : ($activity['avgHr'] ?? null),
                'activity' => $activity,
            ];
        }
        foreach ($activities as $activity) {
            if (JsCompat::truthy($activity['deleted'] ?? null) || isset($used[self::string($activity['id'] ?? null)])) {
                continue;
            }
            $runs[] = [
                'id' => $activity['id'] ?? null,
                'name' => $activity['name'] ?? null,
                'startedAt' => $activity['startedAt'] ?? null,
                'elapsed' => JsCompat::truthy($activity['movingTime'] ?? null) ? $activity['movingTime'] : (JsCompat::truthy($activity['elapsedTime'] ?? null) ? $activity['elapsedTime'] : 0),
                'distance' => $activity['distance'] ?? null,
                'avgHr' => JsCompat::truthy($activity['avgHr'] ?? null) ? $activity['avgHr'] : null,
                'activity' => $activity,
                'fromStrava' => true,
                'completed' => true,
            ];
        }

        return $runs;
    }

    /**
     * Session load of a run: RPE times minutes (5 when no RPE was filled in).
     *
     * @param  array<string, mixed>  $run
     */
    public static function load(array $run): float
    {
        $rpe = $run['rpe'] ?? null;
        $elapsed = JsCompat::truthy($run['elapsed'] ?? null) ? self::number($run['elapsed']) : 0.0;

        return (is_int($rpe) ? $rpe : 5) * ($elapsed / 60);
    }

    /**
     * Predicted time in seconds on $meters from the best run of the last 12 weeks or the race in the profile.
     *
     * @param  list<array<string, mixed>>  $runs
     * @param  array<string, mixed>  $profile
     */
    public static function prediction(array $runs, array $profile, int $now, int $meters = 5000): ?int
    {
        $since = $now - self::PREDICTION_WEEKS * 7 * 86_400_000;
        $best = null;
        foreach ($runs as $run) {
            $metrics = self::metrics($run);
            if ($metrics === null || $metrics['startedAt'] < $since) {
                continue;
            }
            $vdot = $metrics['meters'] >= 1500 ? self::vdot($metrics['meters'], $metrics['seconds']) : null;
            if ($vdot !== null && ($best === null || $vdot > $best)) {
                $best = $vdot;
            }
        }
        if (JsCompat::truthy($profile['raceDistance'] ?? null) && JsCompat::truthy($profile['raceTime'] ?? null)) {
            $date = $profile['raceDate'] ?? null;
            $raceMs = JsCompat::truthy($date) && is_string($date) ? strtotime($date.'T12:00:00Z') : false;
            $vdot = self::vdot(self::number($profile['raceDistance']), self::number($profile['raceTime']));
            if ($vdot !== null && ($raceMs === false || $raceMs * 1000 >= $since) && ($best === null || $vdot > $best)) {
                $best = $vdot;
            }
        }

        return $best === null ? null : self::predictTime($best, $meters);
    }

    /**
     * Distance, time and start of a run; null without a usable distance or time (like Progress.metrics).
     *
     * @param  array<string, mixed>  $run
     * @return array{startedAt: float, meters: float, seconds: float}|null
     */
    private static function metrics(array $run): ?array
    {
        if (JsCompat::truthy($run['deleted'] ?? null)) {
            return null;
        }
        $activity = is_array($run['activity'] ?? null) ? $run['activity'] : [];
        $meters = self::number($run['distance'] ?? null);
        $moving = self::number($activity['movingTime'] ?? null);
        $seconds = $moving !== 0.0 ? $moving : self::number($run['elapsed'] ?? null);
        if ($meters < 1000 || $seconds < 4 * 60) {
            return null;
        }
        $pace = ($seconds / $meters) * 1000;
        if ($pace < 150 || $pace > 1200) {
            return null;
        }

        return ['startedAt' => self::number($run['startedAt'] ?? null), 'meters' => $meters, 'seconds' => $seconds];
    }

    /**
     * Matches app runs to activities: first fixed links (activityId), then the same run when the start is within 20 minutes.
     * Returns app run id => activity.
     *
     * @param  list<array<string, mixed>>  $history
     * @param  list<array<string, mixed>>  $activities
     * @return array<string, array<string, mixed>>
     */
    private static function match(array $history, array $activities): array
    {
        $free = array_values(array_filter($activities, static fn (array $a): bool => ! JsCompat::truthy($a['deleted'] ?? null)));
        usort($free, static fn (array $a, array $b): int => self::number($a['startedAt'] ?? null) <=> self::number($b['startedAt'] ?? null));
        $byId = [];
        foreach ($free as $activity) {
            $byId[self::string($activity['id'] ?? null)] = $activity;
        }
        $live = array_values(array_filter($history, static fn (array $h): bool => ! JsCompat::truthy($h['deleted'] ?? null)));
        $used = [];
        $out = [];
        foreach ($live as $run) {
            $linked = JsCompat::truthy($run['activityId'] ?? null) ? ($byId[self::string($run['activityId'])] ?? null) : null;
            if ($linked !== null && ! isset($used[self::string($linked['id'] ?? null)])) {
                $used[self::string($linked['id'] ?? null)] = true;
                $out[self::string($run['id'] ?? null)] = $linked;
            }
        }
        $byStart = $live;
        usort($byStart, static fn (array $a, array $b): int => self::number($a['startedAt'] ?? null) <=> self::number($b['startedAt'] ?? null));
        foreach ($byStart as $run) {
            if (isset($out[self::string($run['id'] ?? null)])) {
                continue;
            }
            $best = null;
            $bestDiff = 0.0;
            foreach ($free as $activity) {
                if (isset($used[self::string($activity['id'] ?? null)])) {
                    continue;
                }
                $diff = abs(self::number($activity['startedAt'] ?? null) - self::number($run['startedAt'] ?? null));
                if ($diff <= self::MATCH_MS && ($best === null || $diff < $bestDiff)) {
                    $best = $activity;
                    $bestDiff = $diff;
                }
            }
            if ($best !== null) {
                $used[self::string($best['id'] ?? null)] = true;
                $out[self::string($run['id'] ?? null)] = $best;
            }
        }

        return $out;
    }

    /**
     * VDOT of a race (Daniels/Gilbert), rounded to one decimal; null outside 10 to 90.
     */
    public static function vdot(float $meters, float $seconds): ?float
    {
        if (! ($meters > 0 && $seconds > 0)) {
            return null;
        }
        $minutes = $seconds / 60;
        $vdot = self::vo2($meters / $minutes) / self::fraction($minutes);

        return is_finite($vdot) && $vdot > 10 && $vdot < 90 ? floor($vdot * 10 + 0.5) / 10 : null;
    }

    /**
     * Predicted time in seconds on a distance at a VDOT (bisection on vdot of a race).
     */
    private static function predictTime(float $vdot, int $meters): int
    {
        $low = $meters / 10;
        $high = $meters * 2;
        for ($i = 0; $i < 60; $i++) {
            $mid = ($low + $high) / 2;
            if (self::vo2($meters / ($mid / 60)) / self::fraction($mid / 60) > $vdot) {
                $low = $mid;
            } else {
                $high = $mid;
            }
        }

        return (int) floor(($low + $high) / 2 + 0.5);
    }

    private static function vo2(float $speed): float
    {
        return -4.6 + 0.182258 * $speed + 0.000104 * $speed * $speed;
    }

    private static function fraction(float $minutes): float
    {
        return 0.8 + 0.1894393 * exp(-0.012778 * $minutes) + 0.2989558 * exp(-0.1932605 * $minutes);
    }

    private static function number(mixed $value): float
    {
        return is_numeric($value) ? (float) $value : 0.0;
    }

    private static function string(mixed $value): string
    {
        return is_string($value) || is_int($value) ? (string) $value : '';
    }
}
