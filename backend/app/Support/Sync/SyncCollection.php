<?php

namespace App\Support\Sync;

/**
 * One collection in the offline-first sync contract (trainings, history, profile, activities):
 * validates client records, stores them "last updatedAt wins" and reads them back in the client's JSON shape.
 */
interface SyncCollection
{
    /** Collection name as used in the sync body and the API ("trainings"). */
    public function name(): string;

    /** Maximum number of records (tombstones included). */
    public function limit(): int;

    /**
     * Validates one client record and returns it in normalised form (id, updatedAt, fields; no changedAt).
     *
     * @param  array<string, mixed>  $input
     * @return array<string, mixed>
     *
     * @throws InvalidRecord
     */
    public function clean(array $input): array;

    /**
     * Writes cleaned records that carry a changedAt. A stored record with an equal or newer updatedAt wins.
     *
     * @param  list<array<string, mixed>>  $records
     */
    public function upsert(array $records): void;

    /**
     * Every record, tombstones included, in the client's JSON shape, ordered by client id.
     *
     * @return list<array<string, mixed>>
     */
    public function snapshot(): array;

    /** Number of stored records, tombstones included. */
    public function total(): int;

    /** Highest changedAt in epoch ms, 0 when empty. */
    public function maxChangedAt(): int;
}
