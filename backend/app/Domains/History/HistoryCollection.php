<?php

namespace App\Domains\History;

use App\Support\Sync\RecordTable;
use App\Support\Sync\SyncCollection;

/**
 * Run history (including the training diary) in the sync contract.
 */
final class HistoryCollection implements SyncCollection
{
    private readonly RecordTable $table;

    public function __construct()
    {
        $this->table = new RecordTable('history', 'history', [
            // Reference by client id, no foreign key: a run keeps its meaning after the training is deleted,
            // and 'preset-<id>' points to a built-in training.
            'trainingId' => ['training_ref', 'text'],
            'name' => ['name', 'text'],
            'startedAt' => ['started_at', 'ms'],
            'elapsed' => ['elapsed_s', 'int'],
            'planned' => ['planned_s', 'int'],
            'completed' => ['completed', 'bool'],
            'rpe' => ['rpe', 'int'],
            'note' => ['note', 'text'],
            'painArea' => ['pain_area', 'text'],
            'painLevel' => ['pain_level', 'int'],
            'distance' => ['distance_m', 'int'],
            'avgHr' => ['avg_hr', 'int'],
            'stepLog' => ['step_log', 'json'],
            'activityId' => ['activity_ref', 'text'],
            'sport' => ['sport', 'text', true],
            'sets' => ['strength_sets', 'json', true],
            'duo' => ['duo', 'text', true],
        ]);
    }

    public function name(): string
    {
        return 'history';
    }

    public function limit(): int
    {
        return 5000;
    }

    public function clean(array $input): array
    {
        return HistoryCleaner::clean($input);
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

    public function find(string $id): ?array
    {
        return $this->table->find($id);
    }

    public function page(int $since, ?array $after, int $limit): array
    {
        return $this->table->page($since, $after, $limit);
    }

    public function liveCount(): int
    {
        return $this->table->liveCount();
    }
}
