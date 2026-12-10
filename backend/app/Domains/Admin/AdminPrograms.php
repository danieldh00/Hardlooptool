<?php

namespace App\Domains\Admin;

use App\Domains\History\HistoryCollection;

/**
 * The read-only "programs" collection: the training programs of the app with the progress as the app counts it
 * (a completed run with trainingId 'preset-<presetId>'). The programs themselves are in resources/admin/programs.json,
 * generated from the previous app; never rename a presetId.
 */
final class AdminPrograms
{
    public function __construct(private readonly HistoryCollection $history) {}

    /**
     * All program items, sorted by changedAt then id.
     *
     * @return list<array<string, mixed>>
     */
    public function all(): array
    {
        $done = [];
        foreach ($this->history->snapshot() as $run) {
            $trainingId = $run['trainingId'] ?? null;
            if (($run['deleted'] ?? false) === true || ($run['completed'] ?? false) !== true || ! is_string($trainingId) || $trainingId === '') {
                continue;
            }
            $startedAt = is_int($run['startedAt'] ?? null) ? $run['startedAt'] : 0;
            $changedAt = is_int($run['changedAt'] ?? null) ? $run['changedAt'] : 0;
            $previous = $done[$trainingId] ?? null;
            if ($previous === null || $startedAt > $previous['at']) {
                $done[$trainingId] = ['at' => $startedAt, 'changedAt' => max($changedAt, $previous['changedAt'] ?? 0)];
            } else {
                $done[$trainingId]['changedAt'] = max($previous['changedAt'], $changedAt);
            }
        }

        $items = [];
        foreach (self::definitions() as $program) {
            $items[] = $this->item($program, $done);
        }
        usort($items, static fn (array $a, array $b): int => [$a['changedAt'], $a['id']] <=> [$b['changedAt'], $b['id']]);

        return $items;
    }

    /**
     * @param  array{id: string, name: string, description: string, trainings: list<array<string, mixed>>}  $program
     * @param  array<string, array{at: int, changedAt: int}>  $done
     * @return array<string, mixed>
     */
    private function item(array $program, array $done): array
    {
        $changedAt = 1;
        $trainings = [];
        foreach ($program['trainings'] as $training) {
            $trainingId = 'preset-'.(is_string($training['presetId'] ?? null) ? $training['presetId'] : '');
            $run = $done[$trainingId] ?? null;
            if ($run !== null) {
                $changedAt = max($changedAt, $run['changedAt']);
            }
            $trainings[] = [
                'presetId' => $training['presetId'],
                'trainingId' => $trainingId,
                'week' => $training['week'],
                'session' => $training['session'],
                'name' => $training['name'],
                'summary' => $training['summary'],
                'totalDuration' => $training['totalDuration'],
                'completed' => $run !== null,
                'completedAt' => $run['at'] ?? null,
            ];
        }
        $next = null;
        $completed = 0;
        foreach ($trainings as $training) {
            if ($training['completed'] === true) {
                $completed++;
            } elseif ($next === null) {
                $next = $training['name'];
            }
        }

        return [
            'id' => $program['id'],
            'version' => $changedAt,
            'updatedAt' => $changedAt,
            'changedAt' => $changedAt,
            'name' => $program['name'],
            'description' => $program['description'],
            'trainingCount' => count($trainings),
            'completedCount' => $completed,
            'nextTraining' => $next,
            'trainings' => $trainings,
        ];
    }

    /**
     * @return list<array{id: string, name: string, description: string, trainings: list<array<string, mixed>>}>
     */
    private static function definitions(): array
    {
        /** @var list<array{id: string, name: string, description: string, trainings: list<array<string, mixed>>}> */
        return json_decode((string) file_get_contents(resource_path('admin/programs.json')), true, 512, JSON_THROW_ON_ERROR);
    }
}
