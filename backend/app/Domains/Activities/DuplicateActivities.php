<?php

namespace App\Domains\Activities;

use App\Domains\History\HistoryCollection;
use App\Domains\Sync\ServerWriter;
use App\Support\Sport;
use App\Support\Sync\RecordMeta;
use Illuminate\Support\Facades\DB;

/**
 * The same training can arrive from more than one source: Garmin also sends it to Strava, and an Apple Health import
 * may hold it too. Garmin is the main source. A Strava activity only stays when its details are already stored, so
 * nothing that was collected is thrown away; an Apple Health import gives way to both. The copy becomes a tombstone and
 * its links to trainings move to the one that stays. The choice never flips afterwards, see isHeldBy.
 */
final class DuplicateActivities
{
    private const SAME_START_MS = 3 * 60 * 1000;

    /** Copies of one recording start at the same moment, even when the sport was changed or the end was cropped. */
    private const EXACT_START_MS = 10 * 1000;

    public function __construct(
        private readonly ActivityWriter $activities,
        private readonly HistoryCollection $history,
        private readonly ServerWriter $writer,
    ) {}

    /** Removes the copies that are stored now. Returns how many. */
    public function resolve(): int
    {
        $bySource = ['strava' => [], 'garmin' => [], 'health' => []];
        foreach ($this->activities->starts() as $activity) {
            $bySource[$activity['source']][] = $activity;
        }
        $replacedBy = [];
        $kept = [];
        foreach ($bySource['garmin'] as $activity) {
            $winner = self::closest($activity, self::detailed($bySource['strava']), self::isSame(...));
            if ($winner === null) {
                $kept[] = $activity;
            } else {
                $replacedBy[$activity['id']] = $winner;
            }
        }
        foreach ($bySource['strava'] as $activity) {
            $winner = $activity['detailed'] ? null : self::closest($activity, $kept, self::isSame(...));
            if ($winner !== null) {
                $replacedBy[$activity['id']] = $winner;
            }
        }
        $stays = array_values(array_filter([...$bySource['strava'], ...$kept], static fn (array $a): bool => ! isset($replacedBy[$a['id']])));
        foreach ($bySource['health'] as $activity) {
            $winner = self::closest($activity, $stays, self::isSameRun(...));
            if ($winner !== null) {
                $replacedBy[$activity['id']] = $winner;
            }
        }
        if ($replacedBy === []) {
            return 0;
        }
        // Links first: a run without its activity would be linked to a second training in the meantime.
        $this->moveLinks($replacedBy);
        $known = $this->activities->existing(array_keys($replacedBy));
        $gone = [];
        foreach (array_keys($replacedBy) as $id) {
            $gone[] = ['id' => $id, 'updatedAt' => max(RecordMeta::nowMs(), ($known[$id]['updatedAt'] ?? 0) + 1), 'deleted' => true];
        }
        $this->activities->write($gone);

        return count($gone);
    }

    /**
     * Whether another source already holds this training for good, so a new copy need not be stored at all.
     *
     * @param  'strava'|'garmin'  $source
     * @param  array{id: string, sport: string, startedAt: int, elapsed: int}  $activity
     * @param  list<array{id: string, source: 'strava'|'garmin'|'health', sport: string, startedAt: int, elapsed: int, detailed: bool}>  $stored
     */
    public static function isHeldBy(string $source, array $activity, array $stored): bool
    {
        return self::holder($source, $activity, $stored) !== null;
    }

    /**
     * The id of the activity that isHeldBy found.
     *
     * @param  'strava'|'garmin'  $source
     * @param  array{id: string, sport: string, startedAt: int, elapsed: int}  $activity
     * @param  list<array{id: string, source: 'strava'|'garmin'|'health', sport: string, startedAt: int, elapsed: int, detailed: bool}>  $stored
     */
    public static function holder(string $source, array $activity, array $stored): ?string
    {
        $candidates = array_values(array_filter($stored, static fn (array $a): bool => $a['source'] === $source));

        return self::closest($activity, $source === 'strava' ? self::detailed($candidates) : $candidates, self::isSame(...));
    }

    /**
     * Whether the user hid this training, also when the copy of another source is the one that was hidden.
     *
     * @param  array{id: string, sport: string, startedAt: int, elapsed: int}  $activity
     * @param  list<array{id: string, sport: string, startedAt: int, elapsed: int}>  $hidden
     */
    public static function isHidden(array $activity, array $hidden): bool
    {
        return in_array($activity['id'], array_column($hidden, 'id'), true) || self::closest($activity, $hidden, self::isSame(...)) !== null;
    }

    /**
     * What isHeldBy compares, from an activity record.
     *
     * @param  array<string, mixed>  $record
     * @return array{id: string, sport: string, startedAt: int, elapsed: int}
     */
    public static function start(array $record): array
    {
        $elapsed = $record['elapsedTime'] ?? null;
        $moving = $record['movingTime'] ?? null;

        return [
            'id' => is_string($record['id'] ?? null) ? $record['id'] : '',
            'sport' => is_string($record['sport'] ?? null) ? $record['sport'] : 'Run',
            'startedAt' => is_int($record['startedAt'] ?? null) ? $record['startedAt'] : 0,
            'elapsed' => (int) (is_numeric($elapsed) && $elapsed > 0 ? $elapsed : (is_numeric($moving) ? $moving : 0)),
        ];
    }

    /**
     * @param  list<array{id: string, source: 'strava'|'garmin'|'health', sport: string, startedAt: int, elapsed: int, detailed: bool}>  $activities
     * @return list<array{id: string, source: 'strava'|'garmin'|'health', sport: string, startedAt: int, elapsed: int, detailed: bool}>
     */
    private static function detailed(array $activities): array
    {
        return array_values(array_filter($activities, static fn (array $a): bool => $a['detailed']));
    }

    /**
     * @param  array{id: string, sport: string, startedAt: int, elapsed: int}  $activity
     * @param  list<array{id: string, sport: string, startedAt: int, elapsed: int}>  $candidates
     * @param  callable(array{id: string, sport: string, startedAt: int, elapsed: int}, array{id: string, sport: string, startedAt: int, elapsed: int}): bool  $same
     */
    private static function closest(array $activity, array $candidates, callable $same): ?string
    {
        $best = null;
        $bestGap = PHP_INT_MAX;
        foreach ($candidates as $candidate) {
            $gap = abs($candidate['startedAt'] - $activity['startedAt']);
            if ($gap < $bestGap && $same($activity, $candidate)) {
                $best = $candidate['id'];
                $bestGap = $gap;
            }
        }

        return $best;
    }

    /**
     * Two recordings of one training: same start, or nearly the same start with the same sport and a comparable length.
     * The length keeps a false start of a minute apart from the training that followed it.
     *
     * @param  array{id: string, sport: string, startedAt: int, elapsed: int}  $a
     * @param  array{id: string, sport: string, startedAt: int, elapsed: int}  $b
     */
    private static function isSame(array $a, array $b): bool
    {
        $gap = abs($a['startedAt'] - $b['startedAt']);
        if ($gap <= self::EXACT_START_MS) {
            return true;
        }
        $comparable = $a['elapsed'] <= 0 || $b['elapsed'] <= 0 || min($a['elapsed'], $b['elapsed']) * 2 >= max($a['elapsed'], $b['elapsed']);

        return $gap <= self::SAME_START_MS && $comparable && Sport::fromProvider($a['sport']) === Sport::fromProvider($b['sport']);
    }

    /**
     * Apple Health imports are always runs and their length is not reliable: the start decides.
     *
     * @param  array{id: string, sport: string, startedAt: int, elapsed: int}  $a
     * @param  array{id: string, sport: string, startedAt: int, elapsed: int}  $b
     */
    private static function isSameRun(array $a, array $b): bool
    {
        return RunSports::isRun($b) && abs($a['startedAt'] - $b['startedAt']) <= self::SAME_START_MS;
    }

    /**
     * @param  array<string, string>  $replacedBy  id of the copy => id of the activity that stays
     */
    private function moveLinks(array $replacedBy): void
    {
        $records = [];
        foreach (array_chunk($replacedBy, 500, true) as $chunk) {
            $linked = DB::table('history')->where('deleted', false)->whereIn('activity_ref', array_keys($chunk))->pluck('legacy_id')->all();
            foreach ($linked as $id) {
                $record = is_string($id) ? $this->history->find($id) : null;
                $activityId = $record['activityId'] ?? null;
                if ($record === null || ! is_string($activityId) || ! isset($chunk[$activityId])) {
                    continue;
                }
                $records[] = [...$record, 'activityId' => $chunk[$activityId], 'updatedAt' => self::after($record)];
            }
            // An automatic link the user removed must not come back under the id of the other source.
            $names = [];
            foreach ($chunk as $copy => $winner) {
                $names[substr('auto-'.$copy, 0, 64)] = substr('auto-'.$winner, 0, 64);
            }
            $removed = DB::table('history')->where('deleted', true)->whereIn('legacy_id', array_keys($names))->pluck('legacy_id')->all();
            foreach ($removed as $id) {
                $name = is_string($id) ? $names[$id] : null;
                if ($name !== null && $this->history->find($name) === null) {
                    $records[] = ['id' => $name, 'updatedAt' => RecordMeta::nowMs(), 'deleted' => true];
                }
            }
        }
        $this->writer->write($this->history, array_map(fn (array $record): array => $this->history->clean($record), $records));
    }

    /**
     * @param  array<string, mixed>  $record
     */
    private static function after(array $record): int
    {
        $updatedAt = $record['updatedAt'] ?? null;

        return max(RecordMeta::nowMs(), (is_int($updatedAt) ? $updatedAt : 0) + 1);
    }
}
