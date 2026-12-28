<?php

namespace App\Domains\Sync;

use App\Domains\Activities\ActivityCollection;
use App\Domains\History\HistoryCollection;
use App\Domains\Profile\ProfileCleaner;
use App\Domains\Profile\ProfileCollection;
use App\Domains\Trainings\TrainingCollection;
use App\Support\Sync\InvalidRecord;
use App\Support\Sync\RecordMeta;
use App\Support\Sync\SyncCollection;
use Illuminate\Support\Facades\DB;

/**
 * The offline-first sync contract: last updatedAt wins per record, deleting is a tombstone, and every change
 * gets a strictly increasing server-side changedAt (so "everything since X" never misses a late device).
 * Activities are server-written and are only part of the snapshot.
 */
final class SyncService
{
    /** Serialises writers: two devices syncing at once must not interleave their changedAt stamps. */
    public const LOCK_KEY = 4_826_732;

    /** Deleted records stay as tombstones; together with the live ones they may take this many times the limit. */
    private const ROWS_PER_LIMIT = 20;

    public function __construct(
        private readonly TrainingCollection $trainings,
        private readonly HistoryCollection $history,
        private readonly ProfileCollection $profile,
        private readonly ActivityCollection $activities,
    ) {}

    /**
     * The complete current state, tombstones included.
     *
     * @return array<string, mixed>
     */
    public function snapshot(): array
    {
        return [
            'trainings' => $this->trainings->snapshot(),
            'history' => $this->history->snapshot(),
            'profile' => $this->profile->snapshot(),
            'activities' => $this->activities->snapshot(),
            'serverTime' => RecordMeta::nowMs(),
        ];
    }

    /**
     * Applies a device's changes and returns the complete current state. All records are validated first:
     * one invalid record leaves the database unchanged.
     *
     * @param  array{trainings?: list<array<string, mixed>>|null, history?: list<array<string, mixed>>|null, profile?: list<array<string, mixed>>|null}  $body
     * @return array<string, mixed>
     *
     * @throws InvalidRecord
     */
    public function sync(array $body): array
    {
        $batches = [
            [$this->trainings, $this->cleanAll($this->trainings, $body['trainings'] ?? [])],
            [$this->history, $this->cleanAll($this->history, $body['history'] ?? [])],
            // The profile is always the single record 'athlete', whatever id the client sends.
            [$this->profile, $this->cleanAll($this->profile, array_map(
                static fn (array $record): array => ['id' => ProfileCleaner::ID] + $record,
                $body['profile'] ?? [],
            ), forceId: ProfileCleaner::ID)],
        ];

        DB::transaction(function () use ($batches): void {
            DB::select('select pg_advisory_xact_lock(?)', [self::LOCK_KEY]);
            $last = max([0, ...array_map(static fn (SyncCollection $collection): int => $collection->maxChangedAt(), $this->all())]);
            foreach ($batches as [$collection, $records]) {
                $stamped = [];
                foreach ($records as $record) {
                    $last = max(RecordMeta::nowMs(), $last + 1);
                    $stamped[] = $record + ['changedAt' => $last];
                }
                $collection->upsert($stamped);
                $this->guardSize($collection);
            }
        });

        return $this->snapshot();
    }

    /**
     * Writes one record on behalf of the server (admin API). $prepare receives the stored record (or null) and returns the
     * cleaned record to store; it runs under the same lock as a sync, so the version check and the write cannot interleave.
     * The record gets the next strictly increasing changedAt. Returns the stored record.
     *
     * @param  callable(?array<string, mixed>): array<string, mixed>  $prepare
     * @return array<string, mixed>
     *
     * @throws InvalidRecord
     */
    public function write(SyncCollection $collection, string $id, callable $prepare): array
    {
        return DB::transaction(function () use ($collection, $id, $prepare): array {
            DB::select('select pg_advisory_xact_lock(?)', [self::LOCK_KEY]);
            $record = $prepare($collection->find($id));
            $last = max([0, ...array_map(static fn (SyncCollection $c): int => $c->maxChangedAt(), $this->all())]);
            $record['changedAt'] = max(RecordMeta::nowMs(), $last + 1);
            $collection->upsert([$record]);
            $this->guardSize($collection);

            return $collection->find($id) ?? $record;
        });
    }

    /**
     * Runs a read under the shared lock: it waits for a running write, so a record with a lower changedAt never shows up
     * later than the serverTime handed out with a page.
     *
     * @template T
     *
     * @param  callable(): T  $read
     * @return T
     */
    public function read(callable $read): mixed
    {
        return DB::transaction(function () use ($read): mixed {
            DB::select('select pg_advisory_xact_lock_shared(?)', [self::LOCK_KEY]);

            return $read();
        });
    }

    /**
     * @return list<SyncCollection>
     */
    public function all(): array
    {
        return [$this->trainings, $this->history, $this->profile, $this->activities];
    }

    /**
     * @throws InvalidRecord
     */
    private function guardSize(SyncCollection $collection): void
    {
        if ($collection->liveCount() > $collection->limit() || $collection->total() > $collection->limit() * self::ROWS_PER_LIMIT) {
            throw new InvalidRecord('Maximum aantal records bereikt');
        }
    }

    /**
     * Cleans a batch and keeps one record per id: the newest (highest updatedAt), the first one on a tie.
     * PostgreSQL would refuse an upsert that touches the same row twice.
     *
     * @param  list<array<string, mixed>>  $records
     * @return list<array<string, mixed>>
     */
    private function cleanAll(SyncCollection $collection, array $records, ?string $forceId = null): array
    {
        $byId = [];
        foreach ($records as $record) {
            if ($forceId !== null) {
                $record['id'] = $forceId;
            }
            $clean = $collection->clean($record);
            $id = $clean['id'];
            if (! is_string($id) || ! is_int($clean['updatedAt'])) {
                continue;
            }
            if (! isset($byId[$id]) || $clean['updatedAt'] > $byId[$id]['updatedAt']) {
                $byId[$id] = $clean;
            }
        }

        return array_values($byId);
    }
}
