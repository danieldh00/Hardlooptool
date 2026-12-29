<?php

namespace App\Domains\Sync;

use App\Support\Sync\RecordMeta;
use App\Support\Sync\SyncCollection;
use Illuminate\Support\Facades\DB;

/**
 * Writes records the server itself makes (Strava activities, automatic links) under the same advisory lock
 * and with the same strictly increasing changedAt as a device sync, so "everything since X" never misses them.
 */
final class ServerWriter
{
    public function __construct(private readonly SyncService $sync) {}

    /**
     * @param  list<array<string, mixed>>  $records  cleaned records
     */
    public function write(SyncCollection $collection, array $records): void
    {
        if ($records === []) {
            return;
        }
        $this->locked(static function (int $last) use ($collection, $records): void {
            $stamped = [];
            foreach ($records as $record) {
                $last = max(RecordMeta::nowMs(), $last + 1);
                $stamped[] = $record + ['changedAt' => $last];
            }
            $collection->upsert($stamped);
        });
    }

    /**
     * Runs an update of one record with the changedAt it has to store.
     *
     * @param  callable(int): int  $update
     */
    public function update(callable $update): int
    {
        return $this->locked(static fn (int $last): int => $update(max(RecordMeta::nowMs(), $last + 1)));
    }

    /**
     * @template T
     *
     * @param  callable(int): T  $work  gets the highest changedAt so far
     * @return T
     */
    private function locked(callable $work): mixed
    {
        return DB::transaction(function () use ($work): mixed {
            DB::select('select pg_advisory_xact_lock(?)', [SyncService::LOCK_KEY]);

            return $work(max([0, ...array_map(static fn (SyncCollection $c): int => $c->maxChangedAt(), $this->sync->all())]));
        });
    }
}
