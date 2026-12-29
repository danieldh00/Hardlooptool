<?php

namespace App\Domains\Watch;

use App\Domains\Garmin\FitFile;

/** A training as a FIT workout, which the running app of a Garmin watch plays with its own signals. */
final class FitWorkout
{
    private const FILE_ID = 0;

    private const WORKOUT = 26;

    private const STEP = 27;

    private const RUNNING = 1;

    private const BY_TIME = 0;

    private const BY_DISTANCE = 1;

    private const UNTIL_BUTTON = 5;

    private const REPEAT = 6;

    private const NO_TARGET = 2;

    private const STEPS = ['warmup' => ['Inlopen', 2], 'work' => ['Snel', 0], 'recovery' => ['Herstel', 4], 'cooldown' => ['Uitlopen', 3]];

    /**
     * @param  array<string, mixed>  $plan  as {@see WatchPlan::fromTraining()} makes it
     * @param  int  $madeAt  Unix time of the training
     */
    public static function encode(array $plan, int $madeAt): string
    {
        $steps = [];
        if (is_array($plan['warmup'] ?? null)) {
            $steps[] = self::step('warmup', $plan['warmup']);
        }
        foreach (is_array($plan['blocks'] ?? null) ? $plan['blocks'] : [] as $block) {
            $first = count($steps);
            foreach (is_array($block) && is_array($block['steps'] ?? null) ? $block['steps'] : [] as $step) {
                if (is_array($step) && is_array($step['goal'] ?? null)) {
                    $steps[] = self::step(($step['purpose'] ?? null) === 'work' ? 'work' : 'recovery', $step['goal']);
                }
            }
            $times = is_array($block) && is_numeric($block['times'] ?? null) ? (int) $block['times'] : 1;
            if ($times > 1 && count($steps) > $first) {
                $steps[] = [1 => [FitWriter::ENUM, self::REPEAT], 2 => [FitWriter::UINT32, $first], 3 => [FitWriter::ENUM, self::NO_TARGET], 4 => [FitWriter::UINT32, $times]];
            }
        }
        if (is_array($plan['cooldown'] ?? null)) {
            $steps[] = self::step('cooldown', $plan['cooldown']);
        }

        $name = FitWriter::text(is_string($plan['name'] ?? null) ? $plan['name'] : '');
        $fit = (new FitWriter)
            ->add(self::FILE_ID, self::fileId(5, $madeAt, $name))
            ->add(self::WORKOUT, [4 => [FitWriter::ENUM, self::RUNNING], 6 => [FitWriter::UINT16, count($steps)], 8 => $name]);
        foreach ($steps as $index => $step) {
            $fit->add(self::STEP, [254 => [FitWriter::UINT16, $index]] + $step);
        }

        return $fit->file();
    }

    /**
     * Fields of the first message: what kind of file this is, from the maker number for own projects (255).
     *
     * @return array<int, array{int, int}>
     */
    public static function fileId(int $type, int $madeAt, string $name): array
    {
        return [
            0 => [FitWriter::ENUM, $type],
            1 => [FitWriter::UINT16, 255],
            2 => [FitWriter::UINT16, 1],
            3 => [FitWriter::UINT32Z, max(1, crc32($name.$madeAt) & 0x7FFFFFFF)],
            4 => [FitWriter::UINT32, max(0, $madeAt - FitFile::EPOCH)],
        ];
    }

    /**
     * @param  array<mixed>  $goal
     * @return array<int, array{int, int}|string>
     */
    private static function step(string $kind, array $goal): array
    {
        [$name, $intensity] = self::STEPS[$kind];
        [$type, $value] = match (true) {
            is_numeric($goal['meters'] ?? null) && $goal['meters'] > 0 => [self::BY_DISTANCE, (int) round((float) $goal['meters'] * 100)],
            is_numeric($goal['seconds'] ?? null) && $goal['seconds'] > 0 => [self::BY_TIME, (int) round((float) $goal['seconds'] * 1000)],
            default => [self::UNTIL_BUTTON, 0],
        };

        return [
            0 => $name, 1 => [FitWriter::ENUM, $type], 2 => [FitWriter::UINT32, $value],
            3 => [FitWriter::ENUM, self::NO_TARGET], 4 => [FitWriter::UINT32, 0], 7 => [FitWriter::ENUM, $intensity],
        ];
    }
}
