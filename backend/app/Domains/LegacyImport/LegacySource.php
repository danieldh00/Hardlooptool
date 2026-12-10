<?php

namespace App\Domains\LegacyImport;

/**
 * Where the data of the previous app comes from: its database, or a snapshot file (GET /api/sync of the old app).
 */
interface LegacySource
{
    /**
     * Raw records of a collection ('trainings', 'history', 'profile', 'activities') in the old JSON shape.
     *
     * @return iterable<array<string, mixed>>
     */
    public function records(string $collection): iterable;

    /**
     * Per-second data of activities (not part of a snapshot file).
     *
     * @return iterable<array{id: string, updatedAt: int, data: array<mixed>}>
     */
    public function streams(): iterable;
}
