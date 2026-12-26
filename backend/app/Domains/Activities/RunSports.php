<?php

namespace App\Domains\Activities;

/** Which stored activities and history records count as runs. Other sports are kept but never feed run statistics, linking or reminders. */
final class RunSports
{
    /** Provider names, plus 'run' as the app writes it in the history. */
    public const TYPES = ['Run', 'TrailRun', 'VirtualRun', 'run'];

    /**
     * A record without a sport counts as a run (older records and Apple Health imports). The second runner of a duo
     * training (duo = 'steady', ADR 0027) is the same training once more, so that record never counts.
     *
     * @param  array<mixed, mixed>  $activity
     */
    public static function isRun(array $activity): bool
    {
        $sport = $activity['sport'] ?? null;

        if (($activity['duo'] ?? null) === 'steady') {
            return false;
        }

        return ! is_string($sport) || $sport === '' || in_array($sport, self::TYPES, true);
    }

    /**
     * @template T of array<mixed, mixed>
     *
     * @param  list<T>  $activities
     * @return list<T>
     */
    public static function onlyRuns(array $activities): array
    {
        return array_values(array_filter($activities, static fn (array $a): bool => self::isRun($a)));
    }
}
