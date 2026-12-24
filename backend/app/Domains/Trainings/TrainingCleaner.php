<?php

namespace App\Domains\Trainings;

use App\Support\Sport;
use App\Support\Sync\InvalidRecord;
use App\Support\Sync\JsCompat;
use App\Support\Sync\RecordMeta;

/**
 * Validation of a training, ported 1-to-1 from sanitizeTraining in the previous implementation
 * (hardlopen/frontend/js/workout.js). Limits and kinds must stay identical: they live in saved data.
 */
final class TrainingCleaner
{
    public const KINDS = ['warmup', 'run', 'fast', 'easy', 'walk', 'rest', 'cooldown', 'drill'];

    public const TARGETS = ['easy', 'marathon', 'threshold', 'interval', 'repetition', 'sp200', 'sp400', 'sp800'];

    public const NAME_LENGTH = 80;

    public const LABEL_LENGTH = 40;

    public const NOTES_LENGTH = 1000;

    public const MAX_ITEMS = 50;

    public const MAX_INNER_STEPS = 20;

    public const MAX_REPEAT = 99;

    public const MIN_STEP = 5;

    public const MAX_STEP = 4 * 3600;

    public const MAX_TOTAL = 8 * 3600;

    public const MIN_DISTANCE = 10;

    public const MAX_DISTANCE = 100000;

    private const MAX_PLANNED_DATES = 60;

    /**
     * @param  array<string, mixed>  $input
     * @return array<string, mixed>
     */
    public static function clean(array $input): array
    {
        $meta = RecordMeta::check($input);
        if (JsCompat::truthy($input['deleted'] ?? null)) {
            return $meta + ['deleted' => true];
        }

        return $meta + self::sanitize($input);
    }

    /**
     * @param  array<string, mixed>  $input
     * @return array<string, mixed>
     */
    public static function sanitize(array $input): array
    {
        $name = JsCompat::text($input['name'] ?? null, self::NAME_LENGTH);
        if ($name === '') {
            throw new InvalidRecord('Geef de training een naam');
        }
        $rawItems = $input['items'] ?? null;
        if (! is_array($rawItems) || ! array_is_list($rawItems) || $rawItems === []) {
            throw new InvalidRecord('Een training heeft minstens één stap nodig');
        }
        if (count($rawItems) > self::MAX_ITEMS) {
            throw new InvalidRecord('Maximaal '.self::MAX_ITEMS.' onderdelen per training');
        }
        $items = array_map(self::cleanItem(...), $rawItems);
        $training = ['name' => $name, 'items' => $items];

        $notes = JsCompat::multiline($input['notes'] ?? null, self::NOTES_LENGTH);
        if ($notes !== '') {
            $training['notes'] = $notes;
        }
        foreach (['fromPreset', 'planId'] as $key) {
            if (isset($input[$key]) && is_string($input[$key]) && preg_match('/^[A-Za-z0-9-]{1,40}$/', $input[$key]) === 1) {
                $training[$key] = $input[$key];
            }
        }
        $sport = Sport::fromClient($input['sport'] ?? null);
        if ($sport !== null) {
            $training['sport'] = $sport->value;
        }
        $plannedDates = self::cleanDates($input['plannedDates'] ?? null);
        if ($plannedDates !== []) {
            $training['plannedDates'] = $plannedDates;
        }
        $plannedTimes = self::cleanTimes($input['plannedTimes'] ?? null, $plannedDates);
        if ($plannedTimes !== []) {
            $training['plannedTimes'] = $plannedTimes;
        }
        if (self::totalDuration($items) > self::MAX_TOTAL) {
            throw new InvalidRecord('Een training duurt maximaal '.(self::MAX_TOTAL / 3600).' uur');
        }

        return $training;
    }

    /**
     * @return array<string, mixed>
     */
    private static function cleanItem(mixed $item): array
    {
        if (is_array($item) && ($item['type'] ?? null) === 'repeat') {
            $times = JsCompat::roundedInt($item['times'] ?? null);
            if ($times === null || $times < 1 || $times > self::MAX_REPEAT) {
                throw new InvalidRecord('Herhalen kan 1 tot '.self::MAX_REPEAT.' keer');
            }
            $steps = $item['steps'] ?? null;
            if (! is_array($steps) || ! array_is_list($steps) || $steps === []) {
                throw new InvalidRecord('Een herhaalblok heeft minstens één stap nodig');
            }
            if (count($steps) > self::MAX_INNER_STEPS) {
                throw new InvalidRecord('Maximaal '.self::MAX_INNER_STEPS.' stappen per herhaalblok');
            }

            // One level deep on purpose: blocks inside blocks make the editor and the run screen unreadable.
            return ['type' => 'repeat', 'times' => $times, 'steps' => array_map(self::cleanStep(...), $steps)];
        }

        return self::cleanStep($item);
    }

    /**
     * @return array<string, mixed>
     */
    private static function cleanStep(mixed $step): array
    {
        if (! is_array($step)) {
            throw new InvalidRecord('Ongeldige stap');
        }
        $kind = $step['kind'] ?? null;
        if (! is_string($kind) || ! in_array($kind, self::KINDS, true)) {
            throw new InvalidRecord('Onbekend soort stap: '.(is_scalar($kind) ? (string) $kind : ''));
        }
        $duration = JsCompat::roundedInt($step['duration'] ?? null);
        if ($duration === null || $duration < self::MIN_STEP || $duration > self::MAX_STEP) {
            throw new InvalidRecord('Een stap duurt minimaal '.self::MIN_STEP.' seconden en maximaal '.(self::MAX_STEP / 3600).' uur');
        }
        $out = ['type' => 'step', 'kind' => $kind, 'duration' => $duration];

        // Optional distance goal in metres. The app itself runs on time; the distance is for the Apple Watch export.
        $rawDistance = $step['distance'] ?? null;
        if ($rawDistance !== null && $rawDistance !== '') {
            $distance = JsCompat::roundedInt($rawDistance);
            if ($distance === null || $distance < self::MIN_DISTANCE || $distance > self::MAX_DISTANCE) {
                throw new InvalidRecord('Een afstand is minimaal '.self::MIN_DISTANCE.' m en maximaal '.(self::MAX_DISTANCE / 1000).' km');
            }
            $out['distance'] = $distance;
        }
        $target = $step['target'] ?? null;
        if ($target !== null && $target !== '') {
            if (! is_string($target) || ! in_array($target, self::TARGETS, true)) {
                throw new InvalidRecord('Onbekend doeltempo: '.(is_scalar($target) ? (string) $target : ''));
            }
            $out['target'] = $target;
        }
        $label = JsCompat::text($step['label'] ?? null, self::LABEL_LENGTH);
        if ($label !== '') {
            $out['label'] = $label;
        }

        return $out;
    }

    /**
     * Days the training is planned on: unique and ascending.
     *
     * @return list<string>
     */
    private static function cleanDates(mixed $input): array
    {
        if ($input === null) {
            return [];
        }
        if (! is_array($input) || ! array_is_list($input)) {
            throw new InvalidRecord('Ongeldige planning');
        }
        $dates = array_values(array_unique($input, SORT_REGULAR));
        foreach ($dates as $date) {
            if (! JsCompat::isDate($date)) {
                throw new InvalidRecord('Ongeldige datum in de planning');
            }
        }
        if (count($dates) > self::MAX_PLANNED_DATES) {
            throw new InvalidRecord('Maximaal '.self::MAX_PLANNED_DATES.' geplande dagen per training');
        }
        /** @var list<string> $dates */
        sort($dates, SORT_STRING);

        return $dates;
    }

    /**
     * Optional time per planned day; times for days that are not planned, and invalid times, are dropped (not an error).
     *
     * @param  list<string>  $dates
     * @return array<string, string>
     */
    private static function cleanTimes(mixed $input, array $dates): array
    {
        $out = [];
        if (! is_array($input) || array_is_list($input) && $input !== []) {
            return $out;
        }
        foreach ($dates as $day) {
            $time = $input[$day] ?? null;
            if (is_string($time) && preg_match('/^([01]\d|2[0-3]):[0-5]\d$/', $time) === 1) {
                $out[$day] = $time;
            }
        }

        return $out;
    }

    /**
     * @param  list<array<string, mixed>>  $items
     */
    public static function totalDuration(array $items): int
    {
        $total = 0;
        foreach ($items as $item) {
            if (($item['type'] ?? null) === 'repeat') {
                $inner = 0;
                foreach (is_array($item['steps'] ?? null) ? $item['steps'] : [] as $step) {
                    $inner += is_array($step) && is_int($step['duration'] ?? null) ? $step['duration'] : 0;
                }
                $total += (is_int($item['times'] ?? null) ? $item['times'] : 0) * $inner;
            } else {
                $total += is_int($item['duration'] ?? null) ? $item['duration'] : 0;
            }
        }

        return $total;
    }
}
