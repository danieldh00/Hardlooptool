<?php

namespace App\Domains\Watch;

/** Training record to the plan shape of {@see WorkoutFile::encode()}. Mirror of toWatchPlan in the SPA. */
final class WatchPlan
{
    /**
     * Two run this together: every training of the Souplesse schemas, the Coach's own plan and the loose duo trainings.
     * Mirror of isDuo in the SPA.
     *
     * @param  array<mixed>  $training
     */
    public static function isDuo(array $training): bool
    {
        $from = $training['fromPreset'] ?? null;

        return ! empty($training['planId']) || (is_string($from) && preg_match('/^(duo-|sp5k2?-)/', $from) === 1);
    }

    /**
     * The plan as the watch should run it, given who run together.
     *
     * @param  array<mixed>  $training
     * @param  mixed  $profiles  the profile records of a sync snapshot
     * @return array<string, mixed>
     */
    public static function forRunners(array $training, mixed $profiles): array
    {
        return self::fromTraining($training, self::isDuo($training) && self::hasRunners($profiles));
    }

    /**
     * @param  array<mixed>  $training
     * @param  bool  $byTime  leave the distances out: the phones of two runners go by the time, so the Watch has to as well
     * @return array<string, mixed>
     */
    public static function fromTraining(array $training, bool $byTime = false): array
    {
        $goal = static fn (array $step): array => self::goal($step, $byTime);
        $toStep = static fn (array $step): array => ['purpose' => in_array($step['kind'] ?? null, ['run', 'fast'], true) ? 'work' : 'recovery', 'goal' => $goal($step)];
        $items = is_array($training['items'] ?? null) ? array_values(array_filter($training['items'], 'is_array')) : [];
        $name = $training['name'] ?? '';
        $plan = ['name' => is_string($name) ? $name : '', 'blocks' => []];

        $first = $items[0] ?? null;
        if (count($items) > 1 && is_array($first) && ($first['type'] ?? null) !== 'repeat' && ($first['kind'] ?? null) === 'warmup') {
            $plan['warmup'] = $goal($first);
            array_shift($items);
        }
        $last = $items[count($items) - 1] ?? null;
        if (count($items) > 1 && is_array($last) && ($last['type'] ?? null) !== 'repeat' && ($last['kind'] ?? null) === 'cooldown') {
            $plan['cooldown'] = $goal($last);
            array_pop($items);
        }
        foreach ($items as $item) {
            if (($item['type'] ?? null) === 'repeat') {
                $steps = is_array($item['steps'] ?? null) ? array_values(array_filter($item['steps'], 'is_array')) : [];
                $plan['blocks'][] = ['times' => $item['times'] ?? 1, 'steps' => array_map($toStep, $steps)];
            } else {
                $plan['blocks'][] = ['times' => 1, 'steps' => [$toStep($item)]];
            }
        }

        return $plan;
    }

    /**
     * @param  array<mixed>  $step
     * @return array<string, mixed>
     */
    private static function goal(array $step, bool $byTime): array
    {
        return ! $byTime && ! empty($step['distance']) ? ['meters' => $step['distance']] : ['seconds' => $step['duration'] ?? 0];
    }

    /** True when the shared profile says who run together. */
    private static function hasRunners(mixed $profiles): bool
    {
        foreach (is_array($profiles) ? $profiles : [] as $profile) {
            if (is_array($profile) && ($profile['id'] ?? null) === 'athlete' && empty($profile['deleted'])) {
                return ! empty($profile['runners']);
            }
        }

        return false;
    }
}
