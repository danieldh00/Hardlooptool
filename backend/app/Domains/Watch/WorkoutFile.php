<?php

namespace App\Domains\Watch;

use InvalidArgumentException;

/**
 * Builds Apple `.workout` files (WorkoutKit custom workout, binary protobuf, undocumented by Apple).
 * Layout from the open-source workoutgen project (MIT, FORMAT.md). Only what was verified against real exports is
 * supported (outdoor running, goals on time/distance/open, no alerts); anything else throws instead of guessing.
 *
 *   File          9 string plan UUID (uppercase), 11 Workout, 1000 varint = 1, 1002 varint = 5
 *   Workout       1 varint activity (37 = running), 2 varint location (3 = outdoor), 3 string name,
 *                 4 Step warm-up, 5 Block (repeated), 6 Step cool-down
 *   Block         1 IntervalStep (repeated), 2 varint repeat count
 *   IntervalStep  1 varint purpose (1 = work, 2 = recovery), 2 Step
 *   Step          1 Goal
 *   Goal          1 varint type (1 = time, 3 = distance, 4 = open), 2 Quantity time, 4 Quantity distance
 *   Quantity      1 varint unit (1 = seconds / meters), 2 double value
 */
final class WorkoutFile
{
    private const ACTIVITY_RUNNING = 37;

    private const LOCATION_OUTDOOR = 3;

    private const PURPOSE = ['work' => 1, 'recovery' => 2];

    private const GOAL_TIME = 1;

    private const GOAL_DISTANCE = 3;

    private const GOAL_OPEN = 4;

    private const UNIT = 1;

    private const NAME_LENGTH = 80;

    private const MAX_BLOCKS = 50;

    private const MAX_STEPS = 20;

    private const MAX_REPEAT = 99;

    private const MAX_METERS = 100000;

    private const MAX_SECONDS = 8 * 3600;

    /**
     * @param  array<mixed>  $plan  {name, warmup?: goal, blocks: [{times?, steps: [{purpose, goal}]}], cooldown?: goal}
     *
     * @throws InvalidArgumentException
     */
    public static function encode(array $plan): string
    {
        $name = $plan['name'] ?? '';
        $name = trim((string) preg_replace('/\s+/u', ' ', is_scalar($name) ? (string) $name : ''));
        $name = mb_substr($name, 0, self::NAME_LENGTH);
        if ($name === '') {
            throw new InvalidArgumentException('Geef de training een naam');
        }
        $blocks = $plan['blocks'] ?? null;
        if (! is_array($blocks) || $blocks === []) {
            throw new InvalidArgumentException('Een training heeft minstens één blok nodig');
        }
        if (count($blocks) > self::MAX_BLOCKS) {
            throw new InvalidArgumentException('Maximaal '.self::MAX_BLOCKS.' blokken per training');
        }

        $workout = self::varintField(1, self::ACTIVITY_RUNNING).self::varintField(2, self::LOCATION_OUTDOOR).self::bytesField(3, $name);
        if (! empty($plan['warmup'])) {
            $workout .= self::bytesField(4, self::step($plan['warmup']));
        }
        foreach ($blocks as $block) {
            $workout .= self::bytesField(5, self::block($block));
        }
        if (! empty($plan['cooldown'])) {
            $workout .= self::bytesField(6, self::step($plan['cooldown']));
        }

        return self::bytesField(9, self::planUuid($workout)).self::bytesField(11, $workout).self::varintField(1000, 1).self::varintField(1002, 5);
    }

    private static function block(mixed $block): string
    {
        $steps = is_array($block) ? ($block['steps'] ?? null) : null;
        if (! is_array($steps) || $steps === []) {
            throw new InvalidArgumentException('Een blok heeft minstens één stap nodig');
        }
        if (count($steps) > self::MAX_STEPS) {
            throw new InvalidArgumentException('Maximaal '.self::MAX_STEPS.' stappen per blok');
        }
        $times = $block['times'] ?? 1;
        if (! is_int($times) && ! (is_float($times) && floor($times) === $times)) {
            throw new InvalidArgumentException('Herhalen kan 1 tot '.self::MAX_REPEAT.' keer');
        }
        $times = (int) $times;
        if ($times < 1 || $times > self::MAX_REPEAT) {
            throw new InvalidArgumentException('Herhalen kan 1 tot '.self::MAX_REPEAT.' keer');
        }
        $out = '';
        foreach ($steps as $step) {
            $purposeName = is_array($step) && is_string($step['purpose'] ?? null) ? $step['purpose'] : '';
            if (! isset(self::PURPOSE[$purposeName])) {
                throw new InvalidArgumentException('Onbekend soort stap: '.$purposeName);
            }
            $out .= self::bytesField(1, self::varintField(1, self::PURPOSE[$purposeName]).self::bytesField(2, self::step($step['goal'] ?? null)));
        }

        return $out.self::varintField(2, $times);
    }

    private static function step(mixed $goal): string
    {
        return self::bytesField(1, self::goal($goal));
    }

    private static function goal(mixed $goal): string
    {
        if (! is_array($goal)) {
            throw new InvalidArgumentException('Een stap heeft een doel nodig');
        }
        if (($goal['open'] ?? null) === true) {
            return self::varintField(1, self::GOAL_OPEN);
        }
        if (isset($goal['meters'])) {
            return self::varintField(1, self::GOAL_DISTANCE).self::bytesField(4, self::quantity(self::positive($goal['meters'], self::MAX_METERS, 'afstand')));
        }
        if (isset($goal['seconds'])) {
            return self::varintField(1, self::GOAL_TIME).self::bytesField(2, self::quantity(self::positive($goal['seconds'], self::MAX_SECONDS, 'tijd')));
        }
        throw new InvalidArgumentException('Een doel is een afstand (meters), een tijd (seconds) of open');
    }

    private static function positive(mixed $value, int $max, string $what): float
    {
        if (! is_int($value) && ! is_float($value) || $value <= 0 || $value > $max) {
            throw new InvalidArgumentException('Ongeldige '.$what);
        }

        return (float) $value;
    }

    private static function quantity(float $value): string
    {
        return self::varintField(1, self::UNIT).self::varint(2 * 8 + 1).pack('e', $value);
    }

    /** Same training gives the same UUID, so downloading again does not add a second plan. v4 shape like real exports. */
    private static function planUuid(string $workout): string
    {
        $bytes = substr(hash('sha256', $workout, true), 0, 16);
        $bytes[6] = chr((ord($bytes[6]) & 0x0F) | 0x40);
        $bytes[8] = chr((ord($bytes[8]) & 0x3F) | 0x80);
        $hex = strtoupper(bin2hex($bytes));

        return substr($hex, 0, 8).'-'.substr($hex, 8, 4).'-'.substr($hex, 12, 4).'-'.substr($hex, 16, 4).'-'.substr($hex, 20);
    }

    private static function varint(int $n): string
    {
        $out = '';
        while ($n > 0x7F) {
            $out .= chr(($n & 0x7F) | 0x80);
            $n >>= 7;
        }

        return $out.chr($n & 0x7F);
    }

    private static function varintField(int $field, int $n): string
    {
        return self::varint($field * 8).self::varint($n);
    }

    private static function bytesField(int $field, string $data): string
    {
        return self::varint($field * 8 + 2).self::varint(strlen($data)).$data;
    }
}
