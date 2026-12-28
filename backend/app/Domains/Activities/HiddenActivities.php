<?php

namespace App\Domains\Activities;

use App\Domains\Sync\ServerWriter;
use Illuminate\Support\Facades\DB;

/**
 * Activities the user does not want to see, such as a false start of the watch. To every device and every total a hidden
 * activity is deleted, but the row keeps its data and `hidden_at` tells the imports to leave it alone (ADR 0033).
 */
final class HiddenActivities
{
    /** Newer than every earlier version, so each device takes it over. */
    private const STAMPS = "updated_at = greatest(to_timestamp((?)::double precision / 1000), updated_at + interval '1 millisecond'), changed_at = to_timestamp((?)::double precision / 1000)";

    public function __construct(private readonly ServerWriter $writer) {}

    /** False when there is no visible activity with this id. */
    public function hide(string $id): bool
    {
        return $this->writer->update(static fn (int $changedAt): int => DB::update(
            'update activities set deleted = true, hidden_at = now(), '.self::STAMPS.' where legacy_id = ? and deleted = false',
            [$changedAt, $changedAt, $id],
        )) > 0;
    }

    /** False when this activity is not hidden. */
    public function restore(string $id): bool
    {
        return $this->writer->update(static function (int $changedAt) use ($id): int {
            // Built again under a new version, so a device that never had the GPS line gets it as well.
            DB::delete('delete from activity_tracks where activity_id in (select id from activities where legacy_id = ? and hidden_at is not null)', [$id]);

            return DB::update(
                'update activities set deleted = false, hidden_at = null, '.self::STAMPS.' where legacy_id = ? and hidden_at is not null and started_at is not null',
                [$changedAt, $changedAt, $id],
            );
        }) > 0;
    }

    /**
     * Newest first.
     *
     * @return list<array{id: string, name: string, sport: string, startedAt: int, elapsed: int}>
     */
    public function all(): array
    {
        $rows = DB::table('activities')->whereNotNull('hidden_at')->whereNotNull('started_at')->orderByDesc('started_at')
            ->selectRaw('legacy_id, name, sport, coalesce(nullif(elapsed_s, 0), moving_s, 0) as elapsed, (extract(epoch from started_at) * 1000)::bigint as started_ms')->get();
        $out = [];
        foreach ($rows as $row) {
            $out[] = [
                'id' => is_string($row->legacy_id) ? $row->legacy_id : '',
                'name' => is_string($row->name) ? $row->name : '',
                'sport' => is_string($row->sport) && $row->sport !== '' ? $row->sport : 'Run',
                'startedAt' => is_numeric($row->started_ms) ? (int) $row->started_ms : 0,
                'elapsed' => is_numeric($row->elapsed) ? (int) $row->elapsed : 0,
            ];
        }

        return $out;
    }
}
