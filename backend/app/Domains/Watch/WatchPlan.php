<?php

namespace App\Domains\Watch;

/** Training record to the plan shape of {@see WorkoutFile::encode()}. Mirror of toWatchPlan in the SPA. */
final class WatchPlan
{
    /**
     * @param  array<mixed>  $training
     * @return array<string, mixed>
     */
    public static function fromTraining(array $training): array
    {
        $items = is_array($training['items'] ?? null) ? array_values(array_filter($training['items'], 'is_array')) : [];
        $name = $training['name'] ?? '';
        $plan = ['name' => is_string($name) ? $name : '', 'blocks' => []];

        $first = $items[0] ?? null;
        if (count($items) > 1 && is_array($first) && ($first['type'] ?? null) !== 'repeat' && ($first['kind'] ?? null) === 'warmup') {
            $plan['warmup'] = self::goal($first);
            array_shift($items);
        }
        $last = $items[count($items) - 1] ?? null;
        if (count($items) > 1 && is_array($last) && ($last['type'] ?? null) !== 'repeat' && ($last['kind'] ?? null) === 'cooldown') {
            $plan['cooldown'] = self::goal($last);
            array_pop($items);
        }
        foreach ($items as $item) {
            if (($item['type'] ?? null) === 'repeat') {
                $steps = is_array($item['steps'] ?? null) ? array_values(array_filter($item['steps'], 'is_array')) : [];
                $plan['blocks'][] = ['times' => $item['times'] ?? 1, 'steps' => array_map(self::step(...), $steps)];
            } else {
                $plan['blocks'][] = ['times' => 1, 'steps' => [self::step($item)]];
            }
        }

        return $plan;
    }

    /**
     * @param  array<mixed>  $step
     * @return array{purpose: string, goal: array<string, mixed>}
     */
    private static function step(array $step): array
    {
        return ['purpose' => in_array($step['kind'] ?? null, ['run', 'fast'], true) ? 'work' : 'recovery', 'goal' => self::goal($step)];
    }

    /**
     * @param  array<mixed>  $step
     * @return array<string, mixed>
     */
    private static function goal(array $step): array
    {
        return ! empty($step['distance']) ? ['meters' => $step['distance']] : ['seconds' => $step['duration'] ?? 0];
    }
}
