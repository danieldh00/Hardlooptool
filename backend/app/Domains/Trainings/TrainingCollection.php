<?php

namespace App\Domains\Trainings;

use App\Support\Sync\RecordTable;
use App\Support\Sync\SyncCollection;

/**
 * Trainings in the sync contract (shared data of the owner and Janita, no user column).
 */
final class TrainingCollection implements SyncCollection
{
    private readonly RecordTable $table;

    public function __construct()
    {
        $this->table = new RecordTable('trainings', 'trainings', [
            'name' => ['name', 'text'],
            'items' => ['items', 'json'],
            'notes' => ['notes', 'text', true],
            'fromPreset' => ['from_preset', 'text', true],
            'planId' => ['plan_id', 'text', true],
            'plannedDates' => ['planned_dates', 'json', true],
            'plannedTimes' => ['planned_times', 'json', true],
        ]);
    }

    public function name(): string
    {
        return 'trainings';
    }

    public function limit(): int
    {
        return 500;
    }

    public function clean(array $input): array
    {
        return TrainingCleaner::clean($input);
    }

    public function upsert(array $records): void
    {
        $this->table->upsert($records);
    }

    public function snapshot(): array
    {
        return $this->table->snapshot();
    }

    public function total(): int
    {
        return $this->table->total();
    }

    public function maxChangedAt(): int
    {
        return $this->table->maxChangedAt();
    }
}
